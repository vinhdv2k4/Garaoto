import { useParams, useNavigate } from 'react-router-dom';
import { download, fmt, fmtQty, vnDate } from '../api.js';
import { Loading, useAction, useFetch } from '../components/ui.jsx';
import Icon from '../components/Icon.jsx';

const itemName = (it) => (it.kind === 'part' ? (it.description || it.part_name || '') : (it.description || 'Công thợ'));

/** Hoa don dich vu sua chua: xem tren man hinh, in ra may in (A4) hoac xuat Excel */
export default function Invoice() {
  const { id } = useParams();
  const nav = useNavigate();
  const [run, busy] = useAction();
  const { data: inv, error } = useFetch(`/repairs/${id}/invoice`);
  if (!inv) return <Loading error={error} />;

  const g = inv.garage;
  const d = (inv.completed_at || inv.received_at || '').slice(0, 10);
  const [y, m, dd] = d.split('-');
  const groups = [
    ['Phụ tùng, vật tư', inv.items.filter((i) => i.kind === 'part')],
    ['Công sửa chữa', inv.items.filter((i) => i.kind !== 'part')],
  ].filter(([, rows]) => rows.length);
  let stt = 0;

  return (
    <div className="page doc-page">
      <div className="doc-toolbar no-print">
        <button className="btn ghost" onClick={() => nav(-1)}><Icon name="back" /> Quay lại phiếu</button>
        <div className="actions">
          <button className="btn" disabled={busy} onClick={() => run(() => download(`/repairs/${id}/invoice.xlsx`))}>
            <Icon name="sheet" /> Xuất Excel
          </button>
          <button className="btn primary" onClick={() => window.print()}><Icon name="print" /> In hóa đơn</button>
        </div>
      </div>
      {inv.status !== 'done' && (
        <div className="alert warn no-print">Phiếu chưa hoàn thành. Hóa đơn này chỉ là <b>báo giá tạm tính</b>.</div>
      )}

      <div className="paper invoice">
        <div className="doc-head">
          <div>
            <div className="doc-garage">{g.garage_name}</div>
            {g.address && <div>Địa chỉ: {g.address}</div>}
            {(g.phone || g.tax_code) && <div>{[g.phone && `ĐT: ${g.phone}`, g.tax_code && `MST: ${g.tax_code}`].filter(Boolean).join(' · ')}</div>}
          </div>
          <div className="r"><div>Số: <b>{inv.code}</b></div></div>
        </div>

        <h1 className="doc-title">{inv.status === 'done' ? 'HÓA ĐƠN DỊCH VỤ SỬA CHỮA' : 'BÁO GIÁ SỬA CHỮA'}</h1>
        {d && <div className="doc-date">Ngày {dd} tháng {m} năm {y}</div>}

        <div className="doc-info">
          <div><span>Khách hàng:</span> <b>{inv.walk_in ? '' : inv.customer?.name}</b></div>
          {inv.customer?.phone && <div><span>Điện thoại:</span> {inv.customer.phone}</div>}
          {inv.customer?.address && <div className="wide"><span>Địa chỉ:</span> {inv.customer.address}</div>}
          {inv.plate && <div><span>Biển số:</span> <b>{inv.plate}</b></div>}
          {inv.car_model && <div><span>Loại xe:</span> {inv.car_model}</div>}
          {inv.odometer && <div><span>Số km:</span> {fmt(inv.odometer)}</div>}
          <div><span>Ngày nhận xe:</span> {vnDate(inv.received_at)}</div>
          {inv.assigned_name && <div><span>Thợ phụ trách:</span> {inv.assigned_name}</div>}
        </div>

        <table className="doc-table">
          <thead>
            <tr><th style={{ width: 40 }}>STT</th><th>Nội dung</th><th style={{ width: 60 }}>ĐVT</th><th style={{ width: 50 }}>SL</th><th style={{ width: 110 }}>Đơn giá</th><th style={{ width: 120 }}>Thành tiền</th></tr>
          </thead>
          <tbody>
            {groups.map(([title, rows]) => (
              <FragmentRows key={title} title={groups.length > 1 ? title : null}>
                {rows.map((it) => {
                  stt++;
                  return (
                    <tr key={it.id}>
                      <td className="c">{stt}</td>
                      <td>{itemName(it)}</td>
                      <td className="c">{it.unit || (it.kind === 'part' ? '' : 'Lần')}</td>
                      <td className="r">{fmtQty(it.qty)}</td>
                      <td className="r">{fmt(it.unit_price)}</td>
                      <td className="r">{fmt(it.qty * it.unit_price)}</td>
                    </tr>
                  );
                })}
              </FragmentRows>
            ))}
          </tbody>
          <tfoot>
            {inv.vat_rate > 0 && <tr className="thin"><td colSpan={5} className="r">Cộng tiền hàng</td><td className="r">{fmt(inv.subtotal)}</td></tr>}
            {inv.vat_rate > 0 && <tr className="thin"><td colSpan={5} className="r">Thuế GTGT {inv.vat_rate}%</td><td className="r">{fmt(inv.vat)}</td></tr>}
            <tr><td colSpan={5} className="r">{inv.vat_rate > 0 ? 'TỔNG TIỀN THANH TOÁN' : 'TỔNG CỘNG'}</td><td className="r">{fmt(inv.total)}</td></tr>
            {inv.paid > 0 && <tr className="thin"><td colSpan={5} className="r">Đã thanh toán</td><td className="r">{fmt(inv.paid)}</td></tr>}
            {inv.paid > 0 && <tr><td colSpan={5} className="r">CÒN PHẢI THANH TOÁN</td><td className="r">{fmt(inv.remaining)}</td></tr>}
          </tfoot>
        </table>

        <div className="doc-words"><b>Bằng chữ:</b> <i>{inv.paid > 0 ? inv.remaining_words : inv.total_words}.</i></div>
        {g.bank_info && <div className="doc-words"><b>Chuyển khoản:</b> {g.bank_info}</div>}
        {inv.note && <div className="doc-words"><b>Ghi chú:</b> {inv.note}</div>}

        <div className="doc-signs">
          <div><b>Khách hàng</b><i>(Ký, ghi rõ họ tên)</i></div>
          <div><b>Người lập hóa đơn</b><i>(Ký, ghi rõ họ tên)</i></div>
        </div>
        {g.invoice_note && <div className="doc-thanks">{g.invoice_note}</div>}
      </div>
    </div>
  );
}

function FragmentRows({ title, children }) {
  return (
    <>
      {title && <tr className="group"><td colSpan={6}>{title}</td></tr>}
      {children}
    </>
  );
}
