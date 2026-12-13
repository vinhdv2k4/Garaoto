import { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, download, monthRange, qs, vnDate } from '../api.js';
import { DateRange, Field, Loading, useAction, useFetch } from '../components/ui.jsx';

const KINDS = {
  auto: 'Tự nhận dạng (theo tên sheet & tiêu đề cột)',
  parts: 'Danh mục vật tư (MÃ VT)',
  stock_in: 'Nhập kho',
  stock_out: 'Xuất kho',
  ledger: 'Chi tiết công nợ phải thu khách hàng',
};

const STAT_LABELS = {
  parts_created: 'Vật tư mới', parts_updated: 'Vật tư cập nhật', stock_in: 'Dòng nhập kho',
  stock_out: 'Dòng xuất kho', ledger: 'Dòng công nợ', duplicates: 'Bỏ qua (đã có)', skipped: 'Bỏ qua (lỗi)',
};

function statsText(s) {
  try {
    const o = typeof s === 'string' ? JSON.parse(s) : s;
    return Object.entries(o).filter(([, v]) => v).map(([k, v]) => `${STAT_LABELS[k] || k}: ${v}`).join(' · ');
  } catch {
    return '';
  }
}

/** Link mo dung ky ngay chung tu cua cac dong vua nhap (file cu thuong khong thuoc thang hien tai) */
function RangeLinks({ ranges, compact }) {
  if (!ranges) return null;
  const span = (a, b) => (a === b ? vnDate(a) : `${vnDate(a)} – ${vnDate(b)}`);
  const links = [
    ranges.in_from && ['/stock-in', ranges.in_from, ranges.in_to, 'Xem nhập kho'],
    ranges.out_from && ['/stock-out', ranges.out_from, ranges.out_to, 'Xem xuất kho'],
    ranges.ledger_from && ['/ledger', ranges.ledger_from, ranges.ledger_to, 'Xem công nợ'],
  ].filter(Boolean);
  if (!links.length) return null;
  const inv = ranges.in_from || ranges.out_from;
  const invTo = [ranges.in_to, ranges.out_to].filter(Boolean).sort().pop();
  return (
    <div className={compact ? 'range-links compact' : 'range-links'}>
      {links.map(([to, a, b, label]) => (
        <Link key={to} className="btn sm" to={`${to}?from=${a}&to=${b}`}>{label} ({span(a, b)})</Link>
      ))}
      {inv && <Link className="btn sm" to={`/inventory?from=${inv}&to=${invTo}`}>Xem tồn kho</Link>}
    </div>
  );
}

export default function ExcelCenter() {
  const fileRef = useRef(null);
  const [kind, setKind] = useState('auto');
  const [partnerName, setPartnerName] = useState('');
  const [recordDebt, setRecordDebt] = useState(true);
  const [result, setResult] = useState(null);
  const [rg, setRg] = useState(monthRange());
  const history = useFetch('/excel/imports');
  const [run, busy] = useAction();

  const upload = async (e) => {
    e.preventDefault();
    const file = fileRef.current.files[0];
    if (!file) return;
    const fd = new FormData();
    fd.append('file', file);
    fd.append('filename', file.name);
    fd.append('kind', kind);
    fd.append('partner_name', partnerName);
    fd.append('record_debt', String(recordDebt));
    const r = await run(() => api.post('/excel/import', fd));
    setResult(r);
    fileRef.current.value = '';
    history.reload();
  };

  const undo = async (b) => {
    if (!confirm(`Hoàn tác lần nhập "${b.filename}"? Các dòng nhập/xuất kho và công nợ từ file này sẽ bị xóa (vật tư mới tạo được giữ lại).`)) return;
    await run(() => api.del(`/excel/imports/${b.id}`), 'Đã hoàn tác');
    history.reload();
  };

  const dl = (url) => run(() => download(url));

  return (
    <div className="page">
      <h2>Nhập / Xuất Excel</h2>

      <div className="grid2">
        <form className="card form" onSubmit={upload}>
          <h3>Nhập dữ liệu từ Excel</h3>
          <Field label="File Excel (.xlsx)"><input type="file" ref={fileRef} accept=".xlsx" required /></Field>
          <Field label="Loại dữ liệu">
            <select value={kind} onChange={(e) => setKind(e.target.value)}>
              {Object.entries(KINDS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </Field>
          {(kind === 'ledger' || kind === 'auto') && (
            <Field label="Tên khách hàng (bỏ trống = lấy từ dòng “Khách hàng: ...” trong file)">
              <input value={partnerName} onChange={(e) => setPartnerName(e.target.value)} />
            </Field>
          )}
          {(kind === 'stock_out' || kind === 'auto') && (
            <label className="check"><input type="checkbox" checked={recordDebt} onChange={(e) => setRecordDebt(e.target.checked)} /> Dòng xuất kho có tên khách → ghi công nợ cho khách</label>
          )}
          <button className="btn primary" disabled={busy}>{busy ? 'Đang xử lý...' : 'Tải lên & nhập'}</button>
          <div className="hint">
            Hỗ trợ đúng định dạng file đang dùng: <b>XUẤT NHẬP TỒN.xlsx</b> (sheet MÃ VT, NHẬP KHO, XUẤT KHO — sheet TỒN KHO được tính tự động)
            và <b>Chi tiết công nợ phải thu khách hàng</b>. Nhập lại cùng một file sẽ tự bỏ qua các dòng đã có.
          </div>
          {result && (
            <div className={`alert ${result.batch_id ? 'ok' : 'warn'}`}>
              <b>{result.batch_id ? 'Nhập thành công.' : 'Không có dòng mới nào được nhập.'}</b>
              <div>{statsText(result.stats)}</div>
              {result.ranges && (result.ranges.in_from || result.ranges.out_from || result.ranges.ledger_from) && (
                <div className="small" style={{ marginTop: 6 }}>
                  Các dòng được ghi theo <b>ngày chứng từ trong file</b>, không phải ngày hôm nay. Bấm để xem đúng kỳ:
                </div>
              )}
              <RangeLinks ranges={result.ranges} />
              {result.warnings.length > 0 && (
                <details>
                  <summary>{result.warnings.length} cảnh báo</summary>
                  <ul>{result.warnings.map((w, i) => <li key={i}>{w}</li>)}</ul>
                </details>
              )}
            </div>
          )}
        </form>

        <div className="card form">
          <h3>Xuất báo cáo Excel</h3>
          <Field label="Kỳ báo cáo"><DateRange value={rg} onChange={setRg} /></Field>
          <div className="export-list">
            <button type="button" className="btn" onClick={() => dl('/excel/export/inventory-workbook' + qs(rg))}>File Xuất-Nhập-Tồn (4 sheet)</button>
            <button type="button" className="btn" onClick={() => dl('/excel/export/parts')}>Danh mục vật tư</button>
            <button type="button" className="btn" onClick={() => dl('/excel/export/moves' + qs({ type: 'IN', ...rg }))}>Bảng nhập kho</button>
            <button type="button" className="btn" onClick={() => dl('/excel/export/moves' + qs({ type: 'OUT', ...rg }))}>Bảng xuất kho</button>
            <button type="button" className="btn" onClick={() => dl('/excel/export/inventory' + qs(rg))}>Báo cáo tồn kho</button>
            <button type="button" className="btn" onClick={() => dl('/excel/export/ledger' + qs(rg))}>Tổng hợp công nợ</button>
          </div>
          <div className="hint">Chi tiết công nợ từng khách: vào <b>Công nợ</b> → chọn khách → <b>Xuất Excel</b> (cùng bố cục file gốc, có thể nhập lại).</div>
        </div>
      </div>

      <div className="card flush">
        <h3 className="pad">Lịch sử nhập file</h3>
        {!history.data ? <Loading error={history.error} /> : !history.data.length ? <div className="empty">Chưa nhập file nào</div> : (
          <table className="tbl">
            <thead><tr><th>Thời gian</th><th>File</th><th>Người nhập</th><th>Kết quả</th><th /></tr></thead>
            <tbody>
              {history.data.map((b) => (
                <tr key={b.id}>
                  <td className="nowrap">{b.created_at}</td><td>{b.filename}</td><td>{b.user_name}</td>
                  <td className="muted">{statsText(b.summary)}<RangeLinks ranges={b.ranges} compact /></td>
                  <td className="r">{(b.moves > 0 || b.ledger_rows > 0) && <button className="btn ghost sm danger" onClick={() => undo(b)}>Hoàn tác</button>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
