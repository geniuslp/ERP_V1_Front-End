import React, { useEffect, useRef, useState } from 'react'
import ReactDOM from 'react-dom'
import logo from '../../components/asset/Genius Logo-01.jpg'
import FormattedNote from '@/components/common/FormattedNote'
import SignerId from '@/components/print/SignerId'
import { paginateRows } from '@/utils/printPagination'

// Memo PD "สำหรับตรวจสอบ" — A4 landscape, header like the petty cash cover page. A second print of Memo PD next to
// the normal one (MemoPrint): it adds the Net Bom / department / IC columns. Print only, nothing is saved.
// Printable only after IC (block 3) is saved; Support Fitting rows have blank IC cells. Same logo-preload + onReady()-gated window.print() pattern.

export interface MemoPDCheckItem {
  no: number
  desc: string
  qty: string        // ปริมาณรวม
  unit: string
  // the quantities below carry their unit in the same cell; all blank for Support Fitting
  fullWeight: string // น้ำหนักเต็ม/ความยาวเต็ม
  netBom: string     // ปริมาณตามแบบ
  scrapPlan: string  // ปริมาณ scrap ตามประเมิน
  scrapPct: string   // % ค่าเผื่อ + scrap
  scrapQty: string   // ปริมาณ scrap จริง
  dept: string
}

export interface MemoPDCheckData {
  // 'PD' = the Step 2 sheet of this one document: same layout without % ค่าเผื่อ and the actual-scrap columns
  sheet?: 'PD'
  jobRef?: string // "Job" typed on the form, printed on the project line
  memoNo: string
  projectName: string
  jobLabel: string
  needDate: string
  siteDeliveryDate: string
  note: string
  requesterName: string // ผู้ขอผลิตชิ้นงาน
  preparedBy: string    // ผู้จัดทำ
  preparedById: string  // login ID shown as the signature
  approverName: string  // blank until approved
  approverId: string    // login ID, blank until approved
  createdAt: string
  approvedAt: string
  status: string        // DRAFT -> watermark
  items: MemoPDCheckItem[]
  totals?: { fullWeight: string; netBom: string; scrapPlan: string } // "รวม" line of the check sheet
}

const MM_TO_PX = 96 / 25.4
// A4 landscape 297x210mm with 8mm padding => 194mm usable height; keep a small safety buffer.
const PAGE_H_MM = 194
const BOTTOM_BUFFER_MM = 4

const CSS = `
  .mpc-portal { font-family:'Cordia New','Sarabun',sans-serif; color:#000; background:#fff;
    position:fixed; top:-9999px; left:-9999px; visibility:hidden; }
  .mpc-portal * { box-sizing:border-box; -webkit-print-color-adjust:exact !important; print-color-adjust:exact !important; }
  @media print {
    body>*:not(.mpc-portal){display:none !important;}
    .mpc-portal{position:static !important;visibility:visible !important;}
    .mpc-page{page-break-after:always;}
    .mpc-page:last-child{page-break-after:avoid;}
    @page{size:A4 landscape;margin:0;}
  }
  .mpc-page{width:297mm;height:210mm;padding:8mm;display:flex;flex-direction:column;overflow:hidden;position:relative;}
  .mpc-measure{width:281mm;}
  .mpc-watermark{position:absolute;top:50%;left:50%;transform:translate(-50%,-50%) rotate(-30deg);
    font-size:180pt;font-weight:800;letter-spacing:10px;opacity:0.1;white-space:nowrap;pointer-events:none;}
  .mpc-head{display:flex;justify-content:space-between;align-items:flex-start;border-bottom:1px solid #000;padding-bottom:2mm;}
  .mpc-title{text-align:right;font-size:18pt;font-weight:700;color:#02276e;line-height:1.1;}
  .mpc-info{display:grid;grid-template-columns:1fr 1fr;gap:1mm 10mm;font-size:13pt;margin:3mm 0;line-height:1.15;}
  .mpc-info b{display:inline-block;min-width:40mm;}
  .mpc-note{grid-column:1 / -1;display:flex;}
  .mpc-note b{flex-shrink:0;margin-right:1mm;}
  .mpc-tbl{width:100%;border-collapse:collapse;table-layout:fixed;font-size:12pt;}
  .mpc-tbl th,.mpc-tbl td{border:1px solid #000;padding:1mm 1.5mm;vertical-align:top;overflow-wrap:anywhere;line-height:1.15;}
  .mpc-tbl th{font-weight:700;text-align:center;vertical-align:middle;background:#f3f4f6;}
  .mpc-r{text-align:right;}
  .mpc-c{text-align:center;}
  .mpc-sign{display:flex;justify-content:space-around;margin-top:auto;padding-top:8mm;font-size:13pt;text-align:center;}
  .mpc-sign > div{width:70mm;}
  .mpc-line{border-bottom:1px dotted #000;height:12mm;margin-bottom:1mm;display:flex;flex-direction:column;justify-content:flex-end;padding-bottom:1mm;}
`

// ลำดับ | รายละเอียด | ปริมาณรวม | หน่วย | น้ำหนักเต็ม | ตามแบบ | scrap ประเมิน | % ค่าเผื่อ+scrap | scrap จริง | % scrap จริง | แผนก
const cols = (pd: boolean) => (
  <colgroup>
    <col style={{ width: '11mm' }} /><col />
    <col style={{ width: '18mm' }} /><col style={{ width: '14mm' }} />
    <col style={{ width: '25mm' }} /><col style={{ width: '22mm' }} /><col style={{ width: '25mm' }} />
    {!pd && <><col style={{ width: '30mm' }} /><col style={{ width: '22mm' }} /></>}
    <col style={{ width: '32mm' }} />
  </colgroup>
)
const thead = (pd: boolean, ref?: React.Ref<HTMLTableSectionElement>) => (
  <thead ref={ref}>
    <tr>
      <th>ลำดับ</th><th>รายละเอียด</th>
      <th>ปริมาณ<br />รวม</th><th>หน่วย</th>
      <th>น้ำหนักเต็ม/<br />ความยาวเต็ม</th>
      <th>ปริมาณ<br />ตามแบบ</th>
      <th>ปริมาณ Scrap<br />ตามประเมิน</th>
      {!pd && (
        <>
          <th>% ค่าเผื่อ + Scrap<br />(จากที่ต้องการใช้จริง)</th>
          <th>ปริมาณ Scrap<br />จริง</th>
        </>
      )}
      <th>แผนก</th>
    </tr>
  </thead>
)

const Head = ({ data, pageNum, totalPages }: { data: MemoPDCheckData; pageNum: number; totalPages: number }) => (
  <>
    <div className="mpc-head">
      {/* Company block same as PettyCashCoverPrint.tsx */}
      <div style={{ width: 'auto', flexShrink: 0, display: 'flex', alignItems: 'flex-start', gap: 8, padding: '4px 0px' }}>
        <img src={logo} alt="Logo" width={4248} height={1844}
          style={{ marginTop: '1px', height: '22mm', width: 'auto', objectFit: 'contain', flexShrink: 0 }} />
        <div style={{ display: 'flex', flexDirection: 'column', justifyContent: 'center' }}>
          <div style={{ fontSize: '14.5pt', color: '#02276e', lineHeight: 1, marginLeft: '3px', fontFamily: 'Cordia New', whiteSpace: 'nowrap' }}>บริษัท จีเนียส เอนจิเนียริง จำกัด (สำนักงานใหญ่)</div>
          <div style={{ fontSize: '13.5pt', color: '#02276e', lineHeight: 1, borderBottom: '0.1px solid #000', marginLeft: '3px', paddingBottom: '1px', marginBottom: '3px', fontFamily: 'Cordia New', whiteSpace: 'nowrap' }}>Genius Engineering Co., Ltd. (Head Office)</div>
          <div style={{ fontSize: '11pt', color: '#02276e', lineHeight: 1.05, fontFamily: 'Cordia New', marginLeft: '3px' }}>
            <div style={{ whiteSpace: 'nowrap' }}>1467 ถนนกาญจนาภิเษก แขวงบางแคเหนือ เขตบางแค กรุงเทพฯ 10160</div>
            <div style={{ whiteSpace: 'nowrap' }}>1467 Kanjanapisek Rd., Bangkaenua, Bangkae, Bangkok 10160</div>
            <div style={{ whiteSpace: 'nowrap' }}>Tel. (66)2 805 6820&nbsp;&nbsp;TaxID.&nbsp;0105554142442&nbsp;&nbsp;www.geniuslp.com</div>
          </div>
        </div>
      </div>
      <div className="mpc-title">
        <div style={{ fontSize: '8pt', fontWeight: 400, color: '#444' }}>Page {pageNum}/{totalPages}</div>
        {data.sheet === 'PD' ? 'MEMO PD (รายการผลิต)' : 'MEMO PD (สำหรับตรวจสอบ)'}
        <div style={{ fontSize: '13pt', fontWeight: 400 }}>ใบบันทึกขอซื้อ (Production)</div>
        <div style={{ fontSize: '13pt', fontWeight: 700 }}>Memo PD No : {data.memoNo || '-'}</div>
      </div>
    </div>
    <div className="mpc-info">
      <div><b>โครงการ :</b> {data.projectName || '-'}<span style={{ marginLeft: '6mm' }}>Job : {data.jobRef || '-'}</span></div>
      <div><b>วันที่ต้องการวัตถุดิบ :</b> {data.needDate || '-'}</div>
      <div><b>ประเภทงาน :</b> {data.jobLabel || '-'}</div>
      <div><b>วันที่กำหนดส่งชิ้นงาน :</b> {data.siteDeliveryDate || '-'}</div>
      <div className="mpc-note"><b>หมายเหตุ :</b><FormattedNote value={data.note} empty="-" /></div>
    </div>
  </>
)

const Row = ({ r, pd }: { r: MemoPDCheckItem; pd: boolean }) => (
  <tr>
    <td className="mpc-c">{r.no}</td>
    <td>{r.desc}</td>
    <td className="mpc-r">{r.qty}</td>
    <td className="mpc-c">{r.unit}</td>
    <td className="mpc-r">{r.fullWeight}</td>
    <td className="mpc-r">{r.netBom}</td>
    <td className="mpc-r">{r.scrapPlan}</td>
    {!pd && (
      <>
        <td className="mpc-r">{r.scrapPct}</td>
        <td className="mpc-r">{r.scrapQty}</td>
      </>
    )}
    <td>{r.dept}</td>
  </tr>
)

// "รวม" spans ลำดับ … หน่วย; only the three quantity columns are summed (% ค่าเผื่อ and actual scrap are left blank)
const Total = ({ t }: { t: NonNullable<MemoPDCheckData['totals']> }) => (
  <tr style={{ fontWeight: 700 }}>
    <td className="mpc-c" colSpan={4}>รวม</td>
    <td className="mpc-r">{t.fullWeight}</td>
    <td className="mpc-r">{t.netBom}</td>
    <td className="mpc-r">{t.scrapPlan}</td>
    <td /><td /><td />
  </tr>
)

const Sign = ({ data }: { data: MemoPDCheckData }) => (
  <div className="mpc-sign">
    {[
      // sign = what is printed on the line (user ID; ผู้ขอผลิตชิ้นงาน is a typed name, not an account)
      { label: 'ผู้ขอผลิตชิ้นงาน', sign: data.requesterName, name: data.requesterName, date: data.createdAt }, // วันที่สร้างใบ Memo PD
      { label: 'ผู้จัดทำ', sign: data.preparedById, name: data.preparedBy, date: data.createdAt },
      { label: 'ผู้อนุมัติ', sign: data.approverId, name: data.approverName, date: data.approvedAt },
    ].map((s) => (
      <div key={s.label}>
        <div className="mpc-line"><SignerId name={s.sign} boxMm={70} /></div>
        <div>( {s.name || '................................'} )</div>
        <div>{s.label}</div>
        <div>วันที่ {s.date || '......../......../........'}</div>
      </div>
    ))}
  </div>
)

// Header + info + column header on every page, rows split by measured height, signatures on the last page only.
const MemoPDCheckPrint: React.FC<{ data: MemoPDCheckData; onReady?: () => void }> = ({ data, onReady }) => {
  const refHead = useRef<HTMLDivElement>(null)
  const refThead = useRef<HTMLTableSectionElement>(null)
  const refSign = useRef<HTMLDivElement>(null)
  const refTotal = useRef<HTMLTableSectionElement>(null)
  const refRows = useRef<(HTMLTableSectionElement | null)[]>([])
  const [pages, setPages] = useState<number[][] | null>(null)
  const [logoReady, setLogoReady] = useState(false)
  const pd = data.sheet === 'PD'

  useEffect(() => {
    const s = document.createElement('style')
    s.id = 'mpc-print-style'
    s.textContent = CSS
    document.head.appendChild(s)
    return () => { document.getElementById('mpc-print-style')?.remove() }
  }, [])

  // Preload the logo so window.print() never fires before it has loaded; a failed load still counts as ready.
  useEffect(() => {
    const img = new Image()
    img.onload = () => setLogoReady(true)
    img.onerror = () => setLogoReady(true)
    img.src = logo
  }, [])

  // Measure the real rendered heights (after fonts are ready), then paginate.
  useEffect(() => {
    if (pages !== null) return
    let cancelled = false
    const run = async () => {
      try { await (document as any).fonts?.ready } catch { /* ignore */ }
      if (cancelled || !refHead.current || !refThead.current || !refSign.current) return
      const mm = (el: Element) => el.getBoundingClientRect().height / MM_TO_PX
      const avail = PAGE_H_MM - BOTTOM_BUFFER_MM - mm(refHead.current) - mm(refThead.current)
      const heights = data.items.map((_, i) => (refRows.current[i] ? mm(refRows.current[i]!) : 10))
      const totalH = refTotal.current ? mm(refTotal.current) : 0
      setPages(paginateRows(heights, avail, mm(refSign.current) + totalH, true))
    }
    run()
    return () => { cancelled = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    if (pages !== null && logoReady) onReady?.()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pages, logoReady])

  if (pages === null) {
    // Hidden measuring pass, same widths / fonts as the real pages.
    return ReactDOM.createPortal(
      <div className="mpc-portal">
        <div className="mpc-measure">
          <div ref={refHead} style={{ display: 'flow-root' }}><Head data={data} pageNum={1} totalPages={1} /></div>
          <table className="mpc-tbl">{cols(pd)}{thead(pd, refThead)}</table>
          {data.items.map((r, i) => (
            <table key={r.no} className="mpc-tbl">
              {cols(pd)}
              <tbody ref={(el) => { refRows.current[i] = el }}><Row r={r} pd={pd} /></tbody>
            </table>
          ))}
          {data.totals && <table className="mpc-tbl">{cols(pd)}<tbody ref={refTotal}><Total t={data.totals} /></tbody></table>}
          <div ref={refSign} style={{ display: 'flow-root' }}><Sign data={data} /></div>
        </div>
      </div>,
      document.body,
    )
  }

  return ReactDOM.createPortal(
    <div className="mpc-portal">
      {pages.map((idxs, p) => (
        <div key={p} className="mpc-page">
          {data.status === 'DRAFT' && <div className="mpc-watermark">DRAFT</div>}
          <Head data={data} pageNum={p + 1} totalPages={pages.length} />
          <table className="mpc-tbl">
            {cols(pd)}
            {thead(pd)}
            <tbody>
              {idxs.map((i) => <Row key={data.items[i].no} r={data.items[i]} pd={pd} />)}
              {p === pages.length - 1 && data.totals && <Total t={data.totals} />}
            </tbody>
          </table>
          {p === pages.length - 1 && <Sign data={data} />}
        </div>
      ))}
    </div>,
    document.body,
  )
}

export default MemoPDCheckPrint
