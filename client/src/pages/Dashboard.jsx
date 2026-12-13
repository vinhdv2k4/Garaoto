import { useState } from 'react';
import { Link } from 'react-router-dom';
import { fmt, fmtQty, monthRange, vnDate, STATUS_NAMES } from '../api.js';
import { useAuth } from '../auth.jsx';
import { DateRange, Loading, useFetch } from '../components/ui.jsx';
import Icon from '../components/Icon.jsx';

function Tile({ label, value, sub, to, icon }) {
  const body = (
    <>
      <div className="tile-top"><div className="tile-label">{label}</div>{icon && <span className="tile-ico"><Icon name={icon} size={20} /></span>}</div>
      <div className="tile-value">{value}</div>
      {sub && <div className="tile-sub">{sub}</div>}
    </>
  );
  return to ? <Link className="tile" to={to}>{body}</Link> : <div className="tile">{body}</div>;
}

/** Cot doanh thu theo ngay — 1 chuoi, 1 mau, tooltip khi re chuot */
function DailyBars({ data }) {
  const [hover, setHover] = useState(null);
  if (!data.length) return <div className="empty">Chưa có phát sinh trong kỳ</div>;
  const max = Math.max(...data.map((d) => d.revenue), 1);
  return (
    <div className="bars-wrap">
      <div className="bars" onMouseLeave={() => setHover(null)}>
        {data.map((d, i) => (
          <div key={d.date} className="bar-slot" onMouseEnter={() => setHover(i)}>
            <div className="bar" style={{ height: `${(d.revenue / max) * 100}%` }} />
          </div>
        ))}
      </div>
      <div className="bars-axis">
        <span>{vnDate(data[0].date)}</span>
        <span>Cao nhất: {fmt(max)}</span>
        <span>{vnDate(data[data.length - 1].date)}</span>
      </div>
      {hover !== null && (
        <div className="bar-tip" style={{ left: `${((hover + 0.5) / data.length) * 100}%` }}>
          <b>{vnDate(data[hover].date)}</b>
          <div>Doanh thu: {fmt(data[hover].revenue)}</div>
          <div>Thu tiền: {fmt(data[hover].collected)}</div>
        </div>
      )}
    </div>
  );
}

export default function Dashboard() {
  const { user, can } = useAuth();
  const [rg, setRg] = useState(monthRange());
  const { data: d, error } = useFetch(`/dashboard?from=${rg.from}&to=${rg.to}`);
  const mgr = can('owner', 'accountant');

  return (
    <div className="page">
      <div className="page-head">
        <div><div className="kicker">Tổng quan xưởng</div><h2>Xin chào, {user.full_name}</h2></div>
        <DateRange value={rg} onChange={setRg} />
      </div>
      {!d ? <Loading error={error} /> : (
        <>
          <div className="tiles">
            {mgr && <Tile icon="money" label="Doanh thu trong kỳ" value={fmt(d.revenue)} sub="Tổng phát sinh nợ của khách" to="/ledger" />}
            {mgr && <Tile icon="check" label="Đã thu trong kỳ" value={fmt(d.collected)} to="/ledger" />}
            {mgr && <Tile icon="wallet" label="Công nợ phải thu" value={fmt(d.receivable)} sub={`đến ${vnDate(d.to)}`} to="/ledger" />}
            {mgr && <Tile icon="box" label="Giá trị tồn kho" value={fmt(d.stock_value)} sub={`Nhập trong kỳ: ${fmt(d.purchases)}`} to="/inventory" />}
            <Tile icon="car" label="Đang lập / bị trả lại" value={`${d.repairs_open} / ${d.repairs_rejected}`} sub="Thợ đang chọn phụ tùng" to="/repairs?status=open" />
            <Tile icon="alert" label="Chờ chủ gara duyệt" value={d.repairs_pending} to="/repairs?status=pending" />
            <Tile icon="out" label="Đã duyệt – chờ xuất kho" value={d.repairs_approved} sub="Kế toán kiểm tồn & xuất" to="/repairs?status=approved" />
            <Tile icon="wrench" label="Phiếu hoàn thành trong kỳ" value={d.repairs_done_period} to="/repairs?status=done" />
          </div>

          {mgr && (
            <div className="card">
              <h3>Doanh thu theo ngày</h3>
              <DailyBars data={d.daily} />
            </div>
          )}

          <div className="card flush">
            <div className="card-head pad">
              <div><h3>Phiếu đang xử lý</h3><div className="card-sub">Đang lập, chờ duyệt, chờ xuất kho</div></div>
              <Link className="btn sm" to="/repairs?status=">Xem tất cả</Link>
            </div>
            {d.recent_repairs.length ? (
              <table className="tbl">
                <thead><tr><th>Mã phiếu</th><th>Xe / Khách hàng</th><th>Trạng thái</th><th /></tr></thead>
                <tbody>
                  {d.recent_repairs.map((r) => (
                    <tr key={r.id}>
                      <td><Link className="code-link" to={`/repairs/${r.id}`}>{r.code}</Link><div className="sub-line">{vnDate(r.received_at)}</div></td>
                      <td>{r.plate && <div><span className="plate">{r.plate}</span></div>}<div className="car">{r.customer_name}</div></td>
                      <td><span className={`badge st-${r.status}`}>{STATUS_NAMES[r.status]}</span></td>
                      <td className="r"><Link className="btn stack" to={`/repairs/${r.id}`}><span>Chi tiết /</span><span>Xử lý</span></Link></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : <div className="empty">Không có phiếu nào đang xử lý</div>}
          </div>

          <div className="card">
            <div className="card-head">
              <div>
                <h3>Cảnh báo tồn kho phụ tùng {d.low_stock.length > 0 && <span className="badge st-rejected">Dưới định mức</span>}</h3>
                <div className="card-sub">Vật tư cần nhập bổ sung để tránh gián đoạn xưởng</div>
              </div>
              {mgr && <Link className="btn primary sm" to="/stock-in">+ Tạo phiếu nhập kho</Link>}
            </div>
            {d.low_stock.length ? (
              <div className="stock-alerts">
                {d.low_stock.map((p) => (
                  <div key={p.id} className="stock-alert">
                    <div>
                      <div><span className="mono">{p.code}</span> <span className="name">{p.name}</span></div>
                      <div className="sub-line">Định mức tối thiểu: {fmtQty(p.min_stock)} {p.unit}</div>
                    </div>
                    <span className={`stock-pill ${p.closing < 0 ? '' : 'low'}`}>Tồn: {fmtQty(p.closing)} {p.unit}</span>
                  </div>
                ))}
              </div>
            ) : <div className="empty">Không có vật tư nào dưới định mức. Đặt “Tồn tối thiểu” ở trang Vật tư để nhận cảnh báo.</div>}
          </div>

          {mgr && d.top_debtors.length > 0 && (
            <div className="card">
              <h3>Khách nợ nhiều nhất</h3>
              <table className="tbl">
                <tbody>
                  {d.top_debtors.map((p) => (
                    <tr key={p.id}><td><Link to={`/ledger/${p.id}`}>{p.name}</Link></td><td className="r">{fmt(p.balance)}</td></tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </div>
  );
}
