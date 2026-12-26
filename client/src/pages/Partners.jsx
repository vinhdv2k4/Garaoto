import { useRef, useState } from 'react';
import { api, download, qs, vnDate } from '../api.js';
import { useAuth } from '../auth.jsx';
import { Empty, Field, Loading, Modal, useAction, useFetch } from '../components/ui.jsx';
import Icon from '../components/Icon.jsx';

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

/** Xe cua khach: danh sach bien so, nhap file tong hop cu, xuat file tong hop (moi xe 1 sheet) */
function FleetModal({ partner, onClose, onChanged }) {
  const { data, error, reload } = useFetch(`/fleet/${partner.id}/vehicles`);
  const [run, busy] = useAction();
  const [result, setResult] = useState(null);
  const [path, setPath] = useState(partner.summary_path || '');
  const [savedPath, setSavedPath] = useState(partner.summary_path || '');
  const [sync, setSync] = useState(null);
  const fileRef = useRef();

  const savePath = async () => {
    const r = await run(() => api.put(`/fleet/${partner.id}/summary-path`, { path }), path.trim() ? 'Đã lưu đường dẫn file tổng hợp' : 'Đã bỏ đường dẫn');
    setPath(r.summary_path);
    setSavedPath(r.summary_path);
    onChanged();
  };
  const syncFile = async () => {
    setSync(await run(() => api.post(`/fleet/${partner.id}/to-file`, {}), 'Đã cập nhật file tổng hợp'));
  };

  const importFile = async () => {
    const file = fileRef.current.files[0];
    if (!file) return;
    if (!confirm(`Nhập file "${file.name}" cho ${partner.name}?\nLịch sử cũ đã nhập trước đó (nếu có) sẽ được thay bằng nội dung file này. Phiếu sửa chữa trong phần mềm không bị ảnh hưởng.`)) {
      fileRef.current.value = '';
      return;
    }
    const fd = new FormData();
    fd.append('file', file);
    try {
      setResult(await run(() => api.post(`/fleet/${partner.id}/import`, fd), 'Đã nhập file tổng hợp'));
      reload();
      onChanged();
    } finally {
      fileRef.current.value = '';
    }
  };

  return (
    <Modal title={`Xe của ${partner.name}`} onClose={onClose} wide>
      <div className="actions" style={{ marginBottom: 12, flexWrap: 'wrap' }}>
        <button className="btn primary" disabled={busy} onClick={() => run(() => download(`/fleet/${partner.id}/summary.xlsx`))}>
          <Icon name="sheet" /> Xuất file tổng hợp
        </button>
        <label className="btn" style={{ cursor: 'pointer' }}>
          <Icon name="in" /> Nhập file tổng hợp cũ (.xlsx)
          <input ref={fileRef} type="file" accept=".xlsx" hidden onChange={importFile} disabled={busy} />
        </label>
      </div>
      <div className="card" style={{ marginBottom: 12, padding: 12 }}>
        <b>File tổng hợp của khách trên máy</b>
        <div className="muted small" style={{ margin: '4px 0 8px' }}>
          Cài đường dẫn thì mỗi phiếu hoàn tất sẽ được <b>ghi thêm vào cuối sheet đúng biển số trong file này</b> (file đang mở hay đang tắt đều được),
          không tạo file mới. Lấy đường dẫn: giữ Shift + chuột phải vào file → “Copy as path”.
        </div>
        <div className="toolbar">
          <input style={{ flex: 1 }} value={path} onChange={(e) => setPath(e.target.value)} placeholder="C:\Users\...\Downloads\NHẬT HỒNG TỔNG HỢP 23.xlsx" />
          <button className="btn" disabled={busy || path === savedPath} onClick={savePath}>Lưu đường dẫn</button>
          <button className="btn primary" disabled={busy || !savedPath || path !== savedPath} onClick={syncFile}
            title="Ghi các phiếu đã hoàn tất chưa có trong file (không ghi trùng)">Cập nhật vào file</button>
        </div>
        {sync && (
          <div className="alert ok" style={{ marginTop: 8 }}>
            {sync.added.length ? <>Đã ghi {sync.added.length} phiếu: {sync.added.join('; ')}</> : 'File đã đủ, không có phiếu mới.'}
            {sync.wasOpen && ' (file đang mở — đã ghi và lưu trong Excel)'}
          </div>
        )}
      </div>
      <p className="muted small" style={{ marginTop: 0 }}>
        File tổng hợp: mỗi biển số 1 sheet (như “NHẬT HỒNG TỔNG HỢP”). Nhập file cũ để có đủ biển số và lịch sử sửa chữa trước đây —
        chỉ để xem/xuất lại, không tính vào kho.
      </p>
      {result && (
        <div className="alert ok">
          Đã đọc <b>{result.plates}</b> biển số ({result.new_plates} xe mới), <b>{result.lines}</b> dòng lịch sử.
          {result.skipped.length > 0 && (
            <details style={{ marginTop: 6 }}>
              <summary>{result.skipped.length} dòng/sheet bỏ qua</summary>
              <ul style={{ margin: '6px 0 0 18px' }}>{result.skipped.map((s, i) => <li key={i}>{s}</li>)}</ul>
            </details>
          )}
        </div>
      )}
      {!data ? <Loading error={error} /> : !data.length ? <Empty>Chưa có xe nào — xe được thêm tự động khi lập phiếu, hoặc nhập file tổng hợp</Empty> : (
        <div className="picker-list">
          <table className="tbl compact">
            <thead><tr><th>Biển số</th><th>Loại xe</th><th className="r">Số lần sửa</th><th>Gần nhất</th></tr></thead>
            <tbody>
              {data.map((v) => (
                <tr key={v.id}><td className="b">{v.plate}</td><td>{v.car_model}</td><td className="r">{v.visits}</td><td>{vnDate(v.last_date)}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Modal>
  );
}

export default function Partners() {
  const { can } = useAuth();
  const mgr = can('owner', 'accountant');
  const [q, setQ] = useState('');
  const [kind, setKind] = useState('');
  const [edit, setEdit] = useState(null);
  const [fleet, setFleet] = useState(null);
  const { data: all, error, reload } = useFetch('/partners' + qs({ q, kind }));
  const data = all?.filter((p) => !p.walk_in); // "Khách lẻ" khong phai khach quen, khong liet ke o day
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
            <thead><tr><th>Tên</th><th>Loại</th><th>Điện thoại</th><th>Địa chỉ</th><th className="r">Số xe</th><th /></tr></thead>
            <tbody>
              {data.map((p) => (
                <tr key={p.id}>
                  <td>{p.name}</td>
                  <td>{KIND[p.kind]}</td><td>{p.phone}</td><td>{p.address}</td>
                  <td className={`r ${p.vehicles ? 'b' : 'muted'}`}>{p.vehicles || ''}</td>
                  <td className="nowrap r">
                    {mgr && p.kind !== 'supplier' && <button className="btn ghost sm" onClick={() => setFleet(p)}>Xe & tổng hợp</button>}
                    <button className="btn ghost sm" onClick={() => setEdit(p)}>Sửa</button>
                    {mgr && <button className="btn ghost sm danger" onClick={() => remove(p)}>Xóa</button>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {fleet && <FleetModal partner={fleet} onClose={() => setFleet(null)} onChanged={reload} />}
      {edit && <PartnerForm partner={edit.id ? edit : null} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); reload(); }} />}
    </div>
  );
}
