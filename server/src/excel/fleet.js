import ExcelJS from 'exceljs';
import { normPlate, plateKey, toISODate } from '../util.js';

/*
 * File "TONG HOP" cua mot nha xe (VD "NHAT HONG TONG HOP 23.xlsx"):
 *   moi xe (bien so) 1 sheet, ten sheet = bien so
 *   dong 1-4: ten cong ty, dia chi, Tel, "<NHA XE> TONG HOP"
 *   dong 5  : NGAY/THANG | BIEN XE | DON VI | NOI DUNG PHU TUNG | SO LUONG | DON GIA | TONG TIEN | GHI CHU
 *   dong 6  : "SUA CHUA BAO DUONG XE O TO BKS; <bien so>"
 *   tiep theo: moi lan sua 1 nhom dong; ngay/bien/don vi chi ghi o dong dau nhom. Cot I (neu co): TM/CK...
 */

const cellVal = (v) => {
  if (v === null || v === undefined) return null;
  if (v instanceof Date) return v;
  if (typeof v === 'object') {
    if ('result' in v) return v.result ?? null;
    if (v.richText) return v.richText.map((t) => t.text).join('');
    if ('text' in v) return v.text;
    return null; // cong thuc dung chung khong co ket qua luu san
  }
  return v;
};
const text = (v) => (v === null || v === undefined ? '' : String(v instanceof Date ? toISODate(v) : v).trim());
const number = (v) => {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (typeof v === 'string') {
    const s = v.replace(/[.,\s]/g, '');
    if (/^-?\d+$/.test(s)) return Number(s);
  }
  return null;
};

/** Ngay trong cot A: Date that, hoac chuoi "24/03/2025", "13/12/25" */
function parseDate(v) {
  if (v instanceof Date && !isNaN(v)) {
    // exceljs tra ve ngay luc 00:00 UTC
    return v.toISOString().slice(0, 10);
  }
  if (typeof v === 'number' && v > 20000 && v < 80000) {
    return new Date(Math.round((v - 25569) * 86400000)).toISOString().slice(0, 10);
  }
  const m = typeof v === 'string' && v.trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})$/);
  if (!m) return null;
  const d = +m[1];
  const mo = +m[2];
  const y = m[3].length === 2 ? 2000 + +m[3] : +m[3];
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
  return `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

/**
 * Doc file tong hop -> { vehicles: [{ plate, rows: [...] }], skipped: [chuoi mo ta dong bo qua] }
 * rows: { entry_date, description, qty, unit_price, amount, note }
 */
export async function parseFleetWorkbook(buffer) {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer);
  const vehicles = [];
  const skipped = [];
  for (const ws of wb.worksheets) {
    const plate = normPlate(ws.name);
    if (!plateKey(plate)) continue;
    const rows = [];
    let header = 0;
    let date = null;
    ws.eachRow({ includeEmpty: false }, (row, r) => {
      const c = (i) => cellVal(row.getCell(i).value);
      if (!header) {
        if (/NGÀY/i.test(text(c(1))) && /NỘI DUNG/i.test(text(c(4)))) { header = r; return; }
        // Sheet khong co dong tieu de: bat dau tu dong dau tien co ngay + noi dung
        if (!(parseDate(c(1)) && text(c(4)))) return;
        header = r - 1;
      }
      const a = c(1);
      if (/^SỬA CH/i.test(text(a))) return; // dong "SUA CHUA BAO DUONG XE O TO BKS; ..."
      if (a !== null && text(a) !== '') {
        const d = parseDate(a);
        if (d) date = d;
      }
      const description = text(c(4));
      const qty = number(c(5));
      const price = number(c(6));
      let amount = number(c(7));
      if (amount === null && qty !== null && price !== null) amount = qty * price;
      const extra = [8, 9, 10].map((i) => text(c(i))).filter(Boolean);
      // Cot A khong phai ngay (VD "Lam lai", "20/05/2/25") -> giu lai trong ghi chu
      if (a !== null && text(a) !== '' && !parseDate(a)) extra.unshift(text(a));
      if (!description) {
        if (amount) skipped.push(`${ws.name.trim()} – dòng ${r}: chỉ có số tiền ${amount.toLocaleString('vi-VN')} (dòng cộng/tổng), bỏ qua`);
        return;
      }
      rows.push({ entry_date: date, description, qty, unit_price: price, amount, note: extra.join(' · ') });
    });
    if (!rows.length) skipped.push(`${ws.name.trim()}: sheet không có dòng sửa chữa nào (chỉ thêm biển số)`);
    vehicles.push({ plate, rows });
  }
  return { vehicles, skipped };
}

// ---------------- Xuat file tong hop (giong mau) ----------------
const FONT = 'Times New Roman';
const ACCOUNTING = '_(* #,##0_);_(* (#,##0);_(* "-"??_);_(@_)';
const thin = { style: 'thin' };
const box = { top: thin, left: thin, bottom: thin, right: thin };
const font = (size, bold = false, italic = false) => ({ name: FONT, size, bold, italic });

/** Ten don vi in tren file: "Nha xe Nhat Hong" -> "NHẬT HỒNG" */
export const unitName = (name) => String(name || '').replace(/^\s*nhà xe\s+/i, '').trim().toUpperCase();

/**
 * data: { garage, partner, vehicles: [{ plate, visits: [{ date, lines: [{description, qty, unit_price, amount, note}] }] }] }
 */
export async function fleetWorkbook(data) {
  const { garage: g, partner } = data;
  const unit = unitName(partner.name);
  const wb = new ExcelJS.Workbook();
  wb.creator = g.garage_name;
  const used = new Set();
  for (const v of data.vehicles) {
    // Ten sheet: toi da 31 ky tu, khong trung, khong ky tu cam
    let name = v.plate.replace(/[\\/?*[\]:]/g, '-').slice(0, 31) || 'Xe';
    for (let i = 2; used.has(name.toLowerCase()); i++) name = `${v.plate.slice(0, 27)} (${i})`;
    used.add(name.toLowerCase());
    const ws = wb.addWorksheet(name, {
      pageSetup: { paperSize: 9, orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0 },
      views: [{ state: 'frozen', ySplit: 5 }],
    });
    ws.columns = [17.1, 18, 18, 60, 12.3, 20, 22, 22].map((width) => ({ width }));

    const title = (r, value, size, height) => {
      ws.mergeCells(r, 1, r, 8);
      const c = ws.getCell(r, 1);
      c.value = value;
      c.font = font(size, true);
      c.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
      ws.getRow(r).height = height;
    };
    title(1, g.garage_name, 20, 35);
    title(2, g.address ? `ĐỊA CHỈ: ${g.address}` : '', 16, 23);
    title(3, g.phone ? `Tel: ${g.phone}` : '', 16, 23);
    title(4, `${unit} TỔNG HỢP`, 14, 34);
    ['NGÀY/THÁNG', 'BIỂN XE', 'ĐƠN VỊ', 'NỘI DUNG PHỤ TÙNG', 'SỐ LƯỢNG', 'ĐƠN GIÁ', 'TỔNG TIỀN', 'GHI CHÚ'].forEach((h, i) => {
      const c = ws.getCell(5, i + 1);
      c.value = h;
      c.font = font(12, true);
      c.border = box;
      c.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
    });
    ws.getRow(5).height = 43;
    ws.mergeCells(6, 1, 6, 3);
    const t = ws.getCell(6, 1);
    t.value = `SỬA CHỮA BẢO DƯỠNG XE Ô TÔ BKS; ${v.plate}`;
    t.font = font(14, true);
    t.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
    ws.getRow(6).height = 43;

    let r = 7;
    for (const visit of v.visits) {
      visit.lines.forEach((ln, k) => {
        const first = k === 0;
        const vals = [
          first && visit.date ? new Date(`${visit.date}T00:00:00Z`) : null,
          first ? v.plate : null,
          first ? unit : null,
          ln.description,
          ln.qty,
          ln.unit_price,
          ln.qty !== null && ln.unit_price !== null
            ? { formula: `E${r}*F${r}`, result: ln.amount ?? ln.qty * ln.unit_price }
            : ln.amount,
          ln.note || null,
        ];
        vals.forEach((val, i) => {
          const c = ws.getCell(r, i + 1);
          c.value = val;
          c.font = font(14, i === 1 || i === 2);
          c.border = box;
          c.alignment = { vertical: 'middle', horizontal: i === 0 || i === 1 || i === 2 ? 'center' : i === 3 || i === 7 ? 'left' : 'right', wrapText: i === 3 || i === 7 };
          if (i === 0) c.numFmt = 'dd/mm/yyyy';
          if (i >= 4 && i <= 6) c.numFmt = ACCOUNTING;
        });
        ws.getRow(r).height = 22;
        r++;
      });
    }
    // Dong tong cong cua xe
    ws.mergeCells(r, 1, r, 6);
    const l = ws.getCell(r, 1);
    l.value = 'TỔNG CỘNG';
    l.font = font(14, true);
    l.alignment = { horizontal: 'center', vertical: 'middle' };
    for (let col = 1; col <= 8; col++) ws.getCell(r, col).border = box;
    const s = ws.getCell(r, 7);
    s.value = { formula: r > 7 ? `SUM(G7:G${r - 1})` : '0', result: v.visits.reduce((x, vi) => x + vi.lines.reduce((y, ln) => y + (ln.amount || 0), 0), 0) };
    s.numFmt = ACCOUNTING;
    s.font = font(14, true);
    ws.getRow(r).height = 26;
  }
  if (!data.vehicles.length) wb.addWorksheet('Trống').getCell('A1').value = 'Khách hàng chưa có xe nào';
  return wb.xlsx.writeBuffer();
}
