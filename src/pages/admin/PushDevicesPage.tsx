import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Alert, Button, Card, Input, Segmented, Space, Table, Tag, Typography, message } from 'antd'
import { ReloadOutlined, SearchOutlined, SendOutlined } from '@ant-design/icons'
import dayjs from 'dayjs'
import PageHeader from '@/components/common/PageHeader'
import api from '@/services/api'
import { usePermissionContext } from '@/contexts/PermissionContext'

// Who receives phone / desktop notifications, with a test push per user (MENU_ADMIN_PUSH_DEVICES).
// A test has two answers: the push service accepted it, and then the device itself reported back (public/sw.js
// calls the ack URL in the message). "Reported back" means the device got it, not that the person saw the banner.

const { Text } = Typography

interface Device { id: number; user_agent: string; push_service: string; created_at: string }
interface PushUser { user_id: number; username: string; full_name: string; dept_code: string; devices: Device[] }
interface Probe { sub_id: number; token: string; status: number; ok: boolean; gone: boolean; error?: string }
interface TestState { sending: boolean; waiting: boolean; results: Probe[]; acked: Record<string, string> }

const POLL_MS = 2000
const POLL_MAX = 15 // 30 seconds

const deviceName = (ua: string) => {
  const os = /iPhone/i.test(ua) ? 'iPhone' : /iPad/i.test(ua) ? 'iPad' : /Android/i.test(ua) ? 'Android'
    : /Windows/i.test(ua) ? 'Windows' : /Mac OS/i.test(ua) ? 'Mac' : /Linux/i.test(ua) ? 'Linux' : 'อุปกรณ์อื่น'
  const browser = /Edg\//.test(ua) ? 'Edge' : /SamsungBrowser/.test(ua) ? 'Samsung Internet' : /Line\//i.test(ua) ? 'LINE'
    : /CriOS|Chrome\//.test(ua) ? 'Chrome' : /FxiOS|Firefox\//.test(ua) ? 'Firefox' : /Safari\//.test(ua) || /iPhone|iPad/.test(ua) ? 'Safari' : ''
  return browser ? `${os} · ${browser}` : os
}
const isMobileUA = (ua: string) => /iPhone|iPad|Android|Mobile/i.test(ua)

const errText = (e: any, fallback: string) => e?.response?.data?.message || e?.response?.data?.error || fallback

const PushDevicesPage: React.FC = () => {
  const { can } = usePermissionContext()
  const canTest = can('MENU_ADMIN_PUSH_DEVICES', 'write')
  const [users, setUsers] = useState<PushUser[]>([])
  const [serverEnabled, setServerEnabled] = useState(true)
  const [loading, setLoading] = useState(false)
  const [search, setSearch] = useState('')
  const [filter, setFilter] = useState<'all' | 'on' | 'off'>('on')
  const [tests, setTests] = useState<Record<number, TestState>>({})
  const alive = useRef(true)
  useEffect(() => {
    alive.current = true
    return () => { alive.current = false }
  }, [])

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const { data } = await api.get('/admin/push-devices/')
      setUsers(data?.data ?? [])
      setServerEnabled(data?.enabled !== false)
    } catch (e) {
      message.error(errText(e, 'โหลดข้อมูลไม่สำเร็จ'))
    } finally {
      setLoading(false)
    }
  }, [])
  useEffect(() => { void load() }, [load])

  const patch = (id: number, p: Partial<TestState>) =>
    setTests((prev) => ({ ...prev, [id]: { ...(prev[id] ?? { sending: false, waiting: false, results: [], acked: {} }), ...p } }))

  const test = async (u: PushUser) => {
    patch(u.user_id, { sending: true, waiting: false, results: [], acked: {} })
    let results: Probe[] = []
    try {
      const apiBase = new URL(api.defaults.baseURL ?? '/', window.location.origin).href
      const { data } = await api.post(`/admin/push-devices/${u.user_id}/test`, { api_base: apiBase })
      results = data?.data ?? []
    } catch (e) {
      message.error(errText(e, 'ส่งทดสอบไม่สำเร็จ'))
      patch(u.user_id, { sending: false })
      return
    }
    const tokens = results.filter((r) => r.ok).map((r) => r.token)
    patch(u.user_id, { sending: false, results, waiting: tokens.length > 0 })
    for (let i = 0; i < POLL_MAX && tokens.length > 0; i++) {
      await new Promise((r) => setTimeout(r, POLL_MS))
      if (!alive.current) return
      try {
        const { data } = await api.get('/admin/push-devices/acks', { params: { tokens: tokens.join(',') } })
        const acked: Record<string, string> = data?.data ?? {}
        patch(u.user_id, { acked })
        if (Object.keys(acked).length >= tokens.length) break
      } catch {
        /* keep trying until the time is up */
      }
    }
    patch(u.user_id, { waiting: false })
    if (results.some((r) => r.gone)) void load()
  }

  const rows = useMemo(() => {
    const q = search.trim().toLowerCase()
    return users.filter((u) =>
      (filter === 'all' || (filter === 'on') === u.devices.length > 0) &&
      (!q || `${u.full_name} ${u.username} ${u.dept_code}`.toLowerCase().includes(q)))
  }, [users, search, filter])

  const onCount = users.filter((u) => u.devices.length > 0).length

  const resultTag = (r: Probe, t: TestState) => {
    if (!r.ok) return <Tag color="error">{r.error || `ส่งไม่สำเร็จ (${r.status})`}</Tag>
    if (t.acked[r.token]) return <Tag color="success">เครื่องได้รับแล้ว</Tag>
    if (t.waiting) return <Tag color="processing">ส่งแล้ว รอเครื่องตอบ...</Tag>
    return <Tag color="warning">ส่งแล้ว แต่เครื่องยังไม่ตอบ</Tag>
  }

  return (
    <div>
      <PageHeader
        title="ตรวจสอบการแจ้งเตือนมือถือ"
        subtitle="ผู้ใช้ที่เปิดรับแจ้งเตือน และปุ่มทดสอบรายคน"
        breadcrumbs={[{ title: 'หน้าหลัก' }, { title: 'Administration' }, { title: 'ตรวจสอบการแจ้งเตือนมือถือ' }]}
      />
      <Card style={{ borderRadius: 12, border: 'none', boxShadow: '0 2px 12px rgba(15,45,94,0.08)' }}>
        {!serverEnabled && <Alert type="error" showIcon style={{ marginBottom: 12 }} message="เซิร์ฟเวอร์ยังไม่ได้ตั้งค่า VAPID key การแจ้งเตือนบนมือถือจึงปิดอยู่" />}
        <Space wrap style={{ marginBottom: 12 }}>
          <Input allowClear prefix={<SearchOutlined />} placeholder="ค้นหาชื่อ / username / แผนก" style={{ width: 260 }}
            value={search} onChange={(e) => setSearch(e.target.value)} />
          <Segmented value={filter} onChange={(v) => setFilter(v as 'all' | 'on' | 'off')}
            options={[
              { label: `เปิดรับแล้ว ${onCount}`, value: 'on' },
              { label: `ยังไม่เปิด ${users.length - onCount}`, value: 'off' },
              { label: `ทั้งหมด ${users.length}`, value: 'all' },
            ]} />
          <Button icon={<ReloadOutlined />} onClick={() => void load()}>โหลดใหม่</Button>
        </Space>
        <Table<PushUser>
          rowKey="user_id"
          size="small"
          loading={loading}
          dataSource={rows}
          scroll={{ x: 900 }}
          pagination={{ pageSize: 20, showSizeChanger: false }}
          columns={[
            {
              title: 'ผู้ใช้', key: 'user', width: 220,
              render: (_, u) => (
                <div>
                  <div>{u.full_name || u.username}</div>
                  <Text type="secondary" style={{ fontSize: 12 }}>{u.username}{u.dept_code ? ` · ${u.dept_code}` : ''}</Text>
                </div>
              ),
            },
            {
              title: 'อุปกรณ์ / ผลทดสอบ', key: 'devices',
              render: (_, u) => {
                if (u.devices.length === 0) return <Tag>ยังไม่เปิดรับแจ้งเตือน</Tag>
                const t = tests[u.user_id]
                return (
                  <Space direction="vertical" size={4}>
                    {u.devices.map((d) => {
                      const r = t?.results.find((x) => x.sub_id === d.id)
                      return (
                        <Space key={d.id} wrap size={6}>
                          <Tag color={isMobileUA(d.user_agent) ? 'blue' : 'default'} title={d.user_agent}>{deviceName(d.user_agent)}</Tag>
                          <Text type="secondary" style={{ fontSize: 12 }}>เปิดเมื่อ {dayjs(d.created_at).format('DD/MM/YYYY')}</Text>
                          {t && r && resultTag(r, t)}
                        </Space>
                      )
                    })}
                  </Space>
                )
              },
            },
            {
              title: '', key: 'act', width: 130, align: 'center',
              render: (_, u) => canTest && u.devices.length > 0 && (
                <Button type="primary" size="small" icon={<SendOutlined />}
                  loading={tests[u.user_id]?.sending || tests[u.user_id]?.waiting}
                  disabled={!serverEnabled}
                  onClick={() => void test(u)}>
                  ทดสอบ
                </Button>
              ),
            },
          ]}
        />
        <Text type="secondary" style={{ fontSize: 12 }}>
          "เครื่องได้รับแล้ว" = ข้อความไปถึงเครื่อง ไม่ได้ยืนยันว่าผู้ใช้เห็น (เช่น เปิดโหมดห้ามรบกวน)
          ถ้าเครื่องยังไม่ตอบ อาจปิดเครื่อง ไม่มีเน็ต หรือยังใช้ตัวรับรุ่นเก่า ให้ผู้ใช้เปิดระบบ ERP หนึ่งครั้งแล้วทดสอบใหม่
        </Text>
      </Card>
    </div>
  )
}

export default PushDevicesPage
