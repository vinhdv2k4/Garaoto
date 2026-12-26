import { useState } from 'react';
import { download, fmtQty, qs, rangeFromUrl } from '../api.js';
import { useAuth } from '../auth.jsx';
import { DateRange, Empty, Loading, useAction, useFetch } from '../components/ui.jsx';

export default function Inventory() {
  const { can } = useAuth();
  const mgr = can('owner', 'accountant');
  const [rg, setRg] = useState(rangeFromUrl);
  const [q, setQ] = useState('');
  const [onlyStock, setOnlyStock] = useState(true);
  const { data, error } = useFetch('/stock/inventory' + qs({ ...rg, q }));
  const [run] = useAction();

  const rows = (data || []).filter((r) => !onlyStock || r.closing !== 0 || r.qty_in || r.qty_out);

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h2>Tồn kho</h2>
          <div className="muted">Chỉ gồm hàng đã nhập ở mục Nhập kho.</div>
        </div>
        {mgr && (
          <div className="actions">
            <button className="btn" onClick={() => run(() => download('/excel/export/inventory' + qs({ ...rg, q })))}>Xuất Excel tồn kho</button>
            <button className="btn" onClick={() => run(() => download('/excel/export/inventory-workbook' + qs(rg)))}>File Xuất-Nhập-Tồn đầy đủ</button>
          </div>
        )}
      </div>
      <div className="toolbar">
        <DateRange value={rg} onChange={setRg} />
        <input placeholder="Tìm mã, tên vật tư..." value={q} onChange={(e) => setQ(e.target.value)} />
        <label className="check"><input type="checkbox" checked={onlyStock} onChange={(e) => setOnlyStock(e.target.checked)} /> Chỉ hiện vật tư có tồn / phát sinh</label>
      </div>
      {!data ? <Loading error={error} /> : !rows.length ? <Empty>{data.length || q ? 'Không có hàng nào phù hợp' : 'Kho chưa có hàng — nhập ở mục Nhập kho, hàng sẽ hiện ở đây'}</Empty> : (
        <div className="card flush">
          <table className="tbl">
            <thead>
              <tr><th>Mã VT</th><th>Tên vật tư</th><th>ĐVT</th><th className="r">Tồn đầu kỳ</th><th className="r">Nhập</th><th className="r">Xuất</th><th className="r">Tồn cuối kỳ</th></tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td className="mono">{r.code}</td><td>{r.name}</td><td>{r.unit}</td>
                  <td className="r">{fmtQty(r.opening)}</td>
                  <td className="r">{fmtQty(r.qty_in)}</td>
                  <td className="r">{fmtQty(r.qty_out)}</td>
                  <td className={`r b ${r.closing < 0 ? 'neg' : r.min_stock > 0 && r.closing < r.min_stock ? 'warn' : ''}`}>{fmtQty(r.closing)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
