import React, { useEffect, useState } from 'react'
import { Card, Table, Input, Select, Button, Space, Tabs, Tag, Tooltip, message } from 'antd'
import { SearchOutlined, ReloadOutlined, DollarOutlined } from '@ant-design/icons'
import { useNavigate } from 'react-router-dom'
import type { ColumnsType } from 'antd/es/table'
import { Resizable, type ResizeCallbackData } from 'react-resizable'
import 'react-resizable/css/styles.css'
import PageHeader from '@/components/common/PageHeader'
import { useAppSelector } from '@/store'
import { PC_BRANCH_OPTIONS } from '@/constants/pettyCashBranches'
import { financeService, isRecordPaymentBlocked, RECORD_PAYMENT_BLOCKED_TIP } from '@/services/financeService'
import FinanceProjectsCell from '@/components/finance/FinanceProjectsCell'
import PettyCashPayPanel from '@/components/finance/PettyCashPayPanel'
import type { FinanceDocType, FinancePaymentListItem, ReceivingStatus } from '@/types/finance'
import ResponsiveTable from '@/components/common/ResponsiveTable'

// Same map+Tag convention as POStatusBadge.tsx's approvalMap/receiveMap —
// distinct from POReceiveStatus (status_receive, NOT_SENT/SENT/PARTIALLY_
// RECEIVED/RECEIVED) since this is a different, live-computed enum coming
// from GET /finance/payments specifically.
const receivingStatusMap: Record<ReceivingStatus, { color: string; label: string }> = {
  FULLY_RECEIVED: { color: 'success', label: 'รับครบแล้ว' },
  PARTIALLY_RECEIVED: { color: 'gold', label: 'รับบางส่วน' },
  NOT_RECEIVED: { color: 'default', label: 'ยังไม่ได้รับ' },
}

const cardStyle: React.CSSProperties = {
  borderRadius: 12,
  border: 'none',
  boxShadow: '0 2px 12px rgba(15,45,94,0.08)',
}

// Document approval status only (sent as the `status` query param); payment progress is separate.
const STATUS_OPTIONS = [
  { value: '', label: 'ทั้งหมด' },
  { value: 'PENDING_APPROVAL', label: 'รออนุมัติ' },
  { value: 'APPROVED', label: 'อนุมัติแล้ว' },
]

const DOC_NO_COL_DEFAULT_WIDTH = 150
const SUPPLIER_COL_DEFAULT_WIDTH = 240
const PROJECT_COL_DEFAULT_WIDTH = 320
const NET_AMOUNT_COL_DEFAULT_WIDTH = 170
const RECEIVING_COL_DEFAULT_WIDTH = 130
const PAID_COL_DEFAULT_WIDTH = 150
const REMAINING_COL_DEFAULT_WIDTH = 180
const ACTION_COL_WIDTH = 190

// Same local react-resizable pattern as PRHistoryPage.tsx / POHistoryPage.tsx —
// only columns that pass width/onResize via onHeaderCell get a drag handle.
interface ResizableTitleProps extends React.HTMLAttributes<HTMLElement> {
  onResize?: (e: React.SyntheticEvent, data: ResizeCallbackData) => void
  width?: number
}

const ResizableTitle: React.FC<ResizableTitleProps> = (props) => {
  const { onResize, width, ...restProps } = props
  if (!width || !onResize) {
    return <th {...restProps} />
  }
  return (
    <Resizable
      width={width}
      height={0}
      minConstraints={[60, 0]}
      handle={
        <span
          className="react-resizable-handle"
          onClick={(e) => e.stopPropagation()}
          style={{
            position: 'absolute',
            right: -5,
            bottom: 0,
            top: 0,
            width: 10,
            cursor: 'col-resize',
            zIndex: 1,
          }}
        />
      }
      onResize={onResize}
      draggableOpts={{ enableUserSelectHack: false }}
    >
      <th {...restProps} style={{ ...restProps.style, position: 'relative' }} />
    </Resizable>
  )
}

const thb = (n: number) => (n ?? 0).toLocaleString('th-TH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

const FinancePaymentsPage: React.FC = () => {
  const navigate = useNavigate()
  const accessToken = useAppSelector((s) => s.auth.tokens?.accessToken) ?? ''

  const [docType, setDocType] = useState<FinanceDocType>('PO')
  const [data, setData] = useState<FinancePaymentListItem[]>([])
  const [loading, setLoading] = useState(false)
  const [page, setPage] = useState(1)
  const [pageSize] = useState(20)
  const [total, setTotal] = useState(0)

  const [projectCode, setProjectCode] = useState('')
  const [status, setStatus] = useState('')
  // เลขที่เอกสาร (WO tab) — sent as `search` (backend: ILIKE on the document number).
  const [docNo, setDocNo] = useState('')
  // WO / PO tabs: ร้านค้า and Voucher Number search boxes (the โครงการ/แผนก box is projectCode).
  const [supplier, setSupplier] = useState('')
  const [apVoucher, setApVoucher] = useState('')
  // PC tab: ผู้ขอเบิก search box.
  const [requester, setRequester] = useState('')
  // PC tab: ผู้รับเงิน text box and สาขา dropdown.
  const [payee, setPayee] = useState('')
  const [branch, setBranch] = useState('')

  // Resizable widths — not persisted, reset on refresh.
  const [docNoColWidth, setDocNoColWidth] = useState(DOC_NO_COL_DEFAULT_WIDTH)
  const [supplierColWidth, setSupplierColWidth] = useState(SUPPLIER_COL_DEFAULT_WIDTH)
  const [apColWidth, setApColWidth] = useState(160)
  const [requesterColWidth, setRequesterColWidth] = useState(180)
  const [payeeColWidth, setPayeeColWidth] = useState(180)
  const [projectColWidth, setProjectColWidth] = useState(PROJECT_COL_DEFAULT_WIDTH)
  const [netAmountColWidth, setNetAmountColWidth] = useState(NET_AMOUNT_COL_DEFAULT_WIDTH)
  const [receivingColWidth, setReceivingColWidth] = useState(RECEIVING_COL_DEFAULT_WIDTH)
  const [paidColWidth, setPaidColWidth] = useState(PAID_COL_DEFAULT_WIDTH)
  const [remainingColWidth, setRemainingColWidth] = useState(REMAINING_COL_DEFAULT_WIDTH)
  const handleResize =
    (set: (w: number) => void) => (_e: React.SyntheticEvent, data: ResizeCallbackData) => set(data.size.width)

  // `filters` overrides the filter state — needed right after a reset / tab change, when the setState calls
  // have not been applied yet and this closure would still read the old values.
  const fetchList = async (
    nextPage = page,
    type = docType,
    filters: { projectCode: string; status: string; docNo: string; supplier: string; apVoucher: string; requester: string; payee: string; branch: string } = { projectCode, status, docNo, supplier, apVoucher, requester, payee, branch },
  ) => {
    setLoading(true)
    try {
      const result = await financeService.list(accessToken, {
        doc_type: type,
        project_code: filters.projectCode || undefined,
        supplier: type === 'WO' || type === 'PO' ? filters.supplier.trim() || undefined : undefined,
        ap_voucher: type === 'WO' || type === 'PO' ? filters.apVoucher.trim() || undefined : undefined,
        requester: type === 'PC' ? filters.requester.trim() || undefined : undefined,
        payee: type === 'PC' ? filters.payee.trim() || undefined : undefined,
        branch: type === 'PC' ? filters.branch || undefined : undefined,
        status: filters.status || undefined,
        search: filters.docNo.trim() || undefined,
        page: nextPage,
        page_size: pageSize,
      })
      setData(result.items)
      setTotal(result.total)
      setPage(nextPage)
    } catch (err: any) {
      message.error(err?.response?.data?.message || err?.message || 'โหลดข้อมูลไม่สำเร็จ')
    } finally {
      setLoading(false)
    }
  }

  // A tab change clears the filters (handleTabChange), so the reload for the new tab runs with empty ones.
  useEffect(() => { fetchList(1, docType, { projectCode: '', status: '', docNo: '', supplier: '', apVoucher: '', requester: '', payee: '', branch: '' }) }, [docType])

  const handleReset = () => {
    setProjectCode('')
    setStatus('')
    setDocNo('')
    setSupplier('')
    setApVoucher('')
    setRequester('')
    setPayee('')
    setBranch('')
    fetchList(1, docType, { projectCode: '', status: '', docNo: '', supplier: '', apVoucher: '', requester: '', payee: '', branch: '' })
  }

  const handleTabChange = (key: string) => {
    const type = key as FinanceDocType
    setDocType(type)
    setProjectCode('')
    setStatus('')
    setDocNo('')
    setSupplier('')
    setApVoucher('')
    setRequester('')
    setPayee('')
    setBranch('')
  }

  // A function (not a const flag) so the PC-only column code below keeps its normal docType type.
  const isPcTab = () => docType === 'PC'

  const columns: ColumnsType<FinancePaymentListItem> = [
    {
      title: docType === 'PO' ? 'เลขที่ PO' : docType === 'PC' ? 'เลขที่เงินสดย่อย' : 'เลขที่ WO',
      dataIndex: 'doc_no',
      key: 'doc_no',
      width: docNoColWidth,
      onHeaderCell: () => ({ width: docNoColWidth, onResize: handleResize(setDocNoColWidth) }),
      render: (v: string, r) => (
      <>
        <a
          style={{ color: '#2563eb', fontWeight: 600 }}
          onClick={() => navigate(`/finance/payments/${r.doc_type}/${r.id}`, { state: { docItem: r } })}
        >
          {v}
        </a>
      </>
      ),
    },
    {
      title: 'โครงการ',
      dataIndex: 'project_code',
      key: 'project_code',
      width: projectColWidth,
      ellipsis: true,
      onHeaderCell: () => ({ width: projectColWidth, onResize: handleResize(setProjectColWidth) }),
      render: (_: unknown, r) => <FinanceProjectsCell item={r} />,
    },
    // ร้านค้า: PO and WO only — petty cash has no supplier.
    ...(docType === 'PC' ? [] : [{
      title: 'ร้านค้า',
      dataIndex: 'supplier_name',
      key: 'supplier_name',
      width: supplierColWidth,
      ellipsis: true,
      onHeaderCell: () => ({ width: supplierColWidth, onResize: handleResize(setSupplierColWidth) }),
      render: (v: string | null | undefined) => (v ? <Tooltip title={v}><span>{v}</span></Tooltip> : <span style={{ color: '#9ca3af' }}>—</span>),
    }]),
    // ผู้ขอเบิก: petty cash only.
    ...(docType === 'PC' ? [{
      title: 'ผู้ขอเบิก',
      dataIndex: 'requested_by_name',
      key: 'requested_by_name',
      width: requesterColWidth,
      ellipsis: true,
      onHeaderCell: () => ({ width: requesterColWidth, onResize: handleResize(setRequesterColWidth) }),
      render: (v: string | null | undefined) => (v ? <Tooltip title={v}><span>{v}</span></Tooltip> : <span style={{ color: '#9ca3af' }}>—</span>),
    }] : []),
    // ผู้รับเงิน: petty cash only.
    ...(docType === 'PC' ? [{
      title: 'ผู้รับเงิน',
      dataIndex: 'payee_name',
      key: 'payee_name',
      width: payeeColWidth,
      ellipsis: true,
      onHeaderCell: () => ({ width: payeeColWidth, onResize: handleResize(setPayeeColWidth) }),
      render: (v: string | null | undefined) => (v ? <Tooltip title={v}><span>{v}</span></Tooltip> : <span style={{ color: '#9ca3af' }}>—</span>),
    }] : []),
    // Voucher Number (ap_voucher_no): WO and PO — comma-joined from the document's contractor-log bills.
    ...(docType !== 'PC' ? [{
      title: 'Voucher Number',
      dataIndex: 'ap_voucher_nos',
      key: 'ap_voucher_nos',
      width: apColWidth,
      onHeaderCell: () => ({ width: apColWidth, onResize: handleResize(setApColWidth) }),
      // The API joins a document's voucher numbers with ", " — show them one per line (no truncation).
      render: (v: string | null | undefined) => {
        const nos = (v ?? '').split(',').map((x) => x.trim()).filter(Boolean)
        return nos.length
          ? <div>{nos.map((no) => <div key={no} style={{ whiteSpace: 'nowrap' }}>{no}</div>)}</div>
          : <span style={{ color: '#9ca3af' }}>—</span>
      },
    }] : []),
    {
      title: 'มูลค่าสุทธิ',
      dataIndex: 'net_amount',
      key: 'net_amount',
      width: netAmountColWidth,
      onHeaderCell: () => ({ width: netAmountColWidth, onResize: handleResize(setNetAmountColWidth) }),
      align: 'right',
      render: (v: number) => <span style={{ whiteSpace: 'nowrap' }}>{thb(v)} บาท</span>,
    },
    // สถานะรับของ: not for petty cash (nothing is received against it).
    ...(docType === 'PC' ? [] : [{
      title: 'สถานะรับของ',
      dataIndex: 'receivingStatus',
      key: 'receivingStatus',
      width: receivingColWidth,
      onHeaderCell: () => ({ width: receivingColWidth, onResize: handleResize(setReceivingColWidth) }),
      render: (v: ReceivingStatus | null, r: { is_advance_payment?: boolean; advance_payment_note?: string | null }) => {
        const advance = r.is_advance_payment ? (
          <Tag color="blue" title={r.advance_payment_note ?? undefined}>Advance Payment</Tag>
        ) : null
        // null for every WO row (and any PO row the backend hasn't computed
        // this for yet) — show a dash rather than a badge.
        if (!v) return <span style={{ color: '#9ca3af' }}>—</span>
        const s = receivingStatusMap[v] ?? { color: 'default', label: v }
        return <><Tag color={s.color}>{s.label}</Tag>{advance}</>
      },
    }]),
    {
      title: 'จ่ายแล้ว',
      dataIndex: 'paid_amount',
      key: 'paid_amount',
      width: paidColWidth,
      onHeaderCell: () => ({ width: paidColWidth, onResize: handleResize(setPaidColWidth) }),
      align: 'right',
      // paid = payment_log + what the saved AP bills paid
      render: (v: number, r) => <span style={{ whiteSpace: 'nowrap' }}>{thb(Number(v ?? 0) + Number(r.bills_paid ?? 0))} บาท</span>,
    },
    {
      title: 'คงเหลือต้องจ่าย',
      dataIndex: 'remaining_to_pay',
      key: 'remaining_to_pay',
      width: remainingColWidth,
      onHeaderCell: () => ({ width: remainingColWidth, onResize: handleResize(setRemainingColWidth) }),
      align: 'right',
      render: (v: number) => (
        <span style={{ fontWeight: 600, color: v > 0 ? '#d97706' : '#16a34a', whiteSpace: 'nowrap' }}>{thb(v)} บาท</span>
      ),
    },
    {
      title: '',
      key: 'action',
      width: ACTION_COL_WIDTH,
      render: (_: unknown, r: FinancePaymentListItem) => {
        const blocked = isRecordPaymentBlocked(r)
        const btn = (
          <Button
            size="small"
            type="primary"
            icon={<DollarOutlined />}
            disabled={blocked}
            onClick={() => navigate(`/finance/payments/${r.doc_type}/${r.id}`, { state: { docItem: r } })}
          >
            บันทึกการจ่ายเงิน
          </Button>
        )
        // A disabled button swallows mouse events, so the tooltip sits on a wrapper.
        return blocked ? (
          <Tooltip title={RECORD_PAYMENT_BLOCKED_TIP}><span style={{ display: 'inline-block' }}>{btn}</span></Tooltip>
        ) : btn
      },
    },
  ]

  return (
    <div>
      <PageHeader
        title="การเงิน — ติดตามการจ่ายเงิน"
        subtitle="ติดตามสถานะการจ่ายเงินของ PO, WO และเงินสดย่อย"
        breadcrumbs={[{ title: 'Home' }, { title: 'การเงิน' }, { title: 'การจ่ายเงิน' }]}
      />

      <Card style={cardStyle}>
        <Tabs
          className="erp-tabs-lg"
          activeKey={docType}
          onChange={handleTabChange}
          items={[
            { key: 'PO', label: 'ใบสั่งซื้อ (PO)' },
            { key: 'WO', label: 'ใบสั่งงาน (WO)' },
            { key: 'PC', label: 'เงินสดย่อย' },
          ]}
        />

        {isPcTab() ? <PettyCashPayPanel /> : (<>
        <Space style={{ marginBottom: 16, flexWrap: 'wrap' }}>
          <Input
            placeholder={`เลขที่ ${docType}`}
            value={docNo}
            onChange={(e) => setDocNo(e.target.value)}
            onPressEnter={() => fetchList(1)}
            style={{ width: 180 }}
            allowClear
          />
          <Input
            placeholder={docType === 'WO' ? 'โครงการ/แผนก' : docType === 'PO' ? 'ชื่อ / รหัสโครงการ' : 'โครงการ'}
            value={projectCode}
            onChange={(e) => setProjectCode(e.target.value)}
            onPressEnter={() => fetchList(1)}
            style={{ width: 180 }}
            allowClear
          />
          {docType === 'PC' && (
            <>
              <Input
                placeholder="ผู้ขอเบิก"
                value={requester}
                onChange={(e) => setRequester(e.target.value)}
                onPressEnter={() => fetchList(1)}
                style={{ width: 180 }}
                allowClear
              />
              <Input
                placeholder="ผู้รับเงิน"
                value={payee}
                onChange={(e) => setPayee(e.target.value)}
                onPressEnter={() => fetchList(1)}
                style={{ width: 180 }}
                allowClear
              />
              <Select
                value={branch || undefined}
                onChange={(v) => setBranch(v ?? '')}
                placeholder="สาขา"
                allowClear
                style={{ width: 240 }}
                options={PC_BRANCH_OPTIONS}
              />
            </>
          )}
          {(docType === 'WO' || docType === 'PO') && (
            <Input
              placeholder="ร้านค้า"
              value={supplier}
              onChange={(e) => setSupplier(e.target.value)}
              onPressEnter={() => fetchList(1)}
              style={{ width: 180 }}
              allowClear
            />
          )}
          {(docType === 'WO' || docType === 'PO') && (
            <>
              <Input
                placeholder="Voucher Number"
                value={apVoucher}
                onChange={(e) => setApVoucher(e.target.value)}
                onPressEnter={() => fetchList(1)}
                style={{ width: 180 }}
                allowClear
              />
            </>
          )}
          <Select value={status} onChange={setStatus} style={{ width: 200 }} options={STATUS_OPTIONS} />
          <Button type="primary" icon={<SearchOutlined />} onClick={() => fetchList(1)}>ค้นหา</Button>
          <Button icon={<ReloadOutlined />} onClick={handleReset}>ล้างตัวกรอง</Button>
        </Space>

        <ResponsiveTable
          rowKey="id"
          loading={loading}
          columns={columns}
          components={{ header: { cell: ResizableTitle } }}
          scroll={{
            x:
              docNoColWidth + (docType === 'PC' ? 0 : supplierColWidth) + (docType === 'PC' ? 0 : apColWidth) + (docType === 'PC' ? requesterColWidth + payeeColWidth : 0) + projectColWidth + netAmountColWidth +
              (docType === 'PC' ? 0 : receivingColWidth) + paidColWidth + remainingColWidth + ACTION_COL_WIDTH,
          }}
          dataSource={data}
          pagination={{
            current: page,
            pageSize,
            total,
            showSizeChanger: false,
            onChange: (p) => fetchList(p),
          }}
          locale={{ emptyText: 'ไม่พบรายการ' }}
        />
        </>)}
      </Card>
    </div>
  )
}

export default FinancePaymentsPage
