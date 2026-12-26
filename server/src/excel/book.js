import fs from 'node:fs';
import ExcelJS from 'exceljs';
import { HttpError } from '../auth.js';

// So sach ton kho: doc file hoa don da viet (moi sheet 1 bao gia) va file tong hop ton kho, ghep tung mon theo ten + gia.
// Chi doc, khong ghi gi; viec ghi cot "Tồn cuối" nam o routes/books.js

const plain = (v) => String(v ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/đ/g, 'd');
export const nameKey = (v) => plain(v).replace(/[^a-z0-9]/g, '');
const words = (v) => new Set(plain(v).split(/[^a-z0-9]+/).filter(Boolean));
const r3 = (n) => Math.round(n * 1000) / 1000;

/** Chu trong o (o gop chi tinh o dau) */
const text = (c) => (c.isMerged && c.master.address !== c.address ? '' : String(c.text ?? '').trim());
/** So trong o; nhan ca so go dang chu kieu ".4.5" (= 4.5), ".83.5." (= 83.5). Trong / khong phai so -> null */
function numOf(c) {
  let v = c.value;
  if (v && typeof v === 'object') v = v.result ?? (v.richText ? c.text : null);
  if (typeof v === 'number') return v;
  const s = String(v ?? '').trim().replace(/^\.+|\.+$/g, '').replace(',', '.');
  return /^\d+(\.\d+)?$/.test(s) ? Number(s) : null;
}

/** Ten hang in dam = hang do da het (quy uoc cua gara trong file ton kho) */
const isBold = (c) => !!(c.font?.bold || c.value?.richText?.some((t) => t.font?.bold && t.text.trim()));

async function open(file) {
  const wb = new ExcelJS.Workbook();
  try {
    await wb.xlsx.load(fs.readFileSync(file));
  } catch (e) {
    throw new HttpError(400, `Không đọc được file ${file.split(/[\\/]/).pop()}: ${e.message}`);
  }
  return wb;
}

/** Vi tri bang "Tên hàng | ĐVT" trong sheet -> { name, head } | null */
function stockTable(s) {
  for (let r = 1; r <= Math.min(10, s.rowCount); r++) {
    for (let c = 1; c <= 40; c++) {
      if (/^ten(hang|vattu|vt|phutung)/.test(nameKey(text(s.getCell(r, c)))) && /^(dvt|donvitinh|donvi)$/.test(nameKey(text(s.getCell(r, c + 1))))) return { name: c, head: r };
    }
  }
  return null;
}

/** Cac sheet co bang ton kho, de nguoi dung chon */
export async function stockSheets(file) {
  const list = (await open(file)).worksheets.filter(stockTable).map((s) => ({ name: s.name, hidden: s.state !== 'visible' }));
  if (!list.length) throw new HttpError(400, 'File tồn kho không có bảng "Tên hàng | ĐVT | ..." — bạn có chọn nhầm file không?');
  return list;
}

/** Sheet ton kho da chon -> { sheet, col: {code,name,close}, rows: [{ row, code, name, unit, open, price, close, gone }] } */
export async function readStock(file, sheet) {
  const s = (await open(file)).worksheets.find((x) => x.name === sheet);
  const t = s && stockTable(s);
  if (!t) throw new HttpError(400, 'Hãy chọn sheet tồn kho để trừ');
  const { name, head } = t;
  // Cot "Tồn cuối": file co the co vai o tieu de trung ten -> lay cot dang co nhieu so nhat
  let close = 0;
  let most = -1;
  for (let r = 1; r <= head + 3; r++) {
    for (let c = name + 4; c <= 40; c++) {
      if (nameKey(text(s.getCell(r, c))) !== 'toncuoi') continue;
      let n = 0;
      for (let i = head + 3; i <= s.rowCount; i++) if (numOf(s.getCell(i, c)) !== null) n++;
      if (n > most) { most = n; close = c; }
    }
  }
  if (!close) throw new HttpError(400, 'File tồn kho chưa có cột "Tồn cuối". Hãy ghi tiêu đề "Tồn cuối" vào cột muốn lưu (bên phải cột đơn giá), lưu file rồi đọc lại.');
  const rows = [];
  for (let r = head + 1; r <= s.rowCount; r++) {
    const n = text(s.getCell(r, name));
    const price = numOf(s.getCell(r, name + 3));
    if (!n || price === null) continue; // tieu de phu, dong tong
    rows.push({
      row: r, code: name > 1 ? text(s.getCell(r, name - 1)) : '', name: n, unit: text(s.getCell(r, name + 1)),
      open: numOf(s.getCell(r, name + 2)) ?? 0, price, close: numOf(s.getCell(r, close)), gone: isBold(s.getCell(r, name)),
    });
  }
  return { sheet: s.name, col: { code: name > 1 ? name - 1 : 0, name, close }, rows };
}

const isLabor = (name, unit) => /^cong (?!tac |to )/.test(`${plain(name)} `) || /^(lan|cong|gio|goi)$/.test(plain(unit));

/** File hoa don da viet -> [{ key, sheet, buyer, plate, name, unit, qty, price }]; bo dong cong tho va dong trong */
export async function readSold(file) {
  const lines = [];
  let tables = 0;
  const seen = new Map();
  for (const s of (await open(file)).worksheets) {
    let col = null;
    let buyer = '';
    let plate = '';
    for (let r = 1; r <= s.rowCount; r++) {
      const cells = [];
      for (let c = 1; c <= 15; c++) cells[c] = text(s.getCell(r, c));
      if (!buyer) buyer = cells.map((t) => /^TÊN ĐƠN VỊ\s*:\s*(.+)/i.exec((t || '').normalize('NFC'))?.[1]).find(Boolean) || '';
      const p = cells.map((t) => /BKS\s*:\s*(.+)/i.exec(t || '')?.[1]).find(Boolean);
      if (p) plate = p.trim();
      if (!col) {
        const at = (re) => cells.findIndex((t) => t && re.test(nameKey(t)));
        const h = { name: at(/^(noidung|tenhang|tenphutung)/), unit: at(/^(donvi|dvt)/), qty: at(/^(soluong|sl)$/), price: at(/^dongia/) };
        if (h.name > 0 && h.qty > 0 && h.price > 0) { col = h; tables++; }
        continue;
      }
      const name = cells[col.name];
      if (/^(congtienhang|tongtien|tongcong)/.test(nameKey(name))) break;
      const unit = col.unit > 0 ? cells[col.unit] : '';
      const qty = numOf(s.getCell(r, col.qty));
      if (!name || !qty || isLabor(name, unit)) continue;
      const price = numOf(s.getCell(r, col.price)) ?? 0;
      const id = [nameKey(plate) || nameKey(s.name), nameKey(name), qty, price].join('|');
      const nth = (seen.get(id) || 0) + 1;
      seen.set(id, nth);
      lines.push({ key: `${id}|${nth}`, sheet: s.name, buyer, plate, name, unit, qty, price });
    }
  }
  if (!tables) throw new HttpError(400, 'File hóa đơn không có bảng "Nội dung phụ tùng | Số lượng | Đơn giá" — bạn có chọn nhầm file không?');
  return lines;
}

// Gia viet hoa don thuong = gia ton x 1,1 -> 1,2 (hoac bang dung gia ton). Cang gan thi cang uu tien
const USUAL = 1.17;
const score = (sell, stock) => {
  if (!sell || !stock) return 9;
  const ratio = sell / stock;
  return Math.abs(ratio - 1) <= 0.005 ? -1 : Math.abs(Math.log(ratio / USUAL));
};
// Khong duoc lo: chi tru vao dong co gia ton <= gia ban
export const noLoss = (sell, stock) => stock <= sell + 0.5;
const usable = (line, row) => !row.gone && noLoss(line.price, row.price);
const near = (sell, stock, max = 1.4) => noLoss(sell, stock) && sell / stock <= max;

/**
 * Ghep tung mon voi 1 dong ton kho. records: cac lan tru truoc do vao chinh file nay [{ line_key, stock_code, stock_name, qty }]
 * lines la MOI sheet cua file hoa don (de biet so da tru tay thuoc ve mon nao); chi xep mon moi cho cac sheet trong chosen
 * status: ok (se tru) | check (can xem) | none (khong thay) | manual (file da tru tay san) | done (app da tru)
 */
export function matchLines(lines, stock, records, chosen) {
  const rowId = (r) => `${r.code}|${nameKey(r.name)}`;
  const taken = new Map(); // dong ton kho -> so luong app da ghi tru
  for (const r of records) { const k = `${r.stock_code}|${nameKey(r.stock_name)}`; taken.set(k, (taken.get(k) || 0) + r.qty); }
  const byName = new Map();
  const state = new Map();
  for (const r of stock) {
    const used = r.close === null ? 0 : Math.max(0, r3(r.open - r.close));
    const rec = taken.get(rowId(r)) || 0;
    // File da bi dat lai (thang moi, khoi phuc ban cu) -> cac lan tru cu khong con nam trong so nay
    const valid = rec > 0 && used + 0.001 >= rec;
    state.set(r.row, { left: r.close ?? r.open, manual: valid ? r3(used - rec) : used, valid });
    const k = nameKey(r.name);
    if (!byName.has(k)) byName.set(k, []);
    byName.get(k).push(r);
  }
  const doneBy = new Map(records.map((r) => [r.line_key, r]));
  const list = stock.map((r) => [words(r.name), r]);

  const out = lines.map((l) => {
    const same = byName.get(nameKey(l.name)) || [];
    let cands = same;
    if (!same.length) {
      const w = words(l.name);
      cands = list.map(([x, r]) => { let n = 0; for (const t of w) if (x.has(t)) n++; return [n / (w.size + x.size - n), r]; })
        .filter(([n]) => n >= 0.5).sort((a, b) => b[0] - a[0]).slice(0, 6).map(([, r]) => r);
    } else {
      cands = [...same].sort((a, b) => score(l.price, a.price) - score(l.price, b.price) || a.row - b.row);
    }
    return { ...l, exact: same.length > 0, cands, row: null, take: l.qty, status: '', note: '' };
  });
  // Luot 1: mon app da tru
  for (const o of out) {
    const d = doneBy.get(o.key);
    const r = d && stock.find((x) => rowId(x) === `${d.stock_code}|${nameKey(d.stock_name)}`);
    if (r && state.get(r.row).valid) Object.assign(o, { status: 'done', row: r.row, take: d.qty });
  }
  // Luot 2: mon da co nguoi tru tay san trong cot Ton cuoi
  for (const o of out) {
    if (o.status || !o.exact) continue;
    const r = o.cands.find((x) => o.price >= 0.95 * x.price && o.price <= 1.6 * x.price && state.get(x.row).manual + 0.001 >= o.qty);
    if (r) { state.get(r.row).manual -= o.qty; Object.assign(o, { status: 'manual', row: r.row, note: noLoss(o.price, r.price) ? '' : 'Giá tồn cao hơn giá bán' }); }
  }
  // Luot 3: mon moi
  for (const o of out) {
    if (o.status || !chosen.has(o.sheet)) continue;
    if (!o.cands.length) { Object.assign(o, { status: 'none', note: 'Không có tên này trong file tồn kho' }); continue; }
    const best = o.cands[0];
    const gone = o.cands.filter((x) => x.gone).length;
    const dear = o.cands.filter((x) => !x.gone && !noLoss(o.price, x.price)).length;
    o.cands = o.cands.filter((x) => usable(o, x));
    if (!o.cands.length) {
      const why = [gone && `${gone} dòng đã hết hàng (in đậm)`, dear && `${dear} dòng giá tồn cao hơn giá bán (lỗ)`].filter(Boolean).join(', ');
      Object.assign(o, { status: 'none', note: `Không trừ được: ${why}` });
      continue;
    }
    const r = o.cands.find((x) => state.get(x.row).left + 0.001 >= o.qty && near(o.price, x.price))
      || o.cands.find((x) => state.get(x.row).left + 0.001 >= o.qty) || o.cands[0];
    const st = state.get(r.row);
    o.row = r.row;
    if (st.left + 0.001 < o.qty) Object.assign(o, { status: 'check', note: `Không đủ: tồn còn ${r3(st.left)}` });
    else if (!o.exact) Object.assign(o, { status: 'check', note: 'Tên gần giống, hãy xem lại' });
    else if (!near(o.price, r.price)) Object.assign(o, { status: 'check', note: 'Tên đúng nhưng giá lệch nhiều' });
    else if (st.manual > 0) {
      Object.assign(o, { status: 'check', take: r3(o.qty - st.manual), note: `File đã trừ tay ${st.manual}, còn thiếu ${r3(o.qty - st.manual)}` });
      st.manual = 0;
    } else { o.status = 'ok'; if (best.gone && near(o.price, best.price)) o.note = `Dòng khớp nhất ${best.code} đã hết (in đậm), chuyển sang dòng này`; st.left = r3(st.left - o.qty); }
  }
  return out.map(({ cands, exact, ...o }) => ({ ...o, options: cands.filter((r) => usable(o, r)).map((r) => r.row) }));
}

export { r3 };
