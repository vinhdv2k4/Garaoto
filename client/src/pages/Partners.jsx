import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api, fmt, qs } from '../api.js';
import { useAuth } from '../auth.jsx';
import { Empty, Field, Loading, Modal, useAction, useFetch } from '../components/ui.jsx';

const KIND = { customer: 'Khách hàng', supplier: 'Nhà cung cấp', both: 'KH & NCC' };

function PartnerForm({ partner, onClose, onSaved }) {
  const [f, setF] = useState(partner || { name: '', kind: 'customer', phone: '', address: '', note: '' });
  const [run, busy] = useAction();
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const submit = async (e) => {
    e.preventDefault();
    await run(() => (partner ? api.put(`/partners/${partner.id}`, f) : api.post('/partners', f)), 'Đã lưu');
    onSaved();
  };
  return (
    <Modal title={partner ? 'Sửa thông tin' : 'Thêm khách hàng / nhà cung cấp'} onClose={onClose}>
      <form className="form grid2" onSubmit={submit}>
        <Field label="Tên *" span={2}><input value={f.name} onChange={set('name')} required autoFocus /></Field>
        <Field label="Loại">
          <select value={f.kind} onChange={set('kind')}>
            {Object.entries(KIND).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </Field>
        <Field label="Số điện thoại"><input value={f.phone} onChange={set('phone')} /></Field>
        <Field label="Địa chỉ" span={2}><input value={f.address} onChange={set('address')} /></Field>
        <Field label="Ghi chú" span={2}><input value={f.note} onChange={set('note')} /></Field>
        <div className="actions end span2">
          <button type="button" className="btn ghost" onClick={onClose}>Hủy</button>
          <button className="btn primary" disabled={busy}>Lưu</button>
        </div>
      </form>
    </Modal>
  );
}

export default function Partners() {
  const { can } = useAuth();
  const mgr = can('owner', 'accountant');
  const [q, setQ] = useState('');
  const [kind, setKind] = useState('');
  const [edit, setEdit] = useState(null);
  const { data, error, reload } = useFetch('/partners' + qs({ q, kind }));
  const [run] = useAction();

  const remove = async (p) => {
    if (!confirm(`Xóa "${p.name}"?`)) return;
    await run(() => api.del(`/partners/${p.id}`), 'Đã xóa');
    reload();
  };

  return (
    <div className="page">
      <div className="page-head">
        <h2>Khách hàng / Nhà cung cấp</h2>
        <button className="btn primary" onClick={() => setEdit({})}>+ Thêm mới</button>
      </div>
      <div className="toolbar">
        <input placeholder="Tìm tên, số điện thoại..." value={q} onChange={(e) => setQ(e.target.value)} />
        <select value={kind} onChange={(e) => setKind(e.target.value)}>
          <option value="">Tất cả</option>
          <option value="customer">Khách hàng</option>
          <option value="supplier">Nhà cung cấp</option>
        </select>
      </div>
      {!data ? <Loading error={error} /> : !data.length ? <Empty /> : (
        <div className="card flush">
          <table className="tbl">
            <thead><tr><th>Tên</th><th>Loại</th><th>Điện thoại</th><th>Địa chỉ</th>{mgr && <th className="r">Dư nợ hiện tại</th>}<th /></tr></thead>
            <tbody>
              {data.map((p) => (
                <tr key={p.id}>
                  <td>{mgr ? <Link to={`/ledger/${p.id}`}>{p.name}</Link> : p.name}</td>
                  <td>{KIND[p.kind]}</td><td>{p.phone}</td><td>{p.address}</td>
                  {mgr && <td className={`r ${p.balance > 0 ? 'b' : 'muted'}`}>{fmt(p.balance)}</td>}
                  <td className="nowrap r">
                    <button className="btn ghost sm" onClick={() => setEdit(p)}>Sửa</button>
                    {mgr && <button className="btn ghost sm danger" onClick={() => remove(p)}>Xóa</button>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {edit && <PartnerForm partner={edit.id ? edit : null} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); reload(); }} />}
    </div>
  );
}
