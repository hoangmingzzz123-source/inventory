import { useState } from "react"
import { ArrowDown, ArrowUpRight, GitFork, Network } from "lucide-react"

type Destination = { id: string; label: string; group?: string }
type Props = { destinations: Destination[]; onNavigate: (id:string)=>void; vi: boolean }

// Links describe business relationships, including manual handoffs.
const links: [string,string,string,string][] = [
  ["categories","products","Nhóm hàng và giá mặc định","Category and defaults"],
  ["brands","products","Thương hiệu","Brand"],
  ["units","products","Đơn vị tính","Unit of measure"],
  ["categories","quotations","Dòng báo giá","Quote lines"],
  ["products","quotations","SKU phân bổ","Allocated SKUs"],
  ["customers","quotations","Bên nhận báo giá","Recipient"],
  ["warehouses","quotations","Kho thực hiện","Fulfillment location"],
  ["settings","quotations","Mẫu, công ty, điều khoản","Template and terms"],
  ["quotations","purchase-orders","Phần cần mua thêm","Shortfall"],
  ["quotations","delivery","Giao hàng đã phân bổ","Allocated items"],
  ["quotations","stock-balance","Giữ hàng khả dụng","Reservations"],
  ["customers","sales-orders","Người mua","Buyer"],
  ["sales-orders","delivery","Hàng cần xuất","Items to ship"],
  ["suppliers","purchase-orders","Bên bán","Vendor"],
  ["products","purchase-orders","Hàng đặt mua","Order lines"],
  ["warehouses","purchase-orders","Kho nhận hàng","Receiving location"],
  ["purchase-orders","goods-receipt","Nhận hàng theo đơn","Receive against order"],
  ["goods-receipt","purchase-return","Trả hàng đã nhập","Return received goods"],
  ["goods-receipt","stock-ledger","Tăng tồn","Stock in"],
  ["purchase-return","stock-ledger","Giảm tồn","Stock out"],
  ["delivery","stock-ledger","Xuất hàng hoặc hoàn trả","Dispatch or return"],
  ["delivery","invoices","Lập hóa đơn","Billing"],
  ["invoices","receivable","Khoản chưa thu","Outstanding amount"],
  ["receivable","customer-receipt","Thu theo hóa đơn","Collect payment"],
  ["purchase-orders","payable","Số tiền còn nợ","Amount owed"],
  ["payable","supplier-payment","Chi theo đơn mua","Pay supplier"],
  ["customer-receipt","cashbook","Dòng tiền vào","Cash in"],
  ["supplier-payment","cashbook","Dòng tiền ra","Cash out"],
  ["warehouses","transfer","Kho đi và kho đến","Source and destination"],
  ["adjustment","stock-ledger","Chênh lệch kiểm kê","Count variance"],
  ["transfer","stock-ledger","Xuất và nhập đối ứng","Paired movements"],
  ["stock-ledger","stock-balance","Cộng trừ nhập xuất","Net movement"],
  ["stock-balance","notifications","Cảnh báo tồn thấp","Low stock"],
  ["stock-balance","dashboard","Tồn kho và cảnh báo","Stock overview"],
  ["invoices","dashboard","Doanh thu","Revenue"],
  ["stock-ledger","reports","Nhập xuất tồn","Stock reports"],
  ["cashbook","reports","Báo cáo quỹ","Cash reports"],
  ["invoices","reports","Doanh thu và công nợ","Revenue and balances"],
  ["purchase-orders","reports","Tổng hợp mua hàng","Purchase totals"],
  ["roles","users","Phân quyền","Access rights"],
  ["users","audit-logs","Người thao tác","Account activity"],
  ["face-admin","quotations","Xác thực khi xuất","Export verification"],
  ["face-admin","settings","Xác thực khi lưu","Save verification"],
  ["system-demo","user-guide","Thực hành quy trình","Practice workflows"],
  ["user-guide","dashboard","Tra cứu và điều hướng","Navigation"],
]

export default function SidebarMap({ destinations, onNavigate, vi }: Props) {
  const [selected,select] = useState("quotations")
  const labels = new Map(destinations.map(d => [d.id,d.label]))
  const visible = links.filter(([from,to]) => labels.has(from) && labels.has(to))
  const current = labels.has(selected) ? selected : visible[0]?.[0] ?? "dashboard"
  function branch(input:boolean) {
    const edges = visible.filter(([from,to]) => current === (input ? to : from))
    if (!edges.length) return null
    return <div className="space-y-2">
      <p className="text-center text-xs font-semibold text-slate-500">{input ? (vi?"Dữ liệu và chức năng liên quan":"Inputs") : (vi?"Nơi sử dụng tiếp theo":"Used by")}</p>
      <div className="grid max-h-64 gap-2 overflow-auto sm:grid-cols-2">
        {edges.map(([from,to,note,en]) => {
          const id = input ? from : to
          return <button key={id} onClick={()=>select(id)} className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white p-3 text-left hover:border-blue-400 hover:shadow-sm">
            <GitFork size={16} className={input?"text-blue-600":"text-teal-600"}/>
            <span><b className="block text-sm">{labels.get(id)}</b><span className="text-xs text-slate-500">{vi?note:en}</span></span>
          </button>
        })}
      </div>
    </div>
  }
  const before = branch(true), after = branch(false)
  const arrow = <ArrowDown className="mx-auto my-2 text-blue-500" size={20}/>
  return <div className="space-y-4">
    <h2 className="flex items-center gap-2 font-semibold"><Network size={18}/>{vi?"Sơ đồ quan hệ sidebar":"Sidebar relationships"}</h2>
    <select className="h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm" value={current} aria-label={vi?"Chọn chức năng":"Select a screen"} onChange={e=>select(e.target.value)}>
      {destinations.map(d=><option key={d.id} value={d.id}>{d.group ? d.group+" / " : ""}{d.label}</option>)}
    </select>
    <p className="text-xs leading-5 text-slate-500">{vi?"Chọn một ô để xem các liên kết của nó. Bấm ô xanh ở giữa để mở màn hình. Chỉ hiển thị chức năng bạn có quyền truy cập.":"Select a node to explore its links. Open the blue node to visit the screen. Only accessible screens are shown."}</p>
    <div key={current} className="enter-panel rounded-2xl bg-slate-50 p-3">
      {before}{before && arrow}
      <button className="brand-band mx-auto flex min-h-14 w-full max-w-xs items-center justify-center gap-2 rounded-xl p-3 font-semibold text-white" onClick={()=>onNavigate(current)}>{labels.get(current)}<ArrowUpRight size={18}/></button>
      {after && arrow}{after}
      {!before && !after && <p className="p-3 text-center text-sm">{vi?"Không có liên kết khác trong phạm vi quyền của bạn.":"No other accessible links."}</p>}
    </div>
  </div>
}
