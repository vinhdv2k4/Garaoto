import { useState } from 'react';
import { api, download, fmt, fmtQty, qs } from '../api.js';
import { useAuth } from '../auth.jsx';
import { Empty, Field, Loading, Modal, useAction, useFetch } from '../components/ui.jsx';

function PartForm({ part, onClose, onSaved }) {
  const [f, setF] = useState(part || { code: '', name: '', unit: 'Cái', price: 0, min_stock: 0, note: '' });
  const [run, busy] = useAction();
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const submit = async (e) => {
    e.preventDefault();
    await run(() => (part ? api.put(`/parts/${part.id}`, f) : api.post('/parts', f)), 'Đã lưu vật tư');
    onSaved();
  };
  return (
    <Modal title={part ? 'Sửa vật tư' : 'Thêm vật tư'} onClose={onClose}>
      <form className="form grid2" onSubmit={submit}>
        <Field label="Mã vật tư *"><input value={f.code} onChange={set('code')} required autoFocus /></Field>
        <Field label="ĐVT"><input value={f.unit} onChange={set('unit')} /></Field>
        <Field label="Tên vật tư *" span={2}><input value={f.name} onChange={set('name')} required /></Field>
        <Field label="Đơn giá"><input type="number" min="0" step="any" value={f.price} onChange={set('price')} /></Field>
        <Field label="Tồn tối thiểu (cảnh báo)"><input type="number" min="0" step="any" value={f.min_stock} onChange={set('min_stock')} /></Field>
        <Field label="Ghi chú" span={2}><input value={f.note} onChange={set('note')} /></Field>
        <div className="actions end span2">
          <button type="button" className="btn ghost" onClick={onClose}>Hủy</button>
          <button className="btn primary" disabled={busy}>Lưu</button>
        </div>
      </form>
    </Modal>
  );
}

export default function Parts() {
  const { can } = useAuth();
  const mgr = can('owner', 'accountant');
  const [q, setQ] = useState('');
  const [edit, setEdit] = useState(null); // null | {} (moi) | part
  const { data, error, reload } = useFetch('/parts' + qs({ q }));
  const [run] = useAction();

  const remove = async (p) => {
    if (!confirm(`Xóa vật tư "${p.name}"?`)) return;
    await run(() => api.del(`/parts/${p.id}`), 'Đã xóa');
    reload();
  };

  return (
    <div className="page">
      <div className="page-head">
        <h2>Vật tư / Phụ tùng</h2>
        <div className="actions">
          {mgr && <button className="btn" onClick={() => run(() => download('/excel/export/parts'))}>Xuất Excel</button>}
          {mgr && <button className="btn primary" onClick={() => setEdit({})}>+ Thêm vật tư</button>}
        </div>
      </div>
      <div className="toolbar">
        <input placeholder="Tìm theo mã hoặc tên..." value={q} onChange={(e) => setQ(e.target.value)} />
        {data && <span className="muted">{data.length} vật tư</span>}
      </div>
      {!data ? <Loading error={error} /> : !data.length ? <Empty>Chưa có vật tư — thêm mới hoặc nhập từ Excel</Empty> : (
        <div className="card flush">
          <table className="tbl">
            <thead><tr><th>Mã VT</th><th>Tên vật tư</th><th>ĐVT</th><th className="r">Đơn giá</th><th className="r">Tồn kho</th><th>Ghi chú</th>{mgr && <th />}</tr></thead>
            <tbody>
              {data.map((p) => (
                <tr key={p.id}>
                  <td className="mono">{p.code}</td>
                  <td>{p.name}</td>
                  <td>{p.unit}</td>
                  <td className="r">{fmt(p.price)}</td>
                  <td className={`r ${p.stock < 0 ? 'neg' : p.min_stock > 0 && p.stock < p.min_stock ? 'warn' : ''}`}>{fmtQty(p.stock)}</td>
                  <td className="muted">{p.note}</td>
                  {mgr && (
                    <td className="nowrap r">
                      <button className="btn ghost sm" onClick={() => setEdit(p)}>Sửa</button>
                      <button className="btn ghost sm danger" onClick={() => remove(p)}>Xóa</button>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {edit && <PartForm part={edit.id ? edit : null} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); reload(); }} />}
    </div>
  );
}
