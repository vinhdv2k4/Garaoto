import fs from 'node:fs';
import ExcelJS from 'exceljs';
import { HttpError } from '../auth.js';
import { cellDate, cellText, cellValue, findHeader } from './common.js';
import { isService, mergeSlips, partName } from './part-names.js';

// File doanh thu cua co so: moi thang 1 sheet, NGAY THANG | BIEN XE | DON VI | NOI DUNG PHU TUNG | SL | DON GIA | TONG TIEN.
// Chi doc, de dem tung mon da ban duoc bao nhieu.
const HEAD = {
  date: ['NGAY THANG', 'NGAY/THANG', 'NGAY'], name: ['NOI DUNG PHU TUNG', 'NOI DUNG'],
  qty: ['SL', 'SO LUONG'], price: ['DON GIA'],
};
const num = (v) => {
  const x = cellValue(v);
  if (typeof x === 'number') return x;
  const s = String(x ?? '').trim();
  if (/^\d{1,3}([.,]\d{3})+$/.test(s)) return Number(s.replace(/[.,]/g, '')); // "1.250.000"
  return /^\d+([.,]\d+)?$/.test(s) ? Number(s.replace(',', '.')) : null;
};

/** -> { sheets: [ten], lines: [{ sheet, row, date, name, raw, labor, qty, price }], notes: [{ sheet, row, raw }] } (notes: dong khong ghi so luong, khong dem) */
export async function readSales(file) {
  const wb = new ExcelJS.Workbook();
  try {
    await wb.xlsx.load(fs.readFileSync(file));
  } catch (e) {
    throw new HttpError(400, `Không đọc được file ${file.split(/[\\/]/).pop()}: ${e.message}`);
  }
  const sheets = [];
  const lines = [];
  const notes = [];
  for (const ws of wb.worksheets) {
    const h = findHeader(ws, HEAD, ['name', 'qty', 'price']);
    if (!h) continue;
    const sheet = ws.name.trim();
    sheets.push(sheet);
    let date = null;
    for (let row = h.row + 1; row <= ws.rowCount; row++) {
      const at = (k) => (h.cols[k] ? ws.getCell(row, h.cols[k]) : null);
      const val = (k) => { const c = at(k); return !c || (c.isMerged && c.master.address !== c.address) ? null : c.value; };
      date = cellDate(val('date')) || date; // ngay chi ghi o dong dau cua moi xe
      const raw = cellText(val('name')).replace(/\s+/g, ' ');
      if (!raw || /^(tổng cộng|tổng tiền|cộng)\b/i.test(raw.normalize('NFC'))) continue;
      const qty = num(val('qty'));
      if (!qty) { notes.push({ sheet, row, raw }); continue; }
      lines.push({ sheet, row, date, name: partName(raw), raw, labor: false, qty, price: num(val('price')) });
    }
  }
  if (!sheets.length) throw new HttpError(400, 'File này không có bảng "Nội dung phụ tùng | SL | Đơn giá" — bạn có chọn nhầm file không?');
  mergeSlips(lines);
  for (const l of lines) l.labor = isService(l.name);
  return { sheets, lines, notes };
}
