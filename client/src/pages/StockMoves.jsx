import { useState } from 'react';
import { api, download, fmt, fmtQty, monthOf, qs, rangeFromUrl, today, vnDate } from '../api.js';
import { DateRange, Empty, Field, Loading, Modal, SearchSelect, useAction, useFetch, useToast } from '../components/ui.jsx';

const newLine = () => ({ part_id: '', qty: 1, unit_price: 0, vat_rate: 0 });

/** Tao phieu nhap/xuat nhieu dong, hoac sua 1 dong */
function MoveForm({ type, move, onClose, onSaved }) {
  const isIn = type === 'IN';
  const toast = useToast();
  const [run, busy] = useAction();
  const parts = useFetch('/parts');
  const partners = useFetch('/partners?kind=' + (isIn ? 'supplier' : 'customer'));
  const [h, setH] = useState(move
    ? { move_date: move.move_date, invoice_no: move.invoice_no, partner_id: move.partner_id || '', note: move.note, record_debt: true }
    : { move_date: today(), invoice_no: '', partner_id: '', note: '', record_debt: true });
  const [lines, setLines] = useState(move
    ? [{ part_id: move.part_id, qty: move.qty, unit_price: move.unit_price, vat_rate: move.vat_rate }]
    : [newLine()]);

  const partOptions = (parts.data || []).filter((p) => p.kind !== 'labor').map((p) => ({ value: p.id, label: p.car_type ? `${p.name} (${p.car_type})` : p.name, sub: `${p.code}${p.stock === null ? '' : ` · Tồn ${fmtQty(p.stock)}`} · Giá bán ${fmt(p.price)}` }));
  const partnerOptions = (partners.data || []).map((p) => ({ value: p.id, label: p.name, sub: p.phone }));
  const setLine = (i, patch) => setLines((ls) => ls.map((l, j) => (j === i ? { ...l, ...patch } : l)));
  const total = lines.reduce((s, l) => s + l.qty * l.unit_price * (1 + l.vat_rate / 100), 0);

  const createPartner = async (name) => {
    const r = await run(() => api.post('/partners', { name, kind: isIn ? 'supplier' : 'customer' }), 'Đã thêm');
    partners.reload();
    setH((x) => ({ ...x, partner_id: r.id }));
  };

  const submit = async (e) => {
    e.preventDefault();
    if (lines.some((l) => !l.part_id)) return toast.err('Hãy chọn vật tư cho tất cả các dòng');
    if (move) await run(() => api.put(`/stock/moves/${move.id}`, { ...h, ...lines[0] }), 'Đã cập nhật');
    else await run(() => api.post('/stock/moves', { ...h, type, lines }), `Đã lưu phiếu ${isIn ? 'nhập' : 'xuất'}`);
    onSaved();
  };

  return (
    <Modal title={move ? 'Sửa dòng' : isIn ? 'Phiếu nhập kho' : 'Phiếu xuất kho'} onClose={onClose} wide>
      <form onSubmit={submit}>
        <div className="form grid4">
          <Field label="Ngày"><input type="date" value={h.move_date} onChange={(e) => setH({ ...h, move_date: e.target.value })} required /></Field>
          <Field label="Số HĐ"><input value={h.invoice_no} onChange={(e) => setH({ ...h, invoice_no: e.target.value })} /></Field>
          <Field label={isIn ? 'Nhà cung cấp' : 'Khách hàng'} span={2}>
            <SearchSelect options={partnerOptions} value={h.partner_id} onChange={(v) => setH({ ...h, partner_id: v })} onCreate={createPartner} />
          </Field>
          <Field label="Ghi chú" span={isIn || move ? 4 : 3}><input value={h.note} onChange={(e) => setH({ ...h, note: e.target.value })} /></Field>
          {!isIn && !move && (
            <label className="check field"><input type="checkbox" checked={h.record_debt} onChange={(e) => setH({ ...h, record_debt: e.target.checked })} /> Ghi công nợ cho khách</label>
          )}
        </div>
        <table className="tbl items">
          <thead><tr><th>Vật tư</th><th className="r" style={{ width: 90 }}>SL</th><th className="r" style={{ width: 130 }}>{isIn ? 'Giá mua vào' : 'Giá bán'}</th><th className="r" style={{ width: 80 }}>VAT %</th><th className="r" style={{ width: 130 }}>Tổng tiền</th>{!move && <th style={{ width: 40 }} />}</tr></thead>
          <tbody>
            {lines.map((l, i) => (
              <tr key={i}>
                <td>
                  <SearchSelect options={partOptions} value={l.part_id} placeholder="Tìm vật tư theo tên hoặc mã..."
                    onChange={(v) => {
                      const p = parts.data.find((x) => x.id === v);
                      // Nhap kho: gia mua vao phai tu go, khong lay gia ban
                      setLine(i, { part_id: v, unit_price: l.unit_price || (isIn ? 0 : p?.price) || 0 });
                    }} />
                </td>
                <td><input type="number" className="r" min="0" step="any" value={l.qty} onChange={(e) => setLine(i, { qty: Number(e.target.value) })} /></td>
                <td><input type="number" className="r" min="0" step="any" value={l.unit_price} onChange={(e) => setLine(i, { unit_price: Number(e.target.value) })} /></td>
                <td><input type="number" className="r" min="0" step="any" value={l.vat_rate} onChange={(e) => setLine(i, { vat_rate: Number(e.target.value) })} /></td>
                <td className="r">{fmt(l.qty * l.unit_price * (1 + l.vat_rate / 100))}</td>
                {!move && <td><button type="button" className="btn ghost danger" onClick={() => setLines(lines.filter((_, j) => j !== i))}>✕</button></td>}
              </tr>
            ))}
          </tbody>
          <tfoot><tr><td colSpan={4} className="r"><b>Tổng cộng</b></td><td className="r"><b>{fmt(total)}</b></td>{!move && <td />}</tr></tfoot>
        </table>
        <div className="actions">
          {!move && <button type="button" className="btn" onClick={() => setLines([...lines, newLine()])}>+ Thêm dòng</button>}
          <span className="grow" />
          <button type="button" className="btn ghost" onClick={onClose}>Hủy</button>
          <button className="btn primary" disabled={busy || !lines.length}>Lưu</button>
        </div>
      </form>
    </Modal>
  );
}

export default function StockMoves({ type }) {
  const isIn = type === 'IN';
  const [rg, setRg] = useState(rangeFromUrl);
  const [q, setQ] = useState('');
  const [form, setForm] = useState(null); // null | 'new' | move
  const { data, error, reload } = useFetch('/stock/moves' + qs({ type, ...rg, q }));
  // Ky dang xem trong: goi y nhay toi thang co phat sinh gan nhat (vd. file Excel cu)
  const latest = useFetch(data && !data.length ? '/stock/moves-latest' + qs({ type }) : null, [data?.length === 0]);
  const [run] = useAction();

  const remove = async (m) => {
    if (!confirm(`Xóa dòng ${m.part_name} (SL ${m.qty})?${!isIn ? ' Công nợ liên quan cũng bị xóa.' : ''}`)) return;
    await run(() => api.del(`/stock/moves/${m.id}`), 'Đã xóa');
    reload();
  };

  const sum = (k) => (data || []).reduce((s, r) => s + r[k], 0);

  return (
    <div className="page">
      <div className="page-head">
        <h2>{isIn ? 'Nhập kho' : 'Xuất kho'}</h2>
        <div className="actions">
          <button className="btn" onClick={() => run(() => download('/excel/export/moves' + qs({ type, ...rg, q })))}>Xuất Excel</button>
          <button className="btn primary" onClick={() => setForm('new')}>+ {isIn ? 'Tạo phiếu nhập' : 'Tạo phiếu xuất'}</button>
        </div>
      </div>
      <div className="toolbar">
        <DateRange value={rg} onChange={setRg} />
        <input placeholder="Tìm mã VT, tên, số HĐ, khách..." value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      {!data ? <Loading error={error} /> : !data.length ? (
        <div className="empty">
          Không có {isIn ? 'phiếu nhập' : 'phiếu xuất'} nào từ {vnDate(rg.from)} đến {vnDate(rg.to)}.
          {latest.data?.date && (
            <div style={{ marginTop: 12 }}>
              <button className="btn" onClick={() => setRg(monthOf(latest.data.date))}>
                Xem tháng {latest.data.date.slice(5, 7)}/{latest.data.date.slice(0, 4)} (có phiếu gần nhất, ngày {vnDate(latest.data.date)})
              </button>{' '}
              <button className="btn ghost" onClick={() => setRg({ from: '2000-01-01', to: today() > latest.data.date ? today() : latest.data.date })}>
                Xem tất cả ({latest.data.total} dòng)
              </button>
            </div>
          )}
        </div>
      ) : (
        <div className="card flush scroll-x">
          <table className="tbl">
            <thead>
              <tr><th>Ngày</th><th>Số HĐ</th><th>{isIn ? 'Nhà cung cấp' : 'Khách hàng'}</th><th>Mã VT</th><th>Tên VT</th><th>ĐVT</th><th className="r">SL</th><th className="r">Đơn giá</th><th className="r">Tiền hàng</th><th className="r">VAT</th><th className="r">Tổng tiền</th><th /></tr>
            </thead>
            <tbody>
              {data.map((m) => (
                <tr key={m.id}>
                  <td>{vnDate(m.move_date)}</td><td>{m.invoice_no}</td><td>{m.partner_name}</td>
                  <td className="mono">{m.part_code}</td><td>{m.part_name}</td><td>{m.unit}</td>
                  <td className="r">{fmtQty(m.qty)}</td><td className="r">{fmt(m.unit_price)}</td>
                  <td className="r">{fmt(m.amount)}</td><td className="r">{m.vat_rate ? m.vat_rate + '%' : ''}</td>
                  <td className="r">{fmt(m.total)}</td>
                  <td className="nowrap r">
                    {m.repair_code ? <span className="muted" title="Sinh từ phiếu sửa chữa">{m.repair_code}</span> : (
                      <>
                        <button className="btn ghost sm" onClick={() => setForm(m)}>Sửa</button>
                        <button className="btn ghost sm danger" onClick={() => remove(m)}>Xóa</button>
                      </>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr><td colSpan={6} className="r"><b>Cộng</b></td><td className="r"><b>{fmtQty(sum('qty'))}</b></td><td /><td className="r"><b>{fmt(sum('amount'))}</b></td><td /><td className="r"><b>{fmt(sum('total'))}</b></td><td /></tr>
            </tfoot>
          </table>
        </div>
      )}
      {form && <MoveForm type={type} move={form === 'new' ? null : form} onClose={() => setForm(null)} onSaved={() => { setForm(null); reload(); }} />}
    </div>
  );
}
