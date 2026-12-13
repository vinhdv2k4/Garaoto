import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { api, fmt, fmtQty, today, vnDate, STATUS_NAMES } from '../api.js';
import { useAuth } from '../auth.jsx';
import { Field, Loading, Modal, SearchSelect, useAction, useFetch, useToast } from '../components/ui.jsx';
import Icon from '../components/Icon.jsx';

const blank = () => ({
  customer_id: '', plate: '', car_model: '', odometer: '', received_at: today(),
  assigned_to: '', note: '', status: 'open', items: [],
});

const STEPS = [
  ['open', 'Thợ lập phiếu', 'Chọn phụ tùng, công việc'],
  ['pending', 'Chủ gara duyệt', 'Kiểm tra & phê duyệt'],
  ['approved', 'Kế toán xuất kho', 'Kiểm tồn & trừ kho'],
  ['done', 'Hoàn thành', 'Đã ghi công nợ'],
];
const STEP_INDEX = { open: 0, rejected: 0, pending: 1, approved: 2, done: 3, cancelled: -1 };

function Stepper({ order }) {
  const cur = STEP_INDEX[order.status];
  const when = [order.submitted_at || order.created_at, order.approved_at, order.completed_at, order.completed_at];
  const who = [order.created_name, order.approved_name, order.completed_name, null];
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

/** Hop chon phu tung bang o tick: tick nhieu phu tung, nhap so luong, bam Them */
function PartPicker({ parts, existing, onClose, onAdd }) {
  const [q, setQ] = useState('');
  const [picked, setPicked] = useState({}); // part_id -> qty
  const lower = q.toLowerCase();
  const list = parts.filter((p) => !q || p.name.toLowerCase().includes(lower) || p.code.toLowerCase().includes(lower)).slice(0, 300);
  const n = Object.keys(picked).length;

  const toggle = (p) => setPicked((x) => {
    const y = { ...x };
    if (y[p.id]) delete y[p.id];
    else y[p.id] = 1;
    return y;
  });

  return (
    <Modal title="Chọn phụ tùng" onClose={onClose} wide>
      <div className="toolbar" style={{ marginBottom: 12 }}>
        <input autoFocus placeholder="Tìm theo tên hoặc mã phụ tùng..." value={q} onChange={(e) => setQ(e.target.value)} style={{ flex: 1 }} />
        <span className="muted">Đã chọn: <b className="accent">{n}</b></span>
      </div>
      <div className="picker-list">
        <table className="tbl">
          <thead><tr><th style={{ width: 44 }} /><th>Mã</th><th>Tên phụ tùng</th><th className="r">Tồn kho</th><th className="r">Đơn giá</th><th className="r" style={{ width: 110 }}>SL lấy</th></tr></thead>
          <tbody>
            {list.map((p) => {
              const on = picked[p.id] !== undefined;
              const inOrder = existing.has(p.id);
              return (
                <tr key={p.id} className={`pick-row ${on ? 'on' : ''}`} onClick={() => toggle(p)}>
                  <td><input type="checkbox" checked={on} readOnly /></td>
                  <td className="mono">{p.code}</td>
                  <td>{p.name} {inOrder && <span className="badge">đã có trong phiếu</span>}</td>
                  <td className={`r ${p.stock <= 0 ? 'neg' : ''}`}>{fmtQty(p.stock)} {p.unit}</td>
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
            {!list.length && <tr><td colSpan={6} className="muted c">Không tìm thấy phụ tùng</td></tr>}
          </tbody>
        </table>
      </div>
      <div className="actions end" style={{ marginTop: 14 }}>
        <button className="btn ghost" onClick={onClose}>Hủy</button>
        <button className="btn primary" disabled={!n} onClick={() => onAdd(picked)}>Thêm {n || ''} phụ tùng vào phiếu</button>
      </div>
    </Modal>
  );
}

function RejectForm({ onClose, onSubmit }) {
  const [reason, setReason] = useState('');
  return (
    <Modal title="Từ chối phiếu" onClose={onClose}>
      <form className="form" onSubmit={(e) => { e.preventDefault(); onSubmit(reason); }}>
        <Field label="Lý do (thợ sẽ thấy để sửa lại)">
          <textarea rows={3} autoFocus required value={reason} onChange={(e) => setReason(e.target.value)} placeholder="VD: Lọc nhớt chỉ cần 1 cái, bỏ công vệ sinh..." />
        </Field>
        <div className="actions end">
          <button type="button" className="btn ghost" onClick={onClose}>Hủy</button>
          <button className="btn danger" disabled={!reason.trim()}>Từ chối & trả lại thợ</button>
        </div>
      </form>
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
  if (!rows.length) return <div className="muted">Phiếu không có phụ tùng — chỉ ghi công nợ tiền công.</div>;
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

/** Thu tien khach cho phieu: ghi phieu thu vao so quy + giam cong no */
function PayForm({ order, onClose, onPaid }) {
  const [run, busy] = useAction();
  const [f, setF] = useState({ amount: Math.round(order.remaining), method: 'cash', entry_date: today(), person: order.customer_name || '' });
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const submit = async (e) => {
    e.preventDefault();
    onPaid(await run(() => api.post(`/repairs/${order.id}/pay`, f), 'Đã thu tiền & ghi sổ quỹ'));
  };
  return (
    <Modal title={`Thu tiền phiếu ${order.code}`} onClose={onClose}>
      <form className="form grid2" onSubmit={submit}>
        <div className="span2 pay-sum">
          <div><span>Tổng tiền</span><b>{fmt(order.total)}</b></div>
          <div><span>Đã thu</span><b>{fmt(order.paid)}</b></div>
          <div><span>Còn phải thu</span><b className="neg-text">{fmt(order.remaining)}</b></div>
        </div>
        <Field label="Số tiền thu (đ) *">
          <input type="number" min="1" step="any" value={f.amount} onChange={set('amount')} required autoFocus />
        </Field>
        <Field label="Hình thức">
          <select value={f.method} onChange={set('method')}>
            <option value="cash">Tiền mặt</option>
            <option value="bank">Chuyển khoản</option>
          </select>
        </Field>
        <Field label="Ngày thu"><input type="date" value={f.entry_date} onChange={set('entry_date')} required /></Field>
        <Field label="Người nộp tiền"><input value={f.person} onChange={set('person')} /></Field>
        <div className="actions end span2">
          <button type="button" className="btn ghost" onClick={onClose}>Hủy</button>
          <button className="btn primary" disabled={busy}><Icon name="money" /> Thu {fmt(f.amount)} đ</button>
        </div>
      </form>
    </Modal>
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
  const [picker, setPicker] = useState(false);
  const [rejecting, setRejecting] = useState(false);
  const [paying, setPaying] = useState(false);
  const customers = useFetch('/partners?kind=customer');
  const parts = useFetch('/parts');
  const staff = useFetch('/users/brief');

  useEffect(() => {
    if (isNew) { setOrder(blank()); return; }
    api.get(`/repairs/${id}`).then(setOrder).catch((e) => setError(e.message));
  }, [id, isNew]);

  if (!order) return <div className="page"><Loading error={error} /></div>;

  const st = order.status;
  const editable = st === 'open' || st === 'rejected' || (st === 'pending' && mgr);
  const set = (k, v) => setOrder((o) => ({ ...o, [k]: v }));
  const setItem = (i, patch) => setOrder((o) => ({ ...o, items: o.items.map((it, j) => (j === i ? { ...it, ...patch } : it)) }));
  const removeItem = (i) => setOrder((o) => ({ ...o, items: o.items.filter((_, j) => j !== i) }));
  const addLabor = () => setOrder((o) => ({ ...o, items: [...o.items, { kind: 'labor', description: '', qty: 1, unit_price: 0 }] }));
  const total = order.items.reduce((s, it) => s + Number(it.qty || 0) * Number(it.unit_price || 0), 0);
  const partById = new Map((parts.data || []).map((p) => [p.id, p]));

  const addParts = (picked) => {
    setOrder((o) => {
      const items = [...o.items];
      for (const [pid, qty] of Object.entries(picked)) {
        const p = partById.get(Number(pid));
        const q = Number(qty) || 1;
        const ex = items.findIndex((it) => it.kind === 'part' && it.part_id === p.id);
        if (ex >= 0) items[ex] = { ...items[ex], qty: Number(items[ex].qty) + q };
        else items.push({ kind: 'part', part_id: p.id, part_code: p.code, part_name: p.name, description: p.name, unit: p.unit, stock: p.stock, qty: q, unit_price: Math.round(p.price) });
      }
      return { ...o, items };
    });
    setPicker(false);
  };

  const customerOptions = (customers.data || []).map((c) => ({ value: c.id, label: c.name, sub: c.phone }));
  const createCustomer = async (name) => {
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
    if (!confirm('Gửi phiếu cho chủ gara duyệt? Sau khi gửi bạn sẽ không sửa được nữa (trừ khi bị trả lại).')) return;
    const r = await run(() => (isNew ? api.post('/repairs', { ...order, submit: true }) : api.post(`/repairs/${id}/submit`, order)), 'Đã gửi duyệt');
    if (isNew) nav(`/repairs/${r.id}`, { replace: true });
    else setOrder(r);
  };

  const action = async (path, body, confirmMsg, okMsg) => {
    if (confirmMsg && !confirm(confirmMsg)) return null;
    const r = await run(() => api.post(`/repairs/${id}/${path}`, body || {}), okMsg);
    setOrder(r);
    return r;
  };

  const approve = async () => {
    if (st === 'pending' && editable) await run(() => api.put(`/repairs/${id}`, order)); // luu chinh sua gia (neu co)
    await action('approve', null, `Duyệt phiếu ${order.code} — tổng ${fmt(total)}?`, 'Đã duyệt phiếu, chuyển kế toán xuất kho');
  };

  const complete = async () => {
    if (!confirm('Xác nhận xuất kho: trừ tồn kho các phụ tùng và ghi tổng tiền vào công nợ của khách?')) return;
    try {
      await run(() => api.post(`/repairs/${id}/complete`, {}), 'Đã xuất kho & ghi công nợ');
    } catch (e) {
      if (!String(e.message).startsWith('Không đủ tồn kho')) return;
      if (!confirm(`${e.message}\n\nVẫn xuất kho (tồn sẽ bị âm)?`)) return;
      await run(() => api.post(`/repairs/${id}/complete`, { force: true }), 'Đã xuất kho & ghi công nợ');
    }
    setOrder(await api.get(`/repairs/${id}`));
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
            <button className="btn primary" onClick={() => nav(`/repairs/${id}/invoice`)}><Icon name="receipt" /> {st === 'done' ? 'Hóa đơn' : 'Báo giá'}</button>
          )}
        </div>
      </div>

      {!isNew && <Stepper order={order} />}

      {st === 'rejected' && order.reject_reason && (
        <div className="alert err no-print"><b>Chủ gara đã trả lại phiếu:</b> {order.reject_reason}</div>
      )}
      {st === 'pending' && user.role === 'staff' && (
        <div className="alert warn no-print">Phiếu đã gửi, đang chờ chủ gara duyệt.</div>
      )}
      {st === 'approved' && user.role === 'staff' && (
        <div className="alert ok no-print">Chủ gara đã duyệt. Kế toán sẽ xuất phụ tùng cho bạn.</div>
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
          <Field label="Biển số"><input value={order.plate} disabled={!editable} onChange={(e) => set('plate', e.target.value)} /></Field>
          <Field label="Loại xe"><input value={order.car_model} disabled={!editable} onChange={(e) => set('car_model', e.target.value)} /></Field>
          <Field label="Số km"><input value={order.odometer} disabled={!editable} onChange={(e) => set('odometer', e.target.value)} /></Field>
          <Field label="Ngày nhận xe"><input type="date" value={order.received_at} disabled={!editable} onChange={(e) => set('received_at', e.target.value)} /></Field>
          <Field label="Thợ phụ trách" span={2}>
            <select value={order.assigned_to || ''} disabled={!editable} onChange={(e) => set('assigned_to', e.target.value)}>
              <option value="">— Chưa phân công —</option>
              {(staff.data || []).map((u) => <option key={u.id} value={u.id}>{u.full_name}</option>)}
            </select>
          </Field>
          <Field label="Tình trạng xe / yêu cầu của khách" span={4}>
            <textarea rows={2} value={order.note} disabled={!editable} onChange={(e) => set('note', e.target.value)} />
          </Field>
        </div>

        <div className="section-head">
          <h3>Phụ tùng & công việc</h3>
          {editable && (
            <div className="actions no-print">
              <button className="btn primary" onClick={() => setPicker(true)}><Icon name="box" /> Chọn phụ tùng</button>
              <button className="btn" onClick={addLabor}><Icon name="plus" /> Công thợ</button>
            </div>
          )}
        </div>
        <table className="tbl items">
          <thead>
            <tr>
              <th style={{ width: 100 }}>Loại</th><th>Nội dung / Phụ tùng</th>
              <th className="r" style={{ width: 110 }}>Tồn kho</th>
              <th className="r" style={{ width: 100 }}>SL</th><th className="r" style={{ width: 140 }}>Đơn giá</th>
              <th className="r" style={{ width: 140 }}>Thành tiền</th>{editable && <th className="no-print" style={{ width: 44 }} />}
            </tr>
          </thead>
          <tbody>
            {order.items.map((it, i) => {
              const stock = it.kind === 'part' ? (it.stock ?? partById.get(it.part_id)?.stock) : null;
              const lowStock = st !== 'done' && stock !== null && stock < Number(it.qty);
              return (
                <tr key={i}>
                  <td><span className={`kind ${it.kind}`}>{it.kind === 'part' ? 'Phụ tùng' : 'Công thợ'}</span></td>
                  <td>
                    {it.kind === 'part' ? (
                      <><span className="mono">{it.part_code}</span> {it.part_name || it.description}</>
                    ) : editable ? (
                      <input value={it.description} placeholder="VD: Thay dầu máy, bảo dưỡng phanh..." onChange={(e) => setItem(i, { description: e.target.value })} />
                    ) : it.description}
                  </td>
                  <td className={`r ${lowStock ? 'neg' : 'muted'}`}>{stock !== null && stock !== undefined ? fmtQty(stock) : ''}</td>
                  <td className="r">{editable ? <input type="number" min="0" step="any" value={it.qty} onChange={(e) => setItem(i, { qty: e.target.value })} /> : fmtQty(it.qty)}</td>
                  <td className="r">{editable ? <input type="number" min="0" step="any" value={it.unit_price} onChange={(e) => setItem(i, { unit_price: e.target.value })} /> : fmt(it.unit_price)}</td>
                  <td className="r">{fmt(Number(it.qty || 0) * Number(it.unit_price || 0))}</td>
                  {editable && <td className="no-print"><button className="btn ghost danger sm" onClick={() => removeItem(i)}><Icon name="x" size={16} /></button></td>}
                </tr>
              );
            })}
            {!order.items.length && <tr><td colSpan={7} className="muted c">Chưa có hạng mục — bấm “Chọn phụ tùng” để tick các phụ tùng cần dùng</td></tr>}
          </tbody>
          <tfoot><tr><td colSpan={5} className="r"><b>Tổng cộng</b></td><td className="r"><b>{fmt(total)}</b></td>{editable && <td className="no-print" />}</tr></tfoot>
        </table>
        {!isNew && (
          <div className="meta no-print">
            Người lập: <b>{order.created_name || '—'}</b>
            {order.submitted_at && <> · Gửi duyệt: <b>{order.submitted_at.slice(0, 16)}</b></>}
            {order.approved_name && <> · Duyệt bởi: <b>{order.approved_name}</b></>}
            {order.completed_name && <> · Xuất kho: <b>{order.completed_name}</b> ngày {vnDate(order.completed_at)}</>}
          </div>
        )}
      </div>

      {/* Ke toan: kiem tra ton kho truoc khi xuat */}
      {st === 'approved' && mgr && (
        <div className="card no-print stock-check">
          <h3>Kiểm tra tồn kho trước khi xuất</h3>
          <StockCheck items={order.items} />
        </div>
      )}

      {/* Thanh toan: ke toan/chu thu tien khach (ghi so quy + giam cong no) */}
      {!isNew && mgr && ['approved', 'done'].includes(st) && order.total > 0 && (
        <div className="card no-print pay-card">
          <div className="card-head">
            <div>
              <h3>Thanh toán</h3>
              <div className="card-sub">Mỗi lần thu tiền tạo một phiếu thu trong sổ quỹ và trừ vào công nợ của khách.</div>
            </div>
            <span className={`badge ${order.remaining <= 0.5 ? 'st-done' : order.paid > 0 ? 'st-pending' : 'st-rejected'}`}>
              {order.remaining <= 0.5 ? 'Đã thanh toán' : order.paid > 0 ? 'Thanh toán một phần' : 'Chưa thanh toán'}
            </span>
          </div>
          <div className="pay-sum">
            <div><span>Tổng tiền</span><b>{fmt(order.total)}</b></div>
            <div><span>Đã thu</span><b className="pos-text">{fmt(order.paid)}</b></div>
            <div><span>Còn phải thu</span><b className={order.remaining > 0.5 ? 'neg-text' : ''}>{fmt(order.remaining)}</b></div>
            {order.remaining > 0.5 && <button className="btn primary" onClick={() => setPaying(true)}><Icon name="money" /> Thu tiền</button>}
          </div>
          {order.payments.length > 0 && (
            <table className="tbl compact">
              <thead><tr><th>Ngày</th><th>Số phiếu</th><th>Hình thức</th><th>Người thu</th><th className="r">Số tiền</th><th /></tr></thead>
              <tbody>
                {order.payments.map((p) => (
                  <tr key={p.id}>
                    <td>{vnDate(p.entry_date)}</td><td className="mono">{p.code}</td>
                    <td>{p.method === 'bank' ? 'Chuyển khoản' : 'Tiền mặt'}</td><td>{p.created_name}</td>
                    <td className="r b">{fmt(p.amount)}</td>
                    <td className="r"><button className="btn ghost sm" onClick={() => nav(`/cash/${p.id}/print`)}><Icon name="print" size={15} /> In phiếu thu</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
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
            st === 'done' ? 'Mở lại phiếu: hoàn lại kho và xóa công nợ đã ghi, phiếu quay về “Đã duyệt”. Tiếp tục?' : 'Khôi phục phiếu đã hủy?', 'Đã mở lại phiếu')}>Mở lại phiếu</button>
        )}

        {editable && <button className="btn" onClick={save} disabled={busy}><Icon name="save" /> Lưu nháp</button>}
        {['open', 'rejected'].includes(st) && (
          <button className="btn primary" onClick={submit} disabled={busy}><Icon name="check" /> Xác nhận & gửi duyệt</button>
        )}

        {user.role === 'owner' && ['pending', 'approved'].includes(st) && (
          <button className="btn danger" onClick={() => setRejecting(true)} disabled={busy}>{st === 'approved' ? 'Thu hồi duyệt' : 'Từ chối'}</button>
        )}
        {user.role === 'owner' && st === 'pending' && (
          <button className="btn primary" onClick={approve} disabled={busy}><Icon name="check" /> Duyệt phiếu</button>
        )}
        {mgr && st === 'approved' && (
          <button className="btn primary" onClick={complete} disabled={busy}><Icon name="out" /> Xác nhận xuất kho & ghi công nợ</button>
        )}
      </div>

      {picker && (
        <PartPicker parts={parts.data || []} existing={new Set(order.items.filter((i) => i.kind === 'part').map((i) => i.part_id))}
          onClose={() => setPicker(false)} onAdd={addParts} />
      )}
      {paying && <PayForm order={order} onClose={() => setPaying(false)} onPaid={(o) => { setOrder(o); setPaying(false); }} />}
      {rejecting && (
        <RejectForm onClose={() => setRejecting(false)} onSubmit={async (reason) => {
          await action('reject', { reason }, null, 'Đã trả lại phiếu cho thợ');
          setRejecting(false);
        }} />
      )}
    </div>
  );
}
