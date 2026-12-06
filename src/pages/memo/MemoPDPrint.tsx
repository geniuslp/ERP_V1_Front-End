import SignerId from '@/components/print/SignerId'
import { paginateRows } from '@/utils/printPagination'
import FormattedNote from '@/components/common/FormattedNote'
import React, { useEffect, useRef, useState } from 'react'
import ReactDOM from 'react-dom'
import logo from '../../components/asset/Genius Logo-01.jpg'

// Standalone Memo PD (Production) print component, modelled on MemoPrint.tsx (same page setup, print CSS, pagination and
// the logo-preload + onReady()-gated window.print() pattern). Kept independent of MemoPrint.tsx on purpose: a change to
// one document's layout must never move the other (project convention).

const BK = '#000000'

export interface MemoPDPrintItem {
  no: string
  desc: string
  netBom: string      // ปริมาณตามแบบ (empty for Support Fitting)
  netBomUnit: string  // unit of the Net Bom quantity
  qty: string         // ปริมาณรวม
  unit: string        // unit of the total quantity
  scrapPct: string    // %ค่าเผื่อ + scrap (empty for Support Fitting)
  dept: string        // แผนกที่รับผิดชอบ
}

export interface MemoPDPrintData {
  memoNo: string
  projectName: string        // "{code} — {name}"
  systemLabel: string        // ระบบงาน: job code + name
  needDate: string           // วันที่ต้องการวัตถุดิบ
  siteDeliveryDate: string   // วันที่กำหนดส่งชิ้นงาน
  note: string
  requesterName: string      // ผู้ขอผลิตชิ้นงาน (named on the document)
  preparedBy: string         // ผู้จัดทำ (the user who created it)
  approverName: string
  createdAt: string          // shown under ผู้จัดทำ
  approvedAt?: string        // shown under ผู้อนุมัติ, only once approved
  status?: string            // DRAFT -> watermark
  items: MemoPDPrintItem[]
}

const MM_TO_PX = 96 / 25.4
const PAGE_H_MM = 275
const BOTTOM_BUFFER_MM = 8

const CSS = `
  .mpd-portal { font-family:'Cordia New','Sarabun',sans-serif; color:#000; background:#fff;
    position:fixed; top:-9999px; left:-9999px; visibility:hidden; }
  .mpd-portal * { box-sizing:border-box; -webkit-print-color-adjust:exact !important; print-color-adjust:exact !important; }
  @media print {
    body>*:not(.mpd-portal){display:none !important;}
    .mpd-portal{position:static !important;visibility:visible !important;}
    .mpd-page{page-break-after:always;}
    .mpd-page:last-child{page-break-after:avoid;}
    @page{size:A4 portrait;margin:0;}
  }
  .mpd-page{width:210mm;height:297mm;padding:6mm 8mm 12mm 8mm;display:flex;flex-direction:column;box-sizing:border-box;overflow:hidden;position:relative;}
  .mpd-watermark{position:absolute;top:50%;left:50%;transform:translate(-50%,-50%) rotate(-38deg);
    font-size:205pt;font-weight:800;letter-spacing:10px;color:#000;opacity:0.12;
    white-space:nowrap;pointer-events:none;user-select:none;z-index:0;font-family:'Cordia New','Sarabun',sans-serif;}
  .mpd-box-first{border-bottom:1px solid #000;}
  .mpd-box{border:1px solid #000;border-top:none;}

  .mpd-tbl,.mpd-tbl-inner{width:100%;border-collapse:collapse;table-layout:fixed;
    border-left:1px solid #000;border-right:1px solid #000;border-bottom:1px solid #000;}
  .mpd-tbl thead,.mpd-tbl-inner thead{display:table-header-group;}
  .mpd-tbl th,.mpd-tbl-inner th{font-family:'Cordia New',sans-serif;font-weight:700;font-size:12pt;text-align:center;padding:2px 3px;height:7mm;
    border-bottom:1px solid #000;border-right:1px solid #000;background:#fff;}
  .mpd-tbl th:last-child,.mpd-tbl-inner th:last-child{border-right:none;}
  .mpd-tbl td,.mpd-tbl-inner td{font-family:'Cordia New',sans-serif;font-size:12pt;padding:6px 5px;vertical-align:top;border:none;border-right:1px solid #000;overflow:hidden;line-height:1.2;}
  .mpd-tbl td:last-child,.mpd-tbl-inner td:last-child{border-right:none;}

  .mpd-auth-col{flex-shrink:0;border-right:1px solid #000;display:flex;flex-direction:column;}
  .mpd-auth-col:last-child{border-right:none;}
  .mpd-auth-body{display:flex;flex-direction:column;align-items:center;justify-content:center;
    font-family:'Cordia New',sans-serif;font-size:12pt;line-height:1.0;text-align:center;padding:10px 3px 2px 3px;height:6mm;}
  .mpd-auth-head{flex:1;display:flex;flex-direction:column;justify-content:center;
    padding:2px 4px;font-family:'Cordia New',sans-serif;font-size:12pt;border-top:none;}
  .mpd-auth-date{text-align:center;font-family:'Cordia New',sans-serif;font-size:12pt;line-height:1.0;padding:1px 4px;}
`

// Three signature columns: ผู้ขอผลิตชิ้นงาน, ผู้จัดทำ, ผู้อนุมัติ (each 6cm, the 18cm of the page body).
const AUTH_COLS: { label: string; width: string; nameKey: 'requesterName' | 'preparedBy' | 'approverName'; dateKey: 'none' | 'createdAt' | 'approvedAt' }[] = [
  { label: 'ผู้ขอผลิตชิ้นงาน', width: '6cm', nameKey: 'requesterName', dateKey: 'none' },
  { label: 'ผู้จัดทำ', width: '6cm', nameKey: 'preparedBy', dateKey: 'createdAt' },
  { label: 'ผู้อนุมัติ', width: '6cm', nameKey: 'approverName', dateKey: 'approvedAt' },
]

// ลำดับ | รายละเอียด | ปริมาณตามแบบ | หน่วย | ปริมาณรวม | หน่วย | %ค่าเผื่อ+scrap | แผนก
const COL_COUNT = 8
const TABLE_COLS = (
  <colgroup>
    <col style={{ width: '10mm' }} />
    <col />
    <col style={{ width: '19mm' }} />
    <col style={{ width: '12mm' }} />
    <col style={{ width: '17mm' }} />
    <col style={{ width: '12mm' }} />
    <col style={{ width: '17mm' }} />
    <col style={{ width: '27mm' }} />
  </colgroup>
)
const TABLE_HEAD = (
  <thead><tr>
    <th>ลำดับ</th>
    <th>รายละเอียด</th>
    <th>ปริมาณตามแบบ</th>
    <th>หน่วย</th>
    <th>ปริมาณรวม</th>
    <th>หน่วย</th>
    <th>%ค่าเผื่อ + scrap</th>
    <th>แผนก</th>
  </tr></thead>
)

const FillerTr = () => (
  <tr style={{ height: '100%' }}>
    {Array.from({ length: COL_COUNT }).map((_, i) => <td key={i} />)}
  </tr>
)

const Header = ({ data, pageNum, totalPages }: { data: MemoPDPrintData; pageNum: number; totalPages: number }) => (
  <div className="mpd-box-first" style={{ display: 'flex', alignItems: 'flex-start', minHeight: '26mm' }}>
    <div style={{ width: 'auto', flexShrink: 0, display: 'flex', alignItems: 'flex-start', gap: 8, padding: '4px 0px' }}>
      <img
        src={logo}
        alt="Logo"
        width={4248}
        height={1844}
        style={{ marginTop: '1px', height: '22mm', width: 'auto', objectFit: 'contain', flexShrink: 0 }}
      />
      <div style={{ display: 'flex', flexDirection: 'column', justifyContent: 'center' }}>
        <div style={{ fontSize: '14.5pt', color: '#02276e', lineHeight: 1, marginLeft: '3px', marginBottom: '0px', fontFamily: 'Cordia New', whiteSpace: 'nowrap' }}>บริษัท จีเนียส เอนจิเนียริง จำกัด (สำนักงานใหญ่)</div>
        <div style={{ fontSize: '13.5pt', color: '#02276e', lineHeight: 1, borderBottom: '0.1px solid #000', marginLeft: '3px', paddingBottom: '1px', marginBottom: '3px', fontFamily: 'Cordia New', whiteSpace: 'nowrap' }}>Genius Engineering Co., Ltd. (Head Office)</div>
        <div style={{ fontSize: '11pt', color: '#02276e', lineHeight: 1.05, fontFamily: 'Cordia New', marginLeft: '3px' }}>
          <div style={{ whiteSpace: 'nowrap' }}>1467 ถนนกาญจนาภิเษก แขวงบางแคเหนือ เขตบางแค กรุงเทพฯ 10160</div>
          <div style={{ whiteSpace: 'nowrap' }}>1467 Kanjanapisek Rd., Bangkaenua, Bangkok 10160</div>
          <div style={{ whiteSpace: 'nowrap' }}>Tel. (66)2 805 6820&nbsp;&nbsp;TaxID.&nbsp;0105554142442&nbsp;&nbsp;www.geniuslp.com</div>
        </div>
      </div>
    </div>
    <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', alignItems: 'flex-end', padding: '2px 8px 4px 8px' }}>
      <div style={{ fontSize: '7.5pt', color: '#444' }}>Page {pageNum}/{totalPages}</div>
      <div style={{ textAlign: 'right' }}>
        <div style={{ fontSize: '18pt', fontWeight: 700, color: BK, lineHeight: 1.1, marginTop: '4px' }}>MEMO PD</div>
        <div style={{ fontSize: '13pt', fontWeight: 600, color: BK, marginTop: '6px' }}>ใบบันทึกขอซื้อ (Production)</div>
        <div style={{ fontSize: '11pt', fontWeight: 600, color: BK, textAlign: 'right', marginTop: '3px', fontFamily: "'Cordia New',sans-serif" }}>
          Memo PD No : {data.memoNo}
        </div>
      </div>
    </div>
  </div>
)

const InfoBox = ({ data }: { data: MemoPDPrintData }) => (
  <div className="mpd-box" style={{ display: 'flex', flexDirection: 'column', textAlign: 'left', padding: '3px 8px', fontSize: '12pt', fontFamily: "'Cordia New',sans-serif", lineHeight: '1.2' }}>
    <div><b>โครงการ :</b>&nbsp;{data.projectName}</div>
    <div><b>ระบบงาน :</b>&nbsp;{data.systemLabel}</div>
    <div><b>วันที่ต้องการวัตถุดิบ :</b>&nbsp;{data.needDate}</div>
    <div><b>วันที่กำหนดส่งชิ้นงาน :</b>&nbsp;{data.siteDeliveryDate}</div>
    <div style={{ display: 'flex', gap: 4 }}>
      <b style={{ flexShrink: 0 }}>หมายเหตุ :</b>
      <span><FormattedNote value={data.note} /></span>
    </div>
  </div>
)

const ItemRow = ({ row, rowRef }: { row: MemoPDPrintItem; rowRef?: React.Ref<HTMLTableRowElement> }) => (
  <tr ref={rowRef}>
    <td style={{ textAlign: 'center' }}>{row.no}</td>
    <td style={{ whiteSpace: 'normal', wordBreak: 'break-word', overflowWrap: 'anywhere' }}>{row.desc}</td>
    <td style={{ textAlign: 'right' }}>{row.netBom}</td>
    <td style={{ textAlign: 'center' }}>{row.netBomUnit}</td>
    <td style={{ textAlign: 'right' }}>{row.qty}</td>
    <td style={{ textAlign: 'center' }}>{row.unit}</td>
    <td style={{ textAlign: 'right' }}>{row.scrapPct}</td>
    <td style={{ textAlign: 'center', whiteSpace: 'normal', overflowWrap: 'anywhere' }}>{row.dept}</td>
  </tr>
)

const Footer = ({ data }: { data: MemoPDPrintData }) => (
  <div style={{ height: '34mm', display: 'flex', flexDirection: 'column' }}>
    <div className="mpd-box" style={{ display: 'flex', flex: 1, justifyContent: 'center' }}>
      {AUTH_COLS.map((col, i) => {
        const dateText = col.dateKey === 'none' ? '' : data[col.dateKey]
        return (
          <div key={i} className="mpd-auth-col" style={{ width: col.width }}>
            <div className="mpd-auth-head">
              {/* by user ID: the name/username, never a signature image (same as every other print) */}
              <SignerId name={data[col.nameKey]} boxMm={60} />
            </div>
            <div className="mpd-auth-body">
              <div style={{ fontWeight: 600 }}>{col.label}</div>
              <div>{dateText ? `วันที่ ${dateText}` : ' '}</div>
            </div>
            <div className="mpd-auth-date">(...............................)</div>
          </div>
        )
      })}
    </div>
  </div>
)

interface Props { data: MemoPDPrintData; onReady?: () => void }

const MemoPDPrint: React.FC<Props> = ({ data: rawData, onReady }) => {
  const data: MemoPDPrintData = { ...rawData, items: rawData.items ?? [] }
  const refHeader = useRef<HTMLDivElement>(null)
  const refInfo = useRef<HTMLDivElement>(null)
  const refFooter = useRef<HTMLDivElement>(null)
  const refRows = useRef<(HTMLTableRowElement | null)[]>([])
  const refThead = useRef<HTMLTableSectionElement>(null)

  const [pages, setPages] = useState<MemoPDPrintItem[][] | null>(null)
  const [imagesReady, setImagesReady] = useState(false)

  useEffect(() => {
    const s = document.createElement('style')
    s.id = 'memopd-print-style'; s.textContent = CSS
    document.head.appendChild(s)
    return () => { document.getElementById('memopd-print-style')?.remove() }
  }, [])

  // Preload the logo so window.print() never fires while it is still loading (blank-logo race, see CLAUDE.md).
  useEffect(() => {
    const img = new Image()
    img.onload = () => setImagesReady(true)
    img.onerror = () => { console.warn('[MemoPD] logo failed to load, printing without it'); setImagesReady(true) }
    img.src = logo
  }, [])

  useEffect(() => {
    if (pages !== null) return
    if (!refHeader.current || !refInfo.current || !refFooter.current || !refThead.current) return
    const px2mm = (px: number) => px / MM_TO_PX
    const hMm = px2mm(refHeader.current.getBoundingClientRect().height)
    const iMm = px2mm(refInfo.current.getBoundingClientRect().height)
    const fMm = px2mm(refFooter.current.getBoundingClientRect().height)
    const tMm = px2mm(refThead.current.getBoundingClientRect().height)
    const avail = PAGE_H_MM - BOTTOM_BUFFER_MM - (hMm + iMm + tMm)
    const rowEls = data.items.map((_, i) => refRows.current[i])
    if (rowEls.some((el) => !el)) return
    const heights = rowEls.map((el) => px2mm(el!.getBoundingClientRect().height))
    const idxPages = paginateRows(heights, avail, fMm, true)
    const result: MemoPDPrintItem[][] = idxPages.map((ids) => ids.map((i) => data.items[i]))
    if (result.length === 0) result.push([])
    setPages(result)
  })

  useEffect(() => {
    if (pages !== null && imagesReady) onReady?.()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pages, imagesReady])

  if (pages === null) {
    return ReactDOM.createPortal(
      <div className="mpd-portal">
        <div className="mpd-page" style={{ visibility: 'hidden' }}>
          <div ref={refHeader}><Header data={data} pageNum={1} totalPages={1} /></div>
          <div ref={refInfo}><InfoBox data={data} /></div>
          <table className="mpd-tbl">{TABLE_COLS}
            <thead ref={refThead}>{TABLE_HEAD.props.children}</thead>
            <tbody>{data.items.map((row, i) => (
              <ItemRow key={i} row={row} rowRef={(el) => { refRows.current[i] = el }} />
            ))}</tbody>
          </table>
          <div ref={refFooter}><Footer data={data} /></div>
        </div>
      </div>, document.body,
    )
  }

  const totalPages = pages.length
  return ReactDOM.createPortal(
    <div className="mpd-portal">
      {pages.map((pageItems, pageIdx) => {
        const isLast = pageIdx === totalPages - 1
        return (
          <div key={pageIdx} className="mpd-page">
            {(data.status === 'DRAFT' || data.status === 'draft') && <div className="mpd-watermark">DRAFT</div>}
            <Header data={data} pageNum={pageIdx + 1} totalPages={totalPages} />
            <InfoBox data={data} />
            <div style={{ flex: 1, display: 'flex', flexDirection: 'column' }}>
              <table className="mpd-tbl-inner" style={{ width: '100%', height: '100%' }}>{TABLE_COLS}{TABLE_HEAD}
                <tbody>
                  {pageItems.map((row, i) => <ItemRow key={i} row={row} />)}
                  <FillerTr />
                </tbody>
              </table>
            </div>
            {isLast && <Footer data={data} />}
          </div>
        )
      })}
    </div>, document.body,
  )
}

export default MemoPDPrint
