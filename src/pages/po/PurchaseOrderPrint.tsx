import { jobTypeLabel } from '@/constants/jobTypes'
import SignerId from '@/components/print/SignerId'
import { paginateRows } from '@/utils/printPagination'
import FormattedNote from '@/components/common/FormattedNote'
import React, { useEffect, useRef, useState } from 'react'
import ReactDOM from 'react-dom'
import dayjs from 'dayjs'
import logo from '../../components/asset/Genius Logo-01.jpg'
import { calcDisc, sumLineAmtDiscounts, type DiscType } from '@/utils/poCalc'
import { formatPoNoWithRevision } from '@/utils/poNo'
import { formatItemLabel } from '@/utils/itemLabel'
import { thaiBahtText } from '@/utils/thaiBahtText'

// GET /po/:id/print-data returns this nested as-is (raw snake_case, the shared
// Go UserSignatureInfo shape) — this file has no page-level remapping layer
// (both call sites just spread the whole response into POData), so it's kept
// snake_case here too rather than inventing a translation step just for this
// one field.
export interface POUserSignature {
  user_id: number
  full_name: string
  username?: string // printed in the Authorized Signature box (approval by user ID, no signature image)
  approved_at?: string | null
  signature_data_url: string
}

const NAVY = '#1F4E79'
const BK   = '#000000'

export interface POItem {
  // code is the line's resolved Cost Code (falls back to mat_code when the
  // line has no cost_subgroup_id) — see PrintData's line query, which joins
  // cost_subgroup → cost_group → cost_job → cost_subject the same way
  // pr_approval.go's PRLineItem.CostCode does. The printed column header is
  // literally "COST CODE" (TABLE_HEAD below), so this now matches its label.
  // spec — material_code's resolved spec_size.spec_description (PrintData's
  // line query, same join GetDetail already uses). Empty string when the
  // material has no spec set; appended to desc as "{desc} - {spec}" only
  // when non-empty (see ItemRow).
  no: string; code?: string; desc: string; spec?: string; brand?: string; subDesc?: string
  qty: number; unit: string; pricePerUnit: number
  // `disc` is the raw number entered on the line; its unit (percent vs baht)
  // is given by `discType` — never assume percent.
  disc: number; discType?: DiscType; vatPct: number; whtPct: number
  // ส่วนลดที่ 2 / 3 (%), each taken from what the previous round left (same as erp-api po_calc.go).
  disc2?: number; disc3?: number
}
export interface POData {
  poNo: string; poDate: string; prNo: string; deliveryDate: string
  // project is the raw project_code, kept for back-compat — the print view
  // itself now displays projectName instead (see POInfoBox).
  project: string
  // Resolved via backend LEFT JOIN project ON project.project_code =
  // po.project_code (internal/handlers/po.go PrintData) — empty string when
  // the PO has no project_code or it doesn't match any project row.
  projectName: string
  // purchase_order.dept_code + departments.dept_name (PrintData's deptCode / deptName) — empty when the PO has no department.
  deptCode?: string; deptName?: string
  deliveryPlace: string; job: string
  quotationNo: string; tel: string
  // purchase_order.receiver_name/receiver_phone — added to PrintData's
  // response this session, both nullable free text. Now also what "Contract
  // Delivery" displays (see POFooter) — that label never had a real backing
  // field on purchase_order, so it was repurposed instead of adding a new
  // duplicate line just to show the same receiver contact twice.
  receiverName?: string | null; receiverPhone?: string | null
  supplier: {
    name:string; address1:string; address2?:string; address3?:string; termOfPayment:string; contact:string
    // Added alongside the existing `contact` field — GET /po/:id/print-data
    // now also returns these two discrete fields (nullable), used by the
    // Contact section below instead of the old single `contact` string.
    salesPerson?: string | null; contactPhone?: string | null
  }
  items: POItem[]
  extraDiscAmt: number; shippingAmt: number; remark: string
  // The PO's whole end-of-bill Special Discount (migration 066) — always shown in the Special Discount row;
  // the backend already took it out of extraDiscAmt when it was averaged. ส่วนลดที่ 2 / 3 are NOT in it:
  // they come off each line's Total (lineStepDisc).
  specialDiscAmt?: number
  useDiscount: boolean; useVat: boolean; useWht: boolean
  // Header-level authoritative amounts from GET /po/:id/print-data — po.vat_amount/
  // wht_amount/total_amount/net_amount. vatAmt replaces the old (broken) per-line
  // vatPct summation, since VAT has no per-line column anywhere in the real schema
  // (unlike WHT, which genuinely is per-line via wht_rate). totalAmt/netAmt are the
  // backend's authoritative totals, preferred over client-recomputed ones to avoid drift.
  vatAmt?: number; whtAmt?: number; totalAmt?: number; netAmt?: number
  // COUNT of po_edit_log rows — 0 if never edited-and-resent for re-approval.
  // poNo itself never changes; compose the "#R{n}" suffix from this instead.
  revisionRound?: number
  // purchase_order.status (approval status, NOT status_receive) — drives the
  // "DRAFT" print watermark only (any status in PO_NOT_APPROVED_STATUSES). Optional because older callers may not
  // pass it; without it no watermark is printed.
  status?: string
  // Only populated when the PO's status is APPROVED (backend rule, resolvePOApprovalSignature).
  // null/absent renders the "Authorized Signature" box exactly as it was before.
  approval_signature?: POUserSignature | null
  // GET /po/:id/print-data created_by_username — printed in the first signature box (Supply Chain Department).
  created_by_username?: string | null
}

// Dev-only fixture — use for isolated preview/testing only, never as a silent
// production fallback. Real usage must always pass real `data` from the API.
export const MOCK_DATA: POData = {
  poNo:'FACS-6906-0001', poDate:'15/06/2026', prNo:'PR6906-0001',
  deliveryDate:'25/06/2569', project:'GNS-033', projectName:'โครงการก่อสร้างโรงงานนครปฐม', deliveryPlace:'โรงงานนครปฐม',
  receiverName:'สมชาย ใจดี', receiverPhone:'081-234-5678',
  job:'CIVIL-01', quotationNo:'QT-2568-0042', tel:'02-805-6820',
  supplier:{ name:'บริษัท เหล็กไทย จำกัด', address1:'99/9 ถนนพระราม 2 แขวงบางมด',
    address2:'เขตจอมทอง กรุงเทพฯ 10150', termOfPayment:'Credit 30 Days', contact:'คุณสมชาย , 081-234-5678' },
  items:[
    {no:'1',code:'1001001',desc:'Equal Angles Steel (เหล็กฉาก) 1-1/2"×1-1/2"×3mm×6M.',subDesc:'มาตรฐาน JIS G3101 SS400',qty:40,unit:'เส้น',pricePerUnit:239,disc:0,discType:'pct',vatPct:7,whtPct:0},
    {no:'2',code:'1001002',desc:'Equal Angles Steel (เหล็กฉาก) 2"×2"×3mm×6M.',subDesc:'Zone A อาคาร 2',qty:10,unit:'เส้น',pricePerUnit:298,disc:0,discType:'pct',vatPct:7,whtPct:0},
    {no:'3',code:'1001003',desc:'Flat Bar Steel (เหล็กแบน) 50×5mm×6M.',subDesc:'สี Primer สีแดง 1 ชั้น',qty:8,unit:'เส้น',pricePerUnit:310,disc:0,discType:'pct',vatPct:7,whtPct:0},
    {no:'4',code:'1001004',desc:'Round Bar Steel (เหล็กกลม) Dia 16mm×6M.',subDesc:'',qty:20,unit:'เส้น',pricePerUnit:220,disc:0,discType:'pct',vatPct:7,whtPct:0},
    {no:'5',code:'1001005',desc:'Round Bar Steel (เหล็กกลม) Dia 20mm×6M.',subDesc:'ส่วนลดพิเศษ GNS-033',qty:10,unit:'เส้น',pricePerUnit:340,disc:5,discType:'pct',vatPct:7,whtPct:3},
    {no:'6',code:'1001006',desc:'Steel Plate (เหล็กแผ่น) 4mm×1,200×2,400mm.',subDesc:'',qty:5,unit:'แผ่น',pricePerUnit:1850,disc:0,discType:'pct',vatPct:7,whtPct:0},
    {no:'7',code:'1001007',desc:'Steel Plate (เหล็กแผ่น) 6mm×1,200×2,400mm.',subDesc:'Drawing No. STR-06-Rev2',qty:5,unit:'แผ่น',pricePerUnit:2700,disc:0,discType:'pct',vatPct:7,whtPct:3},
    {no:'8',code:'1001008',desc:'Square Tube Steel (เหล็กท่อสี่เหลี่ยม) 50×50×2mm×6M.',subDesc:'ระบุ Heat No.',qty:6,unit:'เส้น',pricePerUnit:430,disc:0,discType:'pct',vatPct:7,whtPct:0},
    {no:'9',code:'1001009',desc:'Channel Steel (เหล็กรางน้ำ) 100×50×5mm×6M.',subDesc:'Purlin Zone B',qty:12,unit:'เส้น',pricePerUnit:1240,disc:0,discType:'pct',vatPct:7,whtPct:3},
    {no:'10',code:'1001010',desc:'I-Beam Steel (เหล็กไอ) 150×75×7mm×6M.',subDesc:'Main Beam Drawing STR-15',qty:6,unit:'เส้น',pricePerUnit:4500,disc:500,discType:'amt',vatPct:7,whtPct:3},
    {no:'11',code:'1001011',desc:'Welding Rod (ลวดเชื่อม) AWS E6013 Ø3.2mm.',subDesc:'',qty:50,unit:'กก.',pricePerUnit:85,disc:0,discType:'pct',vatPct:7,whtPct:0},
    {no:'12',code:'1001012',desc:'Galvanized Sheet 0.5mm×1,200×2,400mm.',subDesc:'Zone C หุ้มผนัง',qty:30,unit:'แผ่น',pricePerUnit:420,disc:2,discType:'pct',vatPct:7,whtPct:3},
    {no:'13',code:'1001013',desc:'Channel Steel (เหล็กรางน้ำ) 75×40×5mm×6M.',subDesc:'xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx',qty:8,unit:'เส้น',pricePerUnit:890,disc:0,discType:'pct',vatPct:7,whtPct:0},
    {no:'14',code:'1001014',desc:'I-Beam Steel (เหล็กไอ) 100×50×5mm×6M.',subDesc:'xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx',qty:4,unit:'เส้น',pricePerUnit:2100,disc:0,discType:'pct',vatPct:7,whtPct:0},
    {no:'15',code:'1001015',desc:'Equal Angles Steel (เหล็กฉาก) 1-1/2"×1-1/2"×5mm×6M.',subDesc:'',qty:20,unit:'เส้น',pricePerUnit:378,disc:0,discType:'pct',vatPct:7,whtPct:0},
   
  ],
  extraDiscAmt:500, shippingAmt:0,
  remark:'1. การส่งสินค้า และการวางบิล จะต้องแนบใบสั่งซื้อทุกครั้ง\n2. บริษัทฯ จะรับวางบิลค่าสินค้าหรือค่าบริการ เมื่อได้รับสินค้าถูกต้องตามใบสั่งซื้อเท่านั้น\n3. กรุณาระบุเลขที่ PO ในใบส่งสินค้าทุกครั้ง',
  useDiscount:true, useVat:true, useWht:true,
}

// The print view's `data` prop comes straight from GET /po/:id/print-data,
// not from the live form's state — its per-line fields (disc/discType) and
// header flags (useDiscount/useVat/useWht) may be missing, null, or absent
// depending on backend response shape. calcDisc has no null-guards (the
// live form always feeds it clean numbers), so normalize at this call site
// before anything touches the shared calc function.
function normalizeItem(raw: Partial<POItem> & Record<string, any>): POItem {
  return {
    no: raw.no ?? '',
    code: raw.code,
    desc: raw.desc ?? '',
    spec: raw.spec,
    brand: raw.brand,
    subDesc: raw.subDesc,
    qty: raw.qty ?? 0,
    unit: raw.unit ?? '',
    pricePerUnit: raw.pricePerUnit ?? 0,
    disc: raw.disc ?? 0,
    disc2: raw.disc2 ?? 0,
    disc3: raw.disc3 ?? 0,
    discType: raw.discType ?? 'pct',
    vatPct: raw.vatPct ?? 0,
    whtPct: raw.whtPct ?? 0,
  }
}

function normalizeData(raw: POData): POData {
  return {
    ...raw,
    items: (raw.items ?? []).map(normalizeItem),
    extraDiscAmt: raw.extraDiscAmt ?? 0,
    shippingAmt: raw.shippingAmt ?? 0,
    useDiscount: raw.useDiscount ?? false,
    useVat: raw.useVat ?? false,
    useWht: raw.useWht ?? false,
    // purchase_order.remarks is nullable (GET /po/:id/print-data's `remark`
    // field, models.go:2081) — null whenever the PO has no remark set, e.g.
    // seen on a PENDING_REAPPROVAL PO (id 15) that crashed POFooter's
    // `data.remark.split('\n')` with "Cannot read properties of null" and
    // blanked the whole print view (no error boundary around it).
    remark: raw.remark ?? '',
  }
}

// Only a PERCENTAGE discount type is applied at the line level — an AMOUNT
// (baht) discount type is deliberately NOT subtracted here. Per the revised
// requirement, amt-type discounts don't belong on this line's Total at all;
// they're rolled up into the summary box's header-level "Special Discount"
// instead (see calcSummary's `disc`), so the money isn't silently dropped.
// A PO that is not (currently) approved prints with the "DRAFT" watermark: still a draft, waiting for approval
// (first time or after an edit of an approved PO) or rejected. APPROVED and later statuses print clean.
const PO_NOT_APPROVED_STATUSES = ['DRAFT', 'PENDING_APPROVAL', 'PENDING_REAPPROVAL', 'REJECTED']

// ส่วนลดที่ 2 / 3 in baht: sequential % of what is left after the first discount (its baht amount counts too,
// exactly like the backend), rounded per round to satang. They come off the line's Total.
const r2 = (v:number) => Math.round(v*100)/100
const lineStepDisc = (it:POItem) => {
  const b = it.qty*it.pricePerUnit
  let left = b - calcDisc(b, it.disc, it.discType ?? 'pct')
  let sum = 0
  for (const p of [it.disc2 ?? 0, it.disc3 ?? 0]) {
    if (!p) continue
    const d = r2(left*p/100)
    sum += d
    left -= d
  }
  return sum
}
const lineAmt = (it:POItem) => {
  const b = it.qty*it.pricePerUnit
  return (it.discType==='amt' ? b : b-calcDisc(b,it.disc,'pct')) - lineStepDisc(it)
}
const lineVat = (it:POItem) => lineAmt(it)*it.vatPct/100
const lineWht = (it:POItem) => lineAmt(it)*it.whtPct/100
const thb = (n:number) => n.toLocaleString('th-TH',{minimumFractionDigits:2,maximumFractionDigits:2})

function calcSummary(data:POData) {
  // Always sum the same lineAmt() every ItemRow already renders — never trust
  // the backend's stored total_amount here. That column is only recomputed by
  // CreatePO/UpdatePO's own write path; anything that touches purchase_order_line
  // outside that path (a direct DB edit, a future migration, a write-path bug)
  // leaves it stale while the line-level discount/disc_type it's supposed to
  // reflect have already changed — exactly what caused Subtotal (14,800) to
  // disagree with the it's-right-there sum of the printed line Totals (14,500).
  // Summing lineAmt() here is drift-proof by construction: it's mathematically
  // impossible for Subtotal to disagree with the table above it.
  const subtotal = data.items.reduce((s,it)=>s+lineAmt(it),0)
  // VAT has no per-line column in the real schema (unlike WHT below) — the old
  // per-line vatPct sum always defaulted to 0. Use the backend's authoritative
  // header-level vat_amount instead, same useX-flag-gated pattern as discount.
  const totalVat = data.useVat ? (data.vatAmt ?? 0) : 0
  // Special Discount = the header-level discount panel's own amount (gated by
  // useDiscount, unrelated to any line) PLUS every line's amt-type discount
  // rolled up here — those are intentionally excluded from lineAmt() above,
  // so without this they'd vanish from the printed total instead of showing
  // up as a discount anywhere.
  const lineAmtDiscSum = sumLineAmtDiscounts(
    data.items.map(it=>({ discType: it.discType, disc: it.disc, qty: it.qty, unitPrice: it.pricePerUnit })))
  const disc = (data.useDiscount ? data.extraDiscAmt : 0) + lineAmtDiscSum + (data.specialDiscAmt ?? 0)
  const afterDisc = subtotal - disc
  const whtRates = [...new Set(data.items.filter(i=>i.whtPct>0).map(i=>i.whtPct))]
  const whtRate = whtRates.length>0 ? whtRates[0] : 0
  const totalWht = data.useWht ? afterDisc*whtRate/100 : 0
  const grand = afterDisc + totalVat + data.shippingAmt
  // Prefer the backend's authoritative net_amount when present, so the printed
  // total can never drift from what's actually stored/approved on the PO —
  // fall back to the client-recomputed figure for older responses/mock data
  // that don't carry netAmt yet.
  const netPay = data.netAmt ?? (grand - totalWht)
  return { subtotal, totalVat, totalWht, disc, afterDisc, grand, netPay }
}

const MM_TO_PX = 96/25.4
const PAGE_H_MM = 275
const BOTTOM_BUFFER_MM = 8
// The last page's table has a little more padding per row than the measuring table.
const SPACED_ROW_EXTRA_MM = 1.6

const CSS = `
  .po-portal { font-family:'Cordia New','Sarabun',sans-serif; color:#000; background:#fff;
    position:fixed; top:-9999px; left:-9999px; visibility:hidden; }
  .po-portal * { box-sizing:border-box; -webkit-print-color-adjust:exact !important; print-color-adjust:exact !important; }
  @media print {
    body>*:not(.po-portal){display:none !important;}
    .po-portal{position:static !important;visibility:visible !important;}
    .po-page{page-break-after:always;}
    .po-page:last-child{page-break-after:avoid;}
    @page{size:A4 portrait;margin:0;}
  }
  .po-page{width:210mm;height:297mm;padding:6mm 8mm 12mm 8mm;display:flex;flex-direction:column;box-sizing:border-box;overflow:hidden;position:relative;}
  .po-watermark{position:absolute;top:50%;left:50%;transform:translate(-50%,-50%) rotate(-38deg);
    font-size:205pt;font-weight:800;letter-spacing:10px;color:#000;opacity:0.12;
    white-space:nowrap;pointer-events:none;user-select:none;z-index:0;font-family:'Cordia New','Sarabun',sans-serif;}
  .po-box-first{border-bottom:1px solid #000;}
  .po-box{border:1px solid #000;border-top:none;}

  .po-tbl{width:100%;border-collapse:collapse;table-layout:fixed;
    border-left:1px solid #000;border-right:1px solid #000;border-bottom:1px solid #000;}
  .po-tbl-inner{width:100%;border-collapse:collapse;table-layout:fixed;
    border-left:1px solid #000;border-right:1px solid #000;border-bottom:1px solid #000;}
  .po-tbl thead,.po-tbl-inner thead{display:table-header-group;}
  .po-tbl th,.po-tbl-inner th{font-family:'Cordia New',sans-serif;font-weight:700;font-size:12pt;text-align:center;padding:2px 3px;height:7mm;
    border-bottom:1px solid #000;border-right:1px solid #000;background:#fff;}
  .po-tbl th:last-child,.po-tbl-inner th:last-child{border-right:none;}
  .po-tbl td,.po-tbl-inner td{font-family:'Cordia New',sans-serif;font-size:12pt;padding:6px 5px;vertical-align:top;border:none;border-right:1px solid #000;overflow:hidden;line-height:1.2;}
  .po-tbl td:last-child,.po-tbl-inner td:last-child{border-right:none;}
  .po-tbl-spaced td{padding-top:9px;padding-bottom:9px;}
  .po-tbl tbody.stretch,.po-tbl-inner tbody.stretch{height:100%;}
  .po-tbl tbody.stretch tr,.po-tbl-inner tbody.stretch tr{height:1%;}

  .sum-row{display:flex;align-items:center;height:6mm;}
  .sum-l{flex:1;padding:0 5px;font-family:'Cordia New',sans-serif;font-size:12pt;display:flex;align-items:center;}
  .sum-v{width:28mm;padding:0 5px;font-family:'Cordia New',sans-serif;font-size:12pt;border-left:1px solid #000;height:100%;display:flex;align-items:center;justify-content:flex-end;}
  .sum-bold{border-top:1px solid #000;border-bottom:1px solid #000;}
  .sum-bold .sum-l,.sum-bold .sum-v{font-weight:700;}
  .sum-net{border-bottom:1px solid #000;}
  .sum-net .sum-l,.sum-net .sum-v{font-weight:700;color:#1F4E79;}

  .auth-col{flex:1;border-right:1px solid #000;display:flex;flex-direction:column;}
  .auth-col:last-child{border-right:none;}
  .auth-body{display:flex;flex-direction:column;align-items:center;justify-content:center;
    font-family:'Cordia New',sans-serif;font-size:12pt;line-height:1.0;text-align:center;padding:2px 3px;height:6mm;}
  .auth-head{flex:1;display:flex;flex-direction:column;justify-content:flex-end;
    padding:2px 4px;font-family:'Cordia New',sans-serif;font-size:12pt;border-top:none;border-bottom:1px solid #000;}
  .auth-date{text-align:center;font-family:'Cordia New',sans-serif;font-size:12pt;line-height:1.0;padding:1px 4px;}
`

const AUTH_COLS = [
  {label:'Supply Chain Department',sublabel:'Supply Chain Department'},
  {label:'Section Head',sublabel:'Section Head'},
  // approval_signature (when present) renders in this existing column — no new
  // column, no relabel, per the product decision.
  {label:'Authorized Signature',sublabel:'Authorized Signature'},
  {label:'Supplier Signature',sublabel:'Supplier Signature'},
]

// Signature image, sized to fit inside the existing empty auth-head slot
// (flex:1, above the label) without growing the box — max-height keeps it
// from ever exceeding that slot's available space in the fixed 28mm footer,
// so the page layout/pagination never shifts.
const SignatureImg = ({src,alt}:{src:string;alt:string}) => (
  <img
    src={src}
    alt={alt}
    style={{maxHeight:75,maxWidth:'90%',height:'auto',width:'auto',objectFit:'contain',display:'block',margin:'0 auto 8px'}}
  />
)

const FillerTr = () => (
  <tr style={{height:'100%'}}>
    <td/><td/><td/><td/><td/><td/><td/><td/>
  </tr>
)

const TABLE_COLS = (
  <colgroup>
    <col style={{width:'11mm'}}/><col style={{width:'19mm'}}/><col/>
    <col style={{width:'13mm'}}/><col style={{width:'14.16mm'}}/>
    <col style={{width:'22mm'}}/><col style={{width:'19.84mm'}}/><col style={{width:'28mm'}}/>
  </colgroup>
)
const TABLE_HEAD = (
  <thead><tr>
    {["ITEM","COST CODE","DESCRIPTION","QTY","UNIT","PRICE/UNIT","DISCOUNT","TOTAL (BAHT)"].map(h=><th key={h}>{h}</th>)}
  </tr></thead>
)

const POHeader = ({data,pageNum,totalPages}:{data:POData;pageNum:number;totalPages:number}) => (
  <div className="po-box-first" style={{display:'flex',alignItems:'flex-start',minHeight:'26mm'}}>
    <div style={{width:'auto',flexShrink:0,display:'flex',alignItems:'flex-start',gap:8,padding:'4px 0px'}}>
             <img
          src={logo}
          alt="Logo"
          width={4248}
          height={1844}
         style={{
          marginTop: "1px",
          height: "22mm",
          width: "auto",
          objectFit: "contain",
          flexShrink: 0,
        }}
        />
      <div style={{display:'flex',flexDirection:'column',justifyContent:'center'}}>
        <div style={{fontSize:'14.5pt',color:'#02276e',lineHeight: 1,paddingBottom:'0px',marginLeft:'3px',marginBottom:'0px',fontFamily: "Cordia New",whiteSpace:'nowrap'}}>บริษัท จีเนียส เอนจิเนียริง จำกัด (สำนักงานใหญ่)</div>
        <div style={{fontSize:'13.5pt',color:'#02276e',lineHeight: 1,borderBottom:'0.1px solid #000',marginLeft:'3px',paddingBottom:'1px',marginBottom:'3px',fontFamily: "Cordia New",whiteSpace:'nowrap'}}>Genius Engineering Co., Ltd. (Head Office)</div>
        <div style={{fontSize:'11pt',color:'#02276e',lineHeight:1.05,fontFamily: "Cordia New",marginLeft:'3px'}}>
          <div style={{whiteSpace:'nowrap'}}>1467 ถนนกาญจนาภิเษก แขวงบางแคเหนือ เขตบางแค กรุงเทพฯ 10160</div>
          <div style={{whiteSpace:'nowrap'}}>1467 Kanjanapisek Rd., Bangkaenua, Bangkae, Bangkok 10160</div>
          <div style={{whiteSpace:'nowrap'}}>Tel. (66)2 805 6820&nbsp;&nbsp;TaxID.&nbsp;0105554142442&nbsp;&nbsp;www.geniuslp.com</div>
        </div>
      </div>
    </div>
    <div style={{flex:1,minWidth:0,display:'flex',flexDirection:'column',alignItems:'flex-end',padding:'2px 8px 4px 8px'}}>
      <div style={{fontSize:'7.5pt',color:'#444'}}>Page {pageNum}/{totalPages}</div>
      <div style={{textAlign:'right'}}>
        <div style={{fontSize:'18pt',fontWeight:700,color:BK,lineHeight:1.1,marginTop:'4px'}}>PURCHASE ORDER</div>
        <div style={{fontSize:'13pt',fontWeight:600,color:BK,marginTop:'6px'}}>ใบสั่งซื้อ</div>
        <div style={{fontSize:'12pt',color:BK,marginTop:'6px',fontFamily:"'Cordia New',sans-serif"}}>
          <b>Date Doc. :</b>&nbsp;{data.poDate}
        </div>
      </div>
    </div>
  </div>
)

const POInfoBox = ({data}:{data:POData}) => (
  <div className="po-box" style={{display:'flex',fontSize:'12pt',fontFamily:"'Cordia New',sans-serif"}}>
    <div style={{width:'50%',borderRight:'1px solid #000',padding:'3px 8px',display:'flex',flexDirection:'column',lineHeight:'1.2'}}>
      <div><b>Supplier :</b>&nbsp;{data.supplier.name}</div>
      <div style={{display:'flex'}}><span style={{whiteSpace:'nowrap'}}><b>Address :&nbsp;</b></span><span>{data.supplier.address1}</span></div>
      {data.supplier.address2&&<div style={{paddingLeft:52}}>{data.supplier.address2}</div>}
      {data.supplier.address3&&<div style={{paddingLeft:52}}>{data.supplier.address3}</div>}
      <div><b>Term of Payment :</b>&nbsp;{data.supplier.termOfPayment}</div>
      <div><b>Contact :</b>&nbsp;{data.supplier.salesPerson || '-'}&nbsp;&nbsp;<b>Tel. :</b>&nbsp;{data.supplier.contactPhone || '-'}</div>
    </div>
    <div style={{flex:1,padding:'3px 8px',display:'flex',flexDirection:'column',lineHeight:'1.2'}}>
      <div style={{display:'flex',gap:8}}>
        <span style={{fontSize:'14pt',fontWeight:700}}><b>PO No :</b>&nbsp;{formatPoNoWithRevision(data.poNo, data.revisionRound)}</span>
      </div>
      <div><b>PR No. :</b>&nbsp;{data.prNo}</div>
      <div><b>Quotation No. :</b>&nbsp;{data.quotationNo}</div>
      <div style={{display:'flex',gap:8}}>
        <b>Project Name :</b>&nbsp;{data.projectName || data.project}
      </div>
      <div style={{display:'flex',gap:8}}>
        <span><b>Job Type :</b>&nbsp;{jobTypeLabel(data.job) || data.job}</span>
        {/* Department on the same line, right after the job type. */}
        <span><b>Department :</b>&nbsp;{data.deptCode ? `${data.deptCode}${data.deptName ? ` — ${data.deptName}` : ''}` : ''}</span>
      </div>
    </div>
  </div>
)

const ItemRow = ({row,rowRef}:{row:POItem;rowRef?:React.Ref<HTMLTableRowElement>}) => (
  <tr ref={rowRef}>
    <td style={{textAlign:'center'}}>{row.no}</td>
    <td style={{color:'#444',textAlign:'center',whiteSpace:'nowrap'}}>{row.code}</td>
    <td style={{whiteSpace:'normal',wordBreak:'break-word',overflowWrap:'anywhere'}}>
      <div>{formatItemLabel(row.desc, row.spec, row.brand)}</div>
      {row.subDesc&&<div style={{marginTop:'1px',whiteSpace:'pre-line'}}>{row.subDesc}</div>}
    </td>
    <td style={{textAlign:'center'}}>{row.qty||''}</td>
    <td style={{textAlign:'center'}}>{row.unit}</td>
    <td style={{textAlign:'right'}}>{row.pricePerUnit?thb(row.pricePerUnit):''}</td>
    {/* amt-type discounts are never shown per line — they're rolled into the
        summary box's Special Discount instead (see calcSummary). */}
    {/* Every % round on the line, e.g. "5% + 3% + 2%" (an amt-type first discount is not shown, see above). */}
    <td style={{textAlign:'center'}}>{[row.discType==='pct' ? row.disc : 0, row.disc2 ?? 0, row.disc3 ?? 0].filter((p)=>p>0).map((p)=>`${p}%`).join(' + ')}</td>
    <td style={{textAlign:'right'}}>{row.desc?thb(lineAmt(row)):''}</td>
  </tr>
)

// blank = the footer frame printed on every page except the last: same boxes, labels and height (the values are
// rendered but hidden, so the frame lines up with the last page's), without any of the document's data.
const POFooter = ({data,blank=false}:{data:POData;blank?:boolean}) => {
  const s = calcSummary(data)
  const v: React.CSSProperties|undefined = blank ? {visibility:'hidden'} : undefined
  // VAT has no per-line rate column anywhere in the schema — po.go's PrintData
  // handler always hardcodes item VatPct to 0 (see its own comment: "PO-level
  // VAT is a flat 7%"), same flat rate POItemsTable.tsx's own "VAT 7%" column
  // title assumes. Deriving the printed label from items[].vatPct (as before)
  // always found an empty set and fell back to a literal 0% — a label-only
  // bug; the VAT *amount* was already correct (data.vatAmt). Show the real
  // flat rate instead of re-deriving from a column that's always zero.
  const VAT_RATE_PCT = 7
  const whtPcts = [...new Set(data.items.filter(i=>i.whtPct>0).map(i=>i.whtPct))]
  return (
    <>
      <div className="po-box" style={{display:'flex',flexDirection:'column'}}>
        <div style={{display:'flex',borderBottom:'1px solid #000'}}>
          <div style={{flex:1,padding:'4px 8px',borderRight:'1px solid #000',fontSize:'12pt',fontFamily:"'Cordia New',sans-serif"}}>
            <div style={{fontWeight:700,marginBottom:2}}>หมายเหตุ / Remark</div>
            <div style={v}><FormattedNote value={data.remark} lineHeight="1.2" /></div>
            <div style={{marginTop:4,lineHeight:'1.2'}}>
              <div><b>Delivery Date :</b>&nbsp;<span style={v}>{data.deliveryDate}</span>&nbsp;&nbsp;<b>Delivery Place :</b>&nbsp;<span style={v}>{data.deliveryPlace}</span></div>
              {/* Contract Delivery had no real backing field (was a hardcoded
                  "***" placeholder) — repurposed to show the PO's receiver
                  contact instead of duplicating it in a separate ผู้รับของ
                  line below (removed). */}
              {/* TEL used to be data.tel (the supplier's own contact phone,
                  from s.contact_phone) — repointed to receiver_phone so it
                  matches Contract Delivery's phone instead of an unrelated
                  number. */}
              <div><b>Contract Delivery :</b>&nbsp;<span style={v}>{data.receiverName?.trim() || '-'}</span>&nbsp;&nbsp;<b>TEL :</b>&nbsp;<span style={v}>{data.receiverPhone?.trim() || '-'}</span></div>
            </div>
          </div>
          <div style={{width:'69.50mm',display:'flex',flexDirection:'column',fontSize:'12pt',fontFamily:"'Cordia New',sans-serif"}}>
            <div className="sum-row"><span className="sum-l">Subtotal</span><span className="sum-v"><span style={v}>{thb(s.subtotal)}</span></span></div>
            <div className="sum-row"><span className="sum-l">Special Discount</span><span className="sum-v"><span style={v}>-{thb(s.disc)}</span></span></div>
            <div className="sum-row"><span className="sum-l">After Discount</span><span className="sum-v"><span style={v}>{thb(s.afterDisc)}</span></span></div>
            <div className="sum-row"><span className="sum-l">Value Added Tax {VAT_RATE_PCT}%</span><span className="sum-v"><span style={v}>+{thb(s.totalVat)}</span></span></div>
            {data.shippingAmt>0&&<div className="sum-row"><span className="sum-l">ค่าขนส่ง</span><span className="sum-v"><span style={v}>+{thb(data.shippingAmt)}</span></span></div>}
            {(whtPcts.length>0?whtPcts:[0]).map(w=><div key={w} className="sum-row"><span className="sum-l">Withholding Tax {w}%</span><span className="sum-v"><span style={v}>-{thb(s.totalWht)}</span></span></div>)}
            <div style={{flex:1,display:'flex'}}>
              <span style={{flex:1}}/>
              <span style={{width:'28mm',borderLeft:'1px solid #000'}}/>
            </div>
          </div>
        </div>
        <div style={{display:'flex'}}>
          <div style={{flex:1,display:'flex',alignItems:'center',justifyContent:'center',padding:'6px 8px',borderRight:'1px solid #000',fontSize:'12pt',fontWeight:600,fontFamily:"'Cordia New',sans-serif"}}>
            <span style={v}>( {thaiBahtText(s.netPay)} )</span>{/* same figure as the Net Amount shown on the right (after withholding tax) */}
          </div>
          <div style={{width:'69.50mm',display:'flex',alignItems:'center',fontSize:'12pt',fontFamily:"'Cordia New',sans-serif"}}>
            <div className="sum-row" style={{width:'100%'}}>
              <span className="sum-l" style={{color:NAVY,fontWeight:700}}>Net Amount</span>
              <span className="sum-v" style={{color:NAVY,fontWeight:700,borderLeft:'none'}}><span style={v}>{thb(s.netPay)}</span></span>
            </div>
          </div>
        </div>
      </div>
      <div style={{height:'34mm',display:'flex',flexDirection:'column'}}>
        <div className="po-box" style={{display:'flex',flex:1}}>
          {AUTH_COLS.map((col,i)=>{
            const sig = col.label === 'Authorized Signature' ? data.approval_signature : null
            const creator = i === 0 ? data.created_by_username?.trim() : ''
            return (
              <div key={i} className="auth-col">
                {/* Approval by user ID: creator / approver usernames, centred in the box; never a signature image. */}
                <div className="auth-head" style={{position:'relative'}}>
                  {/* Shown on every page (also when the PO runs over several pages), not only the last one. */}
                  <div style={{position:'absolute',top:0,right:0,bottom:0,left:0,display:'flex',alignItems:'center',justifyContent:'center'}}>
                    <SignerId name={sig ? sig.username || sig.full_name : creator} boxMm={48} />
                  </div>
                </div>
                <div className="auth-body">
                  <div style={{fontWeight:600}}>{col.label}</div>
                </div>
                {/* Approver: the date of the LATEST approval (a re-approval after an edit replaces the first one), not the document date. */}
                <div className="auth-date">({sig?.approved_at ? dayjs(sig.approved_at).format('DD/MM/YYYY') : data.poDate})</div>
              </div>
            )
          })}
        </div>
      </div>
    </>
  )
}

const EMPTY_ROW: POItem = {no:'',code:'',desc:'',qty:0,unit:'',pricePerUnit:0,disc:0,discType:'pct',vatPct:0,whtPct:0}

interface Props { data: POData; onReady?: () => void }

const PurchaseOrderPrint: React.FC<Props> = ({ data: rawData, onReady }) => {
  // rawData is whatever GET /po/:id/print-data returned — normalize once,
  // here, so every downstream read of `data` sees complete, correctly-typed
  // fields regardless of backend response shape.
  const data = normalizeData(rawData)
  const refHeader = useRef<HTMLDivElement>(null)
  const refInfo   = useRef<HTMLDivElement>(null)
  const refFooter = useRef<HTMLDivElement>(null)
  const refRows = useRef<(HTMLTableRowElement | null)[]>([])
  const refThead  = useRef<HTMLTableSectionElement>(null)

  const [pages,    setPages]    = useState<POItem[][]|null>(null)
  const [imagesReady, setImagesReady] = useState(false)

  useEffect(()=>{
    const s = document.createElement('style')
    s.id='po-style'; s.textContent=CSS
    document.head.appendChild(s)
    return ()=>{ document.getElementById('po-style')?.remove() }
  },[])

  // Preload the logo AND the approval signature image (if any) so onReady
  // (and window.print()) never fires before the browser has actually finished
  // loading/decoding every image — the source of an intermittent
  // missing-logo/missing-signature-on-print bug. A failed load still counts
  // toward "ready" (never hangs) and just leaves that box/logo blank.
  useEffect(()=>{
    const sources = [logo, data.approval_signature?.signature_data_url].filter(
      (s): s is string => !!s,
    )
    let loaded = 0
    const onDone = () => {
      loaded += 1
      if (loaded === sources.length) setImagesReady(true)
    }
    sources.forEach((src) => {
      const img = new Image()
      img.onload = onDone
      img.onerror = () => { console.warn('[PO] an image failed to load, printing without it'); onDone() }
      img.src = src
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  },[data.approval_signature?.signature_data_url])

  useEffect(()=>{
    if(pages!==null) return
    if (!refHeader.current || !refInfo.current || !refFooter.current || !refThead.current) return
    const px2mm = (px: number) => px / MM_TO_PX
    const hMm = px2mm(refHeader.current.getBoundingClientRect().height)
    const iMm = px2mm(refInfo.current.getBoundingClientRect().height)
    const fMm = px2mm(refFooter.current.getBoundingClientRect().height)
    const tMm = px2mm(refThead.current.getBoundingClientRect().height)
    const avail = PAGE_H_MM - BOTTOM_BUFFER_MM - (hMm + iMm + tMm)
    // Every row is measured as it really renders (a long name or a multi-line remark makes a row taller), so a page
    // never overflows. Every page carries the footer frame (empty except on the last page), so every page leaves room for it.
    const rowEls = data.items.map((_, i) => refRows.current[i])
    if (rowEls.some((el) => !el)) return
    const heights = rowEls.map((el) => px2mm(el!.getBoundingClientRect().height))
    // Every page uses the same row spacing; rows keep their order and a page that is full continues on the next one.
    const idxPages = paginateRows(heights, avail - fMm, 0, true)
    const result: POItem[][] = idxPages.map((ids) => ids.map((i) => data.items[i]))
    // Zero items would otherwise leave `result` empty (blank print): always emit at least one page.
    if (result.length === 0) result.push([])
    setPages(result)
  })

  useEffect(() => {
    if (pages !== null && imagesReady) onReady?.()
  }, [pages, imagesReady])

  if(pages===null){
    return ReactDOM.createPortal(
      <div className="po-portal">
        <div className="po-page" style={{visibility:'hidden'}}>
          <div ref={refHeader}><POHeader data={data} pageNum={1} totalPages={1}/></div>
          <div ref={refInfo}><POInfoBox data={data}/></div>
          <table className="po-tbl">{TABLE_COLS}
            <thead ref={refThead}>{TABLE_HEAD.props.children}</thead>
            <tbody>{data.items.map((row, i) => (
              <ItemRow key={i} row={row} rowRef={(el)=>{refRows.current[i]=el}}/>
            ))}</tbody>
          </table>
          <div ref={refFooter}><POFooter data={data}/></div>
        </div>
      </div>, document.body
    )
  }

  const totalPages = pages.length
  return ReactDOM.createPortal(
    <div className="po-portal">
      {pages.map((pageItems,pageIdx)=>{
        const isLast = pageIdx===totalPages-1
        const rows = [...pageItems]
        return (
          <div key={pageIdx} className="po-page">
            {data.status && PO_NOT_APPROVED_STATUSES.includes(data.status) && <div className="po-watermark">DRAFT</div>}
            <POHeader data={data} pageNum={pageIdx+1} totalPages={totalPages}/>
            <POInfoBox data={data}/>
            {isLast?(
              <>
                <div style={{flex:1,display:'flex',flexDirection:'column'}}>
                  <table className="po-tbl-inner" style={{width:'100%',height:'100%'}}>{TABLE_COLS}{TABLE_HEAD}
                    <tbody>
                      {rows.map((row,i)=><ItemRow key={i} row={row}/>)}
                      <FillerTr/>
                    </tbody>
                  </table>
                </div>
                <POFooter data={data}/>
              </>
            ):(
              <>
                <div style={{flex:1,display:'flex',flexDirection:'column'}}>
                  {/* Rows stay compact and in order; a filler row carries the column lines down to the footer frame. */}
                  <table className="po-tbl-inner" style={{width:'100%',height:'100%'}}>{TABLE_COLS}{TABLE_HEAD}
                    <tbody>
                      {rows.map((row,i)=><ItemRow key={i} row={row}/>)}
                      <FillerTr/>
                    </tbody>
                  </table>
                </div>
                {/* Same footer frame as the last page, without the document's data (it is printed on the last page only). */}
                <POFooter data={data} blank/>
              </>
            )}
          </div>
        )
      })}
    </div>, document.body
  )
}

export default PurchaseOrderPrint