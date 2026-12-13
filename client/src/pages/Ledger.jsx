import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { download, fmt, qs, rangeFromUrl } from '../api.js';
import { DateRange, Empty, Loading, useAction, useFetch } from '../components/ui.jsx';
import { EntryForm } from './LedgerDetail.jsx';

export default function Ledger() {
  const nav = useNavigate();
  const [rg, setRg] = useState(rangeFromUrl);
  const [q, setQ] = useState('');
  const [hideZero, setHideZero] = useState(true);
  const [entry, setEntry] = useState(null);
  const { data, error, reload } = useFetch('/ledger' + qs({ ...rg, q }));
  const [run] = useAction();

  const rows = (data || []).filter((r) => !hideZero || r.opening || r.debit || r.credit || r.closing);
  const sum = (k) => rows.reduce((s, r) => s + r[k], 0);

  return (
    <div className="page">
      <div className="page-head">
        <h2>Công nợ phải thu khách hàng</h2>
        <div className="actions">
          <button className="btn" onClick={() => run(() => download('/excel/export/ledger' + qs(rg)))}>Xuất Excel tổng hợp</button>
          <button className="btn primary" onClick={() => setEntry('payment')}>+ Thu tiền</button>
          <button className="btn" onClick={() => setEntry('manual')}>+ Ghi nợ</button>
        </div>
      </div>
      <div className="toolbar">
        <DateRange value={rg} onChange={setRg} />
        <input placeholder="Tìm khách hàng..." value={q} onChange={(e) => setQ(e.target.value)} />
        <label className="check"><input type="checkbox" checked={hideZero} onChange={(e) => setHideZero(e.target.checked)} /> Ẩn khách không có số dư</label>
      </div>
      {!data ? <Loading error={error} /> : !rows.length ? <Empty>Chưa có công nợ trong kỳ</Empty> : (
        <div className="card flush">
          <table className="tbl hover">
            <thead><tr><th>Khách hàng</th><th>Điện thoại</th><th className="r">Dư nợ đầu kỳ</th><th className="r">Phát sinh Nợ</th><th className="r">Phát sinh Có</th><th className="r">Dư nợ cuối kỳ</th></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} onClick={() => nav(`/ledger/${r.id}?from=${rg.from}&to=${rg.to}`)}>
                  <td><a>{r.name}</a></td><td>{r.phone}</td>
                  <td className="r">{fmt(r.opening)}</td><td className="r">{fmt(r.debit)}</td>
                  <td className="r">{fmt(r.credit)}</td><td className="r b">{fmt(r.closing)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr><td colSpan={2} className="r"><b>Cộng</b></td><td className="r"><b>{fmt(sum('opening'))}</b></td><td className="r"><b>{fmt(sum('debit'))}</b></td><td className="r"><b>{fmt(sum('credit'))}</b></td><td className="r"><b>{fmt(sum('closing'))}</b></td></tr>
            </tfoot>
          </table>
        </div>
      )}
      {entry && <EntryForm source={entry} onClose={() => setEntry(null)} onSaved={() => { setEntry(null); reload(); }} />}
    </div>
  );
}
