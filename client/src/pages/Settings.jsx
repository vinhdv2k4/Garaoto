import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { Field, Loading, useAction, useFetch } from '../components/ui.jsx';

const FIELDS = [
  ['garage_name', 'Tên gara (in đầu hóa đơn)', 'GARA Ô TÔ LĨNH NGUYỄN'],
  ['address', 'Địa chỉ', 'Số nhà, đường, Gia Lâm, Hà Nội'],
  ['phone', 'Số điện thoại', '09xx xxx xxx'],
  ['tax_code', 'Mã số thuế (nếu có)', ''],
  ['bank_info', 'Thông tin chuyển khoản', 'VD: Vietcombank 0123456789 – NGUYEN VAN A'],
  ['invoice_note', 'Lời cảm ơn cuối hóa đơn', 'Cảm ơn quý khách đã sử dụng dịch vụ!'],
];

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

  return (
    <div className="page narrow" style={{ maxWidth: 640 }}>
      <div className="page-head">
        <div><div className="kicker">Cài đặt</div><h2>Thông tin gara</h2></div>
      </div>
      <form className="card form" onSubmit={submit}>
        <p className="muted small" style={{ margin: 0 }}>Các thông tin này được in trên hóa đơn, phiếu thu và phiếu chi.</p>
        {FIELDS.map(([k, label, ph]) => (
          <Field key={k} label={label}>
            <input value={f[k] || ''} placeholder={ph} onChange={(e) => setF({ ...f, [k]: e.target.value })} maxLength={300} />
          </Field>
        ))}
        <div className="actions"><button className="btn primary" disabled={busy}>Lưu</button></div>
      </form>
    </div>
  );
}
