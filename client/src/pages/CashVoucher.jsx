import { useParams, useNavigate } from 'react-router-dom';
import { fmt, vnDate } from '../api.js';
import { Loading, useFetch } from '../components/ui.jsx';
import Icon from '../components/Icon.jsx';

/** Phieu thu / phieu chi in ra giay (mau don gian theo kieu so quy) */
export default function CashVoucher() {
  const { id } = useParams();
  const nav = useNavigate();
  const { data: v, error } = useFetch(`/cash/${id}`);
  if (!v) return <Loading error={error} />;
  const isIn = v.type === 'IN';
  const [y, m, d] = v.entry_date.split('-');
  const g = v.garage;

  return (
    <div className="page doc-page">
      <div className="doc-toolbar no-print">
        <button className="btn ghost" onClick={() => nav(-1)}><Icon name="back" /> Quay lại</button>
        <button className="btn primary" onClick={() => window.print()}><Icon name="print" /> In phiếu</button>
      </div>
      <div className="paper voucher">
        <div className="doc-head">
          <div>
            <div className="doc-garage">{g.garage_name}</div>
            {g.address && <div>{g.address}</div>}
            {g.phone && <div>ĐT: {g.phone}</div>}
          </div>
          <div className="r">
            <div>Số: <b>{v.code}</b></div>
            <div>Hình thức: {v.method_name}</div>
          </div>
        </div>
        <h1 className="doc-title">{isIn ? 'PHIẾU THU' : 'PHIẾU CHI'}</h1>
        <div className="doc-date">Ngày {d} tháng {m} năm {y}</div>

        <div className="doc-lines">
          <div><span>{isIn ? 'Họ tên người nộp tiền' : 'Họ tên người nhận tiền'}:</span> <b>{v.person || v.partner_name || ''}</b></div>
          {v.partner_name && <div><span>{isIn ? 'Khách hàng' : 'Đơn vị'}:</span> {v.partner_name}{v.partner_phone ? ` – ${v.partner_phone}` : ''}</div>}
          {v.partner_address && <div><span>Địa chỉ:</span> {v.partner_address}</div>}
          <div><span>{isIn ? 'Lý do nộp' : 'Lý do chi'}:</span> {v.description}{v.repair_code && !v.description.includes(v.repair_code) ? ` (phiếu ${v.repair_code})` : ''}</div>
          <div><span>Loại:</span> {v.category_name}</div>
          <div><span>Số tiền:</span> <b className="doc-amount">{fmt(v.amount)} đ</b></div>
          <div><span>Viết bằng chữ:</span> <i>{v.amount_words}.</i></div>
        </div>

        <div className="doc-signs five">
          <div><b>Chủ gara</b><i>(Ký, họ tên)</i></div>
          <div><b>Kế toán</b><i>(Ký, họ tên)</i></div>
          <div><b>Người lập phiếu</b><i>(Ký, họ tên)</i><span className="sign-name">{v.created_name}</span></div>
          <div><b>{isIn ? 'Người nộp tiền' : 'Người nhận tiền'}</b><i>(Ký, họ tên)</i></div>
          <div><b>Thủ quỹ</b><i>(Ký, họ tên)</i></div>
        </div>
        <div className="doc-foot muted small">Lập lúc {vnDate(v.created_at)} {v.created_at.slice(11, 16)}</div>
      </div>
    </div>
  );
}
