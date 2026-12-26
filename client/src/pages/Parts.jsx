import { useMemo, useState } from 'react';
import { PART_TYPES, api, download, fmt, partTypeLabel } from '../api.js';
import { useAuth } from '../auth.jsx';
import { Empty, Field, Loading, Modal, useAction, useFetch } from '../components/ui.jsx';

const PAGE = 200;
// Tim khong phan biet hoa/thuong va dau
const plain = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/đ/g, 'd');

function CarTypeSelect({ value, onChange, ...rest }) {
  return (
    <select style={{ minWidth: 165 }} value={value || ''} onChange={(e) => onChange(e.target.value)} {...rest}>
      <option value="">— Chưa chọn —</option>
      {PART_TYPES.map((t) => <option key={t} value={t}>{partTypeLabel(t)}</option>)}
    </select>
  );
}

/** O gia sua ngay tren bang: luu khi Enter hoac roi khoi o */
function PriceInput({ part, onSave }) {
  const [v, setV] = useState(null); // null = khong dang sua
  const commit = () => {
    const digits = String(v ?? '').replace(/\D/g, '');
    if (digits && Number(digits) !== Math.round(part.price)) onSave({ price: Number(digits) });
    setV(null);
  };
  return (
    <input className="r" inputMode="numeric" style={{ width: 130 }} aria-label={`Giá bán ${part.name}`}
      value={v ?? fmt(part.price)}
      onFocus={(e) => { setV(String(Math.round(part.price))); const el = e.target; setTimeout(() => el.select()); }}
      onChange={(e) => setV(e.target.value)} onBlur={commit}
      onKeyDown={(e) => e.key === 'Enter' && e.target.blur()} />
  );
}

function PartForm({ part, onClose, onSaved }) {
  const [f, setF] = useState(part || { code: '', name: '', unit: 'Cái', price: 0, min_stock: 0, note: '', car_type: '', kind: 'part' });
  const labor = f.kind === 'labor';
  const [run, busy] = useAction();
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const submit = async (e) => {
    e.preventDefault();
    await run(() => (part ? api.put(`/parts/${part.id}`, f) : api.post('/parts', f)), labor ? 'Đã lưu công thợ' : 'Đã lưu phụ tùng');
    onSaved();
  };
  return (
    <Modal title={`${part ? 'Sửa' : 'Thêm'} ${labor ? 'công thợ' : 'phụ tùng'} — bảng giá bán`} onClose={onClose}>
      <form className="form grid2" onSubmit={submit}>
        {!part && (
          <Field label="Loại" span={2}>
            <select value={f.kind} onChange={set('kind')}><option value="part">Phụ tùng</option><option value="labor">Công thợ</option></select>
          </Field>
        )}
        <Field label={labor ? 'Mã (để trống sẽ tự đặt)' : 'Mã phụ tùng (để trống sẽ tự đặt)'}><input value={f.code} onChange={set('code')} autoFocus /></Field>
        <Field label="ĐVT"><input value={f.unit} onChange={set('unit')} /></Field>
        <Field label={labor ? 'Nội dung công *' : 'Tên phụ tùng *'} span={2}><input value={f.name} onChange={set('name')} required /></Field>
        <Field label="Giá bán cho khách"><input type="number" min="0" step="any" value={f.price} onChange={set('price')} /></Field>
        {!labor && <Field label="Loại xe"><CarTypeSelect value={f.car_type} onChange={(v) => setF({ ...f, car_type: v })} /></Field>}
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
  const [type, setType] = useState('all'); // all | none | ten loai xe
  const [kind, setKind] = useState('all'); // all | part | labor
  const [multi, setMulti] = useState(false);
  const [limit, setLimit] = useState(PAGE);
  const { data, error, reload, setData } = useFetch('/parts');

  // Ten trung nhau ma khac gia (loc "Chi ten co nhieu gia")
  const prices = useMemo(() => {
    const m = new Map();
    for (const p of data || []) {
      const k = p.name.toLowerCase();
      if (!m.has(k)) m.set(k, new Set());
      m.get(k).add(p.price);
    }
    return m;
  }, [data]);
  const manyPrices = (p) => prices.get(p.name.toLowerCase()).size > 1;
  const words = plain(q).split(/\s+/).filter(Boolean);
  const rows = (data || []).filter((p) => {
    const text = plain(`${p.code} ${p.name}`);
    return words.every((w) => text.includes(w))
      && (kind === 'all' || (p.kind === 'labor') === (kind === 'labor'))
      && (type === 'all' || (type === 'none' ? !p.car_type && p.kind !== 'labor' : p.car_type === type))
      && (!multi || manyPrices(p));
  });
  const partRows = (data || []).filter((p) => p.kind !== 'labor');
  const done = partRows.filter((p) => p.car_type).length;
  const [run] = useAction();

  const saveQuick = async (p, patch) => {
    try {
      const r = await run(() => api.patch(`/parts/${p.id}`, patch), 'Đã lưu');
      setData((ds) => ds.map((x) => (x.id === p.id ? { ...x, ...r } : x)));
    } catch { /* useAction da bao loi */ }
  };

  const remove = async (p) => {
    if (!confirm(`Xóa "${p.name}" khỏi bảng giá?`)) return;
    await run(() => api.del(`/parts/${p.id}`), 'Đã xóa');
    reload();
  };

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h2>Bảng giá bán</h2>
          <div className="muted">Giá đầu ra báo cho khách, dùng để viết phiếu và hóa đơn. Đây không phải hàng có trong kho.</div>
        </div>
        <div className="actions">
          {mgr && <button className="btn" onClick={() => run(() => download('/excel/export/parts'))}>Xuất Excel</button>}
          {mgr && <button className="btn primary" onClick={() => setEdit({})}>+ Thêm phụ tùng / công</button>}
        </div>
      </div>
      <div className="toolbar">
        <input placeholder="Tìm theo mã hoặc tên..." value={q} onChange={(e) => { setQ(e.target.value); setLimit(PAGE); }} />
        <select value={kind} aria-label="Phụ tùng hay công thợ" onChange={(e) => { setKind(e.target.value); if (e.target.value === 'labor') setType('all'); setLimit(PAGE); }}>
          <option value="all">Phụ tùng và công thợ</option>
          <option value="part">Chỉ phụ tùng</option>
          <option value="labor">Chỉ công thợ</option>
        </select>
        <select value={type} disabled={kind === 'labor'} aria-label="Loại xe" onChange={(e) => { setType(e.target.value); setLimit(PAGE); }}>
          <option value="all">Tất cả loại xe</option>
          <option value="none">Chưa chọn loại xe</option>
          {PART_TYPES.map((t) => <option key={t} value={t}>{partTypeLabel(t)}</option>)}
        </select>
        <label className="check"><input type="checkbox" checked={multi} onChange={(e) => { setMulti(e.target.checked); setLimit(PAGE); }} /> Chỉ tên có nhiều giá</label>
        {data && <span className="muted">{rows.length} dòng · đã chọn loại xe {done}/{partRows.length}</span>}
      </div>
      {!data ? <Loading error={error} /> : !rows.length ? <Empty>{data.length ? 'Không có dòng nào phù hợp' : 'Bảng giá chưa có dòng nào'}</Empty> : (
        <div className="card flush">
          <table className="tbl">
            <thead><tr><th>Mã</th><th>Tên phụ tùng / công</th><th>Loại xe</th><th className="r">Giá bán</th><th>ĐVT</th><th>Ghi chú</th>{mgr && <th />}</tr></thead>
            <tbody>
              {rows.slice(0, limit).map((p) => (
                <tr key={p.id}>
                  <td className="mono">{p.code}</td>
                  <td>{p.name} {p.kind === 'labor' && <span className="kind labor">Công thợ</span>}</td>
                  <td>{p.kind === 'labor' ? '' : mgr ? <CarTypeSelect value={p.car_type} aria-label={`Loại xe ${p.name}`} onChange={(v) => saveQuick(p, { car_type: v })} /> : p.car_type}</td>
                  <td className="r">{mgr ? <PriceInput part={p} onSave={(x) => saveQuick(p, x)} /> : fmt(p.price)}</td>
                  <td>{p.unit}</td>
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
          {rows.length > limit && <div className="actions" style={{ justifyContent: 'center', padding: 14 }}><button className="btn" onClick={() => setLimit(limit + PAGE)}>Xem thêm ({rows.length - limit})</button></div>}
        </div>
      )}
      {edit && <PartForm part={edit.id ? edit : null} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); reload(); }} />}
    </div>
  );
}
