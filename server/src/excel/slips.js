import ExcelJS from 'exceljs';

/*
 * File cong no tu anh phieu: moi nha xe 1 sheet (ban toi gian)
 *   dong 1-3: ten gara, dia chi, dien thoai
 *   dong 4  : "CÔNG NỢ THÁNG 11 - HẠ LONG - TRAVEL" (nen vang)
 *   dong 5  : NGÀY/THÁNG | BIỂN XE | SỐ LƯỢNG | ĐƠN GIÁ | TỔNG TIỀN, moi phieu 1 dong, cuoi cung la tong
 */
const thin = { style: 'thin' };
const box = { top: thin, left: thin, bottom: thin, right: thin };
const font = (size, bold = false) => ({ name: 'Times New Roman', size, bold });
const center = { horizontal: 'center', vertical: 'middle', wrapText: true };
const MONEY = '#,##0';

/** Ten sheet: toi da 31 ky tu, khong trung, khong ky tu cam */
function sheetName(raw, used) {
  const base = raw.replace(/[\\/?*[\]:]/g, '-').replace(/^'+|'+$/g, '').trim() || 'NHÀ XE';
  let name = base.slice(0, 31);
  for (let i = 2; used.has(name.toLowerCase()); i++) name = `${base.slice(0, 26)} (${i})`;
  used.add(name.toLowerCase());
  return name;
}

/**
 * Ban day du (mau "quỳnh thanh THÁNG 11"): moi mon 1 dong, ngay / bien / ten nha xe chi ghi o dong dau cua moi phieu.
 * rows them: items [{ name, qty, price, amount }], gap { diff, label }: label co chu = phan chenh la thue GTGT, khong dua vao ban nay;
 * label trong ma van lech = lech khong ro ly do, ghi 1 dong rieng de khong mat tien
 */
export async function slipsDetailWorkbook({ garage: g, month, fleets }) {
  const wb = new ExcelJS.Workbook();
  wb.creator = g.garage_name;
  const used = new Set();
  for (const f of fleets) {
    const ws = wb.addWorksheet(sheetName(f.name, used), {
      pageSetup: { paperSize: 9, orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0, horizontalCentered: true, printTitlesRow: '2:2' },
      views: [{ state: 'frozen', ySplit: 2 }],
    });
    ws.columns = [18, 19, 24, 46, 14, 20, 21].map((width) => ({ width }));
    ws.mergeCells(1, 1, 1, 7);
    const t = ws.getCell(1, 1);
    t.value = `${f.name} THÁNG ${month}`;
    t.font = font(20, true);
    t.alignment = center;
    ws.getRow(1).height = 32;
    let r = 2;
    const put = (vals, { bold = false, height = 25 } = {}) => {
      vals.forEach((v, i) => {
        const c = ws.getCell(r, i + 1);
        c.value = v;
        c.font = font(14, bold || i < 3);
        c.border = box;
        c.alignment = { vertical: 'middle', wrapText: i < 4, horizontal: r === 2 || i < 3 || i === 4 ? 'center' : i === 3 ? 'left' : 'right' };
        if (i === 0) c.numFmt = 'd/m/yyyy';
        if (i > 4) c.numFmt = MONEY;
      });
      ws.getRow(r).height = height;
      r++;
    };
    put(['NGÀY THÁNG', 'BIỂN XE', 'TÊN', 'NỘI DUNG PHỤ TÙNG', 'SỐ LƯỢNG', 'ĐƠN GIÁ', 'TỔNG TIỀN'], { bold: true, height: 40 });
    for (const s of f.rows) {
      const lines = s.items.map((it) => [it.name, it.qty, it.price, it.amount]);
      if (s.gap.diff && !s.gap.label) lines.push([lines.length ? 'Chênh lệch so với tổng trên phiếu' : 'Sửa chữa', null, null, s.gap.diff]);
      lines.forEach(([name, qty, price, amount], i) => {
        const head = i ? [null, null, null] : [new Date(`${s.date}T00:00:00Z`), s.plate, f.name];
        const same = qty !== null && price !== null && Math.abs(qty * price - amount) < 1;
        const rowsTall = Math.max(Math.ceil((name || '').length / 40), i ? 1 : Math.ceil(f.name.length / 17));
        put([...head, name, qty, price, same ? { formula: `E${r}*F${r}`, result: amount } : amount], { height: rowsTall > 1 ? rowsTall * 19 + 4 : 25 });
      });
    }
    put(['TỔNG CỘNG', null, null, null, null, null, { formula: `SUM(G3:G${r - 1})`, result: f.rows.reduce((n, s) => n + s.total - (s.gap.label ? s.gap.diff : 0), 0) }], { bold: true, height: 32 });
    ws.mergeCells(r - 1, 1, r - 1, 6);
  }
  return wb.xlsx.writeBuffer();
}

/** fleets: [{ name, rows: [{ date, plate, total }] }] */
export async function slipsWorkbook({ garage: g, month, fleets }) {
  const wb = new ExcelJS.Workbook();
  wb.creator = g.garage_name;
  const used = new Set();
  for (const f of fleets) {
    const ws = wb.addWorksheet(sheetName(f.name, used), {
      pageSetup: { paperSize: 9, orientation: 'portrait', fitToPage: true, fitToWidth: 1, fitToHeight: 0, horizontalCentered: true },
      views: [{ state: 'frozen', ySplit: 5 }],
    });
    ws.columns = [23, 28, 16, 27, 28].map((width) => ({ width }));
    [[g.garage_name, 16, 28], [g.address && `ĐỊA CHỈ: ${g.address}`, 12, 20], [g.phone && `Tel: ${g.phone}`, 12, 20], [`CÔNG NỢ THÁNG ${month} - ${f.name}`, 14, 36]].forEach(([value, size, height], i) => {
      ws.mergeCells(i + 1, 1, i + 1, 5);
      const c = ws.getCell(i + 1, 1);
      c.value = value || null;
      c.font = font(size, true);
      c.alignment = center;
      ws.getRow(i + 1).height = height;
    });
    for (let c = 1; c <= 5; c++) {
      ws.getCell(4, c).border = box;
      ws.getCell(4, c).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFFF00' } };
    }
    const put = (r, vals, height, bold) => {
      vals.forEach((v, i) => {
        const c = ws.getCell(r, i + 1);
        c.value = v;
        c.font = font(14, bold);
        c.border = box;
        c.alignment = bold || i < 2 ? center : { horizontal: 'right', vertical: 'middle' };
        if (i === 0) c.numFmt = 'd/m/yyyy';
        if (i > 2) c.numFmt = MONEY;
      });
      ws.getRow(r).height = height;
    };
    put(5, ['NGÀY/THÁNG', 'BIỂN XE', 'SỐ LƯỢNG', 'ĐƠN GIÁ', 'TỔNG TIỀN'], 40, true);
    let r = 6;
    for (const s of f.rows) {
      put(r, [new Date(`${s.date}T00:00:00Z`), s.plate, 1, s.total, { formula: `C${r}*D${r}`, result: s.total }], 32, false);
      r++;
    }
    put(r, [null, null, null, null, { formula: `SUM(E6:E${r - 1})`, result: f.rows.reduce((n, s) => n + s.total, 0) }], 36, true);
    ws.getCell(r, 5).alignment = { horizontal: 'right', vertical: 'middle' };
  }
  return wb.xlsx.writeBuffer();
}
