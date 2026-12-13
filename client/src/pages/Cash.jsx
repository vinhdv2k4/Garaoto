import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api, download, fmt, monthRange, qs, today, vnDate } from '../api.js';
import { DateRange, Empty, Field, Loading, Modal, SearchSelect, useAction, useFetch } from '../components/ui.jsx';
import Icon from '../components/Icon.jsx';

/** Lap phieu thu hoac phieu chi */
function CashForm({ type, meta, onClose, onSaved }) {
  const [run, busy] = useAction();
  const partners = useFetch('/partners');
  const cats = meta.categories[type];
  const [f, setF] = useState({
    type, category: Object.keys(cats)[0], method: 'cash', amount: '', entry_date: today(),
    partner_id: '', person: '', description: '',
  });
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const isIn = type === 'IN';
  const needPartner = f.category === 'customer';

  const submit = async (e) => {
    e.preventDefault();
    const r = await run(() => api.post('/cash', f), `Đã lập ${isIn ? 'phiếu thu' : 'phiếu chi'}`);
    onSaved(r);
  };

  return (
    <Modal title={isIn ? 'Lập phiếu thu (tiền vào)' : 'Lập phiếu chi (tiền ra)'} onClose={onClose}>
      <form className="form grid2" onSubmit={submit}>
        <Field label={isIn ? 'Loại thu' : 'Loại chi'}>
          <select value={f.category} onChange={set('category')}>
            {Object.entries(cats).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </Field>
        <Field label="Ngày"><input type="date" value={f.entry_date} onChange={set('entry_date')} required /></Field>
        <Field label="Số tiền (đ) *">
          <input type="number" min="1" step="any" value={f.amount} onChange={set('amount')} required autoFocus className="money-input" />
        </Field>
        <Field label="Hình thức">
          <select value={f.method} onChange={set('method')}>
            {Object.entries(meta.methods).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </Field>
        {f.amount > 0 && <div className="span2 muted small">= {fmt(f.amount)} đ</div>}
        <Field label={needPartner ? 'Khách hàng * (ghi giảm công nợ)' : isIn ? 'Khách hàng / đối tác (nếu có)' : 'Nhà cung cấp / đối tác (nếu có)'} span={2}>
          <SearchSelect options={(partners.data || []).map((p) => ({ value: p.id, label: p.name, sub: p.phone }))}
            value={f.partner_id} onChange={(v) => setF({ ...f, partner_id: v })} />
        </Field>
        <Field label={isIn ? 'Người nộp tiền' : 'Người nhận tiền'}>
          <input value={f.person} onChange={set('person')} placeholder={isIn ? 'Tên người nộp' : 'VD: Thợ Minh, Điện lực Gia Lâm'} />
        </Field>
        <Field label="Diễn giải"><input value={f.description} onChange={set('description')} placeholder={isIn ? 'Thu tiền sửa xe...' : 'Lương tháng 12, tiền điện...'} /></Field>
        {needPartner && (
          <div className="span2 alert warn">Thu tiền khách hàng sẽ tự ghi <b>Phát sinh Có</b> vào sổ công nợ của khách.</div>
        )}
        <div className="actions end span2">
          <button type="button" className="btn ghost" onClick={onClose}>Hủy</button>
          <button className="btn primary" disabled={busy}>{isIn ? 'Lưu phiếu thu' : 'Lưu phiếu chi'}</button>
        </div>
      </form>
    </Modal>
  );
}

function Tile({ label, value, sub, tone, icon }) {
  return (
    <div className={`tile ${tone ? 'tile-' + tone : ''}`}>
      <div className="tile-top"><div className="tile-label">{label}</div>{icon && <span className="tile-ico"><Icon name={icon} size={20} /></span>}</div>
      <div className="tile-value">{fmt(value)}</div>
      {sub && <div className="tile-sub">{sub}</div>}
    </div>
  );
}

export default function Cash() {
  const [rg, setRg] = useState(monthRange());
  const [filter, setFilter] = useState({ type: '', method: '', category: '', q: '' });
  const [form, setForm] = useState(null);
  const meta = useFetch('/cash/meta');
  const { data, error, reload } = useFetch('/cash' + qs({ ...rg, ...filter }));
  const [run] = useAction();
  const setF = (k) => (e) => setFilter({ ...filter, [k]: e.target.value, ...(k === 'type' ? { category: '' } : {}) });

  const del = async (r) => {
    const extra = r.ledger_id ? '\nDòng "Phát sinh Có" trong công nợ khách cũng bị xóa theo.' : '';
    if (!confirm(`Xóa ${r.type === 'IN' ? 'phiếu thu' : 'phiếu chi'} ${r.code} – ${fmt(r.amount)} đ?${extra}`)) return;
    await run(() => api.del(`/cash/${r.id}`), 'Đã xóa phiếu');
    reload();
  };

  const allCats = meta.data
    ? Object.entries(meta.data.categories).flatMap(([t, cs]) =>
      (!filter.type || filter.type === t ? Object.entries(cs).map(([k, v]) => [k, v]) : []))
    : [];
  const maxCat = Math.max(1, ...(data?.by_category || []).map((c) => c.amount));

  return (
    <div className="page">
      <div className="page-head no-print">
        <div><div className="kicker">Tài chính</div><h2>Sổ quỹ thu chi</h2></div>
        <div className="actions">
          <button className="btn" onClick={() => run(() => download('/excel/export/cash' + qs({ ...rg, method: filter.method })))}>
            <Icon name="sheet" /> Xuất Excel
          </button>
          <button className="btn" onClick={() => window.print()}><Icon name="print" /> In sổ quỹ</button>
          <button className="btn in-btn" onClick={() => setForm('IN')} disabled={!meta.data}><Icon name="plus" /> Phiếu thu</button>
          <button className="btn primary" onClick={() => setForm('OUT')} disabled={!meta.data}><Icon name="plus" /> Phiếu chi</button>
        </div>
      </div>

      <div className="toolbar no-print">
        <DateRange value={rg} onChange={setRg} />
        <select value={filter.method} onChange={setF('method')}>
          <option value="">Tiền mặt + chuyển khoản</option>
          <option value="cash">Chỉ tiền mặt</option>
          <option value="bank">Chỉ chuyển khoản</option>
        </select>
        <select value={filter.type} onChange={setF('type')}>
          <option value="">Thu và chi</option>
          <option value="IN">Chỉ thu (tiền vào)</option>
          <option value="OUT">Chỉ chi (tiền ra)</option>
        </select>
        <select value={filter.category} onChange={setF('category')}>
          <option value="">Mọi loại</option>
          {allCats.map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
        <input placeholder="Tìm số phiếu, diễn giải, tên..." value={filter.q} onChange={setF('q')} />
      </div>

      <div className="print-only print-title">SỔ QUỸ THU CHI · {vnDate(rg.from)} – {vnDate(rg.to)}</div>

      {!data ? <Loading error={error} /> : (
        <>
          <div className="tiles">
            <Tile label="Tồn quỹ đầu kỳ" value={data.opening} sub={`đến ${vnDate(rg.from)}`} icon="wallet" />
            <Tile label="Tổng thu (tiền vào)" value={data.total_in} tone="pos" icon="in" sub={`${data.by_category.filter((c) => c.type === 'IN').reduce((s, c) => s + c.n, 0)} phiếu thu`} />
            <Tile label="Tổng chi (tiền ra)" value={data.total_out} tone="neg" icon="out" sub={`${data.by_category.filter((c) => c.type === 'OUT').reduce((s, c) => s + c.n, 0)} phiếu chi`} />
            <Tile label="Tồn quỹ cuối kỳ" value={data.closing} tone={data.closing < 0 ? 'neg' : ''} icon="money"
              sub={`Tiền mặt ${fmt(data.by_method.cash)} · CK ${fmt(data.by_method.bank)}`} />
          </div>

          {data.by_category.length > 0 && (
            <div className="grid2 cat-grid">
              {['IN', 'OUT'].map((t) => {
                const list = data.by_category.filter((c) => c.type === t);
                return (
                  <div className="card" key={t}>
                    <div className="card-head"><h3>{t === 'IN' ? 'Thu theo loại' : 'Chi theo loại'}</h3>
                      <b className={t === 'IN' ? 'pos-text' : 'neg-text'}>{fmt(t === 'IN' ? data.total_in : data.total_out)} đ</b></div>
                    {!list.length ? <div className="muted small">Chưa có</div> : list.map((c) => (
                      <div className="cat-row" key={c.category}>
                        <div className="cat-name"><span>{c.name}</span><span className="muted small">{c.n} phiếu</span></div>
                        <div className="cat-bar"><i className={t === 'IN' ? 'bar-in' : 'bar-out'} style={{ width: `${(c.amount / maxCat) * 100}%` }} /></div>
                        <div className="cat-amt">{fmt(c.amount)}</div>
                      </div>
                    ))}
                  </div>
                );
              })}
            </div>
          )}

          {!data.rows.length ? <Empty>Chưa có phiếu thu/chi nào trong kỳ</Empty> : (
            <div className="card flush">
              <table className="tbl cash-tbl">
                <thead>
                  <tr>
                    <th>Ngày</th><th>Số phiếu</th><th>Loại / diễn giải</th><th>Khách hàng / người nộp-nhận</th>
                    <th className="r">Thu</th><th className="r">Chi</th>
                    {!data.filtered && <th className="r">Tồn quỹ</th>}<th className="no-print" />
                  </tr>
                </thead>
                <tbody>
                  {!data.filtered && (
                    <tr className="muted"><td colSpan={6}><i>Tồn quỹ đầu kỳ</i></td><td className="r">{fmt(data.opening)}</td><td className="no-print" /></tr>
                  )}
                  {data.rows.map((r) => (
                    <tr key={r.id}>
                      <td className="nowrap">{vnDate(r.entry_date)}</td>
                      <td className="nowrap"><span className={`code-link ${r.type === 'IN' ? '' : 'neg-text'}`}>{r.code}</span><div className="sub-line">{r.method_name}</div></td>
                      <td className="desc">
                        <span className={`badge ${r.type === 'IN' ? 'st-done' : 'st-rejected'}`}>{r.category_name}</span>
                        {r.description !== r.category_name && <div>{r.description}</div>}
                        {r.repair_code && !r.description.includes(r.repair_code) && <div className="sub-line"><Link to={`/repairs/${r.repair_order_id}`}>Phiếu {r.repair_code}</Link></div>}
                      </td>
                      <td>{r.partner_name || r.person}{r.partner_name && r.person && r.person !== r.partner_name && <div className="sub-line">{r.person}</div>}</td>
                      <td className="r pos-text b">{r.type === 'IN' ? fmt(r.amount) : ''}</td>
                      <td className="r neg-text b">{r.type === 'OUT' ? fmt(r.amount) : ''}</td>
                      {!data.filtered && <td className={`r ${r.balance < 0 ? 'neg-text' : ''}`}>{fmt(r.balance)}</td>}
                      <td className="nowrap r no-print">
                        <Link className="btn ghost sm" to={`/cash/${r.id}/print`} title="In phiếu"><Icon name="print" size={16} /></Link>
                        <button className="btn ghost danger sm" onClick={() => del(r)} title="Xóa"><Icon name="x" size={16} /></button>
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr>
                    <td colSpan={4} className="r"><b>Cộng phát sinh</b></td>
                    <td className="r pos-text"><b>{fmt(data.rows.filter((r) => r.type === 'IN').reduce((s, r) => s + r.amount, 0))}</b></td>
                    <td className="r neg-text"><b>{fmt(data.rows.filter((r) => r.type === 'OUT').reduce((s, r) => s + r.amount, 0))}</b></td>
                    {!data.filtered && <td className="r"><b>{fmt(data.closing)}</b></td>}<td className="no-print" />
                  </tr>
                </tfoot>
              </table>
            </div>
          )}
        </>
      )}
      {form && meta.data && (
        <CashForm type={form} meta={meta.data} onClose={() => setForm(null)} onSaved={() => { setForm(null); reload(); }} />
      )}
    </div>
  );
}
