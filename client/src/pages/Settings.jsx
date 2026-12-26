import { useEffect, useRef, useState } from 'react';
import { api, getToken } from '../api.js';
import { Field, Loading, useAction, useFetch } from '../components/ui.jsx';

const FIELDS = [
  ['garage_name', 'Tên gara / công ty (in đầu phiếu)', 'CÔNG TY TNHH MTV Ô TÔ ...'],
  ['address', 'Địa chỉ', 'Xưởng sửa chữa; số nhà, đường, Hà Nội'],
  ['phone', 'Số điện thoại', '09xx xxx xxx; 09xx xxx xxx'],
  ['tax_code', 'Mã số thuế (nếu có)', ''],
  ['city', 'Nơi lập phiếu (dòng “..., Ngày ... Tháng ... Năm ...”)', 'Hà Nội'],
  ['bank_info', 'Số tài khoản ngân hàng', 'VD: 9968150877 - TECHCOMBANK - NGUYỄN VĂN A'],
  ['warranty_note', 'Dòng bảo hành', 'BẢO HÀNH PHỤ TÙNG THAY THẾ (6 THÁNG) ...'],
  ['invoice_note', 'Ghi chú cuối phiếu', 'Mọi phát sinh trong quá trình BDSC ...'],
];

/** Xem / tai len / xoa anh in tren phieu (logo, ma QR) */
function ImageSetting({ kind, label, hint, has, onChange }) {
  const [src, setSrc] = useState(null);
  const [run, busy] = useAction();
  const ref = useRef();

  useEffect(() => {
    if (!has) { setSrc(null); return undefined; }
    let url;
    fetch(`/api/settings/image/${kind}`, { headers: { Authorization: `Bearer ${getToken()}` } })
      .then((r) => (r.ok ? r.blob() : null))
      .then((b) => { if (b) { url = URL.createObjectURL(b); setSrc(url); } });
    return () => url && URL.revokeObjectURL(url);
  }, [kind, has]);

  const upload = async () => {
    const file = ref.current.files[0];
    if (!file) return;
    const fd = new FormData();
    fd.append('file', file);
    onChange(await run(() => api.post(`/settings/image/${kind}`, fd), `Đã lưu ${label.toLowerCase()}`));
    ref.current.value = '';
  };
  const remove = async () => {
    if (!confirm(`Xóa ${label.toLowerCase()}?`)) return;
    onChange(await run(() => api.del(`/settings/image/${kind}`), `Đã xóa ${label.toLowerCase()}`));
  };

  return (
    <Field label={label}>
      <div style={{ display: 'flex', gap: 14, alignItems: 'center' }}>
        <div style={{ width: 96, height: 96, border: '1px dashed var(--line, #ccc)', borderRadius: 8, display: 'grid', placeItems: 'center', overflow: 'hidden', flex: 'none' }}>
          {src ? <img src={src} alt={label} style={{ maxWidth: '100%', maxHeight: '100%' }} /> : <span className="muted small">Chưa có</span>}
        </div>
        <div>
          <div className="muted small" style={{ marginBottom: 6 }}>{hint}</div>
          <div className="actions">
            <input ref={ref} type="file" accept="image/png,image/jpeg" onChange={upload} disabled={busy} />
            {has && <button type="button" className="btn ghost danger sm" onClick={remove} disabled={busy}>Xóa ảnh</button>}
          </div>
        </div>
      </div>
    </Field>
  );
}

export default function Settings() {
  const { data, error } = useFetch('/settings');
  const [f, setF] = useState(null);
  const [run, busy] = useAction();
  useEffect(() => { if (data) setF(data); }, [data]);
  if (!f) return <Loading error={error} />;

  const submit = async (e) => {
    e.preventDefault();
    setF(await run(() => api.put('/settings', f), 'Đã lưu thông tin gara'));
  };
  // Sau khi doi anh chi cap nhat co has_logo/has_qr, giu nguyen cac o dang go do
  const onImage = (s) => setF((x) => ({ ...x, has_logo: s.has_logo, has_qr: s.has_qr }));

  return (
    <div className="page narrow" style={{ maxWidth: 680 }}>
      <div className="page-head">
        <div><div className="kicker">Cài đặt</div><h2>Thông tin gara</h2></div>
      </div>
      <form className="card form" onSubmit={submit}>
        <p className="muted small" style={{ margin: 0 }}>Các thông tin này được in trên hóa đơn trên màn hình, phiếu thu và phiếu chi. Phiếu sửa chữa Excel dùng nguyên mẫu “PHIẾU SỬA CHỮA BÉO” (tên công ty, số tài khoản, logo, mã QR cố định theo mẫu).</p>
        {FIELDS.map(([k, label, ph]) => (
          <Field key={k} label={label}>
            <input value={f[k] || ''} placeholder={ph} onChange={(e) => setF({ ...f, [k]: e.target.value })} maxLength={300} />
          </Field>
        ))}
        <div className="actions"><button className="btn primary" disabled={busy}>Lưu</button></div>
      </form>

      <form className="card form" style={{ marginTop: 16 }} onSubmit={submit}>
        <h3 style={{ margin: 0 }}>Sổ phiếu sửa chữa (Excel)</h3>
        <p className="muted small" style={{ margin: 0 }}>
          Cài đường dẫn file sổ (VD “PHIẾU SỬA CHỮA BÉO.xlsx”) thì mỗi lần hoàn tất / xuất phiếu sẽ <b>thêm 2 sheet (CÓ V và KHÔNG V) vào đúng file này</b> thay vì tải file mới —
          kể cả khi file đang mở trong Excel. Bỏ trống = tải file riêng như cũ.
          Cách lấy đường dẫn: giữ Shift + chuột phải vào file → “Copy as path”, rồi dán vào đây.
        </p>
        <Field label="Đường dẫn file sổ phiếu">
          <input value={f.invoice_book_path || ''} placeholder="C:\Users\...\Documents\PHIẾU SỬA CHỮA.xlsx"
            onChange={(e) => setF({ ...f, invoice_book_path: e.target.value })} />
        </Field>
        <div className="actions"><button className="btn primary" disabled={busy}>Lưu</button></div>
      </form>

      <div className="card form" style={{ marginTop: 16 }}>
        <h3 style={{ margin: 0 }}>Ảnh in trên phiếu sửa chữa</h3>
        <ImageSetting kind="logo" label="Logo gara" hint="In ở góc trên bên trái phiếu. Ảnh PNG/JPG." has={f.has_logo} onChange={onImage} />
        <ImageSetting kind="qr" label="Mã QR chuyển khoản" hint="In cạnh dòng số tài khoản để khách quét chuyển tiền." has={f.has_qr} onChange={onImage} />
      </div>
    </div>
  );
}
