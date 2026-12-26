import { Fragment, useMemo, useState } from 'react';
import { downloadPost, fmt, vnDate } from '../api.js';
import { DateRange, Empty, Loading, useAction, useFetch } from '../components/ui.jsx';
import Icon from '../components/Icon.jsx';
import { FileBox } from './Books.jsx';

const plain = (v) => String(v).normalize('NFC').toLowerCase();
const bare = (v) => plain(v).normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd');
const r3 = (n) => Math.round(n * 1000) / 1000;
const q = (n) => fmt(n, 3);
const PAGE = 300;
const NO_DATES = { from: '', to: '' };

/** Cac dong da ban -> [{ name, qty, prices: [{ price, qty, lines }] }]: cung ten cung gia thi cong lai, khac gia thi tach rieng */
function groupByName(lines) {
  const m = new Map();
  for (const l of lines) {
    if (!m.has(l.name)) m.set(l.name, { name: l.name, qty: 0, prices: new Map() });
    const g = m.get(l.name);
    if (!g.prices.has(l.price)) g.prices.set(l.price, { price: l.price, qty: 0, lines: [] });
    const p = g.prices.get(l.price);
    g.qty = r3(g.qty + l.qty);
    p.qty = r3(p.qty + l.qty);
    p.lines.push(l);
  }
  return [...m.values()].map((g) => ({ ...g, kinds: [...g.prices.keys()].filter((p) => p !== null).length, prices: [...g.prices.values()].sort((a, b) => (a.price ?? Infinity) - (b.price ?? Infinity)) }));
}

/** Da ban: doc file doanh thu, dem tung mon, tung gia ban duoc bao nhieu (khong tinh doanh thu) */
export default function Sales() {
  const [run, busy] = useAction();
  const { data, loading, error, reload } = useFetch('/books/sales');
  const [sheet, setSheet] = useState(null); // null = thang moi nhat, '' = tat ca
  const [dates, setDates] = useState(NO_DATES);
  const [text, setText] = useState('');
  const [labor, setLabor] = useState(false);
  const [many, setMany] = useState(false);
  const [sort, setSort] = useState('name');
  const [open, setOpen] = useState('');
  const [limit, setLimit] = useState(PAGE);

  const sheets = data?.sheets || [];
  const month = sheet !== null && (sheet === '' || sheets.includes(sheet)) ? sheet : sheets[sheets.length - 1] ?? '';

  // Go co dau thi tim dung dau ("dầu" khong ra "đầu"), go khong dau thi tim khong dau
  const rows = useMemo(() => {
    const words = plain(text).split(/\s+/).filter(Boolean).map((w) => [w, bare(w) === w]);
    const hit = (data?.lines || []).filter((l) => l.labor === labor && (!month || l.sheet === month)
      && (!dates.from || (l.date && l.date >= dates.from)) && (!dates.to || (l.date && l.date <= dates.to))
      && words.every(([w, loose]) => (loose ? bare(l.name) : plain(l.name)).includes(w)));
    const list = groupByName(hit).filter((g) => !many || g.kinds > 1);
    const vi = new Intl.Collator('vi');
    return list.sort((a, b) => (sort === 'qty' ? b.qty - a.qty : 0) || vi.compare(a.name, b.name));
  }, [data, month, dates, text, labor, many, sort]);
  const count = rows.reduce((n, g) => n + g.prices.length, 0);
  const notes = (data?.notes || []).filter((n) => !month || n.sheet === month);

  const set = (f) => (v) => { f(v); setOpen(''); setLimit(PAGE); };
  const label = [month || 'tất cả các tháng', dates.from && `từ ${vnDate(dates.from)}`, dates.to && `đến ${vnDate(dates.to)}`, labor && 'công', text.trim() && `"${text.trim()}"`].filter(Boolean).join(' ');
  const exportExcel = () => run(() => downloadPost('/books/sales/excel', { label, rows: rows.flatMap((g) => g.prices.map((p) => ({ name: g.name, price: p.price, qty: p.qty }))) })).catch(() => {});

  return (
    <div className="page">
      <div className="page-head"><div>
        <h2>Đã bán</h2>
        <div className="muted">Đếm từng món trong file doanh thu xem đã bán được bao nhiêu. Cùng tên nhưng khác giá thì tách dòng. Bấm vào một dòng để xem từng lần bán.</div>
      </div></div>

      {(data || error) && <div className="card"><FileBox title="File doanh thu" hint="Mỗi tháng một sheet. Phần mềm chỉ đọc, không sửa file này" kind="sales" path={data?.path || ''} busy={busy} run={run} onChange={() => { setSheet(null); setDates(NO_DATES); setOpen(''); reload(); }} /></div>}
      {!data && <Loading error={error} />}
      {data && !data.path && <Empty>Chọn file doanh thu ở trên để bắt đầu</Empty>}

      {data?.path && (
        <div className="card">
          <div className="toolbar">
            <select aria-label="Tháng" value={month} onChange={(e) => { set(setSheet)(e.target.value); setDates(NO_DATES); }}>
              {sheets.map((s) => <option key={s} value={s}>{s}</option>)}
              <option value="">Tất cả các tháng</option>
            </select>
            <DateRange value={dates} onChange={set(setDates)} />
            <input placeholder="Tìm tên món..." value={text} onChange={(e) => set(setText)(e.target.value)} />
            <select aria-label="Sắp xếp" value={sort} onChange={(e) => set(setSort)(e.target.value)}>
              <option value="name">Xếp theo tên</option>
              <option value="qty">Bán nhiều nhất trước</option>
            </select>
          </div>
          <div className="toolbar" style={{ margin: '12px 0 14px' }}>
            <button className={`btn sm ${labor ? '' : 'primary'}`} onClick={() => set(setLabor)(false)}>Vật liệu</button>
            <button className={`btn sm ${labor ? 'primary' : ''}`} onClick={() => set(setLabor)(true)}>Công, dịch vụ</button>
            <label className="check"><input type="checkbox" checked={many} onChange={(e) => set(setMany)(e.target.checked)} /> Chỉ món có nhiều giá</label>
            <div className="grow" />
            <button className="btn" disabled={busy || loading} onClick={reload}>{loading ? 'Đang đọc...' : 'Đọc lại file'}</button>
            <button className="btn primary" disabled={busy || !rows.length} onClick={exportExcel}><Icon name="sheet" /> Xuất Excel</button>
          </div>
          <div className="scroll-x">
            <table className="tbl items">
              <thead><tr><th>Tên món ({rows.length} món, {count} dòng)</th><th className="r" style={{ width: 170 }}>Giá bán 1 cái</th><th className="r" style={{ width: 160 }}>Số lượng đã bán</th></tr></thead>
              <tbody>
                {rows.slice(0, limit).flatMap((g) => g.prices.map((p) => {
                  const id = `${g.name}|${p.price}`;
                  return (
                    <Fragment key={id}>
                      <tr style={{ cursor: 'pointer' }} onClick={() => setOpen(open === id ? '' : id)}>
                        <td>{g.name}{g.kinds > 1 && <span className="muted small"> · {g.kinds} giá</span>}</td>
                        <td className="r">{p.price === null ? <span className="muted">Không ghi giá</span> : fmt(p.price)}</td>
                        <td className="r"><b>{q(p.qty)}</b></td>
                      </tr>
                      {open === id && (
                        <tr className="sub"><td colSpan={3} className="small" style={{ paddingLeft: 36 }}>
                          {p.lines.map((l) => <div key={`${l.sheet}|${l.row}`}>{vnDate(l.date)} · sheet {l.sheet} dòng {l.row} · SL {q(l.qty)} · {l.raw}</div>)}
                        </td></tr>
                      )}
                    </Fragment>
                  );
                }))}
                {!rows.length && <tr><td colSpan={3} className="muted c">Không có món nào</td></tr>}
              </tbody>
            </table>
          </div>
          {rows.length > limit && <button className="btn block" onClick={() => setLimit(limit + PAGE)}>Hiện thêm (còn {rows.length - limit} món)</button>}
          {notes.length > 0 && (
            <details className="alert warn" style={{ marginTop: 14 }}>
              <summary>{notes.length} dòng không ghi số lượng nên chưa đếm</summary>
              <ul>{notes.map((n) => <li key={`${n.sheet}${n.row}`}>Sheet {n.sheet} dòng {n.row}: {n.raw}</li>)}</ul>
            </details>
          )}
        </div>
      )}
    </div>
  );
}
