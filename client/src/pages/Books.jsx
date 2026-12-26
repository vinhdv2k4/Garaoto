import { useEffect, useMemo, useState } from 'react';
import { api, fmt } from '../api.js';
import { Empty, Field, SearchSelect, useAction, useFetch, useToast } from '../components/ui.jsx';
import Icon from '../components/Icon.jsx';

const AT_THIS_PC = ['localhost', '127.0.0.1'].includes(window.location.hostname);
const r3 = (n) => Math.round(n * 1000) / 1000;
const q = (n) => fmt(n, 3);
const plain = (v) => String(v).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/đ/g, 'd');
const PAGE = 200;

const STATUS = {
  ok: { text: 'Khớp tên và giá', cls: 'pos' },
  check: { text: 'Cần xem lại', cls: 'neg' },
  none: { text: 'Không tìm thấy', cls: 'neg' },
  manual: { text: 'Đã trừ tay trong file', cls: 'muted' },
  done: { text: 'Đã trừ', cls: 'muted' },
};

/** 1 o chon file: hop chon file cua Windows (ngoi tai may) hoac dan duong dan (may khac) */
export function FileBox({ title, hint, kind, path, busy, run, onChange }) {
  const [typed, setTyped] = useState(path || '');
  useEffect(() => setTyped(path || ''), [path]);
  const cut = (path || '').lastIndexOf('\\');
  return (
    <div className="form">
      <h3 style={{ margin: 0 }}>{title}</h3>
      <div className="muted small">{hint}</div>
      {AT_THIS_PC ? (
        <div className="toolbar" style={{ alignItems: 'center' }}>
          <button className={`btn ${path ? '' : 'primary'}`} disabled={busy} onClick={() => run(async () => onChange(await api.post(`/books/pick/${kind}`)))}>
            <Icon name="sheet" /> {path ? 'Đổi file' : 'Chọn file'}
          </button>
          {path ? <div><b>{path.slice(cut + 1)}</b><div className="muted small">{path.slice(0, cut)}</div></div> : <span className="muted">Chưa chọn file nào</span>}
        </div>
      ) : (
        <>
          <Field label="Đường dẫn file trên máy chạy phần mềm"><input value={typed} onChange={(e) => setTyped(e.target.value)} /></Field>
          <div><button className="btn" disabled={busy || !typed || typed === path} onClick={() => run(async () => onChange(await api.put(`/books/path/${kind}`, { path: typed })))}>Dùng file này</button></div>
        </>
      )}
    </div>
  );
}

/** So sach ton kho: tru cac mon trong file hoa don vao cot "Tồn cuối" cua file Excel ton kho */
export default function Books() {
  const toast = useToast();
  const [run, busy] = useAction();
  const main = useFetch('/books');
  const [paths, setPaths] = useState(null);
  const [stock, setStock] = useState([]);
  const [lines, setLines] = useState(null); // moi mon: { ..., pick, row, take }
  const [tab, setTab] = useState('out');
  const [show, setShow] = useState('all');
  const [result, setResult] = useState(null);

  const [sheets, setSheets] = useState(null); // { sold: [{ name, plate, buyer, count }], stock: [{ name, hidden }] }
  const [pickSold, setPickSold] = useState([]); // sheet hoa don nguoi dung tu tick, khong chon san
  const [pickStock, setPickStock] = useState('');
  const chosen = { sheets: pickSold, stock_sheet: pickStock };

  const read = async () => {
    setLines(null);
    const r = await api.post('/books/read', chosen);
    setStock(r.stock);
    setLines(r.lines.map((l) => ({ ...l, pick: l.status === 'ok' })));
  };
  const changed = async (p) => {
    const same = paths && p.sold_path === paths.sold_path && p.stock_path === paths.stock_path;
    setPaths(p);
    setResult(null);
    if (same && sheets) return;
    setLines(null); setStock([]); setSheets(null); setPickSold([]); setPickStock('');
    if (!p.sold_path || !p.stock_path) return;
    const s = await api.post('/books/sheets');
    setSheets(s);
    if (s.stock.length === 1) setPickStock(s.stock[0].name);
  };
  useEffect(() => { if (main.data && !paths) run(() => changed(main.data)).catch(() => {}); }, [main.data]); // eslint-disable-line react-hooks/exhaustive-deps

  const pickSheets = (sold, stockName) => { setPickSold(sold); setPickStock(stockName); setLines(null); setStock([]); setResult(null); };

  const byRow = useMemo(() => new Map(stock.map((r) => [r.row, r])), [stock]);
  const now = (r) => r.close ?? r.open;
  // Tong se tru o tung dong ton kho (nhieu hoa don co the cung tru 1 dong)
  const cut = useMemo(() => {
    const m = new Map();
    for (const l of lines || []) if (l.pick && l.row) m.set(l.row, r3((m.get(l.row) || 0) + (Number(l.take) || 0)));
    return m;
  }, [lines]);
  const over = [...cut].filter(([row, n]) => n > now(byRow.get(row)) + 0.001);
  const picked = (lines || []).filter((l) => l.pick);
  const bad = over.length > 0 || picked.some((l) => !l.row || !(Number(l.take) > 0));

  const options = useMemo(() => stock.map((r) => ({ value: r.row, price: r.price, gone: r.gone, label: r.name, sub: `${r.code} · Giá tồn ${fmt(r.price)} · Còn ${q(now(r))} ${r.unit}` })), [stock]);
  const optionsFor = (l) => {
    const first = new Set(l.options);
    const at = new Map(options.map((o) => [o.value, o]));
    return [...l.options.map((r) => at.get(r)), ...options.filter((o) => !first.has(o.value) && !o.gone && o.price <= l.price + 0.5)]; // khong cho chon dong da het hang (in dam) hoac gia cao hon gia ban (lo)
  };
  const setLine = (key, patch) => setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)));

  const write = () => run(async () => {
    const items = picked.map((l) => ({ key: l.key, row: l.row, code: byRow.get(l.row).code, name: byRow.get(l.row).name, qty: Number(l.take) }));
    const r = await api.post('/books/write', { ...chosen, items });
    setResult(r);
    toast.ok('Đã ghi vào cột Tồn cuối');
    main.reload();
    await read();
  });

  const count = (s) => (lines || []).filter((l) => s.includes(l.status)).length;
  const VIEWS = [['all', 'Tất cả', ['ok', 'check', 'none', 'manual', 'done']], ['ok', 'Khớp', ['ok']], ['check', 'Cần xem', ['check', 'none']], ['done', 'Đã trừ rồi', ['manual', 'done']]];
  const seen = (lines || []).filter((l) => VIEWS.find((v) => v[0] === show)[2].includes(l.status));
  const groups = [...new Set(seen.map((l) => l.sheet))].map((s) => seen.filter((l) => l.sheet === s));

  return (
    <div className="page">
      <div className="page-head"><div>
        <h2>Sổ sách tồn kho</h2>
        <div className="muted">Lấy vật liệu trong file hóa đơn trừ vào file Excel tồn kho. Chỉ là sổ sách, không liên quan Tồn kho và phiếu sửa chữa trong phần mềm.</div>
      </div></div>

      {paths && (
        <div className="card grid2">
          <FileBox title="1. File hóa đơn (xuất ra)" hint="File hóa đơn đã viết, mỗi sheet một xe" kind="sold" path={paths.sold_path} busy={busy} run={run} onChange={changed} />
          <FileBox title="2. File tồn kho (bị trừ)" hint='Số còn lại ghi vào cột "Tồn cuối" của file này' kind="stock" path={paths.stock_path} busy={busy} run={run} onChange={changed} />
        </div>
      )}

      {sheets && (
        <div className="card grid2" style={{ marginTop: 16 }}>
          <div>
            <div className="toolbar" style={{ alignItems: 'center', marginBottom: 8 }}>
              <h3 style={{ margin: 0, flex: 1 }}>3. Chọn sheet hóa đơn để trừ ({pickSold.length}/{sheets.sold.length})</h3>
              <button className="btn sm" disabled={busy} onClick={() => pickSheets(pickSold.length === sheets.sold.length ? [] : sheets.sold.map((x) => x.name), pickStock)}>{pickSold.length === sheets.sold.length ? 'Bỏ chọn hết' : 'Chọn tất cả'}</button>
            </div>
            {sheets.sold.map((x) => (
              <label key={x.name} className="check" style={{ padding: '4px 0' }}>
                <input type="checkbox" checked={pickSold.includes(x.name)} disabled={busy} onChange={(e) => pickSheets(e.target.checked ? [...pickSold, x.name] : pickSold.filter((n) => n !== x.name), pickStock)} />
                <span><b>{x.name}</b> · {x.plate || 'không có biển số'} · {x.count} món<span className="muted small" style={{ display: 'block' }}>{x.buyer}</span></span>
              </label>
            ))}
            {!sheets.sold.length && <span className="muted">File này không có món nào</span>}
          </div>
          <div>
            <h3 style={{ margin: '0 0 8px' }}>4. Chọn sheet tồn kho bị trừ</h3>
            {sheets.stock.map((x) => (
              <label key={x.name} className="check" style={{ padding: '4px 0' }}>
                <input type="radio" name="stock-sheet" checked={pickStock === x.name} disabled={busy} onChange={() => pickSheets(pickSold, x.name)} />
                <span><b>{x.name}</b>{x.hidden && <span className="muted"> (sheet đang ẩn)</span>}</span>
              </label>
            ))}
            <button className="btn primary" style={{ marginTop: 12 }} disabled={busy || !pickSold.length || !pickStock} onClick={() => run(read).catch(() => {})}>Xem các món sẽ trừ</button>
          </div>
        </div>
      )}

      <div className="tabs" style={{ marginTop: 16 }}>
        {[['out', 'Trừ theo hóa đơn'], ['stock', 'Danh mục tồn kho'], ['log', 'Lịch sử trừ']].map(([k, t]) => (
          <button key={k} className={`tab ${tab === k ? 'active' : ''}`} onClick={() => setTab(k)}>{t}</button>
        ))}
      </div>

      {tab === 'log' && <History rows={main.data?.history || []} />}
      {tab === 'stock' && (stock.length ? <StockList rows={stock} /> : <Empty>Chọn sheet ở trên rồi bấm "Xem các món sẽ trừ"</Empty>)}
      {tab === 'out' && !lines && <Empty>{busy ? 'Đang đọc file Excel...' : !sheets ? 'Chọn đủ 2 file Excel ở trên để bắt đầu' : 'Chọn sheet ở trên rồi bấm "Xem các món sẽ trừ"'}</Empty>}
      {tab === 'out' && lines && (
        <div className="card" style={{ marginTop: 16 }}>
          <div className="toolbar" style={{ alignItems: 'center', marginBottom: 14 }}>
            {VIEWS.map(([k, t, s]) => <button key={k} className={`btn sm ${show === k ? 'primary' : ''}`} onClick={() => setShow(k)}>{t} ({count(s)})</button>)}
            <div style={{ flex: 1 }} />
            <button className="btn" disabled={busy} onClick={() => { setResult(null); run(read).catch(() => {}); }}>Đọc lại</button>
            <button className="btn primary" disabled={busy || !picked.length || bad} onClick={write}><Icon name="save" /> Trừ {picked.length} món vào file tồn kho</button>
          </div>
          {result && <p className="small pos">✔ Đã trừ {result.lines} món, ghi {result.rows} dòng ở cột Tồn cuối, đã bôi vàng{result.wasOpen ? ' (file đang mở, đã lưu)' : ''}. Bản sao trước khi trừ: {result.backup}</p>}
          {over.length > 0 && <p className="small neg">Trừ quá số tồn: {over.map(([row, n]) => `${byRow.get(row).name} (còn ${q(now(byRow.get(row)))}, đang trừ ${q(n)})`).join('; ')}</p>}
          <table className="tbl items">
            <thead><tr>
              <th style={{ width: 44 }} /><th>Món trên hóa đơn</th><th className="r" style={{ width: 60 }}>SL</th><th className="r" style={{ width: 100 }}>Giá bán</th>
              <th style={{ width: '30%' }}>Trừ vào dòng tồn kho</th><th className="r" style={{ width: 84 }}>Số trừ</th><th className="r" style={{ width: 110 }}>Tồn cuối</th><th style={{ width: 170 }}>Trạng thái</th>
            </tr></thead>
            {groups.map((g) => (
              <tbody key={g[0].sheet}>
                <tr><td colSpan={8} style={{ background: 'var(--surface-3)' }}><b>{g[0].plate || 'Không có biển số'}</b> <span className="muted">· sheet {g[0].sheet} · {g[0].buyer}</span></td></tr>
                {g.map((l) => {
                  const r = byRow.get(l.row);
                  const off = busy || l.status === 'done';
                  return (
                    <tr key={l.key}>
                      <td className="c"><input type="checkbox" aria-label={`Trừ ${l.name}`} checked={l.pick} disabled={off || !l.row || r?.gone || r?.price > l.price + 0.5} onChange={(e) => setLine(l.key, { pick: e.target.checked })} /></td>
                      <td>{l.name}</td>
                      <td className="r">{q(l.qty)}</td>
                      <td className="r">{fmt(l.price)}</td>
                      <td>
                        {l.status === 'done' ? r.name
                          : <SearchSelect options={optionsFor(l)} value={l.row ?? ''} disabled={off} placeholder="Chọn dòng tồn kho..." onChange={(v) => setLine(l.key, { row: v, pick: true })} />}
                        {r && <div className="muted small">{r.code} · Giá tồn {fmt(r.price)}</div>}
                      </td>
                      <td>{l.status === 'done' ? <div className="r">{q(l.take)}</div>
                        : <input type="number" min="0" step="any" className="r" value={l.take} disabled={off} onChange={(e) => setLine(l.key, { take: e.target.value })} />}</td>
                      <td className="r nowrap">{r && (l.pick ? <>{q(now(r))} → <b>{q(r3(now(r) - cut.get(l.row)))}</b></> : q(now(r)))}</td>
                      <td className="small"><div className={STATUS[l.status].cls}>{STATUS[l.status].text}</div>{l.note && <div className="muted">{l.note}</div>}</td>
                    </tr>
                  );
                })}
              </tbody>
            ))}
            {!seen.length && <tbody><tr><td colSpan={8} className="muted c">Không có món nào</td></tr></tbody>}
          </table>
        </div>
      )}
    </div>
  );
}

function StockList({ rows }) {
  const [text, setText] = useState('');
  const [only, setOnly] = useState(false);
  const want = plain(text).split(/\s+/).filter(Boolean);
  const hit = rows.filter((r) => (!only || r.close !== null) && want.every((w) => plain(`${r.code} ${r.name}`).includes(w)));
  return (
    <div className="card" style={{ marginTop: 16 }}>
      <div className="toolbar" style={{ alignItems: 'center' }}>
        <input placeholder="Tìm theo mã hoặc tên..." value={text} onChange={(e) => setText(e.target.value)} />
        <label className="check"><input type="checkbox" checked={only} onChange={(e) => setOnly(e.target.checked)} /> Chỉ dòng đã trừ</label>
        <span className="muted">{hit.length} dòng{hit.length > PAGE ? `, đang hiện ${PAGE} dòng đầu` : ''}</span>
      </div>
      <table className="tbl">
        <thead><tr><th>Mã hàng</th><th>Tên hàng</th><th>ĐVT</th><th className="r">Đơn giá</th><th className="r">Số lượng</th><th className="r">Đã trừ</th><th className="r">Tồn cuối</th></tr></thead>
        <tbody>{hit.slice(0, PAGE).map((r) => (
          <tr key={r.row}><td className="mono">{r.code}</td><td>{r.gone ? <><b>{r.name}</b> <span className="badge st-rejected">Hết hàng</span></> : r.name}</td><td>{r.unit}</td><td className="r">{fmt(r.price)}</td><td className="r">{q(r.open)}</td>
            <td className="r">{r.close === null ? '' : q(r3(r.open - r.close))}</td><td className="r"><b>{q(r.close ?? r.open)}</b></td></tr>
        ))}</tbody>
      </table>
    </div>
  );
}

function History({ rows }) {
  if (!rows.length) return <Empty>Chưa trừ lần nào</Empty>;
  return (
    <div className="card" style={{ marginTop: 16 }}>
      <table className="tbl">
        <thead><tr><th>Lúc trừ</th><th>Biển số</th><th>Món trên hóa đơn</th><th className="r">Số trừ</th><th>Dòng tồn kho</th><th className="r">Tồn trước → sau</th><th>File tồn kho</th></tr></thead>
        <tbody>{rows.map((h) => (
          <tr key={h.id}><td className="nowrap">{h.created_at.slice(0, 16)}</td><td className="nowrap">{h.plate}</td><td>{h.name}</td><td className="r">{q(h.qty)}</td>
            <td>{h.stock_name} <span className="muted small">{h.stock_code}</span></td><td className="r nowrap">{q(h.before)} → {q(h.after)}</td><td className="small">{h.stock_file.split('\\').pop()}{h.stock_sheet && ` · ${h.stock_sheet}`}</td></tr>
        ))}</tbody>
      </table>
    </div>
  );
}
