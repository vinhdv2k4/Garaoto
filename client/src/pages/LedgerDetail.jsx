import { useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { api, download, fmt, fmtQty, monthRange, qs, today, vnDate } from '../api.js';
import { DateRange, Field, Loading, Modal, SearchSelect, useAction, useFetch } from '../components/ui.jsx';

const SOURCE = { manual: 'Ghi tay', opening: 'Số dư đầu kỳ', payment: 'Thu tiền', stock_out: 'Xuất kho', repair: 'Sửa chữa', import: 'Từ Excel' };

/** Form thu tien / ghi no / so du dau ky */
export function EntryForm({ source, partnerId, onClose, onSaved }) {
  const [run, busy] = useAction();
  const partners = useFetch(partnerId ? null : '/partners?kind=customer');
  const [f, setF] = useState({
    partner_id: partnerId || '', source, entry_date: today(), description: '', qty: '', unit_price: '', amount: '',
    method: 'cash', to_cash: true,
  });
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const isPay = f.source === 'payment';

  const submit = async (e) => {
    e.preventDefault();
    const amount = Number(f.amount) || (Number(f.qty) * Number(f.unit_price)) || 0;
    const body = {
      partner_id: f.partner_id, source: f.source, entry_date: f.entry_date, description: f.description,
      qty: f.qty || 0, unit_price: f.unit_price || 0,
      debit: isPay ? 0 : amount, credit: isPay ? amount : 0,
      method: f.method, to_cash: isPay && f.to_cash,
    };
    await run(() => api.post('/ledger', body), 'Đã ghi sổ');
    onSaved();
  };

  return (
    <Modal title={isPay ? 'Thu tiền khách hàng' : f.source === 'opening' ? 'Số dư đầu kỳ' : 'Ghi nợ cho khách'} onClose={onClose}>
      <form className="form grid2" onSubmit={submit}>
        {!partnerId && (
          <Field label="Khách hàng *" span={2}>
            <SearchSelect options={(partners.data || []).map((p) => ({ value: p.id, label: p.name, sub: p.phone }))}
              value={f.partner_id} onChange={(v) => setF({ ...f, partner_id: v })} />
          </Field>
        )}
        <Field label="Loại">
          <select value={f.source} onChange={set('source')}>
            <option value="payment">Thu tiền (Phát sinh Có)</option>
            <option value="manual">Bán hàng / ghi nợ (Phát sinh Nợ)</option>
            <option value="opening">Số dư đầu kỳ</option>
          </select>
        </Field>
        <Field label="Ngày hạch toán"><input type="date" value={f.entry_date} onChange={set('entry_date')} required /></Field>
        {isPay && (
          <>
            <Field label="Hình thức">
              <select value={f.method} onChange={set('method')}>
                <option value="cash">Tiền mặt</option>
                <option value="bank">Chuyển khoản</option>
              </select>
            </Field>
            <label className="check field">
              <input type="checkbox" checked={f.to_cash} onChange={(e) => setF({ ...f, to_cash: e.target.checked })} /> Ghi phiếu thu vào sổ quỹ
            </label>
          </>
        )}
        <Field label="Diễn giải" span={2}><input value={f.description} onChange={set('description')} placeholder={isPay ? 'Thu tiền của khách' : 'Tên hàng / dịch vụ'} /></Field>
        {f.source === 'manual' && (
          <>
            <Field label="Số lượng"><input type="number" min="0" step="any" value={f.qty} onChange={set('qty')} /></Field>
            <Field label="Đơn giá"><input type="number" min="0" step="any" value={f.unit_price} onChange={set('unit_price')} /></Field>
          </>
        )}
        <Field label={`Số tiền${f.source === 'manual' ? ' (bỏ trống = SL × Đơn giá)' : ' *'}`} span={2}>
          <input type="number" min="0" step="any" value={f.amount} onChange={set('amount')} required={f.source !== 'manual'} />
        </Field>
        <div className="actions end span2">
          <button type="button" className="btn ghost" onClick={onClose}>Hủy</button>
          <button className="btn primary" disabled={busy || !f.partner_id}>Ghi sổ</button>
        </div>
      </form>
    </Modal>
  );
}

export default function LedgerDetail() {
  const { id } = useParams();
  const nav = useNavigate();
  const [sp] = useSearchParams();
  const [rg, setRg] = useState(sp.get('from') ? { from: sp.get('from'), to: sp.get('to') } : monthRange());
  const [entry, setEntry] = useState(null);
  const { data: d, error, reload } = useFetch(`/ledger/${id}` + qs(rg));
  const [run] = useAction();

  const remove = async (e) => {
    if (!confirm(`Xóa bút toán "${e.description}"?`)) return;
    await run(() => api.del(`/ledger/entry/${e.id}`), 'Đã xóa');
    reload();
  };

  return (
    <div className="page">
      <div className="page-head">
        <h2>Chi tiết công nợ{d ? `: ${d.partner.name}` : ''}</h2>
        <div className="actions">
          <button className="btn ghost" onClick={() => nav('/ledger')}>← Tổng hợp</button>
          <button className="btn" onClick={() => run(() => download(`/excel/export/ledger/${id}` + qs(rg)))}>Xuất Excel</button>
          <button className="btn primary" onClick={() => setEntry('payment')}>+ Thu tiền</button>
          <button className="btn" onClick={() => setEntry('manual')}>+ Ghi nợ</button>
        </div>
      </div>
      <div className="toolbar"><DateRange value={rg} onChange={setRg} /></div>
      {!d ? <Loading error={error} /> : (
        <div className="card flush scroll-x">
          <table className="tbl">
            <thead>
              <tr><th>Ngày hạch toán</th><th>Diễn giải</th><th className="r">Số lượng</th><th className="r">Đơn giá</th><th className="r">PS Nợ</th><th className="r">PS Có</th><th className="r">Số dư nợ</th><th>Nguồn</th><th /></tr>
            </thead>
            <tbody>
              <tr className="sub"><td /><td><b>Số dư đầu kỳ</b></td><td /><td /><td /><td /><td className="r b">{fmt(d.opening)}</td><td /><td /></tr>
              {d.entries.map((e) => (
                <tr key={e.id}>
                  <td>{vnDate(e.entry_date)}</td><td>{e.description}</td>
                  <td className="r">{e.qty ? fmtQty(e.qty) : ''}</td><td className="r">{e.unit_price ? fmt(e.unit_price) : ''}</td>
                  <td className="r">{e.debit ? fmt(e.debit) : ''}</td><td className="r pos">{e.credit ? fmt(e.credit) : ''}</td>
                  <td className="r">{fmt(e.balance)}</td>
                  <td><span className="badge">{SOURCE[e.source]}</span></td>
                  <td className="r">{!e.stock_move_id && !e.repair_order_id && <button className="btn ghost sm danger" onClick={() => remove(e)}>Xóa</button>}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr><td /><td className="r"><b>Cộng</b></td><td className="r"><b>{fmtQty(d.total_qty)}</b></td><td /><td className="r"><b>{fmt(d.total_debit)}</b></td><td className="r"><b>{fmt(d.total_credit)}</b></td><td className="r"><b>{fmt(d.closing)}</b></td><td /><td /></tr>
            </tfoot>
          </table>
        </div>
      )}
      {entry && <EntryForm source={entry} partnerId={Number(id)} onClose={() => setEntry(null)} onSaved={() => { setEntry(null); reload(); }} />}
    </div>
  );
}
