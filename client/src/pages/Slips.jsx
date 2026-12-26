import { useCallback, useEffect, useRef, useState } from 'react';
import { api, downloadPost, fmt, getToken, vnDate } from '../api.js';
import { Empty, Loading, Modal, useAction, useFetch, useToast } from '../components/ui.jsx';
import Icon from '../components/Icon.jsx';

const pad = (n) => String(n).padStart(2, '0');
const thisMonth = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`; };
const YELLOW = { background: '#fff3a3' };

/** Anh phieu (can token nen phai tai bang fetch) */
function SlipImage({ id, style }) {
  const [src, setSrc] = useState('');
  const [gone, setGone] = useState(false);
  useEffect(() => {
    let alive = true;
    let url = '';
    fetch(`/api/slips/${id}/image`, { headers: { Authorization: `Bearer ${getToken()}` } })
      .then((r) => (r.ok ? r.blob() : Promise.reject(new Error())))
      .then((b) => { if (alive) { url = URL.createObjectURL(b); setSrc(url); } })
      .catch(() => alive && setGone(true));
    return () => { alive = false; if (url) URL.revokeObjectURL(url); };
  }, [id]);
  if (gone) return <span className="muted small">Không có ảnh</span>;
  return src ? <img src={src} alt="Ảnh phiếu" style={style} /> : <span className="muted small">...</span>;
}

/** O sua tai cho: roi khoi o (hoac Enter) la luu */
function Cell({ label, value, show = value, type = 'text', unsure, onSave, ...rest }) {
  const [v, setV] = useState(null); // null = khong sua
  const done = () => { if (v !== null && v !== String(value ?? '')) onSave(v); setV(null); };
  return (
    <input
      aria-label={label} type={type} value={v ?? show ?? ''} style={{ width: '100%', ...(unsure ? YELLOW : {}), ...(rest.right ? { textAlign: 'right' } : {}) }}
      list={rest.list} placeholder={rest.placeholder}
      onFocus={() => type !== 'date' && setV(String(value ?? ''))} onChange={(e) => setV(e.target.value)} onBlur={done}
      onKeyDown={(e) => { if (e.key === 'Enter') e.target.blur(); }}
    />
  );
}

const digits = (v) => String(v).replace(/\D/g, '');

/** Cac mon trong 1 phieu, sua tai cho */
function Items({ row, busy, onSave }) {
  const items = row.items || [];
  const set = (i, patch) => onSave(items.map((it, j) => (j === i ? { ...it, ...patch } : it)));
  const sum = items.reduce((n, it) => n + (it.amount || 0), 0);
  const { diff, label } = row.gap || { diff: 0, label: '' };
  return (
    <div style={{ marginBottom: 12 }}>
      <table className="tbl items">
        <thead><tr><th>Món</th><th style={{ width: 90 }}>SL</th><th className="r" style={{ width: 150 }}>Đơn giá</th><th className="r" style={{ width: 130 }}>Thành tiền</th><th style={{ width: 44 }} /></tr></thead>
        <tbody>
          {items.map((it, i) => (
            <tr key={i}>
              <td><Cell label="Tên món" value={it.name} onSave={(v) => set(i, { name: v })} /></td>
              <td><Cell label="Số lượng" value={it.qty === null ? '' : String(it.qty).replace('.', ',')} onSave={(v) => set(i, { qty: v.trim().replace(',', '.') })} /></td>
              <td><Cell label="Đơn giá" right value={it.price} show={it.price === null ? '' : fmt(it.price)} onSave={(v) => set(i, { price: digits(v) })} /></td>
              <td className="r">{it.amount === null ? '' : fmt(it.amount)}</td>
              <td><button className="btn ghost sm" disabled={busy} title="Xóa món" aria-label="Xóa món" onClick={() => onSave(items.filter((_, j) => j !== i))}><Icon name="x" size={14} /></button></td>
            </tr>
          ))}
          {!items.length && <tr><td colSpan={5} className="muted c">Chưa đọc được món nào, bấm Thêm món để ghi tay</td></tr>}
        </tbody>
      </table>
      <div className="toolbar" style={{ marginTop: 8 }}>
        <button className="btn sm" disabled={busy} onClick={() => onSave([...items, { name: '', qty: 1, price: null }])}><Icon name="plus" size={14} /> Thêm món</button>
        <div className="grow" />
        <span>
          Các món cộng lại <b>{fmt(sum)}</b>
          {label ? <>, cộng đúng <span className="muted">(phiếu có thêm {label}, không đưa vào bản đầy đủ)</span></> : diff ? <b style={{ color: '#b45309' }}> · lệch {fmt(Math.abs(diff))} so với tổng phiếu</b> : ', cộng đúng tổng phiếu'}
        </span>
      </div>
    </div>
  );
}

/** Tong hop tu anh: anh phieu cua co so khac -> bang ngay / nha xe / bien so / tong tien -> Excel moi nha xe 1 sheet */
export default function Slips() {
  const toast = useToast();
  const [run, busy] = useAction();
  const [month, setMonth] = useState(thisMonth);
  const { data, error, reload, setData } = useFetch(`/slips?month=${month}`);
  const [job, setJob] = useState(null); // { done, total } khi dang doc anh
  const [report, setReport] = useState(null);
  const [drag, setDrag] = useState(false);
  const [open, setOpen] = useState(null);
  const working = useRef(false);

  const readAll = useCallback(async (list) => {
    const files = [...list].filter((f) => f.type.startsWith('image/'));
    if (!files.length) return toast.err('Hãy chọn file ảnh (JPG, PNG)');
    if (working.current) return toast.err('Đang đọc dở, đợi xong rồi thêm ảnh tiếp nhé');
    working.current = true;
    setReport(null);
    const months = {};
    const dup = [];
    const bad = [];
    let last = '';
    for (const [i, file] of files.entries()) {
      setJob({ done: i, total: files.length });
      const fd = new FormData();
      fd.append('file', file);
      try {
        const r = await api.post('/slips', fd);
        if (r.duplicate) { dup.push(`${file.name} (${r.row.plate || 'chưa rõ xe'}, ${vnDate(r.row.date) || 'chưa rõ ngày'})`); continue; }
        const m = r.row.date.slice(0, 7);
        months[m] = (months[m] || 0) + 1;
        if (m) last = m;
      } catch (e) {
        bad.push(`${file.name}: ${e.message}`);
      }
    }
    working.current = false;
    setJob(null);
    setReport({ months, dup, bad });
    // Anh cua thang khac thi chuyen sang thang do luon, khoi tuong la mat
    setMonth((cur) => (last && !months[cur] ? last : cur));
    reload();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [toast]);
  const readRef = useRef(readAll);
  readRef.current = readAll;

  // Copy anh trong Zalo roi Ctrl+V vao trang
  useEffect(() => {
    const h = (e) => { const fs = [...(e.clipboardData?.files || [])]; if (fs.length) { e.preventDefault(); readRef.current(fs); } };
    window.addEventListener('paste', h);
    return () => window.removeEventListener('paste', h);
  }, []);

  const rows = data?.rows || [];

  // Phieu them tu truoc khi co ban day du: tu doc bo sung cac mon tu anh da luu
  const later = rows.filter((r) => r.items === null).map((r) => r.id).join(',');
  useEffect(() => {
    if (!later || working.current) return;
    working.current = true;
    const ids = later.split(',');
    (async () => {
      try {
        for (const [i, id] of ids.entries()) { setJob({ done: i, total: ids.length }); await api.post(`/slips/${id}/items`); }
        reload();
      } catch (e) {
        toast.err(e.message);
      } finally {
        working.current = false;
        setJob(null);
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [later]);
  const save = (r, patch) => run(async () => {
    const n = await api.put(`/slips/${r.id}`, patch);
    setData((d) => ({ ...d, rows: d.rows.map((x) => (x.id === n.id ? n : x)) }));
    if (patch.fleet !== undefined || (n.date && n.date.slice(0, 7) !== month)) reload();
    if (n.date && n.date.slice(0, 7) !== month) toast.ok(`Đã chuyển phiếu sang tháng ${Number(n.date.slice(5, 7))}`);
  }).catch(() => {});
  const remove = (r) => {
    if (!window.confirm(`Xóa phiếu ${r.plate || 'chưa rõ xe'} ${vnDate(r.date) || ''} khỏi bảng?`)) return;
    run(async () => { await api.del(`/slips/${r.id}`); setOpen(null); reload(); }).catch(() => {});
  };
  const money = (r) => (v) => save(r, { total: digits(v) });

  const waiting = rows.filter((r) => r.unsure.length).length;
  const count = new Map();
  const same = (r) => `${r.date}|${r.plate}|${r.total}`;
  for (const r of rows) count.set(same(r), (count.get(same(r)) || 0) + 1);
  const exportExcel = (full) => {
    if (waiting && !window.confirm(`Còn ${waiting} phiếu có ô vàng chưa kiểm tra, số trong file có thể sai. Vẫn xuất?`)) return;
    run(() => downloadPost('/slips/excel', { month, full })).catch(() => {});
  };
  const opened = open && rows.find((r) => r.id === open);
  const fields = (r) => ({
    date: <Cell label="Ngày" type="date" value={r.date} unsure={r.unsure.includes('date')} onSave={(v) => save(r, { date: v })} />,
    fleet: <Cell label="Nhà xe" value={r.fleet} list="slip-fleets" placeholder="Khách lẻ" unsure={r.unsure.includes('fleet')} onSave={(v) => save(r, { fleet: v })} />,
    plate: <Cell label="Biển số" value={r.plate} unsure={r.unsure.includes('plate')} onSave={(v) => save(r, { plate: v })} />,
    total: <Cell label="Tổng tiền" right value={r.total} show={r.total === null ? '' : fmt(r.total)} unsure={r.unsure.includes('total')} onSave={money(r)} />,
  });

  return (
    <div className="page">
      <div className="page-head"><div>
        <h2>Tổng hợp từ ảnh</h2>
        <div className="muted">Đưa ảnh phiếu cơ sở khác gửi vào đây, phần mềm đọc ngày, nhà xe, biển số, từng món và tổng tiền rồi xuất Excel mỗi nhà xe một sheet.</div>
      </div></div>

      <div
        className={`card ${drag ? 'drop-on' : ''}`} style={{ borderStyle: 'dashed', textAlign: 'center', padding: 24 }}
        onDragOver={(e) => { e.preventDefault(); setDrag(true); }} onDragLeave={() => setDrag(false)}
        onDrop={(e) => { e.preventDefault(); setDrag(false); readAll(e.dataTransfer.files); }}
      >
        {job ? <p style={{ margin: 0 }}><b>Đang đọc ảnh {job.done + 1}/{job.total}...</b> Mỗi ảnh vài giây, đừng đóng trang này.</p> : (
          <>
            <p style={{ marginTop: 0 }}>Kéo thả ảnh vào đây (nhiều ảnh một lúc cũng được), copy ảnh trong Zalo rồi bấm <b>Ctrl+V</b>, hoặc</p>
            <label className="btn primary" style={{ cursor: 'pointer' }}>
              <Icon name="in" /> Chọn ảnh
              <input type="file" accept="image/jpeg,image/png,image/webp,image/bmp" multiple hidden onChange={(e) => { const fs = [...e.target.files]; e.target.value = ''; if (fs.length) readAll(fs); }} />
            </label>
          </>
        )}
      </div>

      {report && (
        <div className={`alert ${report.bad.length || report.dup.length ? 'warn' : 'ok'}`} style={{ marginTop: 16 }}>
          {Object.entries(report.months).map(([m, n]) => <div key={m}>Đã thêm {n} phiếu {m ? `tháng ${Number(m.slice(5))}/${m.slice(0, 4)}` : 'chưa đọc được ngày'}</div>)}
          {report.dup.length > 0 && <div>Ảnh đã có từ trước, không thêm lại: {report.dup.join('; ')}</div>}
          {report.bad.length > 0 && <div>Không đọc được: {report.bad.join('; ')}</div>}
        </div>
      )}

      <div className="card" style={{ marginTop: 16 }}>
        <div className="toolbar" style={{ marginBottom: 12 }}>
          <input type="month" aria-label="Tháng" value={month} onChange={(e) => e.target.value && setMonth(e.target.value)} />
          {waiting > 0 && <span><span style={{ ...YELLOW, padding: '2px 8px', borderRadius: 4 }}>{waiting} phiếu có ô vàng</span> chưa chắc, bấm vào ảnh để so lại</span>}
          <div className="grow" />
          <button className="btn" disabled={busy || !!job || !rows.length} title="Mỗi xe một dòng, chỉ có tổng tiền" onClick={() => exportExcel(false)}><Icon name="sheet" /> Xuất tối giản</button>
          <button className="btn primary" disabled={busy || !!job || !rows.length} title="Đủ từng món, số lượng, đơn giá" onClick={() => exportExcel(true)}><Icon name="sheet" /> Xuất đầy đủ</button>
        </div>
        {!data && <Loading error={error} />}
        {data && !rows.length && <Empty>Tháng này chưa có phiếu nào</Empty>}
        {rows.length > 0 && (
          <div className="scroll-x">
            <table className="tbl items">
              <thead><tr><th style={{ width: 90 }}>Ảnh</th><th style={{ width: 160 }}>Ngày</th><th>Nhà xe</th><th style={{ width: 170 }}>Biển số</th><th className="r" style={{ width: 160 }}>Tổng tiền</th><th style={{ width: 90 }}>Các món</th><th style={{ width: 150 }} /></tr></thead>
              <tbody>
                {rows.map((r) => {
                  const f = fields(r);
                  return (
                    <tr key={r.id}>
                      <td><button className="btn ghost" title="Xem ảnh" style={{ padding: 2 }} onClick={() => setOpen(r.id)}><SlipImage id={r.id} style={{ height: 48, maxWidth: 76, objectFit: 'cover', objectPosition: 'top' }} /></button></td>
                      <td>{f.date}</td><td>{f.fleet}</td>
                      <td>{f.plate}{r.plate && count.get(same(r)) > 1 && <div className="small" style={{ color: '#b45309' }}>Trùng ngày, xe, tiền</div>}</td>
                      <td>{f.total}</td>
                      <td><button className="btn sm" title="Xem, sửa các món" style={r.unsure.includes('items') ? YELLOW : {}} onClick={() => setOpen(r.id)}>{r.items ? `${r.items.length} món` : '...'}</button></td>
                      <td style={{ whiteSpace: 'nowrap' }}>
                        {r.unsure.length > 0 && <button className="btn sm" disabled={busy} title="Đã so với ảnh, đúng hết" onClick={() => save(r, { ok: true })}><Icon name="check" size={14} /> Đúng</button>}
                        <button className="btn ghost sm" disabled={busy} title="Xóa phiếu" aria-label="Xóa phiếu" onClick={() => remove(r)}><Icon name="x" size={14} /></button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
      <datalist id="slip-fleets">{(data?.fleets || []).map((n) => <option key={n} value={n} />)}</datalist>

      {opened && (
        <Modal wide title={`${opened.plate || 'Chưa rõ xe'} · ${vnDate(opened.date) || 'chưa rõ ngày'}`} onClose={() => setOpen(null)}>
          <div className="toolbar" style={{ marginBottom: 12 }}>
            {Object.entries(fields(opened)).map(([k, el]) => <div key={k} style={{ flex: 1, minWidth: 140 }}>{el}</div>)}
            <button className="btn primary" disabled={busy} onClick={async () => { await save(opened, { ok: true }); setOpen(rows.find((r) => r.id !== opened.id && r.unsure.length)?.id || null); }}>Đúng rồi</button>
          </div>
          <Items row={opened} busy={busy} onSave={(items) => save(opened, { items })} />
          <div style={{ maxHeight: '70vh', overflow: 'auto', textAlign: 'center' }}><SlipImage key={opened.id} id={opened.id} style={{ width: '100%' }} /></div>
        </Modal>
      )}
    </div>
  );
}
