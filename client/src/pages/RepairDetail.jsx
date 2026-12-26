import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { CAR_TYPES, PART_TYPES, SHARED, api, fitRank, partTypeLabel, download, fmt, fmtQty, today, vnDate, STATUS_NAMES } from '../api.js';
import { useAuth } from '../auth.jsx';
import { Field, Loading, Modal, SearchSelect, useAction, useFetch, useToast } from '../components/ui.jsx';
import Icon from '../components/Icon.jsx';

const blank = () => ({
  customer_id: '', plate: '', car_model: '', odometer: '', received_at: today(),
  mechanic_id: '', note: '', status: 'open', items: [],
});

const fileName = (p) => String(p || '').split(/[\\/]/).pop();

const plateKey = (s) => String(s || '').toUpperCase().replace(/[^0-9A-Z]/g, '');

/** Lich su sua chua cua xe (so cu nhap tu file tong hop + cac phieu trong phan mem), moi nhat truoc */
function VehicleHistory({ data, showMoney, currentId }) {
  const [all, setAll] = useState(false);
  const visits = [...data.visits].filter((v) => v.order_id !== currentId).reverse();
  if (!visits.length) return null;
  const shown = all ? visits : visits.slice(0, 5);
  return (
    <div className="card no-print">
      <div className="card-head">
        <div>
          <h3>Lịch sử sửa chữa xe {data.plate}</h3>
          <div className="card-sub">{visits.length} lần sửa · gần nhất {vnDate(visits[0].date) || '—'}</div>
        </div>
      </div>
      {shown.map((v, i) => {
        const sum = v.lines.reduce((s, l) => s + (l.amount || 0), 0);
        return (
          <div key={i} style={{ marginTop: 12 }}>
            <div className="sub-line" style={{ marginBottom: 4 }}>
              <b>{vnDate(v.date) || 'Không rõ ngày'}</b>{' · '}
              {v.source === 'app' ? <Link to={`/repairs/${v.order_id}`}>Phiếu {v.code}</Link> : <span className="muted">Sổ tổng hợp cũ</span>}
              {showMoney && sum > 0 && <> · <b>{fmt(sum)} đ</b></>}
            </div>
            <table className="tbl compact">
              <tbody>
                {v.lines.map((l, j) => (
                  <tr key={j}>
                    <td>{l.description}</td>
                    <td className="r" style={{ width: 70 }}>{l.qty != null ? fmtQty(l.qty) : ''}</td>
                    {showMoney && <td className="r" style={{ width: 120 }}>{l.unit_price != null ? fmt(l.unit_price) : ''}</td>}
                    {showMoney && <td className="r" style={{ width: 120 }}>{l.amount != null ? fmt(l.amount) : ''}</td>}
                    <td className="muted" style={{ width: 200 }}>{l.note}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        );
      })}
      {visits.length > 5 && (
        <div className="actions" style={{ marginTop: 10 }}>
          <button className="btn ghost sm" onClick={() => setAll(!all)}>{all ? 'Thu gọn' : `Xem tất cả ${visits.length} lần`}</button>
        </div>
      )}
    </div>
  );
}

// Chu gara tu lap phieu va hoan tat ngay — khong con buoc duyet / chuyen ke toan
const STEPS = [
  ['open', 'Lập phiếu', 'Chọn phụ tùng, công việc, giá'],
  ['done', 'Hoàn tất', 'Khóa phiếu, trừ kho, xuất Excel'],
];
const STEP_INDEX = { open: 0, rejected: 0, pending: 0, approved: 0, done: 1, cancelled: -1 };

function Stepper({ order }) {
  const cur = STEP_INDEX[order.status];
  const when = [order.created_at, order.completed_at];
  const who = [order.created_name, order.completed_name];
  return (
    <div className={`stepper ${order.status === 'cancelled' ? 'cancelled' : ''}`}>
      {STEPS.map(([k, title, sub], i) => {
        const state = i < cur || order.status === 'done' ? 'done' : i === cur ? (order.status === 'rejected' ? 'rejected' : 'current') : '';
        return (
          <div key={k} className={`step ${state}`}>
            <div className="step-dot">{state === 'done' ? <Icon name="check" size={16} stroke={3} /> : state === 'rejected' ? <Icon name="x" size={16} stroke={3} /> : i + 1}</div>
            <div className="step-text">
              <div className="step-title">{title}</div>
              <div className="step-sub">
                {state === 'done' && when[i] ? `${who[i] ? who[i] + ' · ' : ''}${vnDate(when[i])}` : state === 'rejected' ? 'Bị trả lại — sửa và gửi lại' : sub}
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}

const OTHER_CAR = '__khac__';
/** Chon loai xe tu danh sach; xe ngoai danh sach thi chon "Xe khác" de tu nhap */
function CarModelField({ value, onChange }) {
  const [custom, setCustom] = useState(false);
  if (custom) {
    return <input autoFocus value={value} placeholder="Nhập tên xe..." onChange={(e) => onChange(e.target.value)} onBlur={() => setCustom(false)} />;
  }
  return (
    <select aria-label="Chọn loại xe" value={value || ''} onChange={(e) => {
      if (e.target.value === OTHER_CAR) { onChange(''); setCustom(true); } else onChange(e.target.value);
    }}>
      <option value="">— Chọn loại xe —</option>
      {value && !CAR_TYPES.includes(value) && <option>{value}</option>}
      {CAR_TYPES.map((t) => <option key={t}>{t}</option>)}
      <option value={OTHER_CAR}>Xe khác (tự nhập)...</option>
    </select>
  );
}

const MAX_PICK = 300;
/** Hop chon phu tung (hoac cong tho) bang o tick: tick nhieu dong, nhap so luong, bam Them */
function PartPicker({ parts, existing, carModel, labor, onClose, onAdd, onCustom }) {
  const what = labor ? 'công' : 'phụ tùng';
  const [q, setQ] = useState('');
  const [picked, setPicked] = useState({}); // part_id -> qty
  const [type, setType] = useState(!labor && PART_TYPES.includes(carModel) ? carModel : 'all');
  const lower = q.toLowerCase();
  // Loc theo xe: dung xe do -> dung chung -> chua chon loai; an do cua xe khac
  const isCar = PART_TYPES.includes(type) && type !== SHARED;
  const rank = (p) => fitRank(p.car_type, type);
  const byCar = isCar
    ? parts.filter((p) => rank(p) >= 0).sort((a, b) => rank(a) - rank(b))
    : parts.filter((p) => type === 'all' || p.car_type === (type === 'none' ? '' : type));
  const found = byCar.filter((p) => !q || `${p.name} ${p.car_type}`.toLowerCase().includes(lower) || p.code.toLowerCase().includes(lower));
  const list = found.slice(0, MAX_PICK);
  const n = Object.keys(picked).length;

  const toggle = (p) => setPicked((x) => {
    const y = { ...x };
    if (y[p.id]) delete y[p.id];
    else y[p.id] = 1;
    return y;
  });

  return (
    <Modal title={labor ? 'Chọn công thợ' : 'Chọn phụ tùng'} onClose={onClose} wide>
      <div className="toolbar" style={{ marginBottom: 12 }}>
        <input autoFocus placeholder={labor ? 'Tìm công, VD: hạ số, thay má phanh...' : 'Tìm theo tên hoặc mã phụ tùng...'} value={q} onChange={(e) => setQ(e.target.value)} style={{ flex: 1 }} />
        {!labor && <select value={type} onChange={(e) => setType(e.target.value)} aria-label="Loại xe">
          <option value="all">Tất cả loại xe</option>
          {PART_TYPES.map((t) => <option key={t} value={t}>{partTypeLabel(t)}</option>)}
          <option value="none">Chưa chọn loại xe</option>
        </select>}
        <span className="muted">Đã chọn: <b className="accent">{n}</b></span>
      </div>
      {isCar && <div className="muted small" style={{ marginBottom: 10 }}>Đồ của <b>{type}</b> xếp đầu, tiếp theo là đồ dùng chung và đồ chưa chọn loại xe.</div>}
      <div className="picker-list">
        <table className="tbl">
          <thead><tr><th style={{ width: 44 }} /><th>Mã</th><th>{labor ? 'Nội dung công' : 'Tên phụ tùng'}</th>{!labor && <th>Loại xe</th>}<th className="r">Giá bán</th><th className="r" style={{ width: 110 }}>{labor ? 'SL' : 'SL lấy'}</th></tr></thead>
          <tbody>
            {list.map((p) => {
              const on = picked[p.id] !== undefined;
              const inOrder = existing.has(p.id);
              return (
                <tr key={p.id} className={`pick-row ${on ? 'on' : ''}`} onClick={() => toggle(p)}>
                  <td><input type="checkbox" checked={on} readOnly /></td>
                  <td className="mono">{p.code}</td>
                  <td>{p.name} {p.stock !== null && !labor && <span className={`badge ${p.stock > 0 ? 'st-done' : 'st-rejected'}`}>Tồn {fmtQty(p.stock)}</span>} {inOrder && <span className="badge">đã có trong phiếu</span>}</td>
                  {!labor && <td className="nowrap">{p.car_type ? <span className="badge">{p.car_type}</span> : <span className="muted">Chưa chọn</span>}</td>}
                  <td className="r">{fmt(p.price)}</td>
                  <td className="r" onClick={(e) => e.stopPropagation()}>
                    {on && (
                      <input type="number" min="0" step="any" className="r" value={picked[p.id]}
                        onChange={(e) => setPicked({ ...picked, [p.id]: e.target.value })} />
                    )}
                  </td>
                </tr>
              );
            })}
            {found.length > MAX_PICK && <tr><td colSpan={6} className="muted c">Còn {found.length - MAX_PICK} {what} nữa — gõ tên để tìm</td></tr>}
            {!list.length && <tr><td colSpan={6} className="muted c">Không tìm thấy {what}</td></tr>}
          </tbody>
        </table>
      </div>
      <div className="actions end" style={{ marginTop: 14 }}>
        {labor && <button className="btn" onClick={onCustom}>Tự nhập công khác</button>}
        <button className="btn ghost" onClick={onClose}>Hủy</button>
        <button className="btn primary" disabled={!n} onClick={() => onAdd(picked)}>Thêm {n || ''} {what} vào phiếu</button>
      </div>
    </Modal>
  );
}

/** Bang kiem ton kho cho ke toan truoc khi xuat */
function StockCheck({ items }) {
  const need = new Map();
  for (const it of items.filter((i) => i.kind === 'part')) {
    const x = need.get(it.part_id) || { ...it, need: 0 };
    x.need += Number(it.qty);
    need.set(it.part_id, x);
  }
  const rows = [...need.values()];
  const short = rows.filter((r) => r.stock < r.need).length;
  return (
    <>
      <table className="tbl">
        <thead><tr><th>Mã</th><th>Phụ tùng</th><th className="r">Tồn hiện tại</th><th className="r">Xuất cho phiếu</th><th className="r">Tồn sau xuất</th><th>Tình trạng</th></tr></thead>
        <tbody>
          {rows.map((r) => {
            const after = r.stock - r.need;
            return (
              <tr key={r.part_id}>
                <td className="mono">{r.part_code}</td><td>{r.part_name}</td>
                <td className="r">{fmtQty(r.stock)} {r.unit}</td>
                <td className="r b">− {fmtQty(r.need)}</td>
                <td className={`r b ${after < 0 ? 'neg' : 'pos'}`}>{fmtQty(after)}</td>
                <td>{after < 0 ? <span className="badge st-rejected">Thiếu {fmtQty(-after)}</span> : <span className="badge st-done">Đủ hàng</span>}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {short > 0 && <div className="alert warn" style={{ marginTop: 12 }}>Có {short} phụ tùng không đủ tồn kho. Hãy nhập kho bổ sung trước, hoặc vẫn xuất (kho sẽ bị âm).</div>}
    </>
  );
}

export default function RepairDetail() {
  const { id } = useParams();
  const isNew = id === 'new';
  const nav = useNavigate();
  const toast = useToast();
  const { user, can } = useAuth();
  const mgr = can('owner', 'accountant');
  const [run, busy] = useAction();
  const [order, setOrder] = useState(isNew ? blank() : null);
  const [error, setError] = useState(null);
  const [picker, setPicker] = useState(null); // null | 'part' | 'labor'
  const customers = useFetch('/partners?kind=customer');
  const parts = useFetch('/parts');
  const mechanics = useFetch('/mechanics');
  const settings = useFetch('/settings');
  // Xe cua khach (khach cu: du cac bien so cua nha xe) + lich su sua chua cua xe dang chon
  const customerId = order?.customer_id || null;
  const vehicles = useFetch(customerId ? `/fleet/${customerId}/vehicles` : null);
  const vehicleList = customerId && vehicles.data ? vehicles.data : [];
  const curKey = plateKey(order?.plate);
  const knownVehicle = vehicleList.find((v) => v.plate_key === curKey);
  const history = useFetch(knownVehicle ? `/fleet/${customerId}/history?plate=${encodeURIComponent(knownVehicle.plate)}` : null);

  useEffect(() => {
    if (isNew) { setOrder(blank()); return; }
    api.get(`/repairs/${id}`).then(setOrder).catch((e) => setError(e.message));
  }, [id, isNew]);

  if (!order) return <div className="page"><Loading error={error} /></div>;

  const st = order.status;
  const editable = st === 'open' || st === 'rejected' || (mgr && (st === 'pending' || st === 'approved'));
  const set = (k, v) => setOrder((o) => ({ ...o, [k]: v }));
  const setItem = (i, patch) => setOrder((o) => ({ ...o, items: o.items.map((it, j) => (j === i ? { ...it, ...patch } : it)) }));
  const removeItem = (i) => setOrder((o) => ({ ...o, items: o.items.filter((_, j) => j !== i) }));
  const addLabor = () => setOrder((o) => ({ ...o, items: [...o.items, { kind: 'labor', description: '', qty: 1, unit_price: 0 }] }));
  const subtotal = order.items.reduce((s, it) => s + Number(it.qty || 0) * Number(it.unit_price || 0), 0);
  const vatRate = order.vat_rate ?? 8; // phieu moi: 8%
  const vat = Math.round((subtotal * vatRate) / 100);
  const total = subtotal + vat;
  const partById = new Map((parts.data || []).map((p) => [p.id, p]));
  // Chi phu tung da tung nhap kho moi co ton that; con lai chi la bang gia
  const stocked = (order?.items || []).filter((it) => it.kind === 'part').map((it) => ({ ...it, stock: it.stock ?? partById.get(it.part_id)?.stock ?? null })).filter((it) => it.stock !== null);

  const addParts = (picked) => {
    setOrder((o) => {
      const items = [...o.items];
      for (const [pid, qty] of Object.entries(picked)) {
        const p = partById.get(Number(pid));
        const q = Number(qty) || 1;
        if (p.kind === 'labor') {
          items.push({ kind: 'labor', description: p.name, qty: q, unit_price: Math.round(p.price) });
          continue;
        }
        const ex = items.findIndex((it) => it.kind === 'part' && it.part_id === p.id);
        if (ex >= 0) items[ex] = { ...items[ex], qty: Number(items[ex].qty) + q };
        else items.push({ kind: 'part', part_id: p.id, part_code: p.code, part_name: p.name, description: p.name, unit: p.unit, stock: p.stock, qty: q, unit_price: Math.round(p.price) });
      }
      return { ...o, items };
    });
    setPicker(null);
  };

  // "Khách lẻ" luon dung dau danh sach chon
  const walkIn = (customers.data || []).find((c) => c.walk_in);
  const isWalkIn = !!walkIn && Number(order.customer_id) === walkIn.id;
  const customerOptions = [
    ...(walkIn ? [{ value: walkIn.id, label: walkIn.name, sub: 'Xe lạ ghé sửa, không có trong danh sách' }] : []),
    ...(customers.data || []).filter((c) => !c.walk_in).map((c) => ({ value: c.id, label: c.name, sub: c.phone })),
  ];
  const createCustomer = async (name) => {
    // Quen go "S" nhu truoc: hieu la khach le
    if (walkIn && ['s', 'khách lẻ', 'khach le'].includes(name.trim().toLowerCase())) return set('customer_id', walkIn.id);
    const r = await run(() => api.post('/partners', { name, kind: 'customer' }), 'Đã thêm khách hàng');
    customers.reload();
    set('customer_id', r.id);
  };

  const validate = () => {
    if (!order.customer_id) { toast.err('Hãy chọn khách hàng'); return false; }
    return true;
  };

  const save = async () => {
    if (!validate()) return;
    const r = await run(() => (isNew ? api.post('/repairs', order) : api.put(`/repairs/${id}`, order)), 'Đã lưu phiếu');
    if (isNew) nav(`/repairs/${r.id}`, { replace: true });
    else setOrder(r);
  };

  const submit = async () => {
    if (!validate()) return;
    if (!order.items.length) return toast.err('Hãy chọn phụ tùng hoặc thêm công việc trước khi gửi');
    if (!confirm('Gửi phiếu cho chủ gara? Sau khi gửi bạn sẽ không sửa được nữa.')) return;
    const r = await run(() => (isNew ? api.post('/repairs', { ...order, submit: true }) : api.post(`/repairs/${id}/submit`, order)), 'Đã gửi chủ gara');
    if (isNew) nav(`/repairs/${r.id}`, { replace: true });
    else setOrder(r);
  };

  const action = async (path, body, confirmMsg, okMsg) => {
    if (confirmMsg && !confirm(confirmMsg)) return null;
    const r = await run(() => api.post(`/repairs/${id}/${path}`, body || {}), okMsg);
    setOrder(r);
    return r;
  };

  // Chu gara/ke toan: luu + khoa phieu + tru kho (phu tung co theo doi ton) + ghi file Excel trong 1 buoc.
  // Server van ghi cong no ngam nhu cu, giao dien khong hien (phan mem chi de lam giay to van phong)
  const complete = async () => {
    if (!validate()) return;
    if (!order.items.length) return toast.err('Hãy chọn phụ tùng hoặc thêm công việc trước khi hoàn tất');
    if (stocked.length && !confirm(`Hoàn tất phiếu? Kho sẽ trừ: ${stocked.map((it) => `${it.part_name} × ${fmtQty(it.qty)}`).join(', ')}.`)) return;
    let oid = id;
    if (isNew) oid = (await run(() => api.post('/repairs', order))).id;
    const finish = (r) => {
      if (isNew) nav(`/repairs/${oid}`, { replace: true });
      setOrder(r);
      // Ghi luon phieu vao file Excel (so phieu + file tong hop cua khach)
      writeFiles(oid, r);
    };
    try {
      finish(await run(() => api.post(`/repairs/${oid}/complete`, order), 'Đã hoàn tất phiếu'));
    } catch (e) {
      if (String(e.message).startsWith('Không đủ tồn kho') && confirm(`${e.message}\n\nVẫn xuất kho (tồn sẽ bị âm)?`)) {
        finish(await run(() => api.post(`/repairs/${oid}/complete`, { force: true }), 'Đã hoàn tất phiếu'));
      } else if (isNew) nav(`/repairs/${oid}`, { replace: true }); // phieu da duoc luu nhap
    }
  };

  /*
   * Xuat Excel KHONG tao file moi neu da cai duong dan:
   *  - So phieu sua chua (Thong tin gara): them/thay 1 sheet cho phieu nay
   *  - File tong hop cua khach (Khach hang > Xe & tong hop): them dong vao sheet bien so (phieu da hoan tat)
   * Chua cai duong dan so phieu thi tai file nhu cu.
   */
  const writeFiles = async (oid, o) => {
    const book = settings.data?.invoice_book_path;
    const cust = (customers.data || []).find((c) => c.id === Number(o.customer_id));
    const done = [];
    if (book) {
      try {
        await api.post(`/repairs/${oid}/to-file`);
        done.push(`sổ phiếu “${fileName(book)}”`);
      } catch (e) { toast.err(`Sổ phiếu: ${e.message}`); }
    } else {
      await download(`/repairs/${oid}/invoice.xlsx`).catch((e) => toast.err(e.message));
    }
    if (cust?.summary_path && o.status === 'done') {
      try {
        await api.post(`/fleet/${cust.id}/to-file`, { order_id: oid });
        done.push(`file tổng hợp “${fileName(cust.summary_path)}”`);
      } catch (e) { toast.err(`File tổng hợp: ${e.message}`); }
    }
    if (done.length) toast.ok(`Đã cập nhật vào ${done.join(' và ')}`);
  };

  // Xuat phieu sua chua ra Excel (luu cac chinh sua dang go truoc de file khop voi man hinh)
  const exportExcel = async () => {
    if (editable && !validate()) return;
    let o = order;
    if (editable) o = await run(() => api.put(`/repairs/${id}`, order));
    setOrder(o);
    await run(() => writeFiles(Number(id), o));
  };

  const remove = async () => {
    if (!confirm('Xóa phiếu sửa chữa này?')) return;
    await run(() => api.del(`/repairs/${id}`), 'Đã xóa phiếu');
    nav('/repairs');
  };

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <div className="kicker">Phiếu sửa chữa</div>
          <h2>
            {isNew ? 'Tiếp nhận xe mới' : order.code}{' '}
            {!isNew && <span className={`badge st-${st}`}>{STATUS_NAMES[st]}</span>}
          </h2>
        </div>
        <div className="actions no-print">
          <button className="btn ghost" onClick={() => nav('/repairs')}><Icon name="back" /> Danh sách</button>
          {!isNew && <button className="btn" onClick={() => window.print()}><Icon name="print" /> In phiếu</button>}
          {!isNew && st !== 'cancelled' && (
            <button className="btn" onClick={exportExcel} disabled={busy}
              title={settings.data?.invoice_book_path ? `Ghi vào ${settings.data.invoice_book_path}` : 'Tải file Excel'}>
              <Icon name="sheet" /> {settings.data?.invoice_book_path ? 'Ghi vào sổ Excel' : 'Xuất Excel'}
            </button>
          )}
          {!isNew && st !== 'cancelled' && (
            <button className="btn primary" onClick={() => nav(`/repairs/${id}/invoice`)}><Icon name="receipt" /> {st === 'done' ? 'Hóa đơn' : 'Báo giá'}</button>
          )}
        </div>
      </div>

      {!isNew && <Stepper order={order} />}

      {st === 'rejected' && order.reject_reason && (
        <div className="alert err no-print"><b>Chủ gara đã trả lại phiếu:</b> {order.reject_reason}</div>
      )}
      {['pending', 'approved'].includes(st) && user.role === 'staff' && (
        <div className="alert warn no-print">Phiếu đã gửi cho chủ gara.</div>
      )}

      <div className="card print-area">
        <div className="print-only print-title">PHIẾU SỬA CHỮA {order.code}</div>
        <div className="form grid4">
          <Field label="Khách hàng *" span={2}>
            {!editable ? <input value={order.customer_name || ''} disabled /> : (
              <SearchSelect options={customerOptions} value={order.customer_id} onChange={(v) => set('customer_id', v)}
                onCreate={createCustomer} placeholder="Tìm hoặc thêm khách hàng..." />
            )}
          </Field>
          <Field label={vehicleList.length && !isWalkIn ? `Biển số (${vehicleList.length} xe của khách)` : 'Biển số'}>
            <input value={order.plate} disabled={!editable} list="customer-plates" placeholder={vehicleList.length ? 'Chọn hoặc gõ biển số...' : ''}
              onChange={(e) => {
                const v = vehicleList.find((x) => x.plate_key === plateKey(e.target.value));
                setOrder((o) => ({ ...o, plate: e.target.value, car_model: o.car_model || v?.car_model || '' }));
              }} />
            <datalist id="customer-plates">
              {vehicleList.map((v) => (
                <option key={v.id} value={v.plate}>{[v.car_model, v.visits ? `${v.visits} lần sửa` : '', v.last_date ? `gần nhất ${vnDate(v.last_date)}` : ''].filter(Boolean).join(' · ')}</option>
              ))}
            </datalist>
          </Field>
          <Field label="Loại xe">
            {editable ? <CarModelField value={order.car_model} onChange={(v) => set('car_model', v)} /> : <input value={order.car_model} disabled />}
          </Field>
          <Field label="Số km"><input value={order.odometer} disabled={!editable} onChange={(e) => set('odometer', e.target.value)} /></Field>
          <Field label="Ngày nhận xe"><input type="date" value={order.received_at} disabled={!editable} onChange={(e) => set('received_at', e.target.value)} /></Field>
          <Field label="Thợ phụ trách" span={2}>
            {editable ? (
              <select value={order.mechanic_id || ''} onChange={(e) => set('mechanic_id', e.target.value)}>
                <option value="">— Chưa phân công —</option>
                {(mechanics.data || []).map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
              </select>
            ) : <input value={order.assigned_name || '— Chưa phân công —'} disabled />}
          </Field>
          <Field label="Tình trạng xe / yêu cầu của khách" span={4}>
            <textarea rows={2} value={order.note} disabled={!editable} onChange={(e) => set('note', e.target.value)} />
          </Field>
        </div>

        <div className="section-head">
          <h3>Phụ tùng & công việc</h3>
          {editable && (
            <div className="actions no-print">
              <button className="btn primary" onClick={() => setPicker('part')}><Icon name="box" /> Chọn phụ tùng</button>
              <button className="btn" onClick={() => setPicker('labor')}><Icon name="plus" /> Công thợ</button>
            </div>
          )}
        </div>
        <table className="tbl items">
          <thead>
            <tr>
              <th style={{ width: 100 }}>Loại</th><th>Nội dung / Phụ tùng</th>
              <th className="r" style={{ width: 100 }}>SL</th><th className="r" style={{ width: 140 }}>Đơn giá</th>
              <th className="r" style={{ width: 140 }}>Thành tiền</th><th style={{ width: 160 }}>Ghi chú</th>
              {editable && <th className="no-print" style={{ width: 44 }} />}
            </tr>
          </thead>
          <tbody>
            {order.items.map((it, i) => {
              return (
                <tr key={i}>
                  <td><span className={`kind ${it.kind}`}>{it.kind === 'part' ? 'Phụ tùng' : 'Công thợ'}</span></td>
                  <td>
                    {it.kind === 'part' ? (
                      <><span className="mono">{it.part_code}</span> {it.part_name || it.description} {partById.get(it.part_id)?.car_type && <span className="badge">{partById.get(it.part_id).car_type}</span>}</>
                    ) : editable ? (
                      <input value={it.description} placeholder="VD: Thay dầu máy, bảo dưỡng phanh..." onChange={(e) => setItem(i, { description: e.target.value })} />
                    ) : it.description}
                  </td>
                  <td className="r">{editable ? <input type="number" min="0" step="any" value={it.qty} onChange={(e) => setItem(i, { qty: e.target.value })} /> : fmtQty(it.qty)}</td>
                  <td className="r">{editable ? <input type="number" min="0" step="any" value={it.unit_price} onChange={(e) => setItem(i, { unit_price: e.target.value })} /> : fmt(it.unit_price)}</td>
                  <td className="r">{fmt(Number(it.qty || 0) * Number(it.unit_price || 0))}</td>
                  <td>{editable ? <input value={it.note || ''} maxLength={200} placeholder="VD: thay kim 12" onChange={(e) => setItem(i, { note: e.target.value })} /> : it.note}</td>
                  {editable && <td className="no-print"><button className="btn ghost danger sm" onClick={() => removeItem(i)}><Icon name="x" size={16} /></button></td>}
                </tr>
              );
            })}
            {!order.items.length && <tr><td colSpan={7} className="muted c">Chưa có hạng mục — bấm “Chọn phụ tùng” để tick các phụ tùng cần dùng</td></tr>}
          </tbody>
          <tfoot>
            {vatRate > 0 && <tr><td colSpan={4} className="r">Cộng tiền hàng</td><td className="r">{fmt(subtotal)}</td><td />{editable && <td className="no-print" />}</tr>}
            {vatRate > 0 && <tr><td colSpan={4} className="r">Thuế GTGT {vatRate}%</td><td className="r">{fmt(vat)}</td><td />{editable && <td className="no-print" />}</tr>}
            <tr><td colSpan={4} className="r"><b>{vatRate > 0 ? 'Tổng tiền thanh toán' : 'Tổng cộng'}</b></td><td className="r"><b>{fmt(total)}</b></td><td />{editable && <td className="no-print" />}</tr>
          </tfoot>
        </table>
        {!isNew && (
          <div className="meta no-print">
            Người lập: <b>{order.created_name || '—'}</b>
            {order.submitted_at && <> · Gửi duyệt: <b>{order.submitted_at.slice(0, 16)}</b></>}
            {order.approved_name && <> · Duyệt bởi: <b>{order.approved_name}</b></>}
            {order.completed_name && <> · Hoàn tất: <b>{order.completed_name}</b> ngày {vnDate(order.completed_at)}</>}
          </div>
        )}
      </div>

      {knownVehicle && history.data && history.data.plate_key === curKey && (
        <VehicleHistory data={history.data} showMoney={mgr} currentId={order.id} />
      )}

      {/* Chi hien voi phu tung da tung nhap kho (con lai chi la bang gia, khong theo doi ton) */}
      {mgr && editable && stocked.length > 0 && (
        <div className="card no-print stock-check">
          <h3>Kiểm tra tồn kho trước khi xuất</h3>
          <StockCheck items={stocked} />
        </div>
      )}

      <div className="actions end no-print">
        {!isNew && mgr && st !== 'done' && <button className="btn danger" onClick={remove} disabled={busy}>Xóa phiếu</button>}
        {!isNew && ['open', 'rejected'].includes(st) && (
          <button className="btn" onClick={() => action('cancel', null, 'Hủy phiếu sửa chữa này?', 'Đã hủy phiếu')} disabled={busy}>Hủy phiếu</button>
        )}
        {!isNew && mgr && ['pending', 'approved'].includes(st) && (
          <button className="btn" onClick={() => action('cancel', null, 'Hủy phiếu sửa chữa này?', 'Đã hủy phiếu')} disabled={busy}>Hủy phiếu</button>
        )}
        {(st === 'done' || st === 'cancelled') && mgr && (
          <button className="btn" disabled={busy} onClick={() => action('reopen', null,
            st === 'done' ? 'Mở lại phiếu để sửa? Phụ tùng đã trừ kho sẽ được cộng lại.' : 'Khôi phục phiếu đã hủy?', 'Đã mở lại phiếu')}>Mở lại phiếu</button>
        )}

        {editable && <button className={`btn ${mgr ? 'primary' : ''}`} onClick={save} disabled={busy}><Icon name="save" /> Lưu phiếu</button>}
        {!mgr && ['open', 'rejected'].includes(st) && (
          <button className="btn primary" onClick={submit} disabled={busy}><Icon name="check" /> Gửi cho chủ gara</button>
        )}
        {mgr && editable && (
          <button className="btn" onClick={complete} disabled={busy}><Icon name="check" /> Hoàn tất & xuất Excel</button>
        )}
      </div>

      {picker && (
        <PartPicker labor={picker === 'labor'} parts={(parts.data || []).filter((p) => (p.kind === 'labor') === (picker === 'labor'))} carModel={order.car_model} existing={new Set(order.items.filter((i) => i.kind === 'part').map((i) => i.part_id))}
          onClose={() => setPicker(null)} onAdd={addParts} onCustom={() => { addLabor(); setPicker(null); }} />
      )}
    </div>
  );
}
