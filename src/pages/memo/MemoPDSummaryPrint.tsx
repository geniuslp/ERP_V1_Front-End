import React, { useEffect, useRef, useState } from 'react'
import ReactDOM from 'react-dom'
import dayjs from 'dayjs'
import logo from '../../components/asset/Genius Logo-01.jpg'
import { paginateRows } from '@/utils/printPagination'
import SignerId from '@/components/print/SignerId'

// Memo PD "ใบตรวจ Scrap" (Step 3): lines of several approved Memo PDs (MemoPDSummaryModal), in two layouts:
//  - merged: same material + department of all picked Memo PDs on one line, the Memo numbers split inside the line
//  - by Memo (byMemo): one line per item, never merged across Memo PDs; ลำดับ is the Memo's number and spans its lines A4 landscape, print only. Same logo-preload + onReady()-gated window.print() pattern.

export interface MemoPDSummaryRow {
  no: number
  memoNos: string[]  // one cell each: the other columns span them
  desc: string
  qty: string
  unit: string
  fullWeight: string // น้ำหนักเต็ม/ความยาวเต็ม
  scrapPlan: string  // ปริมาณ scrap ตามประเมิน
  scrapQty: string   // ปริมาณ scrap จริง (blank until IC records it)
  dept: string
  memoTotal?: Pick<MemoPDSummaryRow, 'fullWeight' | 'scrapPlan' | 'scrapQty'> // by-Memo layout: this Memo's "รวม", on its last line
}

// Signature boxes. A field is blank (signed / written by hand) when the picked documents don't share the same value.
export interface MemoPDSummarySign {
  requesterName: string
  preparedBy: string
  preparedById: string
  approverName: string
  approverId: string
  createdAt: string
  approvedAt: string
}

export interface MemoPDSummaryData {
  sign: MemoPDSummarySign
  byMemo?: boolean
  projects: string
  memoNos: string
  rows: MemoPDSummaryRow[]
  totals: Pick<MemoPDSummaryRow, 'fullWeight' | 'scrapPlan' | 'scrapQty'> // "รวม" line under the last row
}

const MM_TO_PX = 96 / 25.4
const PAGE_H_MM = 194 // A4 landscape with 8mm padding
const BOTTOM_BUFFER_MM = 4

const CSS = `
  .mps-portal { font-family:'Cordia New','Sarabun',sans-serif; color:#000; background:#fff;
    position:fixed; top:-9999px; left:-9999px; visibility:hidden; }
  .mps-portal * { box-sizing:border-box; -webkit-print-color-adjust:exact !important; print-color-adjust:exact !important; }
  @media print {
    body>*:not(.mps-portal){display:none !important;}
    .mps-portal{position:static !important;visibility:visible !important;}
    .mps-page{page-break-after:always;}
    .mps-page:last-child{page-break-after:avoid;}
    @page{size:A4 landscape;margin:0;}
  }
  .mps-page{width:297mm;height:210mm;padding:8mm;overflow:hidden;display:flex;flex-direction:column;}
  .mps-sign{display:flex;justify-content:space-around;margin-top:auto;padding-top:8mm;font-size:13pt;text-align:center;}
  .mps-sign > div{width:70mm;}
  .mps-line{border-bottom:1px dotted #000;height:12mm;margin-bottom:1mm;display:flex;flex-direction:column;justify-content:flex-end;padding-bottom:1mm;}
  .mps-measure{width:281mm;}
  .mps-head{display:flex;justify-content:space-between;align-items:flex-start;border-bottom:1px solid #000;padding-bottom:2mm;}
  .mps-title{text-align:right;font-size:18pt;font-weight:700;color:#02276e;line-height:1.1;}
  .mps-info{font-size:13pt;margin:3mm 0;line-height:1.2;}
  .mps-info b{display:inline-block;min-width:28mm;}
  .mps-tbl{width:100%;border-collapse:collapse;table-layout:fixed;font-size:12pt;}
  .mps-tbl th,.mps-tbl td{border:1px solid #000;padding:1mm 1.5mm;vertical-align:top;overflow-wrap:anywhere;line-height:1.15;}
  .mps-tbl th{font-weight:700;text-align:center;vertical-align:middle;background:#f3f4f6;}
  .mps-r{text-align:right;}
  .mps-c{text-align:center;}
`

// ลำดับ | Memo no. | รายละเอียด | ปริมาณรวม | หน่วย | น้ำหนักเต็ม | scrap ประเมิน | scrap จริง | แผนก
const COLS = (
  <colgroup>
    <col style={{ width: '11mm' }} /><col style={{ width: '38mm' }} /><col />
    <col style={{ width: '20mm' }} /><col style={{ width: '16mm' }} />
    <col style={{ width: '30mm' }} /><col style={{ width: '30mm' }} /><col style={{ width: '28mm' }} />
    <col style={{ width: '38mm' }} />
  </colgroup>
)
const HEAD_ROW = (
  <tr>
    <th>ลำดับ</th><th>Memo PD No.</th><th>รายละเอียด</th>
    <th>ปริมาณ<br />รวม</th><th>หน่วย</th>
    <th>น้ำหนักเต็ม/<br />ความยาวเต็ม</th>
    <th>ปริมาณ Scrap<br />ตามประเมิน</th>
    <th>ปริมาณ Scrap<br />จริง</th>
    <th>แผนก</th>
  </tr>
)

const Head = ({ data, pageNum, totalPages }: { data: MemoPDSummaryData; pageNum: number; totalPages: number }) => (
  <>
    <div className="mps-head">
      <div style={{ display: 'flex', alignItems: 'flex-start', gap: 8 }}>
        <img src={logo} alt="Logo" width={4248} height={1844} style={{ height: '18mm', width: 'auto', objectFit: 'contain' }} />
        <div style={{ color: '#02276e', lineHeight: 1.1 }}>
          <div style={{ fontSize: '14.5pt' }}>บริษัท จีเนียส เอนจิเนียริง จำกัด (สำนักงานใหญ่)</div>
          <div style={{ fontSize: '13.5pt' }}>Genius Engineering Co., Ltd. (Head Office)</div>
        </div>
      </div>
      <div className="mps-title">
        <div style={{ fontSize: '8pt', fontWeight: 400, color: '#444' }}>Page {pageNum}/{totalPages}</div>
        ใบตรวจ Scrap (MEMO PD)
        <div style={{ fontSize: '12pt', fontWeight: 400 }}>วันที่พิมพ์ {dayjs().format('DD/MM/YYYY')}</div>
      </div>
    </div>
    <div className="mps-info">
      <div><b>โครงการ :</b> {data.projects || '-'}</div>
      <div><b>Memo PD No :</b> {data.memoNos || '-'}</div>
    </div>
  </>
)

// by-Memo layout: no = the Memo's number, shown once per Memo (noSpan lines; 0 = covered by the line above, even over a page break)
const RowByMemo = ({ r, noSpan }: { r: MemoPDSummaryRow; noSpan: number }) => (
  <>
    <tr>
      {noSpan > 0 && <td className="mps-c" rowSpan={noSpan}>{r.no}</td>}
      <td>{r.memoNos[0]}</td>
      <td>{r.desc}</td>
      <td className="mps-r">{r.qty}</td>
      <td className="mps-c">{r.unit}</td>
      <td className="mps-r">{r.fullWeight}</td>
      <td className="mps-r">{r.scrapPlan}</td>
      <td className="mps-r">{r.scrapQty}</td>
      <td>{r.dept}</td>
    </tr>
    {r.memoTotal && (
      <tr style={{ fontWeight: 700, background: '#f3f4f6' }}>
        <td className="mps-c" colSpan={5}>รวม {r.memoNos[0]}</td>
        <td className="mps-r">{r.memoTotal.fullWeight}</td>
        <td className="mps-r">{r.memoTotal.scrapPlan}</td>
        <td className="mps-r">{r.memoTotal.scrapQty}</td>
        <td />
      </tr>
    )}
  </>
)

const Row = ({ r }: { r: MemoPDSummaryRow }) => (
  <>
    {r.memoNos.map((memoNo, i) => (
      <tr key={memoNo}>
        {i === 0 && <td className="mps-c" rowSpan={r.memoNos.length}>{r.no}</td>}
        <td>{memoNo}</td>
        {i === 0 && (
          <>
            <td rowSpan={r.memoNos.length}>{r.desc}</td>
            <td className="mps-r" rowSpan={r.memoNos.length}>{r.qty}</td>
            <td className="mps-c" rowSpan={r.memoNos.length}>{r.unit}</td>
            <td className="mps-r" rowSpan={r.memoNos.length}>{r.fullWeight}</td>
            <td className="mps-r" rowSpan={r.memoNos.length}>{r.scrapPlan}</td>
            <td className="mps-r" rowSpan={r.memoNos.length}>{r.scrapQty}</td>
            <td rowSpan={r.memoNos.length}>{r.dept}</td>
          </>
        )}
      </tr>
    ))}
  </>
)

// "รวม" spans ลำดับ … หน่วย; the three weight columns are summed per unit
const Total = ({ t }: { t: MemoPDSummaryData['totals'] }) => (
  <tr style={{ fontWeight: 700 }}>
    <td className="mps-c" colSpan={5}>รวม</td>
    <td className="mps-r">{t.fullWeight}</td>
    <td className="mps-r">{t.scrapPlan}</td>
    <td className="mps-r">{t.scrapQty}</td>
    <td />
  </tr>
)

// same three boxes as the check sheet (MemoPDCheckPrint)
const Sign = ({ s }: { s: MemoPDSummarySign }) => (
  <div className="mps-sign">
    {[
      { label: 'ผู้ขอผลิตชิ้นงาน', sign: s.requesterName, name: s.requesterName, date: s.createdAt },
      { label: 'ผู้จัดทำ', sign: s.preparedById, name: s.preparedBy, date: s.createdAt },
      { label: 'ผู้อนุมัติ', sign: s.approverId, name: s.approverName, date: s.approvedAt },
    ].map((b) => (
      <div key={b.label}>
        <div className="mps-line"><SignerId name={b.sign} boxMm={70} /></div>
        <div>( {b.name || '................................'} )</div>
        <div>{b.label}</div>
        <div>วันที่ {b.date || '......../......../........'}</div>
      </div>
    ))}
  </div>
)

const MemoPDSummaryPrint: React.FC<{ data: MemoPDSummaryData; onReady?: () => void }> = ({ data, onReady }) => {
  const refHead = useRef<HTMLDivElement>(null)
  const refThead = useRef<HTMLTableSectionElement>(null)
  const refTotal = useRef<HTMLTableSectionElement>(null)
  const refSign = useRef<HTMLDivElement>(null)
  const refRows = useRef<(HTMLTableSectionElement | null)[]>([])
  const [pages, setPages] = useState<number[][] | null>(null)
  const [logoReady, setLogoReady] = useState(false)

  useEffect(() => {
    const s = document.createElement('style')
    s.id = 'mps-print-style'
    s.textContent = CSS
    document.head.appendChild(s)
    return () => { document.getElementById('mps-print-style')?.remove() }
  }, [])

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
      if (cancelled || !refHead.current || !refThead.current || !refTotal.current || !refSign.current) return
      const mm = (el: Element) => el.getBoundingClientRect().height / MM_TO_PX
      const avail = PAGE_H_MM - BOTTOM_BUFFER_MM - mm(refHead.current) - mm(refThead.current)
      const heights = data.rows.map((_, i) => (refRows.current[i] ? mm(refRows.current[i]!) : 10))
      setPages(paginateRows(heights, avail, mm(refTotal.current) + mm(refSign.current), true))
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
    return ReactDOM.createPortal(
      <div className="mps-portal">
        <div className="mps-measure">
          <div ref={refHead} style={{ display: 'flow-root' }}><Head data={data} pageNum={1} totalPages={1} /></div>
          <table className="mps-tbl">{COLS}<thead ref={refThead}>{HEAD_ROW}</thead></table>
          {data.rows.map((r, i) => (
            <table key={i} className="mps-tbl">
              {COLS}
              <tbody ref={(el) => { refRows.current[i] = el }}>{data.byMemo ? <RowByMemo r={r} noSpan={1} /> : <Row r={r} />}</tbody>
            </table>
          ))}
          <table className="mps-tbl">{COLS}<tbody ref={refTotal}><Total t={data.totals} /></tbody></table>
          <div ref={refSign} style={{ display: 'flow-root' }}><Sign s={data.sign} /></div>
        </div>
      </div>,
      document.body,
    )
  }

  return ReactDOM.createPortal(
    <div className="mps-portal">
      {pages.map((idxs, p) => (
        <div key={p} className="mps-page">
          <Head data={data} pageNum={p + 1} totalPages={pages.length} />
          <table className="mps-tbl">
            {COLS}
            <thead>{HEAD_ROW}</thead>
            <tbody>
              {idxs.map((i, k) => {
                if (!data.byMemo) return <Row key={data.rows[i].no} r={data.rows[i]} />
                // ลำดับ spans the lines of the same Memo that sit on this page
                const same = (j: number) => data.rows[j].no === data.rows[i].no
                let noSpan = 0
                if (k === 0 || !same(idxs[k - 1])) { noSpan = 1; while (k + noSpan < idxs.length && same(idxs[k + noSpan])) noSpan++ }
                return <RowByMemo key={i} r={data.rows[i]} noSpan={noSpan} />
              })}
              {p === pages.length - 1 && <Total t={data.totals} />}
            </tbody>
          </table>
          {p === pages.length - 1 && <Sign s={data.sign} />}
        </div>
      ))}
    </div>,
    document.body,
  )
}

export default MemoPDSummaryPrint
