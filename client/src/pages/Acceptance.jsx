import { useEffect, useRef, useState } from 'react';
import { api, downloadPost, fmt, vnDate } from '../api.js';
import { Field, useAction, useToast } from '../components/ui.jsx';
import Icon from '../components/Icon.jsx';

/**
 * Doc PDF hoa don dien tu (tai tu trang tra cuu cua co quan thue / nha cung cap HDDT), roi chon 1 trong 2 loai:
 *  - Bien ban nghiem thu & ban giao: sua Ben A, bien so, phu tung -> file Word theo mau "Thanh Binh 862"
 *  - Tong hop ton kho (hoa don MUA hang): vat tu -> them dong vao file "TONG_HOP_TON_KHO" (hoac tai file rieng)
 */
export default function Acceptance() {
  const [run, busy] = useAction();
  const toast = useToast();
  const fileRef = useRef();
  const [data, setData] = useState(null); // ket qua doc PDF
  const [f, setF] = useState(null); // noi dung bien ban dang sua
  const [drag, setDrag] = useState(false);
  const [tab, setTab] = useState('acceptance');

  const readPdf = async (file) => {
    if (!file) return;
    if (!/\.pdf$/i.test(file.name)) return toast.err('Hãy chọn file PDF hóa đơn');
    const fd = new FormData();
    fd.append('file', file);
    try {
      const r = await run(() => api.post('/docs/einvoice', fd), `Đã đọc ${r0(file.name)}`);
      setData({ ...r, source: file.name });
      setF({ party: r.party, plate: r.plate || '', date: r.date || '', city: r.city, items: r.items, file_name: r.file_name });
      setTab(r.kind === 'stock' ? 'stock' : 'acceptance');
      if (!r.items.length) toast.err('Không tìm thấy bảng hàng hóa trong PDF — hãy thêm dòng bằng tay');
    } finally {
      if (fileRef.current) fileRef.current.value = '';
    }
  };
  const r0 = (n) => (n.length > 40 ? `${n.slice(0, 37)}...` : n);

  const setParty = (k) => (e) => setF({ ...f, party: { ...f.party, [k]: e.target.value } });
  const setItem = (i, patch) => setF({ ...f, items: f.items.map((it, j) => (j === i ? { ...it, ...patch } : it)) });
  const removeItem = (i) => setF({ ...f, items: f.items.filter((_, j) => j !== i) });
  const addItem = (it) => setF({ ...f, items: [...f.items, it] });
  const chooseSide = (side) => {
    const p = data.invoice[side];
    setF({ ...f, party: { ...f.party, name: p.name, tax_code: p.tax_code, address: p.address, phone: p.phone } });
    setData({ ...data, side });
  };

  const exportWord = () => run(() => downloadPost('/docs/acceptance.docx', f), 'Đã xuất file Word');

  return (
    <div className="page">
      <div className="page-head">
        <div><div className="kicker">Giấy tờ</div><h2>Đọc hóa đơn PDF</h2></div>
      </div>

      <div
        className={`card ${drag ? 'drop-on' : ''}`}
        onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
        onDragLeave={() => setDrag(false)}
        onDrop={(e) => { e.preventDefault(); setDrag(false); readPdf(e.dataTransfer.files[0]); }}
        style={{ borderStyle: 'dashed', textAlign: 'center', padding: 24 }}
      >
        <p style={{ marginTop: 0 }}>Kéo thả file <b>PDF hóa đơn điện tử</b> (tải từ trang tra cứu hóa đơn) vào đây, hoặc</p>
        <label className="btn primary" style={{ cursor: 'pointer' }}>
          <Icon name="in" /> Chọn file PDF
          <input ref={fileRef} type="file" accept="application/pdf,.pdf" hidden onChange={(e) => readPdf(e.target.files[0])} disabled={busy} />
        </label>
        <p className="muted small" style={{ marginBottom: 0 }}>
          Phần mềm đọc bên mua/bán, mã số thuế, ngày và bảng hàng hóa. Sau đó chọn: <b>Biên bản nghiệm thu</b> (file Word) hoặc <b>Tổng hợp tồn kho</b> (hóa đơn mua hàng → file Excel tồn kho).
        </p>
      </div>

      {data && f && (
        <div className="tabs" style={{ marginTop: 16 }}>
          <button className={`tab ${tab === 'acceptance' ? 'active' : ''}`} onClick={() => setTab('acceptance')}>Biên bản nghiệm thu</button>
          <button className={`tab ${tab === 'stock' ? 'active' : ''}`} onClick={() => setTab('stock')}>
            Tổng hợp tồn kho {data.kind === 'stock' && <span className="tab-n">HĐ mua</span>}
          </button>
        </div>
      )}

      {data && tab === 'stock' && <StockPanel key={data.source + data.invoice.number} data={data} run={run} busy={busy} />}

      {data && f && tab === 'acceptance' && (
        <>
          <div className="card" style={{ marginTop: 16 }}>
            <div className="card-head">
              <div>
                <h3>Hóa đơn đã đọc</h3>
                <div className="card-sub">
                  {data.source} · Ký hiệu {data.invoice.serial || '—'} · Số {data.invoice.number || '—'} · Ngày {vnDate(data.invoice.date) || '—'}
                  {data.invoice.totals.total ? <> · Tổng thanh toán <b>{fmt(data.invoice.totals.total)} đ</b></> : null}
                </div>
              </div>
            </div>
            <div className="grid2" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12, marginTop: 8 }}>
              {['seller', 'buyer'].map((side) => (
                <label key={side} className="card" style={{ padding: 12, cursor: 'pointer', outline: data.side === side ? '2px solid var(--accent, #2563eb)' : 'none' }}>
                  <input type="radio" name="side" checked={data.side === side} onChange={() => chooseSide(side)} />{' '}
                  <b>{side === 'seller' ? 'Người bán' : 'Người mua'}</b>
                  {data.invoice[side].tax_code === data.me.tax_code && <span className="badge" style={{ marginLeft: 6 }}>công ty mình</span>}
                  <div style={{ marginTop: 4 }}>{data.invoice[side].name || <span className="muted">(không đọc được)</span>}</div>
                  <div className="sub-line">MST: {data.invoice[side].tax_code || '—'}</div>
                </label>
              ))}
            </div>
            <div className="muted small" style={{ marginTop: 6 }}>Chọn bên nào là <b>Bên A (bên yêu cầu sửa chữa)</b> — mặc định là bên không phải công ty mình.</div>
          </div>

          <div className="card form grid2" style={{ marginTop: 16 }}>
            <h3 className="span2" style={{ margin: 0 }}>Bên A</h3>
            <Field label="Tên đơn vị *" span={2}><input value={f.party.name} onChange={setParty('name')} /></Field>
            <Field label="Mã số thuế"><input value={f.party.tax_code} onChange={setParty('tax_code')} /></Field>
            <Field label="Điện thoại"><input value={f.party.phone} onChange={setParty('phone')} /></Field>
            <Field label="Địa chỉ" span={2}><input value={f.party.address} onChange={setParty('address')} /></Field>
            <Field label="Đại diện"><input value={f.party.representative} onChange={setParty('representative')} placeholder="(để trống nếu ghi tay)" /></Field>
            <Field label="Chức vụ"><input value={f.party.position} onChange={setParty('position')} /></Field>
            <Field label="Biển số xe (BKS)"><input value={f.plate} onChange={(e) => setF({ ...f, plate: e.target.value })} placeholder="VD: 29E - 41051" /></Field>
            <Field label="Ngày biên bản"><input type="date" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} /></Field>
          </div>

          <div className="card" style={{ marginTop: 16 }}>
            <div className="section-head">
              <h3>Phụ tùng bàn giao ({f.items.length})</h3>
              <div className="actions">
                <button className="btn" onClick={() => addItem({ name: '', qty: 1, status: 'Mới 100%', note: '' })}><Icon name="plus" /> Thêm dòng</button>
                <button className="btn" onClick={() => addItem({ name: 'Công sửa chữa', qty: 1, status: 'Lần', note: '' })}><Icon name="plus" /> Công sửa chữa</button>
              </div>
            </div>
            <table className="tbl items">
              <thead><tr><th style={{ width: 50 }}>STT</th><th>Tên phụ tùng</th><th className="r" style={{ width: 90 }}>Số lượng</th><th style={{ width: 140 }}>Tình trạng</th><th style={{ width: 180 }}>Ghi chú</th><th style={{ width: 44 }} /></tr></thead>
              <tbody>
                {f.items.map((it, i) => (
                  <tr key={i}>
                    <td className="c">{i + 1}</td>
                    <td><input value={it.name} onChange={(e) => setItem(i, { name: e.target.value })} /></td>
                    <td><input type="number" min="0" step="any" className="r" value={it.qty} onChange={(e) => setItem(i, { qty: e.target.value })} /></td>
                    <td><input value={it.status} onChange={(e) => setItem(i, { status: e.target.value })} list="acc-status" /></td>
                    <td><input value={it.note} onChange={(e) => setItem(i, { note: e.target.value })} /></td>
                    <td><button className="btn ghost danger sm" onClick={() => removeItem(i)} title="Bỏ dòng"><Icon name="x" size={16} /></button></td>
                  </tr>
                ))}
                {!f.items.length && <tr><td colSpan={6} className="muted c">Chưa có dòng nào</td></tr>}
              </tbody>
            </table>
            <datalist id="acc-status"><option value="Mới 100%" /><option value="Lần" /><option value="Đã qua sử dụng" /></datalist>
          </div>

          <div className="card form" style={{ marginTop: 16 }}>
            <div className="toolbar">
              <Field label="Tên file Word">
                <input value={f.file_name} onChange={(e) => setF({ ...f, file_name: e.target.value })} style={{ minWidth: 280 }} />
              </Field>
              <div style={{ flex: 1 }} />
              <button className="btn primary" disabled={busy || !f.party.name || !f.items.length} onClick={exportWord}>
                <Icon name="save" /> Xuất file Word
              </button>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

const AT_THIS_PC = ['localhost', '127.0.0.1'].includes(window.location.hostname);

/** Hoa don mua hang -> viet tiep vao file Excel ton kho da chon */
function StockPanel({ data, run, busy }) {
  const toast = useToast();
  // pick: co ghi dong nay khong; found: { row } neu mon cua hoa don nay da duoc ghi vao file
  const [s, setS] = useState(() => ({ ...data.stock, items: data.stock.items.map((it) => ({ ...it, pick: true })) }));
  const [path, setPath] = useState(data.stock_book_path || '');
  const [typed, setTyped] = useState(data.stock_book_path || '');
  const [info, setInfo] = useState(null); // { sheet, nextRow, nextCode, hasDate }
  const [result, setResult] = useState(null);

  const setItem = (i, patch) => setS({ ...s, items: s.items.map((it, j) => (j === i ? { ...it, ...patch } : it)) });
  const named = s.items.filter((it) => it.name.trim());
  const chosen = named.filter((it) => it.pick);

  // Mon cua chinh hoa don nay da ghi roi thi bo tick, de bam lai khong bi trung
  const check = async (file = path) => {
    setInfo(null);
    if (!named.length) return;
    const b = { ...s, items: named };
    if (!file) return;
    const r = await api.post('/docs/stock/check', b);
    const at = new Map(named.map((it, i) => [it, i]));
    setS((x) => ({ ...x, items: x.items.map((it) => {
      const i = at.get(it);
      if (i === undefined) return it;
      return { ...it, found: r.found[i].row ? r.found[i] : null, pick: !r.found[i].row };
    }) }));
    setInfo(r);
  };
  useEffect(() => { run(check).catch(() => {}); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const pickFile = () => run(async () => {
    const r = await api.post('/docs/stock/pick');
    if (!r.path) return;
    setPath(r.path); setTyped(r.path); setResult(null);
    await check(r.path);
  });
  const savePath = () => run(async () => {
    const r = await api.put('/docs/stock-path', { path: typed });
    setPath(r.stock_book_path); setTyped(r.stock_book_path); setResult(null);
    await check(r.stock_book_path);
  });
  const toFile = () => run(async () => {
    const r = await api.post('/docs/stock/to-file', { ...s, items: chosen.map((it) => ({ ...it, force: !!it.found })) });
    setResult(r);
    if (r.added.length) toast.ok('Đã ghi vào file Excel');
    else toast.err('Không thêm dòng nào — các món này đã có rồi');
    await check();
  });
  const download = () => run(() => downloadPost('/docs/stock.xlsx', s), 'Đã tải file Excel');

  const cut = path.lastIndexOf('\\');
  const dupes = named.filter((it) => it.found).length;

  return (
    <>
      <div className="card form" style={{ marginTop: 16 }}>
        <h3 style={{ margin: 0 }}>File Excel để viết tiếp</h3>
        {AT_THIS_PC ? (
          <div className="toolbar" style={{ alignItems: 'center' }}>
            <button className={`btn ${path ? '' : 'primary'}`} disabled={busy} onClick={pickFile}><Icon name="sheet" /> {path ? 'Đổi file khác' : 'Chọn file Excel'}</button>
            {path
              ? <div><b>{path.slice(cut + 1)}</b><div className="muted small">{path.slice(0, cut)}</div></div>
              : <span className="muted">Chưa chọn file nào</span>}
          </div>
        ) : (
          <div className="toolbar">
            <Field label="Đường dẫn file trên máy chạy phần mềm">
              <input value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="C:\Users\...\Downloads\TONG_HOP_TON_KHO.xlsx" style={{ minWidth: 420 }} />
            </Field>
            <button className="btn" disabled={busy || !typed || typed === path} onClick={savePath}><Icon name="save" /> Dùng file này</button>
          </div>
        )}
        {info && (
          <p className="small" style={{ margin: 0 }}>
            Sẽ viết tiếp từ <b>dòng {info.nextRow}</b>, sheet <b>{info.sheet}</b>.
            {info.nextCode && <> Mã hàng đánh tiếp từ <b>{info.nextCode}</b>.</>}
            {dupes > 0 && <> Có <b>{dupes} món</b> của hóa đơn này đã ghi rồi nên app bỏ tick.</>}
          </p>
        )}
      </div>

      <div className="card form grid2" style={{ marginTop: 16 }}>
        <h3 className="span2" style={{ margin: 0 }}>Hóa đơn mua hàng</h3>
        <Field label="Người bán" span={2}><input value={s.seller} onChange={(e) => setS({ ...s, seller: e.target.value })} /></Field>
        <Field label="Số hóa đơn"><input value={s.number} onChange={(e) => setS({ ...s, number: e.target.value })} /></Field>
        <Field label="Ngày hóa đơn"><input type="date" value={s.date} onChange={(e) => setS({ ...s, date: e.target.value })} /></Field>
      </div>

      <div className="card" style={{ marginTop: 16 }}>
        <div className="section-head">
          <h3>Vật tư nhập kho ({s.items.length})</h3>
          <div className="actions">
            <button className="btn" onClick={() => setS({ ...s, items: [...s.items, { name: '', unit: 'Cái', qty: 1, unit_price: '', pick: true }] })}><Icon name="plus" /> Thêm dòng</button>
          </div>
        </div>
        <table className="tbl items">
          <thead><tr>
            <th className="c" style={{ width: 64 }}>
              <label style={{ whiteSpace: 'nowrap' }}><input type="checkbox" aria-label="Ghi tất cả" checked={s.items.length > 0 && s.items.every((it) => it.pick)}
                onChange={(e) => setS({ ...s, items: s.items.map((it) => ({ ...it, pick: e.target.checked })) })} /> Ghi</label>
            </th>
            <th>Tên hàng trên hóa đơn</th><th style={{ width: 74 }}>ĐVT</th>
            <th className="r" style={{ width: 72 }}>SL</th><th className="r" style={{ width: 115 }}>Giá mua</th><th style={{ width: 125 }}>Trạng thái</th><th style={{ width: 44 }} />
          </tr></thead>
          <tbody>
            {s.items.map((it, i) => (
              <tr key={i}>
                <td className="c"><input type="checkbox" aria-label={`Ghi ${it.name}`} checked={it.pick} onChange={(e) => setItem(i, { pick: e.target.checked })} /></td>
                <td><input value={it.name} title={it.name} onChange={(e) => setItem(i, { name: e.target.value })} /></td>
                <td><input value={it.unit} onChange={(e) => setItem(i, { unit: e.target.value })} /></td>
                <td><input type="number" min="0" step="any" className="r" value={it.qty} onChange={(e) => setItem(i, { qty: e.target.value })} /></td>
                <td><input type="number" min="0" step="any" className="r" value={it.unit_price} onChange={(e) => setItem(i, { unit_price: e.target.value })} /></td>
                <td className="small">
                  {info && <div className={it.found ? 'pos' : 'muted'}>{it.found ? `Excel: dòng ${it.found.row}` : 'Excel: chưa ghi'}</div>}
                </td>
                <td><button className="btn ghost danger sm" onClick={() => setS({ ...s, items: s.items.filter((_, j) => j !== i) })} title="Bỏ dòng"><Icon name="x" size={16} /></button></td>
              </tr>
            ))}
            {!s.items.length && <tr><td colSpan={7} className="muted c">Chưa có dòng nào</td></tr>}
          </tbody>
        </table>
        <div className="toolbar" style={{ marginTop: 14 }}>
          <div className="small" style={{ flex: 1 }}>
            {result?.added.length > 0 && <div>✔ Đã thêm {result.added.join(', ')}{result.wasOpen ? ' — file đang mở, đã lưu' : ''}</div>}
            {result?.skipped.length > 0 && <div className="muted">Bỏ qua: {result.skipped.join('; ')}</div>}
          </div>
          <button className="btn" disabled={busy || !named.length} onClick={download}><Icon name="sheet" /> Tải file Excel riêng</button>
          <button className="btn primary" disabled={busy || !path || !chosen.length} onClick={toFile} title={path ? '' : 'Hãy chọn file Excel trước'}>
            <Icon name="save" /> {chosen.length ? `Ghi ${chosen.length} dòng vào Excel` : 'Đã ghi xong'}
          </button>
        </div>
      </div>
    </>
  );
}
