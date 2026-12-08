import React, { useEffect, useRef, useState } from 'react'
import {
  Card, Table, Button, Space, Select, DatePicker, Input, Modal,
  Form, InputNumber, message, Tag,
} from 'antd'
import { PlusOutlined, SearchOutlined, ReloadOutlined } from '@ant-design/icons'
import axios from 'axios'
import dayjs from 'dayjs'
import ICDocTypeTag from '@/pages/ic/components/ICDocTypeTag'
import PageHeader from '@/components/common/PageHeader'
import QRScanInput from '@/components/stock/QRScanInput'
import { useAppSelector } from '@/store'
import type { StockTransaction, StockTransactionType } from '@/types/stock'
import ResponsiveTable from '@/components/common/ResponsiveTable'

const BASE_URL = (import.meta as any).env?.VITE_API_URL

const cardStyle: React.CSSProperties = {
  borderRadius: 12,
  border: 'none',
  boxShadow: '0 2px 12px rgba(15,45,94,0.08)',
}

// Single source of truth for outbound vs inbound txn_type display — both the
// "Type" tag color and the Qty Change sign/color below key off this same map,
// so the two columns can never disagree about a given txn_type's direction.
const txnTypeColor: Record<string, string> = {
  IN: 'green',
  OUT: 'red',
  TRANSFER: 'blue',
  ADJUST: 'orange',
  ISSUE: 'red',
  RETURN: 'green',
  TRANSFER_OUT: 'red',
  TRANSFER_IN: 'green',
  ADJUST_PLUS: 'green',
  ADJUST_MINUS: 'red',
  GRN_IN: 'green',
  BORROW_OUT: 'red',
  BORROW_RETURN: 'green',
}

// No Thai-label mapping exists yet for txn_type elsewhere in the codebase
// (unlike StatusBadge for PR/PO/etc.) — display the raw enum until one exists.

const mapTransaction = (t: any): StockTransaction => ({
  id:            t.id,
  txnNo:         t.txn_no ?? '',
  txnType:       t.txn_type ?? '',
  itemId:        t.item_id,
  matCode:       t.mat_code ?? '',
  itemName:      t.item_name ?? '',
  fromLocation:  t.from_location ?? null,
  toLocation:    t.to_location ?? null,
  qty:           t.qty ?? 0,
  qtyBefore:     t.qty_before ?? null,
  qtyAfter:      t.qty_after ?? null,
  refDocNo:      t.ref_doc_no ?? null,
  refDocType:    t.ref_doc_type ?? null,
  remarks:       t.remarks ?? null,
  createdByName: t.created_by_name ?? '',
  txnDate:       t.txn_date ?? t.created_at ?? '',
})

const StockTransactionPage: React.FC = () => {
  const accessToken = useAppSelector((s) => s.auth.tokens?.accessToken)
  const [data, setData] = useState<StockTransaction[]>([])
  const [loading, setLoading] = useState(false)
  // Filter value, not a single StockTransactionType — "Adjust" sends a
  // comma-separated pair ("ADJUST_PLUS,ADJUST_MINUS") that the backend splits
  // and matches via `txn_type = ANY(...)`, since ADJUST_PLUS/ADJUST_MINUS are
  // the only real txn_type values in the DB (plain "ADJUST" doesn't exist).
  const [txnType, setTxnType] = useState<string | undefined>()
  const [range, setRange] = useState<any>(null)
  // `search` is the debounced value actually sent to the API; `searchInput`
  // tracks raw keystrokes so the box stays responsive — same split used on
  // the Master/Material list page's search box.
  const [search, setSearch] = useState('')
  const [searchInput, setSearchInput] = useState('')
  const searchDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(20)
  const [total, setTotal] = useState(0)
  const [modalOpen, setModalOpen] = useState(false)
  const [saving, setSaving] = useState(false)
  const [form] = Form.useForm()
  const selectedType: StockTransactionType | undefined = Form.useWatch('txnType', form)
  const [locationOptions, setLocationOptions] = useState<{ value: number; label: string }[]>([])
  const [locationsLoading, setLocationsLoading] = useState(false)

  const fetchData = async () => {
    setLoading(true)
    try {
      const res = await axios.get(`${BASE_URL}/stock/transactions`, {
        headers: { Authorization: `Bearer ${accessToken}` },
        // `search` already reaches the same backend param used by every other OR-match
        // search box in this project (e.g. Master/Material's `?search=`); the backend
        // decides what columns it matches against.
        params: {
          txn_type: txnType,
          search: search || undefined,
          // date_from/date_to (YYYY-MM-DD) — same param naming convention as every other
          // RangePicker-filtered list in this codebase (GRNHistoryPage, WorkOrderListPage,
          // MaterialRequisitionListPage, PettyCashListPage, MemoListPage, POLineItemsPage).
          date_from: range?.[0] ? range[0].format('YYYY-MM-DD') : undefined,
          date_to: range?.[1] ? range[1].format('YYYY-MM-DD') : undefined,
          page,
          page_size: pageSize,
        },
      })
      const body = res.data?.data ?? res.data
      const raw = Array.isArray(body) ? body : body?.data ?? []
      setData(Array.isArray(raw) ? raw.map(mapTransaction) : [])
      setTotal(body?.total ?? (Array.isArray(raw) ? raw.length : 0))
    } catch (err: any) {
      setData([])
      setTotal(0)
      message.error(err?.response?.data?.message || err?.message || 'โหลดข้อมูลไม่สำเร็จ')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => { fetchData() }, [txnType, search, range, page, pageSize])

  // Reuse the same master locations endpoint LocationPage.tsx uses — no dedicated
  // per-warehouse "zone" endpoint exists in this codebase, so From/To Location here
  // are real master locations rather than the previous hardcoded WH-A/WH-B mock options.
  useEffect(() => {
    const fetchLocations = async () => {
      setLocationsLoading(true)
      try {
        const res = await axios.get(`${BASE_URL}/master/locations`, {
          headers: { Authorization: `Bearer ${accessToken}` },
        })
        const list = Array.isArray(res.data) ? res.data : res.data?.data ?? []
        setLocationOptions(
          list.map((l: any) => ({
            value: Number(l.id),
            label: l.location_name ? `${l.location_code} — ${l.location_name}` : l.location_code,
          }))
        )
      } catch (err: any) {
        message.error(err?.response?.data?.message || err?.message || 'โหลดข้อมูลตำแหน่งจัดเก็บไม่สำเร็จ')
      } finally {
        setLocationsLoading(false)
      }
    }
    fetchLocations()
  }, [accessToken])

  // Debounce the search box: wait 400ms after typing stops before hitting the
  // API, and jump back to page 1 since the result set changes — same pattern
  // as MaterialPage.tsx's handleSearchInputChange.
  const handleSearchInputChange = (value: string) => {
    setSearchInput(value)
    if (searchDebounceRef.current) clearTimeout(searchDebounceRef.current)
    searchDebounceRef.current = setTimeout(() => {
      setPage(1)
      setSearch(value)
    }, 400)
  }

  useEffect(() => () => {
    if (searchDebounceRef.current) clearTimeout(searchDebounceRef.current)
  }, [])

  const handleQRScan = async (val: string) => {
    form.setFieldValue('itemCode', val)
    message.info(`Scanned: ${val}`)
  }

  const handleSave = async () => {
    try {
      const values = await form.validateFields()
      setSaving(true)
      await axios.post(`${BASE_URL}/stock/transactions`, values, {
        headers: { Authorization: `Bearer ${accessToken}` },
      })
      message.success('Transaction created')
      setModalOpen(false)
      form.resetFields()
      fetchData()
    } catch (err: any) {
      if (err?.errorFields) return
      message.error(err?.response?.data?.message || err?.message || 'Failed to create transaction')
    } finally {
      setSaving(false)
    }
  }

  const columns = [
    {
      title: 'Doc No',
      dataIndex: 'refDocNo',
      key: 'refDocNo',
      render: (val: string | null, r: StockTransaction) => {
        if (!val) return '-'
        return (
          <Space size={6}>
            <span>{val}</span>
            <ICDocTypeTag refDocType={r.refDocType} />
          </Space>
        )
      },
    },
    {
      title: 'Material',
      key: 'material',
      ellipsis: true,
      render: (_: any, r: StockTransaction) => (r.matCode ? `${r.matCode} — ${r.itemName}` : r.itemName || '—'),
    },
    {
      title: 'Qty Before',
      dataIndex: 'qtyBefore',
      key: 'qtyBefore',
      align: 'right' as const,
      render: (val: number | null) => (val ?? null) === null ? '-' : val,
    },
    {
      title: 'Qty Change',
      dataIndex: 'qty',
      key: 'qty',
      align: 'right' as const,
      render: (val: number, r: StockTransaction) => {
        // qty is always stored as a positive magnitude — the +/- sign here is
        // purely a display decision keyed off txn_type direction (via the
        // same txnTypeColor map the "Type" tag uses), not the raw qty value.
        const isOutbound = txnTypeColor[r.txnType] === 'red'
        const isInbound = txnTypeColor[r.txnType] === 'green'
        const color = isOutbound ? '#dc2626' : isInbound ? '#16a34a' : undefined
        const sign = isOutbound ? '-' : isInbound ? '+' : ''
        return <span style={{ color, fontWeight: 500 }}>{sign}{val}</span>
      },
    },
    {
      title: 'Qty After',
      dataIndex: 'qtyAfter',
      key: 'qtyAfter',
      align: 'right' as const,
      render: (val: number | null) => (val ?? null) === null ? '-' : val,
    },
    {
      title: 'Type',
      dataIndex: 'txnType',
      key: 'txnType',
      render: (val: string) => <Tag color={txnTypeColor[val] ?? 'default'}>{val}</Tag>,
    },
    {
      title: 'Date',
      dataIndex: 'txnDate',
      key: 'txnDate',
      render: (val: string) => val ? dayjs(val).format('DD/MM/YYYY') : '—',
    },
    { title: 'Remarks', dataIndex: 'remarks', key: 'remarks', render: (val: string | null) => val || '-' },
  ]

  return (
    <div>
      <PageHeader
        title="Stock Transactions"
        subtitle="View and record stock movements"
        breadcrumbs={[{ title: 'Home' }, { title: 'Stock Management' }, { title: 'Transactions' }]}
        extra={
          <Button
            type="primary"
            icon={<PlusOutlined />}
            onClick={() => { form.resetFields(); setModalOpen(true) }}
            style={{ background: 'linear-gradient(135deg, #2563eb, #1d4ed8)', border: 'none', boxShadow: '0 4px 16px rgba(37,99,235,0.4)' }}
          >
            New Transaction
          </Button>
        }
      />

      <Card style={cardStyle}>
        <Space style={{ marginBottom: 16, flexWrap: 'wrap' }}>
          <Select
            placeholder="Transaction Type"
            value={txnType}
            onChange={(v) => setTxnType(v || undefined)}
            allowClear
            style={{ width: 160 }}
            options={[
              { value: '', label: 'ทั้งหมด (All)' },
              { value: 'IN', label: 'IN' },
              { value: 'OUT', label: 'OUT' },
              { value: 'TRANSFER', label: 'TRANSFER' },
              // Sends both real txn_type values — plain "ADJUST" isn't a value
              // that exists in stock_transaction.txn_type.
              { value: 'ADJUST_PLUS,ADJUST_MINUS', label: 'Adjust' },
            ]}
          />
          <DatePicker.RangePicker value={range} onChange={setRange} format="DD/MM/YYYY" />
          <Input
            placeholder="ค้นหา PO No / PR No / Material (code/name)"
            value={searchInput}
            onChange={(e) => handleSearchInputChange(e.target.value)}
            style={{ width: 260 }}
            allowClear
          />
          <Button
            type="primary"
            icon={<SearchOutlined />}
            onClick={() => { if (searchDebounceRef.current) clearTimeout(searchDebounceRef.current); setPage(1); setSearch(searchInput) }}
          >
            Search
          </Button>
          <Button icon={<ReloadOutlined />} onClick={() => { setTxnType(undefined); setSearchInput(''); setSearch(''); setRange(null); setPage(1) }}>Reset</Button>
        </Space>
        <ResponsiveTable
          rowKey="id"
          loading={loading}
          columns={columns}
          dataSource={data}
          pagination={{
            pageSizeOptions: ['10', '20', '50'],
            current: page,
            pageSize,
            total,
            showTotal: (t) => `Total ${t} items`,
            onChange: (p, ps) => { setPage(p); setPageSize(ps) },
          }}
          locale={{ emptyText: 'No transactions' }}
        />
      </Card>

      <Modal
        title="New Stock Transaction"
        open={modalOpen}
        onCancel={() => setModalOpen(false)}
        onOk={handleSave}
        confirmLoading={saving}
        okText="Create"
        width={560}
        destroyOnClose
      >
        <Form autoComplete="off" form={form} layout="vertical" style={{ marginTop: 16 }}>
          <Form.Item label="Transaction Type" name="txnType" rules={[{ required: true }]}>
            <Select options={['IN', 'OUT', 'TRANSFER', 'ADJUST'].map((v) => ({ value: v, label: v }))} />
          </Form.Item>
          <Form.Item label="Scan QR / Item Code">
            <QRScanInput onScan={handleQRScan} />
          </Form.Item>
          <Form.Item label="Item Code" name="itemCode" rules={[{ required: true }]}>
            <Input placeholder="Item code" />
          </Form.Item>
          {(selectedType === 'OUT' || selectedType === 'TRANSFER') && (
            <Form.Item label="From Location" name="fromLocationId" rules={[{ required: true }]}>
              <Select
                placeholder="Select from location"
                loading={locationsLoading}
                showSearch
                filterOption={(input, option) =>
                  String(option?.label ?? '').toLowerCase().includes(input.toLowerCase())
                }
                options={locationOptions}
              />
            </Form.Item>
          )}
          {(selectedType === 'IN' || selectedType === 'TRANSFER') && (
            <Form.Item label="To Location" name="toLocationId" rules={[{ required: true }]}>
              <Select
                placeholder="Select to location"
                loading={locationsLoading}
                showSearch
                filterOption={(input, option) =>
                  String(option?.label ?? '').toLowerCase().includes(input.toLowerCase())
                }
                options={locationOptions}
              />
            </Form.Item>
          )}
          <Form.Item label="Quantity" name="qty" rules={[{ required: true }]}>
            <InputNumber min={1} style={{ width: '100%' }} />
          </Form.Item>
          <Form.Item label="Remarks" name="remarks">
            <Input.TextArea rows={2} />
          </Form.Item>
        </Form>
      </Modal>
    </div>
  )
}

export default StockTransactionPage
