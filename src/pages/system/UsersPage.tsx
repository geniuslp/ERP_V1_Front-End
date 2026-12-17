import React, { useEffect, useRef, useState } from 'react'
import { storageKey } from '@/config/env'
import { Card, Table, Button, Modal, Form, Input, Select, Space, Tag, Avatar, message } from 'antd'
import { PlusOutlined, EditOutlined, DeleteOutlined, UserOutlined, KeyOutlined, SearchOutlined } from '@ant-design/icons'
import PageHeader from '@/components/common/PageHeader'
import ConfirmDeleteButton from '@/components/common/ConfirmDeleteButton'
import DepartmentSelect from '@/components/common/DepartmentSelect'
import axios from 'axios'
import { useAppSelector } from '@/store'
import { permissionMatrixService } from '@/services/permissionMatrix.service'
import type { Department } from '@/types/permission.types'
import SignatureUpload from '@/components/user/SignatureUpload'
import UserApprovalLimitFields, { formToLimits, limitsToForm } from '@/components/user/UserApprovalLimitFields'
import UserWarehouseField from '@/components/user/UserWarehouseField'
import ResponsiveTable from '@/components/common/ResponsiveTable'

const BASE_URL = (import.meta as any).env?.VITE_API_URL || 'http://localhost:8080/api/v1'
// GET /master/roles row — id key is `role_id`; dept_code is null for company-wide roles
// (Director / Executive Director / Board / Managing Director), which must stay selectable.
interface RoleOption { role_id: number; role_code: string; role_name: string; dept_code: string | null }
interface UserRole { role_id: number; role_code: string; role_name: string }
interface UserRecord {
  key: string; id: string; username: string; fullName: string; fullNameTh: string; employeeCode: string; email: string
  role: string; department: string; isActive: boolean
  roleId: number | null; roleIds: number[]; roles: UserRole[]; deptCode: string | null
  hasSignature: boolean
}
const user = JSON.parse(sessionStorage.getItem(storageKey('user')) ?? '{}')
const UsersPage: React.FC = () => {
  const accessToken = useAppSelector((s) => s.auth.tokens?.accessToken)
  const [data, setData] = useState<UserRecord[]>([])
  const [loading, setLoading] = useState(false)
  const [keyword, setKeyword] = useState('')
  const [open, setOpen] = useState(false)
  const [editing, setEditing] = useState<UserRecord | null>(null)
  const [form] = Form.useForm()
  const [passwordOpen, setPasswordOpen] = useState(false)
  const [passwordTarget, setPasswordTarget] = useState<UserRecord | null>(null)
  const [passwordSubmitting, setPasswordSubmitting] = useState(false)
  const [passwordForm] = Form.useForm()

  const [departments, setDepartments] = useState<Department[]>([])
  const [allRoles, setAllRoles] = useState<RoleOption[]>([])
  const [roleOptions, setRoleOptions] = useState<RoleOption[]>([])
  const roleReqSeq = useRef(0)
  // Create-mode only — the locally-picked signature file, uploaded after the new
  // user's id exists (see handleOk's create branch). Not used in edit mode, where
  // SignatureUpload talks to the API directly.
  const [signatureFile, setSignatureFile] = useState<File | null>(null)
  // false = the stored limits could not be loaded, so saving must not overwrite them.
  const [limitsLoaded, setLimitsLoaded] = useState(true)

  const [warehouseOptions, setWarehouseOptions] = useState<{ value: string; label: string }[]>([])
  // false = the stored warehouses could not be loaded, so saving must not overwrite them.
  const [warehousesLoaded, setWarehousesLoaded] = useState(true)

  const saveWarehouses = (
    userId: string,
    values: { warehouseCodes?: string[]; isScProject?: boolean; refSeeProject?: boolean; refSeeProduction?: boolean },
  ) =>
    axios.put(`${BASE_URL}/users/${userId}/warehouses`,
      {
        warehouse_codes: values.warehouseCodes ?? [],
        is_sc_project: values.isScProject ?? false,
        ref_see_project: values.refSeeProject ?? true,
        ref_see_production: values.refSeeProduction ?? true,
      },
      { headers: { Authorization: `Bearer ${accessToken}` } })

  const saveLimits = (userId: string, values: unknown) =>
    axios.put(`${BASE_URL}/users/${userId}/approval-limits`,
      { limits: formToLimits(values) },
      { headers: { Authorization: `Bearer ${accessToken}` } })

  useEffect(() => {
    const fetchUsers = async () => {
      setLoading(true)
      try {
        const res = await axios.get(`${BASE_URL}/users/allUser`, {
          headers: { Authorization: `Bearer ${accessToken}` },
        })
        const list = Array.isArray(res.data) ? res.data : res.data?.data ?? []
        setData(list.map((u: any) => ({
        key: String(u.id),
        id: String(u.id),
        username: u.username,
        fullName: u.full_name ?? u.fullName ?? u.username,
        fullNameTh: u.full_name_th ?? '',
        employeeCode: u.employee_code ?? '',
        email: u.email,
        role: (u.roles ?? []).map((rl: UserRole) => rl.role_name).join(', ') || u.role || '-',
        department: u.dept_name ?? '-',
        isActive: u.is_active,
        roleId: u.roles?.[0]?.role_id ?? u.role_id ?? null,
        roleIds: (u.roles ?? []).map((rl: UserRole) => rl.role_id),
        roles: u.roles ?? [],
        deptCode: u.dept_code ?? null,
        hasSignature: u.has_signature ?? false,
      })))
      } catch {
        message.error('โหลดข้อมูลผู้ใช้ไม่สำเร็จ')
      } finally {
        setLoading(false)
      }
    }
    fetchUsers()
  }, [accessToken])

  useEffect(() => {
    if (!accessToken) return
    permissionMatrixService.getDepartments(accessToken).then(setDepartments).catch(() => {})
    fetchRoles().then(setAllRoles).catch(() => {})
    axios.get(`${BASE_URL}/master/warehouses`, { headers: { Authorization: `Bearer ${accessToken}` } })
      .then((res) => setWarehouseOptions((res.data?.data ?? []).map((w: any) => ({ value: w.warehouse_code, label: `${w.warehouse_code} ${w.warehouse_name}` }))))
      .catch(() => message.error('โหลดรายการคลังไม่สำเร็จ'))
  }, [accessToken])

  // Roles for a department come from the backend (it already includes null-dept_code roles);
  // no client-side dept_code filtering here.
  const fetchRoles = async (deptCode?: string): Promise<RoleOption[]> => {
    const res = await axios.get(`${BASE_URL}/master/roles`, {
      headers: { Authorization: `Bearer ${accessToken}` },
      params: { dept_code: deptCode || undefined },
    })
    const raw = Array.isArray(res.data) ? res.data : res.data?.data ?? []
    return Array.isArray(raw) ? raw : []
  }

  const openCreate = async () => {
    setEditing(null)
    form.resetFields()
    setSignatureFile(null)
    setLimitsLoaded(true)
    setWarehousesLoaded(true)
    setOpen(true)
    // No department chosen yet: show every active role (GET /master/roles without dept_code)
    // so company-wide roles (dept_code null) are selectable right away.
    if (allRoles.length > 0) {
      setRoleOptions(allRoles)
      return
    }
    try {
      const roles = await fetchRoles()
      setAllRoles(roles)
      setRoleOptions(roles)
    } catch {
      message.error('โหลดรายการบทบาทไม่สำเร็จ')
    }
  }
  const openEdit = async (r: UserRecord) => {
    setEditing(r)
    const deptCode = r.deptCode ?? departments.find((d) => d.dept_name === r.department)?.dept_code ?? undefined

    let roles = allRoles
    if (roles.length === 0 && accessToken) {
      try {
        roles = await fetchRoles()
        setAllRoles(roles)
      } catch {
        roles = []
      }
    }

    let roleIds = r.roleIds
    try {
      const res = await axios.get(`${BASE_URL}/users/${r.id}`, {
        headers: { Authorization: `Bearer ${accessToken}` },
      })
      const fresh = res.data?.data ?? res.data
      if (Array.isArray(fresh?.roles)) roleIds = fresh.roles.map((rl: UserRole) => rl.role_id)
      // GET /users/:id includes the freshest has_signature — prefer it over the
      // list row's copy in case the signature was changed since the list loaded.
      if (fresh) {
        form.setFieldsValue({
          fullNameTh: fresh.full_name_th ?? '',
          employeeCode: fresh.employee_code ?? '',
        })
      }
      if (typeof fresh?.has_signature === 'boolean') {
        setEditing((prev) => (prev ? { ...prev, hasSignature: fresh.has_signature } : prev))
      }
    } catch {
      // fall back to roleIds already present on the row from the list fetch
    }

    // Options for the user's department from the backend; a user's existing roles may still
    // fall outside that list — keep those visible so setFieldsValue doesn't drop them.
    let rolesForDept: RoleOption[] = roles
    if (deptCode) {
      try {
        rolesForDept = await fetchRoles(deptCode)
      } catch {
        rolesForDept = []
      }
    }
    const missingAssigned = roles.filter((role) => roleIds.includes(role.role_id) && !rolesForDept.some((rd) => rd.role_id === role.role_id))
    setRoleOptions([...rolesForDept, ...missingAssigned])

    let limitValues = limitsToForm([])
    try {
      const res = await axios.get(`${BASE_URL}/users/${r.id}/approval-limits`, {
        headers: { Authorization: `Bearer ${accessToken}` },
      })
      limitValues = limitsToForm(res.data?.data ?? [])
      setLimitsLoaded(true)
    } catch {
      setLimitsLoaded(false)
      message.warning('โหลดวงเงินอนุมัติไม่สำเร็จ จึงยังแก้ไขวงเงินไม่ได้')
    }

    let warehouseCodes: string[] = []
    let isScProject = false
    let refSeeProject = true
    let refSeeProduction = true
    try {
      const res = await axios.get(`${BASE_URL}/users/${r.id}/warehouses`, {
        headers: { Authorization: `Bearer ${accessToken}` },
      })
      warehouseCodes = res.data?.data ?? []
      isScProject = !!res.data?.is_sc_project
      refSeeProject = res.data?.ref_see_project ?? true
      refSeeProduction = res.data?.ref_see_production ?? true
      setWarehousesLoaded(true)
    } catch {
      setWarehousesLoaded(false)
      message.warning('โหลดคลังที่ประจำไม่สำเร็จ จึงยังแก้ไขคลังไม่ได้')
    }

    form.setFieldsValue({
      ...limitValues,
      warehouseCodes,
      isScProject,
      refSeeProject,
      refSeeProduction,
      username: r.username,
      fullName: r.fullName,
      fullNameTh: r.fullNameTh,
      employeeCode: r.employeeCode,
      email: r.email,
      deptCode,
      roleIds,
    })
    setOpen(true)
  }
  const handleDeptChange = async (deptCode: string) => {
    const seq = ++roleReqSeq.current
    let rolesForDept: RoleOption[]
    try {
      rolesForDept = await fetchRoles(deptCode)
    } catch {
      message.error('โหลดรายการบทบาทไม่สำเร็จ')
      return
    }
    if (seq !== roleReqSeq.current) return // a newer department pick superseded this one
    setRoleOptions(rolesForDept)
    // keep the current selection only if it's still in the new list
    const currentRoleIds: number[] = form.getFieldValue('roleIds') ?? []
    form.setFieldValue('roleIds', currentRoleIds.filter((id) => rolesForDept.some((role) => role.role_id === id)))
  }
  const handleDelete = async (key: string) => {
    const target = data.find((d) => d.key === key)
    if (!target) return
    try {
      await axios.delete(`${BASE_URL}/users/${target.id}`, {
        headers: { Authorization: `Bearer ${accessToken}` },
      })
      setData(data.filter((d) => d.key !== key))
      message.success('ลบผู้ใช้เรียบร้อย')
    } catch (err: any) {
      const errMsg =
        err?.response?.data?.message ||
        err?.response?.data?.error ||
        err?.message ||
        'ลบผู้ใช้ไม่สำเร็จ'
      message.error(errMsg)
    }
  }

  const openPasswordReset = (r: UserRecord) => { setPasswordTarget(r); passwordForm.resetFields(); setPasswordOpen(true) }
  const handlePasswordOk = () => {
    passwordForm.validateFields().then(async (values) => {
      if (!passwordTarget) return
      setPasswordSubmitting(true)
      try {
        await axios.put(`${BASE_URL}/users/${passwordTarget.id}/password`, { new_password: values.password }, {
          headers: { Authorization: `Bearer ${accessToken}` },
        })
        message.success('เปลี่ยน password สำเร็จ')
        setPasswordOpen(false)
      } catch (err: any) {
        const errMsg =
          err?.response?.data?.message ||
          err?.response?.data?.error ||
          err?.message ||
          'เปลี่ยน password ไม่สำเร็จ'
        message.error(errMsg)
      } finally {
        setPasswordSubmitting(false)
      }
    })
  }
  const handleOk = () => {
    form.validateFields().then(async (values) => {
      if (editing) {
        try {
          // Backend split: PUT /users/:id's UpdateUserRequest only accepts a
          // singular `role_id`, not a `role_ids` array — sending `role_ids` here
          // gets silently ignored (no error, just dropped). Role assignment has
          // its own endpoint, PUT /users/:id/roles, which takes { role_ids: [...] }.
          // Profile fields and roles must therefore be saved as two separate calls.
          const profilePayload = {
            username: values.username,
            full_name: values.fullName,
            full_name_th: values.fullNameTh ?? '',
            employee_code: values.employeeCode ?? '',
            email: values.email,
            dept_code: values.deptCode,
          }
          const rolesPayload = { role_ids: values.roleIds ?? [] }
          let profileFailed = false
          let rolesFailed = false
          let profileErrMsg = ''
          let rolesErrMsg = ''

          try {
            await axios.put(`${BASE_URL}/users/${editing.id}`, profilePayload, {
              headers: { Authorization: `Bearer ${accessToken}` },
            })
          } catch (err: any) {
            profileFailed = true
            profileErrMsg = err?.response?.data?.message || err?.response?.data?.error || err?.message || 'unknown error'
          }

          try {
            await axios.put(`${BASE_URL}/users/${editing.id}/roles`, rolesPayload, {
              headers: { Authorization: `Bearer ${accessToken}` },
            })
          } catch (err: any) {
            rolesFailed = true
            rolesErrMsg = err?.response?.data?.message || err?.response?.data?.error || err?.message || 'unknown error'
          }

          if (profileFailed && rolesFailed) {
            message.error(`บันทึกข้อมูลทั่วไปไม่สำเร็จ: ${profileErrMsg} และบันทึกบทบาทไม่สำเร็จ: ${rolesErrMsg}`)
            return
          }
          if (profileFailed) {
            message.error(`บันทึกข้อมูลทั่วไปไม่สำเร็จ: ${profileErrMsg} (บทบาทถูกบันทึกแล้ว)`)
            return
          }
          if (rolesFailed) {
            message.error(`บันทึกข้อมูลทั่วไปสำเร็จ แต่บันทึกบทบาทไม่สำเร็จ: ${rolesErrMsg}`)
            return
          }

          // After the roles are saved: the backend checks them. Hidden section = no longer a PJ Manager, rows stay
          // stored but grant nothing.
          if (limitsLoaded) {
            try {
              await saveLimits(editing.id, values)
            } catch (err: any) {
              message.error(`บันทึกข้อมูลผู้ใช้สำเร็จ แต่บันทึกวงเงินอนุมัติไม่สำเร็จ: ${err?.response?.data?.message || err?.response?.data?.error || err?.message}`)
              return
            }
          }

          if (warehousesLoaded) {
            try {
              await saveWarehouses(editing.id, values)
            } catch (err: any) {
              message.error(`บันทึกข้อมูลผู้ใช้สำเร็จ แต่บันทึกคลังที่ประจำไม่สำเร็จ: ${err?.response?.data?.message || err?.response?.data?.error || err?.message}`)
              return
            }
          }

          // Don't trust the submitted form values as the new state — re-fetch the
          // user from the server so we display what was *actually* persisted.
          // (Backend has a known bug class where a field present in the payload
          // silently doesn't make it into the UPDATE/join SQL and still returns 200.)
          const verifyRes = await axios.get(`${BASE_URL}/users/${editing.id}`, {
            headers: { Authorization: `Bearer ${accessToken}` },
          })
          const fresh = verifyRes.data?.data ?? verifyRes.data
          // Compare only the fields we actually submitted — never diff sentPayload
          // against the whole `fresh` object, since `fresh` legitimately carries
          // extra keys (`department` raw column, `dept_name` joined display) that
          // were never part of the payload and aren't mismatches.
          // Role objects' id key isn't confirmed (`role_id` vs `id`) — accept either.
          const freshRoleIds: number[] = Array.isArray(fresh?.roles)
            ? fresh.roles.map((rl: any) => rl.role_id ?? rl.id).filter((id: unknown) => id != null)
            : []
          // GET /users/:id does NOT reliably return a `dept_code` key (see openEdit
          // above, which avoids it for the same reason). Post backend fix, the real
          // FK-code value lives on `department` (raw column); `dept_name` is only the
          // joined display label — never compare against that. Fall back through the
          // possible shapes rather than assuming one key name.
          // `fresh.department` is the raw free-text column and is null by design
          // (confirmed by backend) — it never holds a dept_code, so don't fall
          // back to it. Only `dept_code` directly, or resolving `dept_name` back
          // to its code via the departments master, are valid sources here.
          const freshDeptCode: string | null =
            fresh?.dept_code ??
            departments.find((d) => d.dept_name === fresh?.dept_name)?.dept_code ??
            null
          const dept = departments.find((d) => d.dept_code === freshDeptCode)

          const deptMatches = freshDeptCode === values.deptCode
          const roleIdsMatch =
            JSON.stringify([...freshRoleIds].sort()) === JSON.stringify([...(values.roleIds ?? [])].sort())

          if (!deptMatches || !roleIdsMatch) {
            console.error('User update did not persist as submitted.', {
              sentPayload: { ...profilePayload, ...rolesPayload },
              serverReturned: fresh,
            })
            message.warning('บันทึกสำเร็จ แต่ค่าที่ระบบเก็บไว้ไม่ตรงกับที่ส่ง — กรุณาตรวจสอบอีกครั้ง')
          } else {
            message.success('แก้ไขข้อมูลเรียบร้อย')
          }

          setData(data.map((d) => d.key === editing.key ? {
            ...d,
            username: fresh?.username ?? values.username,
            fullName: fresh?.full_name ?? fresh?.fullName ?? values.fullName,
            fullNameTh: fresh?.full_name_th ?? values.fullNameTh ?? '',
            employeeCode: fresh?.employee_code ?? values.employeeCode ?? '',
            email: fresh?.email ?? values.email,
            deptCode: freshDeptCode,
            roleId: freshRoleIds[0] ?? null,
            roleIds: freshRoleIds,
            roles: fresh?.roles ?? d.roles,
            department: dept?.dept_name ?? d.department,
            role: (fresh?.roles ?? []).map((r: UserRole) => r.role_name).join(', ') || d.role,
          } : d))
          setOpen(false)
        } catch (err: any) {
          message.error(err?.response?.data?.message || err?.response?.data?.error || err?.message || 'แก้ไขข้อมูลไม่สำเร็จ')
        }
      } else {
        try {
          const payload = {
            username: values.username,
            full_name: values.fullName,
            full_name_th: values.fullNameTh ?? '',
            employee_code: values.employeeCode ?? '',
            email: values.email,
            password: values.password,
            dept_code: values.deptCode,
            role_ids: values.roleIds,
          }
          const res = await axios.post(`${BASE_URL}/users`, payload, {
            headers: { Authorization: `Bearer ${accessToken}` },
          })
          const created = res.data?.data ?? res.data
          const newUserId = created?.id

          // Independent of the create call above — a failed upload here must not
          // roll back the just-created user, per product decision. Only attempted
          // when the backend actually returned an id and a file was picked.
          let signatureUploadFailed = false
          if (newUserId && signatureFile) {
            try {
              const formData = new FormData()
              formData.append('file', signatureFile)
              await axios.post(`${BASE_URL}/users/${newUserId}/signature`, formData, {
                headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'multipart/form-data' },
              })
            } catch {
              signatureUploadFailed = true
            }
          }

          if (newUserId) {
            try {
              await saveLimits(String(newUserId), values)
            } catch {
              message.warning('สร้างผู้ใช้สำเร็จ แต่บันทึกวงเงินอนุมัติไม่สำเร็จ กรุณากำหนดใหม่ในหน้าแก้ไข')
            }
          }

          if (newUserId && (values.warehouseCodes?.length || values.isScProject
            || values.refSeeProject === false || values.refSeeProduction === false)) {
            try {
              await saveWarehouses(String(newUserId), values)
            } catch {
              message.warning('สร้างผู้ใช้สำเร็จ แต่บันทึกคลังที่ประจำไม่สำเร็จ กรุณากำหนดใหม่ในหน้าแก้ไข')
            }
          }

          const dept = departments.find((d) => d.dept_code === values.deptCode)
          const selectedRoles = allRoles
            .filter((r) => (values.roleIds ?? []).includes(r.role_id))
            .map((r) => ({ role_id: r.role_id, role_code: r.role_code, role_name: r.role_name }))
          const newUser: UserRecord = {
            key: String(created?.id ?? Date.now()),
            id: String(created?.id ?? Date.now()),
            username: values.username,
            fullName: values.fullName,
            fullNameTh: values.fullNameTh ?? '',
            employeeCode: values.employeeCode ?? '',
            email: values.email,
            role: selectedRoles.map((r) => r.role_name).join(', ') || '-',
            department: dept?.dept_name ?? '-',
            isActive: true,
            roleId: values.roleIds?.[0] ?? null,
            roleIds: values.roleIds ?? [],
            roles: selectedRoles,
            deptCode: values.deptCode ?? null,
            hasSignature: !signatureUploadFailed && !!signatureFile,
          }
          setData([...data, newUser])
          if (signatureUploadFailed) {
            message.warning('สร้างผู้ใช้สำเร็จ แต่อัปโหลดลายเซ็นไม่สำเร็จ กรุณาอัปโหลดใหม่ในหน้าแก้ไข')
          } else {
            message.success('เพิ่มผู้ใช้เรียบร้อย')
          }
          setSignatureFile(null)
          setOpen(false)
        } catch (err: any) {
          const errMsg =
            err?.response?.data?.message ||
            err?.response?.data?.error ||
            err?.message ||
            'เพิ่มผู้ใช้ไม่สำเร็จ'
          message.error(errMsg)
        }
      }
    })
    .catch((err) => {
      console.error('User form validation failed:', err)
    })
  }

  const columns = [
    { title: 'ผู้ใช้', key: 'user', render: (_: unknown, r: UserRecord) => (
      <Space>
        <Avatar style={{ background: '#2563eb' }} size={32}>{r.fullName.charAt(0)}</Avatar>
        <div><div style={{ fontWeight: 600, fontSize: 13 }}>{r.fullName}</div><div style={{ fontSize: 11, color: '#60a5fa' }}>{r.username}</div></div>
      </Space>
    )},
    { title: 'รหัสพนักงาน', dataIndex: 'employeeCode', render: (v: string) => v || '-' },
    { title: 'ชื่อ (อังกฤษ)', dataIndex: 'fullName', render: (v: string) => v || '-' },
    { title: 'ชื่อ (ไทย)', dataIndex: 'fullNameTh', render: (v: string) => v || '-' },
    { title: 'อีเมล', dataIndex: 'email' },
    { title: 'บทบาท', dataIndex: 'role', render: (v: string) => <Tag color={v === 'Admin' ? 'blue' : v === 'Manager' ? 'purple' : 'default'}>{v}</Tag> },
    { title: 'แผนก', dataIndex: 'department' },
    { title: 'สถานะ', dataIndex: 'isActive', render: (v: boolean) => <Tag color={v ? 'green' : 'red'}>{v ? 'ใช้งาน' : 'ปิดใช้งาน'}</Tag> },
    { title: 'จัดการ', key: 'action', render: (_: unknown, r: UserRecord) => (
      <Space>
        <Button size="small" icon={<EditOutlined />} onClick={() => openEdit(r)}>แก้ไข</Button>
        <Button size="small" icon={<KeyOutlined />} onClick={() => openPasswordReset(r)}>เปลี่ยน Password</Button>
        <ConfirmDeleteButton
          size="small"
          text={`ยืนยันการลบผู้ใช้ ${r.username ?? ''}? การลบไม่สามารถย้อนกลับได้`}
          onConfirm={() => handleDelete(r.key)}
        >
          ลบ
        </ConfirmDeleteButton>
      </Space>
    )},
  ]

  // Search box: matches any of the listed fields (case-insensitive, every word must match somewhere).
  const filteredData = React.useMemo(() => {
    const words = keyword.trim().toLowerCase().split(/\s+/).filter(Boolean)
    if (words.length === 0) return data
    return data.filter((u) => {
      const hay = [
        u.username, u.fullName, u.fullNameTh, u.employeeCode, u.email, u.department,
        ...(u.roles ?? []).map((r) => `${r.role_code} ${r.role_name}`),
      ].join(' ').toLowerCase()
      return words.every((w) => hay.includes(w))
    })
  }, [data, keyword])

  return (
    <div>
      <PageHeader title="จัดการผู้ใช้" subtitle="เพิ่ม ลบ แก้ไขข้อมูลผู้ใช้งาน"
        breadcrumbs={[{ title: 'หน้าหลัก' }, { title: 'System' }, { title: 'ผู้ใช้' }]}
        extra={<Button type="primary" icon={<PlusOutlined />} onClick={openCreate}>เพิ่มผู้ใช้</Button>}
      />
      <Card style={{ borderRadius: 12, border: 'none', boxShadow: '0 2px 12px rgba(15,45,94,0.08)' }}>
        <Input
          allowClear
          prefix={<SearchOutlined />}
          placeholder="ค้นหา ชื่อผู้ใช้ / ชื่อ-นามสกุล / รหัสพนักงาน / อีเมล / แผนก / สิทธิ์"
          value={keyword}
          onChange={(e) => setKeyword(e.target.value)}
          style={{ maxWidth: 480, marginBottom: 12 }}
        />
        <ResponsiveTable dataSource={filteredData} columns={columns} loading={loading} size="small" pagination={{ pageSizeOptions: ['10', '20', '50'], defaultPageSize: 10, showTotal: (t) => `ทั้งหมด ${t} คน` }} />
      </Card>
      <Modal title={editing ? 'แก้ไขผู้ใช้' : 'เพิ่มผู้ใช้'} open={open} onOk={handleOk} onCancel={() => setOpen(false)} okText="บันทึก" cancelText="ยกเลิก" destroyOnClose>
        <Form autoComplete="off" form={form} layout="vertical" style={{ marginTop: 16 }}>
          <Form.Item label="ชื่อผู้ใช้" name="username" rules={[{ required: true }]}><Input prefix={<UserOutlined />} /></Form.Item>
          <Form.Item label="รหัสพนักงาน" name="employeeCode"><Input maxLength={30} /></Form.Item>
          <Form.Item label="ชื่อ-นามสกุล (ภาษาอังกฤษ)" name="fullName" rules={[{ required: true, message: 'กรุณากรอกชื่อ-นามสกุล (ภาษาอังกฤษ)' }]}><Input maxLength={200} /></Form.Item>
          <Form.Item label="ชื่อ-นามสกุล (ภาษาไทย)" name="fullNameTh"><Input maxLength={200} /></Form.Item>
          <Form.Item label="อีเมล" name="email" rules={[{ required: true, type: 'email' }]}><Input /></Form.Item>
          {!editing && <Form.Item label="รหัสผ่าน" name="password" rules={[{ required: true }]}><Input.Password /></Form.Item>}
          <Form.Item label="แผนก" name="deptCode" rules={[{ required: true }]}>
            <DepartmentSelect
              onChange={(code) => { if (code) handleDeptChange(code) }}
              fallbackName={editing?.department}
            />
          </Form.Item>
          <Form.Item label="บทบาท" name="roleIds" rules={[{ required: true, type: 'array', min: 1 }]}>
            <Select
              mode="multiple"
              // "SC หน้างาน" is no longer assignable (warehouses are picked per user); kept only for a current holder.
              options={roleOptions
                .filter((r) => r.role_code !== 'ROLE_SC_SITE' || editing?.roleIds.includes(r.role_id))
                .map((r) => ({ value: r.role_id, label: r.role_name }))}
              placeholder="เลือกบทบาท"
            />
          </Form.Item>
          {warehousesLoaded && <UserWarehouseField options={warehouseOptions} />}
          {limitsLoaded && <UserApprovalLimitFields />}
        </Form>
        <SignatureUpload
          userId={editing?.id}
          hasSignature={editing?.hasSignature}
          onChange={setSignatureFile}
        />
      </Modal>
      <Modal
        title={`เปลี่ยน Password: ${passwordTarget?.username ?? ''}`}
        open={passwordOpen}
        onOk={handlePasswordOk}
        onCancel={() => setPasswordOpen(false)}
        okText="บันทึก"
        cancelText="ยกเลิก"
        confirmLoading={passwordSubmitting}
      >
        <Form autoComplete="off" form={passwordForm} layout="vertical" style={{ marginTop: 16 }}>
          <Form.Item label="รหัสผ่านใหม่" name="password" rules={[{ required: true, message: 'กรุณากรอกรหัสผ่าน' }]}>
            <Input.Password />
          </Form.Item>
          <Form.Item
            label="ยืนยันรหัสผ่านใหม่"
            name="confirmPassword"
            dependencies={['password']}
            rules={[
              { required: true, message: 'กรุณายืนยันรหัสผ่าน' },
              ({ getFieldValue }) => ({
                validator(_, value) {
                  if (!value || getFieldValue('password') === value) return Promise.resolve()
                  return Promise.reject(new Error('รหัสผ่านไม่ตรงกัน'))
                },
              }),
            ]}
          >
            <Input.Password />
          </Form.Item>
        </Form>
      </Modal>
    </div>
  )
}

export default UsersPage
