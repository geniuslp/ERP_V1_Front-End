import React, { Suspense, lazy } from 'react'
import { ROUTER_BASENAME } from '@/config/env'
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom'
import { App as AntApp, ConfigProvider, Spin } from 'antd'
import thTH from 'antd/locale/th_TH'
import { Provider } from 'react-redux'
import { store } from '@/store'
import { antdTheme } from '@/config/antd.theme'
import AppLayout from '@/components/layout/AppLayout'
import ProtectedRoute from '@/components/auth/ProtectedRoute'
import LoginPage from '@/components/auth/LoginPage'
import RequireRole from '@/components/permission/RequireRole'
import RequirePermission from '@/components/permission/RequirePermission'
import { PermissionProvider } from '@/contexts/PermissionContext'
import './index.css'

// Lazy load pages
const DashboardPage = lazy(() => import('@/pages/dashboard/DashboardPage'))
const MemoListPage = lazy(() => import('@/pages/memo/MemoListPage'))
const MemoApprovalPage = lazy(() => import('@/pages/memo/MemoApprovalPage'))
const MemoDetailPage = lazy(() => import('@/pages/memo/MemoDetailPage'))
const MemoCreateEditPage = lazy(() => import('@/pages/memo/MemoCreateEditPage'))
const MemoPDCreatePage = lazy(() => import('@/pages/memo/MemoPDCreatePage'))
const MemoPDListPage = lazy(() => import('@/pages/memo/MemoPDListPage'))
const ProductStatusPage = lazy(() => import('@/pages/memo/MemoPDListPage').then((m) => ({ default: m.ProductStatusPage })))
const PRCreatePage = lazy(() => import('@/pages/pr/PRCreatePage'))
const PRStatusPage = lazy(() => import('@/pages/pr/PRStatusPage'))
const PRDetailPage = lazy(() => import('@/pages/pr/PRDetailPage'))
const PRApprovalListPage = lazy(() => import('@/pages/pr/PRApprovalListPage'))
const PRHistoryPage = lazy(() => import('@/pages/pr/PRHistoryPage'))
const PRReducePage = lazy(() => import('@/pages/reports/of/PRReducePage'))
const MemoReducePage = lazy(() => import('@/pages/reports/memo/MemoReducePage'))
const POCreatePage = lazy(() => import('@/pages/po/POCreatePage'))
const POStatusPage = lazy(() => import('@/pages/po/POStatusPage'))
const POHistoryPage = lazy(() => import('@/pages/po/POHistoryPage'))
const POReportPage = lazy(() => import('@/pages/po/POReportPage'))
const POLineItemsPage = lazy(() => import('@/pages/po/POLineItemsPage'))
const POCostBudgetPage = lazy(() => import('@/pages/po/POCostBudgetPage'))
const POMyListPage = lazy(() => import('@/pages/po/POMyListPage'))
const POApprovalListPage = lazy(() => import('@/pages/po/POApprovalListPage'))
const POApprovalDetailPage = lazy(() => import('@/pages/po/POApprovalDetailPage'))
const WorkOrderListPage = lazy(() => import('@/pages/workOrder/WorkOrderListPage'))
const WorkOrderCreatePage = lazy(() => import('@/pages/workOrder/WorkOrderCreatePage'))
const WorkOrderDetailPage = lazy(() => import('@/pages/workOrder/WorkOrderDetailPage'))
const WorkOrderApprovalListPage = lazy(() => import('@/pages/workOrder/WorkOrderApprovalListPage'))
const PettyCashListPage = lazy(() => import('@/pages/petty-cash/PettyCashListPage'))
const PettyCashCoverPage = lazy(() => import('@/pages/petty-cash/PettyCashCoverPage'))
const PettyCashCreatePage = lazy(() => import('@/pages/petty-cash/PettyCashCreatePage'))
const PettyCashDetailPage = lazy(() => import('@/pages/petty-cash/PettyCashDetailPage'))
const PettyCashApprovalListPage = lazy(() => import('@/pages/petty-cash/PettyCashApprovalListPage'))
const SystemConfigPage = lazy(() => import('@/pages/system/SystemConfigPage'))
const UsersPage = lazy(() => import('@/pages/system/UsersPage'))
const RolesPage = lazy(() => import('@/pages/system/RolesPage'))
const MenusPage = lazy(() => import('@/pages/system/MenusPage'))
const PermissionsPage = lazy(() => import('@/pages/system/PermissionsPage'))
const GroupPage = lazy(() => import('@/pages/master/GroupPage'))
const MaterialPage = lazy(() => import('@/pages/master/MaterialPage'))
const MaterialDetailPage = lazy(() => import('@/pages/master/MaterialDetailPage'))
const CostCodePage = lazy(() => import('@/pages/master/CostCodePage'))
const LocationPage = lazy(() => import('@/pages/master/LocationPage'))
const SupplierPage = lazy(() => import('@/pages/master/SupplierPage'))
const DepartmentMasterPage = lazy(() => import('@/pages/master/DepartmentMasterPage'))
const CustomerPage = lazy(() => import('@/pages/master/CustomerPage'))
const WarehouseStockUploadPage = lazy(() => import('@/pages/stock-project/WarehouseStockUploadPage'))
const StockProjectListPage = lazy(() => import('@/pages/stock-project/StockProjectListPage'))
const StockProjectDetailPage = lazy(() => import('@/pages/stock-project/StockProjectDetailPage'))
const AssetRegisterPage = lazy(() => import('@/pages/stock-project/AssetRegisterPage'))
const RepairRequestListPage = lazy(() => import('@/pages/repair/RepairRequestListPage'))
const RepairRequestFormPage = lazy(() => import('@/pages/repair/RepairRequestFormPage'))
const ProjectListPage = lazy(() => import('@/pages/master/ProjectListPage'))
const ProjectCreateEditPage = lazy(() => import('@/pages/master/ProjectCreateEditPage'))
const ApprovalMatrix = lazy(() => import('@/pages/admin/ApprovalMatrix'))
const PermissionMatrix = lazy(() => import('@/pages/admin/PermissionMatrix'))
const StockItemListPage = lazy(() => import('@/pages/stock/StockItemListPage'))
const StockItemCreateEditPage = lazy(() => import('@/pages/stock/StockItemCreateEditPage'))
const StockInventoryPage = lazy(() => import('@/pages/stock/StockInventoryPage'))
const StockTransactionPage = lazy(() => import('@/pages/stock/StockTransactionPage'))
const BorrowListPage = lazy(() => import('@/pages/stock/BorrowListPage'))
const BorrowCreatePage = lazy(() => import('@/pages/stock/BorrowCreatePage'))
const BorrowDetailPage = lazy(() => import('@/pages/stock/BorrowDetailPage'))
const BorrowApprovalPage = lazy(() => import('@/pages/stock/BorrowApprovalPage'))
const ReservationPage = lazy(() => import('@/pages/stock/ReservationPage'))
const QRCodePage = lazy(() => import('@/pages/stock/QRCodePage'))
const GoodsReceiptSearchPage = lazy(() => import('@/pages/stock/GoodsReceiptSearchPage'))
const GoodsReceiptDetailPage = lazy(() => import('@/pages/stock/GoodsReceiptDetailPage'))
const GRNHistoryPage = lazy(() => import('@/pages/stock/GRNHistoryPage'))
const ReceivingListPage = lazy(() => import('@/pages/stock/ReceivingListPage'))
const GRNCreatePage = lazy(() => import('@/pages/stock/GRNCreatePage'))
const GRNv2ListPage = lazy(() => import('@/pages/stock/GRNv2ListPage'))
const GRNv2DetailPage = lazy(() => import('@/pages/stock/GRNv2DetailPage'))
const MaterialRequisitionListPage = lazy(() => import('@/pages/stock/MaterialRequisitionListPage'))
const MaterialRequisitionCreatePage = lazy(() => import('@/pages/stock/MaterialRequisitionCreatePage'))
const MaterialRequisitionEditPage = lazy(() => import('@/pages/stock/MaterialRequisitionEditPage'))
const MaterialRequisitionDetailPage = lazy(() => import('@/pages/stock/MaterialRequisitionDetailPage'))
const StockWhRequisitionListPage = lazy(() => import('@/pages/stock/StockWhRequisitionListPage'))
const StockWhRequisitionCreatePage = lazy(() => import('@/pages/stock/StockWhRequisitionCreatePage'))
const StockWhRequisitionDetailPage = lazy(() => import('@/pages/stock/StockWhRequisitionDetailPage'))
const StockWhRequisitionApprovalListPage = lazy(() => import('@/pages/stock/StockWhRequisitionApprovalListPage'))
const StockWhRequisitionApprovalDetailPage = lazy(() => import('@/pages/stock/StockWhRequisitionApprovalDetailPage'))
const StockWhTransferListPage = lazy(() => import('@/pages/stock/StockWhTransferListPage'))
const StockWhTransferCreatePage = lazy(() => import('@/pages/stock/StockWhTransferCreatePage'))
const StockWhTransferDetailPage = lazy(() => import('@/pages/stock/StockWhTransferDetailPage'))
const StockMovementHistoryPage = lazy(() => import('@/pages/stock/StockMovementHistoryPage'))
const ProjectStockBalancePage = lazy(() => import('@/pages/stock/ProjectStockBalancePage'))
const FinancePaymentsPage = lazy(() => import('@/pages/finance/FinancePaymentsPage'))
const FinancePaymentDetailPage = lazy(() => import('@/pages/finance/FinancePaymentDetailPage'))
const FinancePCCoverPaymentPage = lazy(() => import('@/pages/finance/FinancePCCoverPaymentPage'))
const MaterialOnSitePage = lazy(() => import('@/pages/pm/MaterialOnSitePage'))
const ProjectOverviewPage = lazy(() => import('@/pages/project-overview/ProjectOverviewPage'))
const HowToVideosPage = lazy(() => import('@/pages/howto/HowToVideosPage'))
const HowToUploadPage = lazy(() => import('@/pages/howto/HowToUploadPage'))
const ERPIssueListPage = lazy(() => import('@/pages/howto/ERPIssueListPage'))
const ERPIssueCreatePage = lazy(() => import('@/pages/howto/ERPIssueCreatePage'))
const ERPIssueDetailPage = lazy(() => import('@/pages/howto/ERPIssueDetailPage'))
const PushDevicesPage = lazy(() => import('@/pages/admin/PushDevicesPage'))
const ICProjectListPage = lazy(() => import('@/pages/ic/ICProjectListPage'))
const ICPoReceivePage = lazy(() => import('@/pages/ic/ICPoReceivePage'))
const ICPoReturnPage = lazy(() => import('@/pages/ic/ICPoReturnPage'))
const ICProjectMovementPage = lazy(() => import('@/pages/ic/ICProjectMovementPage'))
const ICProjectMovementListPage = lazy(() => import('@/pages/ic/ICProjectMovementListPage'))
const ICProjectCostTransactionPage = lazy(() => import('@/pages/ic/ICProjectCostTransactionPage'))

const LoadingFallback = () => (
  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: '100vh' }}>
    <Spin size="large" />
  </div>
)

const AppRoutes: React.FC = () => (
  <Suspense fallback={<LoadingFallback />}>
    <Routes>
      <Route path="/login" element={<LoginPage />} />
<Route path="/*" element={
        <ProtectedRoute>
          <PermissionProvider>
          <AppLayout>
            <Routes>
              <Route path="/" element={<DashboardPage />} />
              <Route path="/memo" element={
                <RequirePermission menuCode="MENU_MEMO_LIST" action="read"><MemoListPage /></RequirePermission>
              } />
              <Route path="/memo/approval" element={<MemoApprovalPage />} />
              <Route path="/memo/:id/approval-detail" element={<MemoDetailPage showApproveActions={true} />} />
              <Route path="/memo/create" element={
                <RequirePermission menuCode="MENU_MEMO_CREATE" action="write"><MemoCreateEditPage key="memo-create" /></RequirePermission>
              } />
              <Route path="/memo-pd/create" element={
                <RequirePermission menuCode="MENU_MEMO_PD_CREATE" action="write"><MemoPDCreatePage /></RequirePermission>
              } />
              <Route path="/memo-pd" element={
                <RequirePermission menuCode="MENU_MEMO_PD_LIST" action="read"><MemoPDListPage /></RequirePermission>
              } />
              <Route path="/memo-pd/product-status" element={
                <RequirePermission menuCode="MENU_MEMO_PD_STATUS" action="read"><ProductStatusPage /></RequirePermission>
              } />
              <Route path="/memo-pd/approval" element={
                <RequirePermission menuCode="MENU_MEMO_PD_APPROVAL" action="read"><MemoPDListPage approval /></RequirePermission>
              } />
              {/* opened from 2.2 (view) or 3.2 (approve): the API checks the read right of 1.2 / 2.2 / 3.2 */}
              <Route path="/memo-pd/:id" element={<MemoPDCreatePage key="pd-view" mode="view" />} />
              {/* no menu guard: the assigned approver may edit while pending; the page redirects when can_edit is false */}
              <Route path="/memo-pd/:id/edit" element={
                <MemoPDCreatePage key="pd-edit" mode="edit" />
              } />
              <Route path="/memo/:id" element={<MemoDetailPage />} />
              <Route path="/memo/:id/edit" element={<MemoCreateEditPage key="memo-edit" />} />
              <Route path="/pr/create" element={
                <RequirePermission menuCode="MENU_PR_CREATE" action="write"><PRCreatePage key="pr-create" /></RequirePermission>
              } />
              <Route path="/pr/:id/edit" element={
                <RequirePermission menuCode="MENU_PR_CREATE" action="write"><PRCreatePage key="pr-edit" /></RequirePermission>
              } />
              <Route path="/pr/status" element={
                <RequirePermission menuCode="MENU_PR_STATUS" action="read"><PRStatusPage /></RequirePermission>
              } />
              <Route path="/pr/:id" element={
                <RequirePermission menuCode="MENU_PR_STATUS" action="read" alsoMenuCodes={['MENU_PR_APPROVAL', 'MENU_PR_HISTORY']}><PRDetailPage /></RequirePermission>
              } />
              <Route path="/pr/approval" element={
                <RequirePermission menuCode="MENU_PR_APPROVAL" action="read"><PRApprovalListPage /></RequirePermission>
              } />
              <Route path="/pr/history" element={
                <RequirePermission menuCode="MENU_PR_HISTORY" action="read"><PRHistoryPage /></RequirePermission>
              } />
              <Route path="/reports/of/pr-reduce" element={
                <RequirePermission menuCode="MENU_OF_RPT_PR_REDUCE" action="read"><PRReducePage /></RequirePermission>
              } />
              <Route path="/reports/memo/reduce" element={
                <RequirePermission menuCode="MENU_MEMO_RPT_REDUCE" action="read"><MemoReducePage /></RequirePermission>
              } />
              <Route path="/po/create" element={
                <RequirePermission menuCode="MENU_PO_CREATE" action="write"><POCreatePage key="po-create" /></RequirePermission>
              } />
              <Route path="/po/:id/edit" element={
                <RequirePermission menuCode="MENU_PO_CREATE" action="edit"><POCreatePage key="po-edit" /></RequirePermission>
              } />
              <Route path="/po/status" element={
                <RequirePermission menuCode="MENU_PO_STATUS" action="read"><POStatusPage /></RequirePermission>
              } />
              <Route path="/po/history" element={
                <RequirePermission menuCode="MENU_PO_HISTORY" action="read"><POHistoryPage /></RequirePermission>
              } />
              <Route path="/po/report" element={
                <RequirePermission menuCode="MENU_PO_REPORT" action="read"><POReportPage /></RequirePermission>
              } />
              <Route path="/po/my" element={
                <RequirePermission menuCode="MENU_PO_MY" action="read"><POMyListPage /></RequirePermission>
              } />
              <Route path="/po/line-items" element={
                <RequirePermission menuCode="MENU_PO_LINE_ITEMS" action="read"><POLineItemsPage /></RequirePermission>
              } />
              <Route path="/po/cost-budget" element={
                <RequirePermission menuCode="MENU_PO_COST_BUDGET" action="read"><POCostBudgetPage /></RequirePermission>
              } />
              <Route path="/po/approval" element={<POApprovalListPage />} />
              <Route path="/po/approval/:id" element={<POApprovalDetailPage />} />
              <Route path="/work-order/list" element={
                <RequirePermission menuCode="MENU_WO_LIST" action="read"><WorkOrderListPage /></RequirePermission>
              } />
              <Route path="/work-order/create" element={
                <RequirePermission menuCode="MENU_WO_CREATE" action="write"><WorkOrderCreatePage key="wo-create" /></RequirePermission>
              } />
              <Route path="/work-order/:id/edit" element={
                <RequirePermission menuCode="MENU_WO_CREATE" action="write"><WorkOrderCreatePage key="wo-edit" /></RequirePermission>
              } />
              <Route path="/work-order/approval" element={
                <RequirePermission menuCode="MENU_WO_APPROVAL" action="read"><WorkOrderApprovalListPage /></RequirePermission>
              } />
              {/* Placed after /work-order/create and /work-order/approval so those
                  static segments aren't captured as :id, per CLAUDE.md's route
                  registration-order rule (static routes before dynamic ones). */}
              <Route path="/work-order/:id" element={
                <RequirePermission menuCode="MENU_WO_LIST" action="read"><WorkOrderDetailPage /></RequirePermission>
              } />
              {/* /work-order/:id/print intentionally not registered yet — WorkOrderPrintView
                  is paused pending work_order_print_reference.html. */}

              {/* Petty cash requisition (ใบเบิกเงินสดย่อย) — static routes (/create,
                  /approval) registered before the dynamic /:id and /:id/edit routes,
                  per CLAUDE.md's route registration-order rule. */}
              <Route path="/petty-cash/create" element={
                <RequirePermission menuCode="MENU_PETTY_CASH_CREATE" action="write"><PettyCashCreatePage key="petty-cash-create" /></RequirePermission>
              } />
              <Route path="/petty-cash/cover" element={
                <RequirePermission menuCode="MENU_PETTY_CASH_ADVANCE_CREATE" action="write"><PettyCashCoverPage /></RequirePermission>
              } />
              <Route path="/petty-cash/approval" element={
                <RequirePermission menuCode="MENU_PETTY_CASH_APPROVAL" action="read"><PettyCashApprovalListPage /></RequirePermission>
              } />
              <Route path="/petty-cash/:id/edit" element={
                <RequirePermission menuCode="MENU_PETTY_CASH_CREATE" action="edit"><PettyCashCreatePage key="petty-cash-edit" /></RequirePermission>
              } />
              <Route path="/petty-cash/:id" element={
                <RequirePermission menuCode="MENU_PETTY_CASH_LIST" action="read"><PettyCashDetailPage /></RequirePermission>
              } />
              <Route path="/petty-cash" element={
                <RequirePermission menuCode="MENU_PETTY_CASH_LIST" action="read"><PettyCashListPage /></RequirePermission>
              } />

              <Route path="/master/groups" element={<GroupPage />} />
              <Route path="/master/materials" element={<MaterialPage />} />
              <Route path="/master/materials/:code/edit" element={<MaterialDetailPage />} />
              <Route path="/master/cost-code" element={<CostCodePage />} />
              <Route path="/master/location" element={<LocationPage />} />
              <Route path="/master/supplier" element={<SupplierPage />} />
              <Route path="/master/customer" element={<CustomerPage />} />
              <Route path="/master/departments" element={
                <RequirePermission menuCode="MENU_ADMIN_DEPARTMENTS" action="read"><DepartmentMasterPage /></RequirePermission>
              } />
              {/* Memo > เอกสารแจ้งซ่อม > 5.1 บันทึกการแจ้งซ่อม (migration 076); 5.2–5.5 not built yet */}
              <Route path="/repair/requests" element={
                <RequirePermission menuCode="MENU_REPAIR_REQUEST" action="read"><RepairRequestListPage /></RequirePermission>
              } />
              <Route path="/repair/requests/new" element={
                <RequirePermission menuCode="MENU_REPAIR_REQUEST" action="write"><RepairRequestFormPage key="new" /></RequirePermission>
              } />
              <Route path="/repair/requests/:id" element={
                <RequirePermission menuCode="MENU_REPAIR_REQUEST" action="read"><RepairRequestFormPage /></RequirePermission>
              } />
              {/* IC > คลัง (Stock): 2.1 คลังโครงการ / 2.2 คลัง Fac / 2.3 คลัง Asset (migration 074) */}
              <Route path="/master/stock" element={
                <RequirePermission menuCode="MENU_IC_STOCK_PROJECT" action="read"><StockProjectListPage key="project" kind="project" /></RequirePermission>
              } />
              <Route path="/master/stock-fac" element={
                <RequirePermission menuCode="MENU_IC_STOCK_FAC" action="read"><StockProjectListPage key="fac" kind="fac" /></RequirePermission>
              } />
              <Route path="/master/stock-asset" element={
                <RequirePermission menuCode="MENU_IC_STOCK_ASSET" action="read"><AssetRegisterPage /></RequirePermission>
              } />
              <Route path="/master/warehouse-stock" element={
                <RequirePermission menuCode="MENU_MASTER_WAREHOUSE_STOCK" action="read"><WarehouseStockUploadPage /></RequirePermission>
              } />
              <Route path="/master/stock/:projectCode" element={
                <RequirePermission menuCode="master-stock" action="read"><StockProjectDetailPage /></RequirePermission>
              } />
              <Route path="/master/projects" element={<ProjectListPage />} />
              <Route path="/master/projects/create" element={<ProjectCreateEditPage key="create" />} />
              <Route path="/master/projects/:id/edit" element={<ProjectCreateEditPage key="edit" />} />
              <Route path="/admin/approval-matrix" element={
                <RequireRole roleCode="ADMIN_CENTER"><ApprovalMatrix /></RequireRole>
              } />
              <Route path="/admin/permission-matrix" element={
                <RequireRole roleCode="ADMIN_CENTER"><PermissionMatrix /></RequireRole>
              } />
              <Route path="/stock/items" element={<StockItemListPage />} />
              <Route path="/stock/items/create" element={<StockItemCreateEditPage key="create" />} />
              <Route path="/stock/items/:id/edit" element={<StockItemCreateEditPage key="edit" />} />
              <Route path="/stock/inventory" element={<StockInventoryPage />} />
              <Route path="/stock/transactions" element={<StockTransactionPage />} />
              <Route path="/stock/borrow/create" element={<BorrowCreatePage />} />
              <Route path="/stock/borrow/approval" element={<BorrowApprovalPage />} />
              <Route path="/stock/borrow/:id" element={<BorrowDetailPage />} />
              <Route path="/stock/borrow" element={<BorrowListPage />} />
              <Route path="/stock/reservations" element={<ReservationPage />} />
              <Route path="/stock/qrcode" element={<QRCodePage />} />
              <Route path="/stock/receiving/history" element={<GRNHistoryPage />} />
              <Route path="/stock/receiving/:poId" element={<GoodsReceiptDetailPage />} />
              <Route path="/stock/receiving" element={<GoodsReceiptSearchPage />} />
              {/* New two-step (draft/confirm) receiving flow — GET /po/receivable +
                  GET /po/:id/receivable-lines, mocked until backend deploys them.
                  Kept on separate paths from the legacy /stock/receiving flow above
                  since both call different backend endpoints. */}
              <Route path="/stock/receivable" element={<ReceivingListPage />} />
              <Route path="/stock/grn/create/:poId" element={<GRNCreatePage />} />
              <Route path="/stock/grn/:grnId" element={<GRNv2DetailPage />} />
              <Route path="/stock/grn" element={<GRNv2ListPage />} />
              <Route path="/stock/requisition/create" element={<MaterialRequisitionCreatePage />} />
              <Route path="/stock/requisition/:id/edit" element={<MaterialRequisitionEditPage />} />
              <Route path="/stock/requisition/:id" element={<MaterialRequisitionDetailPage />} />
              <Route path="/stock/requisition" element={<MaterialRequisitionListPage />} />

              {/* Warehouse Stock Transfer module — new `stock_transfer` table, distinct from the
                  Material Requisition module above (/stock/requisition/*, backed by /borrow).
                  Routed under /stock/wh-requisition and /stock/wh-transfer to avoid colliding
                  with that existing feature — see conversation decision. */}
              <Route path="/stock/wh-requisition/create" element={
                <RequirePermission menuCode="MENU_WH_REQUISITION" action="write"><StockWhRequisitionCreatePage /></RequirePermission>
              } />
              <Route path="/stock/wh-requisition/:id" element={
                <RequirePermission menuCode="MENU_WH_REQUISITION" action="read"><StockWhRequisitionDetailPage /></RequirePermission>
              } />
              <Route path="/stock/wh-requisition" element={
                <RequirePermission menuCode="MENU_WH_REQUISITION" action="read"><StockWhRequisitionListPage /></RequirePermission>
              } />
              {/* Dedicated review/approve entry point, separate from /stock/wh-requisition above.
                  Path confirmed against menu.menu_path for MENU_WH_REQUISITION_APPROVAL. */}
              <Route path="/stock/wh-requisition-approval/:id" element={
                <RequirePermission menuCode="MENU_WH_REQUISITION_APPROVAL" action="read"><StockWhRequisitionApprovalDetailPage /></RequirePermission>
              } />
              <Route path="/stock/wh-requisition-approval" element={
                <RequirePermission menuCode="MENU_WH_REQUISITION_APPROVAL" action="read"><StockWhRequisitionApprovalListPage /></RequirePermission>
              } />
              <Route path="/stock/wh-transfer/create" element={
                <RequirePermission menuCode="MENU_STOCK_WH_TRANSFER" action="write"><StockWhTransferCreatePage /></RequirePermission>
              } />
              <Route path="/stock/wh-transfer/:id" element={
                <RequirePermission menuCode="MENU_STOCK_WH_TRANSFER" action="read"><StockWhTransferDetailPage /></RequirePermission>
              } />
              <Route path="/stock/wh-transfer" element={
                <RequirePermission menuCode="MENU_STOCK_WH_TRANSFER" action="read"><StockWhTransferListPage /></RequirePermission>
              } />
              {/* Path confirmed against menus.menu_path for menu_id=50 (MENU_WH_REQUISITION_HISTORY)
                  — the sidebar navigates via menu.menu_path from the API, not a hardcoded string,
                  so this route must match that DB value exactly or the link 404s into the "*"
                  catch-all and lands on the dashboard. */}
              <Route path="/stock/wh-requisition-history" element={
                <RequirePermission menuCode="MENU_WH_REQUISITION_HISTORY" action="read"><StockMovementHistoryPage /></RequirePermission>
              } />
              <Route path="/stock/project-balance" element={
                <RequirePermission menuCode="MENU_STOCK_PROJECT_BALANCE" action="read"><ProjectStockBalancePage /></RequirePermission>
              } />
              <Route path="/finance/payments" element={
                <RequirePermission menuCode="MENU_FINANCE_PAYMENTS" action="read"><FinancePaymentsPage /></RequirePermission>
              } />
              <Route path="/finance/payments/cover/:coverId" element={
                <RequirePermission menuCode="MENU_FINANCE_PAYMENTS" action="read"><FinancePCCoverPaymentPage /></RequirePermission>
              } />
              <Route path="/finance/payments/:docType/:docId" element={
                <RequirePermission menuCode="MENU_FINANCE_PAYMENTS" action="read"><FinancePaymentDetailPage /></RequirePermission>
              } />
              {/* How To use — tutorial videos. Videos page: any role granted MENU_HOWTO_VIDEOS (each section is then
                  filtered by its own menu permission on the API). Upload page: MENU_HOWTO_UPLOAD. */}
              <Route path="/howto" element={<Navigate to="/howto/videos" replace />} />
              <Route path="/howto/videos" element={
                <RequirePermission menuCode="MENU_HOWTO_VIDEOS" action="read"><HowToVideosPage /></RequirePermission>
              } />
              <Route path="/howto/upload" element={
                <RequirePermission menuCode="MENU_HOWTO_UPLOAD" action="read"><HowToUploadPage /></RequirePermission>
              } />
              {/* ใบแจ้งปัญหาการใช้งาน ERP. The detail page has no menu guard: the API lets the reporter, the assigned
                  approver (NEW_MODULE, who may not hold the menu) and admins open it. */}
              <Route path="/howto/issues" element={
                <RequirePermission menuCode="MENU_ERP_ISSUE" action="read"><ERPIssueListPage /></RequirePermission>
              } />
              <Route path="/howto/issues/new" element={
                <RequirePermission menuCode="MENU_ERP_ISSUE" action="write"><ERPIssueCreatePage /></RequirePermission>
              } />
              <Route path="/howto/issues/:id" element={<ERPIssueDetailPage />} />
              {/* Administration › จัดการใบแจ้งปัญหา ERP: read = every ticket; status / reply / files need update (checked by the API). */}
              <Route path="/admin/push-devices" element={
                <RequirePermission menuCode="MENU_ADMIN_PUSH_DEVICES" action="read"><PushDevicesPage /></RequirePermission>
              } />
              <Route path="/admin/erp-issues" element={
                <RequirePermission menuCode="MENU_ERP_ISSUE_ADMIN" action="read"><ERPIssueListPage admin /></RequirePermission>
              } />
              <Route path="/admin/erp-issues/:id" element={
                <RequirePermission menuCode="MENU_ERP_ISSUE_ADMIN" action="read"><ERPIssueDetailPage /></RequirePermission>
              } />
              <Route path="/pm/material-on-site" element={
                <RequirePermission menuCode="MENU_PM_MATERIAL_ON_SITE" action="read"><MaterialOnSitePage /></RequirePermission>
              } />
              <Route path="/project-overview" element={
                <RequirePermission menuCode="MENU_PROJECT_OVERVIEW" action="read"><ProjectOverviewPage /></RequirePermission>
              } />
              {/* Inventory Control (IC) module. /ic/projects is the only entry point —
                  PO Receive/Return require a projectId picked from that list, so their
                  routes are only reachable via navigation from ICProjectListPage (the
                  pages themselves redirect back to /ic/projects if the id is missing/invalid). */}
              <Route path="/ic/projects" element={
                <RequirePermission menuCode="MENU_IC_PROJECT" action="read"><ICProjectListPage /></RequirePermission>
              } />
              <Route path="/ic/projects/:projectId/po-receive" element={
                <RequirePermission menuCode="MENU_IC_PO_RECEIVE" action="read"><ICPoReceivePage /></RequirePermission>
              } />
              <Route path="/ic/projects/:projectId/po-return" element={
                <RequirePermission menuCode="MENU_IC_PO_RETURN" action="read"><ICPoReturnPage /></RequirePermission>
              } />
              <Route path="/ic/projects/:projectCode/movement/create" element={
                <RequirePermission menuCode="MENU_IC_PROJECT" action="read"><ICProjectMovementPage /></RequirePermission>
              } />
              <Route path="/ic/projects/:projectCode/movement/:movementId" element={
                <RequirePermission menuCode="MENU_IC_PROJECT" action="read"><ICProjectMovementPage /></RequirePermission>
              } />
              <Route path="/ic/projects/:projectCode/movements" element={
                <RequirePermission menuCode="MENU_IC_PROJECT" action="read"><ICProjectMovementListPage /></RequirePermission>
              } />
              <Route path="/ic/projects/:projectCode/cost-transactions" element={
                <RequirePermission menuCode="MENU_IC_PROJECT" action="read"><ICProjectCostTransactionPage /></RequirePermission>
              } />
              <Route path="/system/config" element={
                <RequireRole roleCode="ADMIN_CENTER"><SystemConfigPage /></RequireRole>
              } />
              <Route path="/system/users" element={
                <RequireRole roleCode="ADMIN_CENTER"><UsersPage /></RequireRole>
              } />
              <Route path="/system/roles" element={
                <RequireRole roleCode="ADMIN_CENTER"><RolesPage /></RequireRole>
              } />
              <Route path="/system/menus" element={
                <RequireRole roleCode="ADMIN_CENTER"><MenusPage /></RequireRole>
              } />
              <Route path="/system/permissions" element={
                <RequireRole roleCode="ADMIN_CENTER"><PermissionsPage /></RequireRole>
              } />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </AppLayout>
          </PermissionProvider>
        </ProtectedRoute>
      } />
    </Routes>
  </Suspense>
)

const App: React.FC = () => (
  <Provider store={store}>
    <ConfigProvider theme={antdTheme} locale={thTH}>
      <AntApp>
        <BrowserRouter basename={ROUTER_BASENAME}>
          <AppRoutes />
        </BrowserRouter>
      </AntApp>
    </ConfigProvider>
  </Provider>
)

export default App
