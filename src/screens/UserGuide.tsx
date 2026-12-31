import SidebarMap from "../components/SidebarMap"
import { useState } from "react"
import { ArrowDown, ArrowLeftRight, ArrowUpRight, BarChart3, BookOpen, CheckCircle2, ChevronDown, ClipboardList, CreditCard, FileText, Package, Search, ShieldCheck, ShoppingCart, Truck, Warehouse } from "lucide-react"
import { useLang } from "../i18n/LangContext"
import { normalizeSearch } from "../lib/displayLabel"

type GuideProps = {
  canAccess: (screen: string) => boolean
  onNavigate: (screen: string) => void
  destinations: { id: string; label: string }[]
}

export default function UserGuide({ canAccess, onNavigate, destinations }: GuideProps) {
  const { lang } = useLang()
  const vi = lang === "vi"
  const [mapMode, setMapMode] = useState(false)
  const [detailed, setDetailed] = useState(false)
  const [search, setSearch] = useState("")
  const query = normalizeSearch(search)
  const topics = [
  { icon: <Package size={17} />, title: vi ? "1. Dữ liệu gốc" : "1. Master data", items: vi ? ["Tạo danh mục, hãng và đơn vị trước khi tạo sản phẩm.", "Trong Danh mục → Nhập file, để trống mã để tự cấp. Kiểm tra mã và xác nhận đơn vị tính mới trước khi nhập.", "Nếu 0.1 có nghĩa là VAT 10%, chọn Nhân 100. Nếu có lỗi, tải CSV để tìm dòng cần sửa trong file gốc.", "Khi sửa danh mục, chọn một NCC hoặc dùng Thêm NCC rồi lưu danh mục. Khi nhập file, có thể điền Mã NCC đã có. Mở Nhà cung cấp → Xem danh mục để kiểm tra.", "Khai báo kho để sử dụng khi nhập hoặc chuyển kho.", "Tạo khách hàng và nhà cung cấp với đầy đủ thông tin liên hệ."] : ["Create categories, brands, and units before products.", "Under Categories → Import, leave codes blank to generate them. Review codes and confirm any new units.", "Choose Multiply by 100 if 0.1 means 10% VAT. Download errors as CSV to locate rows in the original file.", "Select or create a supplier and save the category. Imports accept an optional existing supplier code. Use Suppliers → View categories to check the link.", "Set up warehouses for receiving and transfers.", "Create customers and suppliers with complete contact details."], screens: ["categories", "units", "products", "warehouses", "customers", "suppliers"] },
  { icon: <FileText size={17} />, title: vi ? "2. Báo giá và bán hàng" : "2. Quotations and sales", items: vi ? ["Chọn khách hàng và kho hoặc tạo ngay trên báo giá bằng nút Lưu và chọn. Nhập khối lượng theo đơn vị bán. NCC của danh mục chưa ràng buộc việc mua hàng.", "Sau khi khách chấp thuận, phân bổ đủ từng danh mục vào tồn hiện có hoặc hàng cần nhập. Hệ thống tạo một PO cho mỗi nhà cung cấp.", "Duyệt và nhận đủ mọi PO. có thể nhận từng phần. Chỉ khi nhận đủ, báo giá mới chuyển sang Chờ giao hàng. Nhận hàng mới tạo tồn kho và reservation.", "Hủy báo giá sẽ giải phóng reservation và hủy PO còn mở. hàng đã nhận vẫn ở kho. Chọn Giao hàng sau khi đủ PO để xuất kho, chốt giá vốn FIFO/Bình quân và tạo hóa đơn.", "PDF/Excel khách hàng không hiển thị giá vốn."] : ["Select or create a customer and warehouse in the quotation. Enter the quantity in sales units. The category supplier does not commit a purchase.", "After acceptance, allocate every category exactly across existing stock and items to purchase. The system creates one PO per supplier.", "Approve and fully receive every PO. partial receipts are supported. Only then does the quotation move to Awaiting Delivery. Stock and reservations are created by actual receipts.", "Cancelling releases reservations and cancels open POs. received goods remain on hand. Deliver only after all POs are complete to issue inventory, finalize FIFO/average COGS, and create the invoice.", "Customer exports hide cost data."], screens: ["quotations", "delivery", "invoices"] },
  { icon: <ShoppingCart size={17} />, title: vi ? "3. Mua hàng và nhập kho" : "3. Purchasing and receiving", items: vi ? ["Tạo đơn mua hàng (PO) với nhà cung cấp, kho và chi tiết sản phẩm.", "Duyệt PO rồi chọn Nhận hàng. nhập số lượng và đơn giá thực tế của lần nhận, có thể khác PO.", "Mỗi lần nhận tạo một lớp giá vốn riêng. Sản phẩm theo lô bắt buộc có số lô. có thể ghi ngày sản xuất và hạn sử dụng.", "Chọn FIFO hoặc Bình quân di động tại Cài đặt công ty. tồn kho, điều chuyển và giá vốn bán hàng sẽ dùng cùng phương pháp."] : ["Create a PO with supplier, warehouse, and product lines.", "Approve it and choose Receive Goods. enter the actual quantity and receipt cost, which may differ from the PO.", "Every receipt creates a separate cost layer. Batch-tracked products require a batch number and may record manufacture and expiry dates.", "Choose FIFO or Moving Average in Company Settings. inventory valuation, transfers, and sales COGS use the same method."], screens: ["purchase-orders", "goods-receipt", "purchase-return"] },
  { icon: <BarChart3 size={17} />, title: vi ? "4. Dashboard và báo cáo" : "4. Dashboard and reports", items: vi ? ["Dashboard hiển thị dữ liệu thật theo công ty sau khi đăng nhập.", "Dùng tồn kho hiện tại và sổ kho để kiểm tra số lượng.", "Chọn 10, 20 hoặc 50 dòng ở bảng có phân trang. Với danh mục, cuộn xuống hoặc bấm Tải thêm.", "Tệp Excel và CSV chứa cả các trang khớp bộ lọc. Trong chi tiết báo cáo, chọn In / PDF rồi chọn Lưu dưới dạng PDF."] : ["After login, Dashboard shows live data for the active organization.", "Use stock balance and ledger to verify quantities.", "Choose 10, 20 or 50 rows where available. Scroll or use Load more for catalogs.", "Excel and CSV exports cover all matching pages. Select Print / PDF in report details and choose Save as PDF."], screens: ["dashboard", "reports", "stock-balance", "stock-ledger"] },
  { icon: <ArrowLeftRight size={17} />, title: vi ? "5. Điều chỉnh, chuyển kho và trả hàng" : "5. Adjustments, transfers, and returns", items: vi ? ["Điều chỉnh ghi nhận phần chênh lệch giữa tồn thực tế và sổ kho.", "Chuyển kho tạo đồng thời một dòng xuất và một dòng nhập có cùng tham chiếu.", "Dùng đảo phiếu hoặc phiếu trả để giữ nguyên lịch sử thay vì xóa chứng từ đã hoàn tất."] : ["Adjustments record the difference between physical and ledger stock.", "Transfers create matching outbound and inbound movements under one reference.", "Use reversals or returns to preserve history instead of deleting completed documents."], screens: ["adjustment", "transfer", "purchase-return"] },
  { icon: <CreditCard size={17} />, title: vi ? "6. Công nợ và dòng tiền" : "6. Balances and cash flow", items: vi ? ["Phiếu giao hàng tạo hóa đơn và công nợ khách hàng tương ứng.", "Ghi nhận thu hoặc chi từ đúng chứng từ nguồn. hệ thống không cho vượt số dư còn lại.", "Đối chiếu phải thu, phải trả và sổ quỹ trong màn hình Tài chính và Báo cáo."] : ["A delivery creates its linked invoice and customer balance.", "Record receipts or payments against the source document. amounts cannot exceed the outstanding balance.", "Reconcile receivables, payables, and the cash book from Finance and Reports."], screens: ["receivable", "payable", "customer-receipt", "supplier-payment", "cashbook"] },
  { icon: <ShieldCheck size={17} />, title: vi ? "7. Người dùng, quyền và kiểm toán" : "7. Users, permissions, and audit", items: vi ? ["Quản trị viên tạo liên kết mời theo email và vai trò. liên kết hết hạn sau 7 ngày.", "Cấu hình quyền xem, tạo, sửa, xóa, duyệt và xuất dữ liệu theo từng vai trò.", "Theo dõi thay đổi nghiệp vụ trong Nhật ký kiểm toán. không chia sẻ tài khoản giữa nhiều người."] : ["Administrators create email- and role-bound invitation links that expire after 7 days.", "Configure view, create, update, delete, approve, and export permissions for each role.", "Review business changes in Audit Logs and never share accounts between people."], screens: ["users", "roles", "audit-logs"] },
  { icon: <ShieldCheck size={17} />, title: vi ? "8. Xác thực khuôn mặt (demo)" : "8. Face verification demo", items: vi ? ["Admin chọn Quản trị → Xác thực khuôn mặt, nhập họ tên và chức vụ, xác nhận đồng ý rồi đăng ký bằng camera. Nhìn thẳng, nghiêng đầu lần lượt theo hai hướng và trở lại nhìn thẳng.", "Khi xuất báo giá hoặc lưu thông tin công ty, mặc định báo giá, chọn người xác thực. Nhìn thẳng và giữ mặt trong khung sáng rõ. Hệ thống tự kiểm tra nhiều khung hình. Chỉ nghiêng đầu khi có hướng dẫn bổ sung.", "Nếu không có camera, quét QR trên điện thoại trong 3 phút. Giữ cửa sổ gốc mở. Điện thoại không cần đăng nhập.", "Admin xem lịch sử hoặc thu hồi mẫu tại màn hình đăng ký. Thu hồi người cuối cùng sẽ tắt bản demo."] : ["Admin enrolls a consenting employee by name, title and camera. Face the camera, tilt both ways as prompted, then face forward.", "For quotation exports and settings changes, select a verifier and look straight at the camera. Only tilt when prompted for an extra check.", "Scan the QR within 3 minutes without logging in on the phone.", "Admins can view history and revoke templates. Removing the last one turns off the demo."], screens: ["face-admin","settings","quotations"] },
  ]
  const matches = topics.filter(topic => normalizeSearch([topic.title, ...topic.items].join(" ")).includes(query))

  function step(id: string, Icon: typeof Package, label: string, note: string) {
    const available = canAccess(id)
    return (
      <button type="button" disabled={!available} onClick={() => onNavigate(id)}
        className="flow-step flex w-full items-center gap-3 rounded-xl border border-slate-200 bg-white p-3 text-left enabled:hover:border-blue-400 enabled:hover:shadow-sm">
        <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-blue-50 text-blue-600"><Icon size={18} /></span>
        <span className="min-w-0 flex-1">
          <strong className="block text-sm text-slate-800">{label}</strong>
          {detailed && <span className="mt-1 block text-[13px] leading-5 text-slate-600">{note}</span>}
        </span>
        {available && <ArrowUpRight size={15} className="shrink-0 text-slate-400" />}
      </button>
    )
  }
  const arrow = <ArrowDown aria-hidden size={18} className="mx-auto my-1 text-slate-400" />
  return (
    <div className="mx-auto max-w-[1440px] space-y-5 p-3 sm:p-6">
      <div className="brand-band flex items-center gap-4 rounded-2xl p-5 text-white sm:p-6">
        <BookOpen className="shrink-0" size={30} />
        <div><h1 className="text-xl font-bold">{vi ? "Hướng dẫn sử dụng" : "User guide"}</h1>
          <p className="mt-1 text-sm text-blue-100">{vi ? "Chọn bước có mũi tên để mở chức năng tương ứng." : "Select a step with an arrow to open its screen."}</p>
        </div>
      </div>
      <div className="grid items-start gap-4 xl:grid-cols-[1.2fr_1fr]">
        <button className="xl:hidden flex items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white p-3 text-sm font-semibold text-blue-600"
          onClick={() => document.querySelector<HTMLInputElement>("#guide-topics input")?.focus()}>
          <Search size={16} />{vi ? "Tra cứu theo nghiệp vụ" : "Browse topics"}
        </button>
        <section className="rounded-2xl border border-slate-200 bg-white p-3 sm:p-5">
          <div className="mb-4 grid grid-cols-2 gap-1 rounded-xl bg-slate-100 p-1">
            {[false,true].map(mode => <button key={String(mode)} aria-pressed={mode===mapMode} onClick={()=>setMapMode(mode)}
              className="min-h-10 rounded-lg px-2 text-xs font-semibold text-slate-600 aria-pressed:bg-white aria-pressed:text-blue-700 aria-pressed:shadow-sm">
              {mode ? (vi?"Liên kết sidebar":"Sidebar map") : (vi?"Luồng nghiệp vụ":"Workflow")}
            </button>)}
          </div>
          {mapMode ? <SidebarMap destinations={destinations} onNavigate={onNavigate} vi={vi}/> : <>
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <h2 className="font-semibold">{vi ? "Sơ đồ luồng hệ thống" : "System workflow"}</h2>
            <div className="flex rounded-xl bg-slate-100 p-1">
              {[false, true].map(mode => <button key={String(mode)} aria-pressed={mode === detailed} onClick={() => setDetailed(mode)}
                className="h-9 rounded-lg px-3 text-xs font-semibold text-slate-600 aria-pressed:bg-blue-600 aria-pressed:text-white">
                {mode ? (vi ? "Chi tiết" : "Details") : (vi ? "Ngắn gọn" : "Overview")}
              </button>)}
            </div>
          </div>
          <div key={String(detailed)} className="enter-panel">
            {step("products", ClipboardList, vi ? "Thiết lập dữ liệu gốc" : "Set up master data", vi ? "Khai báo kho, đơn vị, danh mục, sản phẩm, khách hàng và nhà cung cấp." : "Set up warehouses, units, categories, products, customers and suppliers.")}
            {arrow}
            {step("quotations", FileText, vi ? "Báo giá và phân bổ" : "Quote and allocate", vi ? "Chọn kho thực hiện, gửi báo giá và ghi nhận phản hồi. Chỉ phân bổ khi khách đã chấp thuận. Nếu bị từ chối, dừng tại đây." : "Select the warehouse and send the quote. Allocate only after acceptance. Stop if rejected.")}
            {arrow}
            <p className="text-center text-sm font-semibold">{vi ? "Kho đã đủ hàng khả dụng?" : "Enough available stock?"}</p>
            <div className="flow-fork grid gap-3 sm:grid-cols-2">
              <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/5 p-2">
                <h3 className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-emerald-600"><CheckCircle2 size={14} />{vi ? "Đủ hàng" : "In stock"}</h3>
                {step("stock-balance", Warehouse, vi ? "Giữ hàng tại kho" : "Reserve stock", vi ? "Phân bổ SKU có sẵn trên báo giá. Kiểm tra lượng đã giữ và còn khả dụng trong Tồn kho hiện tại." : "Allocate existing SKUs on the quote. Check reserved and available quantities in Stock Balance.")}
              </div>
              <div className="rounded-xl border border-amber-500/25 bg-amber-500/5 p-2">
                <h3 className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-amber-600"><ShoppingCart size={14} />{vi ? "Thiếu hàng" : "Shortage"}</h3>
                {step("purchase-orders", ShoppingCart, vi ? "Duyệt đơn mua" : "Approve purchases", vi ? "Chọn nhà cung cấp cho phần thiếu khi phân bổ. Duyệt từng đơn mua được tạo." : "Assign suppliers to the shortfall and approve each generated purchase order.")}
                {arrow}
                {step("purchase-orders", Package, vi ? "Nhận đủ hàng" : "Receive all items", vi ? "Chọn Nhận hàng trên đơn mua. Có thể nhận nhiều lần. Kiểm tra tất cả đơn đã nhận đủ." : "Choose Receive on the purchase order. Partial receipts are allowed. Complete every order.")}
              </div>
            </div>
            {arrow}
            {step("quotations", Truck, vi ? "Giao hàng và xuất kho" : "Deliver and issue stock", vi ? "Khi báo giá ở trạng thái Chờ giao hàng, kiểm tra phân bổ rồi chọn Giao hàng. Hệ thống tạo phiếu giao và hóa đơn." : "Once awaiting delivery, verify allocations and deliver the quote to create the delivery note and invoice.")}
            {arrow}
            {step("receivable", CreditCard, vi ? "Thu tiền và đối chiếu công nợ" : "Collect and reconcile", vi ? "Đối chiếu hóa đơn với số còn phải thu. Ghi nhận khoản thu theo chứng từ gốc và kiểm tra sổ quỹ." : "Match the invoice to the outstanding balance. Record the payment and check the cash book.")}
            {arrow}
            {step("reports", BarChart3, vi ? "Kiểm tra báo cáo" : "Review reports", vi ? "Lọc theo kỳ, kho và sản phẩm để kiểm tra tồn cuối và doanh thu." : "Filter by date, warehouse and product to review closing stock and revenue.")}
          </div>
          </>}
        </section>
        <section id="guide-topics" className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5">
          <h2 className="font-semibold">{vi ? "Tra cứu theo nghiệp vụ" : "Browse topics"}</h2>
          <label className="my-4 flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 focus-within:border-blue-500">
            <Search size={17} className="text-slate-500" />
            <input type="search" aria-label={vi ? "Tìm hướng dẫn" : "Search guide"} value={search} onChange={event => setSearch(event.target.value)}
              placeholder={vi ? "Tìm theo từ khóa, ví dụ chuyển kho" : "Search topics, e.g. transfers"}
              className="h-11 min-w-0 flex-1 bg-transparent text-sm outline-none" />
          </label>
          {matches.map(topic => (
            <details key={topic.title + query} open={!!query} className="group border-t border-slate-200">
              <summary className="flex cursor-pointer list-none items-center gap-2 py-4 text-sm font-medium">
                <span className="text-blue-600">{topic.icon}</span>{topic.title}
                <ChevronDown size={16} className="ml-auto transition-transform group-open:rotate-180" />
              </summary>
              <ol className="ml-5 list-decimal space-y-2 text-[13px] leading-5 text-slate-600">
                {topic.items.map(item => <li key={item}>{item}</li>)}
              </ol>
              <div className="my-3 flex flex-wrap gap-2">
                {destinations.filter(item => topic.screens.includes(item.id)).map(item =>
                  <button key={item.id} onClick={() => onNavigate(item.id)} className="flex items-center gap-1 rounded-lg bg-blue-50 px-3 py-2 text-xs font-medium text-blue-700">{item.label}<ArrowUpRight size={13} /></button>)}
              </div>
            </details>
          ))}
          {!matches.length && <p role="status" className="text-sm text-slate-500">{vi ? "Không có kết quả. Hãy thử từ khóa ngắn hơn." : "No results. Try a shorter phrase."}</p>}
        </section>
      </div>
    </div>
  )
}
