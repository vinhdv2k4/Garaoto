import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { fmt, qs, vnDate, STATUS_NAMES } from '../api.js';
import { useAuth } from '../auth.jsx';
import { Empty, Loading, useFetch } from '../components/ui.jsx';
import Icon from '../components/Icon.jsx';

const TABS = [
  ['', 'Tất cả'],
  ['open', 'Đang lập'],
  ['pending', 'Chờ duyệt'],
  ['approved', 'Đã duyệt'],
  ['rejected', 'Bị từ chối'],
  ['done', 'Hoàn thành'],
  ['cancelled', 'Đã hủy'],
];

// Moi vai tro mo trang se thay ngay viec cua minh
const DEFAULT_TAB = { owner: 'pending', accountant: 'approved', staff: '' };

export default function Repairs() {
  const nav = useNavigate();
  const { user } = useAuth();
  const [sp, setSp] = useSearchParams();
  const status = sp.get('status') ?? DEFAULT_TAB[user.role];
  const [q, setQ] = useState('');
  const { data, error } = useFetch('/repairs' + qs({ q, status }));
  const counts = useFetch('/repairs/counts').data || {};
  const total = Object.values(counts).reduce((s, n) => s + n, 0);

  return (
    <div className="page">
      <div className="page-head">
        <div><div className="kicker">Xưởng dịch vụ</div><h2>Phiếu sửa chữa</h2></div>
        <button className="btn primary" onClick={() => nav('/repairs/new')}><Icon name="plus" /> Tiếp nhận xe</button>
      </div>

      <div className="tabs">
        {TABS.map(([k, label]) => {
          const n = k ? counts[k] || 0 : total;
          const hot = (k === 'pending' && user.role === 'owner') || (k === 'approved' && user.role === 'accountant') || (k === 'rejected' && user.role === 'staff');
          return (
            <button key={k} className={`tab ${status === k ? 'active' : ''}`} onClick={() => setSp({ status: k })}>
              {label} <span className={`tab-n ${hot && n ? 'hot' : ''}`}>{n}</span>
            </button>
          );
        })}
      </div>

      <div className="toolbar">
        <input placeholder="Tìm mã phiếu, biển số, khách, loại xe..." value={q} onChange={(e) => setQ(e.target.value)} />
      </div>

      {!data ? <Loading error={error} /> : !data.length ? <Empty>Không có phiếu nào</Empty> : (
        <div className="card flush scroll-x">
          <table className="tbl">
            <thead>
              <tr><th>Mã phiếu</th><th>Xe / Khách hàng</th><th>Phụ trách</th><th className="r">Phụ tùng</th><th className="r">Tổng tiền</th><th>Trạng thái</th><th /></tr>
            </thead>
            <tbody>
              {data.map((r) => (
                <tr key={r.id}>
                  <td>
                    <Link className="code-link" to={`/repairs/${r.id}`}>{r.code}</Link>
                    <div className="sub-line">{vnDate(r.received_at)}</div>
                  </td>
                  <td>
                    {r.plate && <div><span className="plate">{r.plate}</span></div>}
                    <div className="car">{r.car_model || r.customer_name}</div>
                    {r.car_model && <div className="sub-line">{r.customer_name}</div>}
                  </td>
                  <td>
                    <div>Thợ: {r.assigned_name || <span className="muted">chưa phân công</span>}</div>
                    <div className="sub-line">Người lập: {r.created_name || '—'}</div>
                  </td>
                  <td className="r">{r.part_lines}</td>
                  <td className="r money">{fmt(r.total)}đ</td>
                  <td>
                    <span className={`badge st-${r.status}`}>{STATUS_NAMES[r.status]}</span>
                    {r.status === 'done' && user.role !== 'staff' && r.total > 0 && (
                      <div className="sub-line">
                        {r.total - r.paid <= 0.5 ? <span className="pos-text">Đã thanh toán</span>
                          : r.paid > 0 ? <span className="warn-text">Còn nợ {fmt(r.total - r.paid)}đ</span>
                            : <span className="neg-text">Chưa thanh toán</span>}
                      </div>
                    )}
                  </td>
                  <td className="r">
                    <button className="btn stack" onClick={() => nav(`/repairs/${r.id}`)}><span>Chi tiết /</span><span>Xử lý</span></button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
