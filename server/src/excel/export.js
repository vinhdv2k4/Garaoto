import ExcelJS from 'exceljs';
import { all } from '../db.js';
import { listMoves, inventory } from '../routes/stock.js';
import { ledgerDetail, ledgerSummary } from '../routes/ledger.js';
import { cashReport } from '../routes/cash.js';

const MONEY = '#,##0';
const QTY = 'General'; // '#,##0.##' hien "1," voi so nguyen
const thin = { style: 'thin', color: { argb: 'FF9CA3AF' } };
const border = { top: thin, left: thin, bottom: thin, right: thin };
const headFill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFDCE6F2' } };

const vnDate = (iso) => (iso ? iso.split('-').reverse().join('/') : '');
const asDate = (iso) => (iso ? new Date(iso + 'T00:00:00Z') : null);

/**
 * Ghi mot bang co tieu de vao sheet.
 * columns: [{ header, key, width, fmt, value: (row) => any }]
 */
function writeTable(ws, { title, subtitle, columns, rows, totals }) {
  const n = columns.length;
  ws.columns = columns.map((c) => ({ key: c.key, width: c.width || 14 }));
  ws.mergeCells(1, 1, 1, n);
  Object.assign(ws.getCell(1, 1), { value: title });
  ws.getCell(1, 1).font = { bold: true, size: 14 };
  ws.getCell(1, 1).alignment = { horizontal: 'center' };
  let r = 2;
  if (subtitle) {
    ws.mergeCells(2, 1, 2, n);
    ws.getCell(2, 1).value = subtitle;
    ws.getCell(2, 1).alignment = { horizontal: 'center' };
    ws.getCell(2, 1).font = { italic: true };
    r = 3;
  }
  const head = ws.getRow(r);
  columns.forEach((c, i) => {
    const cell = head.getCell(i + 1);
    cell.value = c.header;
    cell.font = { bold: true };
    cell.fill = headFill;
    cell.border = border;
    cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
  });
  ws.views = [{ state: 'frozen', ySplit: r }];
  // In ra may in: vua 1 trang ngang (bang rong thi xoay ngang), lap lai dong tieu de moi trang
  const width = columns.reduce((t, c) => t + (c.width || 14), 0);
  ws.pageSetup = {
    paperSize: 9, orientation: width > 100 ? 'landscape' : 'portrait',
    fitToPage: true, fitToWidth: 1, fitToHeight: 0, horizontalCentered: true,
    margins: { left: 0.4, right: 0.4, top: 0.5, bottom: 0.5, header: 0.3, footer: 0.3 },
    printTitlesRow: `${r}:${r}`,
  };

  rows.forEach((row, idx) => {
    const xr = ws.getRow(r + 1 + idx);
    columns.forEach((c, i) => {
      const cell = xr.getCell(i + 1);
      cell.value = c.value ? c.value(row, idx) : row[c.key];
      if (c.fmt) cell.numFmt = c.fmt;
      cell.border = border;
    });
  });

  if (totals) {
    const tr = ws.getRow(r + rows.length + 1);
    columns.forEach((c, i) => {
      const cell = tr.getCell(i + 1);
      cell.value = totals[c.key] ?? null;
      if (c.fmt) cell.numFmt = c.fmt;
      cell.font = { bold: true };
      cell.border = border;
    });
  }
}

const sum = (rows, k) => rows.reduce((s, r) => s + (r[k] || 0), 0);

function partsSheet(wb) {
  const rows = all('SELECT * FROM parts ORDER BY kind DESC, name');
  writeTable(wb.addWorksheet('BẢNG GIÁ BÁN'), {
    title: 'BẢNG GIÁ BÁN PHỤ TÙNG, CÔNG THỢ',
    columns: [
      { header: 'STT', key: 'stt', width: 6, value: (_r, i) => i + 1 },
      { header: 'MÃ', key: 'code', width: 18 },
      { header: 'TÊN PHỤ TÙNG / CÔNG', key: 'name', width: 45 },
      { header: 'LOẠI', key: 'kind', width: 11, value: (r) => (r.kind === 'labor' ? 'Công thợ' : 'Phụ tùng') },
      { header: 'LOẠI XE', key: 'car_type', width: 12 },
      { header: 'ĐVT', key: 'unit', width: 8 },
      { header: 'GIÁ BÁN', key: 'price', width: 14, fmt: MONEY },
      { header: 'GHI CHÚ', key: 'note', width: 25 },
    ],
    rows,
  });
}

function movesSheet(wb, type, from, to, q) {
  const rows = listMoves({ type, from, to, q });
  writeTable(wb.addWorksheet(type === 'IN' ? 'NHẬP KHO' : 'XUẤT KHO'), {
    title: type === 'IN' ? 'NHẬP KHO' : 'XUẤT KHO',
    subtitle: `Từ ngày ${vnDate(from)} đến ngày ${vnDate(to)}`,
    columns: [
      { header: 'Ngày', key: 'move_date', width: 12, fmt: 'dd/mm/yyyy', value: (r) => asDate(r.move_date) },
      { header: 'số HĐ', key: 'invoice_no', width: 12 },
      { header: 'Tên Khách', key: 'partner_name', width: 24 },
      { header: 'MÃ VT', key: 'part_code', width: 16 },
      { header: 'Tên VT', key: 'part_name', width: 40 },
      { header: 'ĐVT', key: 'unit', width: 8 },
      { header: 'SL', key: 'qty', width: 8, fmt: QTY },
      { header: 'Đơn giá', key: 'unit_price', width: 14, fmt: MONEY },
      { header: 'Tiền hàng', key: 'amount', width: 15, fmt: MONEY },
      { header: 'VAT', key: 'vat_rate', width: 7 },
      { header: 'tiền VAT', key: 'vat_amount', width: 13, fmt: MONEY },
      { header: 'tổng tiền', key: 'total', width: 15, fmt: MONEY },
    ],
    rows,
    totals: {
      move_date: null, part_name: 'Cộng', qty: sum(rows, 'qty'),
      amount: sum(rows, 'amount'), vat_amount: sum(rows, 'vat_amount'), total: sum(rows, 'total'),
    },
  });
}

function inventorySheet(wb, from, to, q) {
  const rows = inventory({ from, to, q });
  writeTable(wb.addWorksheet('TỒN KHO'), {
    title: 'TỒN KHO',
    subtitle: `Từ ngày ${vnDate(from)} đến ngày ${vnDate(to)}`,
    columns: [
      { header: 'STT', key: 'stt', width: 6, value: (_r, i) => i + 1 },
      { header: 'MÃ VẬT TƯ', key: 'code', width: 18 },
      { header: 'TÊN VẬT TƯ', key: 'name', width: 45 },
      { header: 'ĐVT', key: 'unit', width: 8 },
      { header: 'TỒN ĐẦU KỲ', key: 'opening', width: 11, fmt: QTY },
      { header: 'NHẬP', key: 'qty_in', width: 10, fmt: QTY },
      { header: 'XUẤT', key: 'qty_out', width: 10, fmt: QTY },
      { header: 'TỒN CUỐI KỲ', key: 'closing', width: 11, fmt: QTY },
    ],
    rows,
    totals: { name: 'Cộng', qty_in: sum(rows, 'qty_in'), qty_out: sum(rows, 'qty_out') },
  });
}

export async function exportParts() {
  const wb = new ExcelJS.Workbook();
  partsSheet(wb);
  return wb.xlsx.writeBuffer();
}

export async function exportMoves(type, from, to, q) {
  const wb = new ExcelJS.Workbook();
  movesSheet(wb, type, from, to, q);
  return wb.xlsx.writeBuffer();
}

export async function exportInventory(from, to, q) {
  const wb = new ExcelJS.Workbook();
  inventorySheet(wb, from, to, q);
  return wb.xlsx.writeBuffer();
}

/** File tong hop giong "XUAT NHAP TON.xlsx": MÃ VT, NHẬP KHO, XUẤT KHO, TỒN KHO */
export async function exportInventoryWorkbook(from, to) {
  const wb = new ExcelJS.Workbook();
  partsSheet(wb);
  movesSheet(wb, 'IN', from, to, '');
  movesSheet(wb, 'OUT', from, to, '');
  inventorySheet(wb, from, to, '');
  return wb.xlsx.writeBuffer();
}

export async function exportLedgerSummary(from, to) {
  const rows = ledgerSummary({ from, to });
  const wb = new ExcelJS.Workbook();
  writeTable(wb.addWorksheet('TỔNG HỢP CÔNG NỢ'), {
    title: 'TỔNG HỢP CÔNG NỢ PHẢI THU KHÁCH HÀNG',
    subtitle: `Tài khoản: 131, Từ ngày ${vnDate(from)} đến ngày ${vnDate(to)}`,
    columns: [
      { header: 'STT', key: 'stt', width: 6, value: (_r, i) => i + 1 },
      { header: 'Khách hàng', key: 'name', width: 40 },
      { header: 'Điện thoại', key: 'phone', width: 14 },
      { header: 'Dư nợ đầu kỳ', key: 'opening', width: 16, fmt: MONEY },
      { header: 'Phát sinh Nợ', key: 'debit', width: 16, fmt: MONEY },
      { header: 'Phát sinh Có', key: 'credit', width: 16, fmt: MONEY },
      { header: 'Dư nợ cuối kỳ', key: 'closing', width: 16, fmt: MONEY },
    ],
    rows,
    totals: {
      name: 'Cộng', opening: sum(rows, 'opening'), debit: sum(rows, 'debit'),
      credit: sum(rows, 'credit'), closing: sum(rows, 'closing'),
    },
  });
  return wb.xlsx.writeBuffer();
}

/** So chi tiet cong no — cung bo cuc voi file "CHI TIẾT CÔNG NỢ PHẢI THU KHÁCH HÀNG" (nhap lai duoc) */
export async function exportLedgerDetail(partnerId, from, to) {
  const d = ledgerDetail(partnerId, { from, to });
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('CHI TIẾT CÔNG NỢ PHẢI THU KHÁC'.slice(0, 31));
  ws.columns = [
    { width: 14 }, { width: 50 }, { width: 10 }, { width: 12 }, { width: 14 }, { width: 14 }, { width: 14 },
  ];
  const title = (r, text, font) => {
    ws.mergeCells(r, 1, r, 7);
    const c = ws.getCell(r, 1);
    c.value = text;
    c.font = font;
    c.alignment = { horizontal: 'center' };
  };
  title(1, 'CHI TIẾT CÔNG NỢ PHẢI THU KHÁCH HÀNG', { bold: true, size: 14 });
  title(2, `Khách hàng: ${d.partner.name}, Tài khoản: 131, Từ ngày ${vnDate(from)} đến ngày ${vnDate(to)}`, { italic: true });

  // Tieu de 2 tang
  const h1 = ['Ngày hạch toán', 'Diễn giải', 'Số lượng', 'Đơn giá', 'Phát sinh', 'Phát sinh', 'Số dư nợ'];
  const h2 = ['Ngày hạch toán', 'Diễn giải', 'Số lượng', 'Đơn giá', 'Nợ', 'Có', 'Số dư nợ'];
  [h1, h2].forEach((h, k) => h.forEach((t, i) => {
    const c = ws.getCell(4 + k, i + 1);
    c.value = t;
    c.font = { bold: true };
    c.fill = headFill;
    c.border = border;
    c.alignment = { horizontal: 'center', vertical: 'middle' };
  }));
  ws.mergeCells(4, 5, 4, 6);
  for (const col of [1, 2, 3, 4, 7]) ws.mergeCells(4, col, 5, col);
  ws.views = [{ state: 'frozen', ySplit: 5 }];

  const put = (r, vals, bold = false) => {
    vals.forEach((v, i) => {
      const c = ws.getCell(r, i + 1);
      c.value = v;
      c.border = border;
      if (i === 0 && v instanceof Date) c.numFmt = 'dd/mm/yyyy';
      if (i >= 2 && typeof v === 'number') c.numFmt = i === 2 ? QTY : MONEY;
      if (bold) c.font = { bold: true };
    });
  };

  let r = 6;
  put(r++, [`Tên khách hàng: ${d.partner.name}`, null, d.total_qty, null, d.total_debit, d.total_credit, d.closing], true);
  put(r++, ['', 'Số dư đầu kỳ', 0, 0, 0, 0, d.opening]);
  for (const e of d.entries) {
    put(r++, [asDate(e.entry_date), e.description, e.qty, e.unit_price, e.debit, e.credit, e.balance]);
  }
  put(r++, ['', 'Cộng', d.total_qty, '', d.total_debit, d.total_credit, d.closing], true);
  put(r++, ['Tổng cộng', null, null, null, null, null, d.closing], true);
  return wb.xlsx.writeBuffer();
}

/** So quy thu chi trong ky: sheet chi tiet + sheet tong hop theo loai */
export async function exportCash(from, to, method) {
  const d = cashReport({ from, to, method });
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('SO QUY');
  let bal = d.opening;
  const rows = d.rows.map((r) => {
    bal += r.type === 'IN' ? r.amount : -r.amount;
    return { ...r, bal };
  });
  writeTable(ws, {
    title: `SỔ QUỸ THU CHI${method ? ' – ' + (method === 'bank' ? 'CHUYỂN KHOẢN' : 'TIỀN MẶT') : ''}`,
    subtitle: `Từ ngày ${vnDate(from)} đến ngày ${vnDate(to)} · Tồn đầu kỳ: ${Math.round(d.opening).toLocaleString('vi-VN')}`,
    columns: [
      { header: 'NGÀY', key: 'entry_date', width: 12, fmt: 'dd/mm/yyyy', value: (r) => asDate(r.entry_date) },
      { header: 'SỐ PHIẾU', key: 'code', width: 13 },
      { header: 'LOẠI', key: 'category_name', width: 24 },
      { header: 'DIỄN GIẢI', key: 'description', width: 40 },
      { header: 'KHÁCH HÀNG / NGƯỜI NỘP-NHẬN', key: 'who', width: 28, value: (r) => r.partner_name || r.person },
      { header: 'HÌNH THỨC', key: 'method_name', width: 13 },
      { header: 'THU', key: 'in', width: 14, fmt: MONEY, value: (r) => (r.type === 'IN' ? r.amount : null) },
      { header: 'CHI', key: 'out', width: 14, fmt: MONEY, value: (r) => (r.type === 'OUT' ? r.amount : null) },
      { header: 'TỒN QUỸ', key: 'bal', width: 15, fmt: MONEY },
    ],
    rows,
    totals: { entry_date: 'Cộng', in: d.total_in, out: d.total_out, bal: d.closing },
  });

  const s = wb.addWorksheet('TONG HOP');
  writeTable(s, {
    title: 'TỔNG HỢP THU CHI THEO LOẠI',
    subtitle: `Từ ngày ${vnDate(from)} đến ngày ${vnDate(to)}`,
    columns: [
      { header: 'THU / CHI', key: 'type', width: 10, value: (r) => (r.type === 'IN' ? 'Thu' : 'Chi') },
      { header: 'LOẠI', key: 'name', width: 30 },
      { header: 'SỐ PHIẾU', key: 'n', width: 10 },
      { header: 'SỐ TIỀN', key: 'amount', width: 16, fmt: MONEY },
    ],
    rows: d.by_category,
  });
  const r0 = d.by_category.length + 5;
  [['Tồn đầu kỳ', d.opening], ['Tổng thu', d.total_in], ['Tổng chi', d.total_out], ['Tồn cuối kỳ', d.closing]].forEach(([k, v], i) => {
    s.getCell(r0 + i, 2).value = k;
    s.getCell(r0 + i, 2).font = { bold: true };
    s.getCell(r0 + i, 4).value = v;
    s.getCell(r0 + i, 4).numFmt = MONEY;
    s.getCell(r0 + i, 4).font = { bold: true };
  });
  return wb.xlsx.writeBuffer();
}

/** Da ban: moi mon, moi gia ban 1 dong (khong co thanh tien). rows: [{ name, price, qty }] theo dung thu tu dang xem */
export async function salesWorkbook(rows, label) {
  const wb = new ExcelJS.Workbook();
  writeTable(wb.addWorksheet('ĐÃ BÁN'), {
    title: 'CÁC MÓN ĐÃ BÁN',
    subtitle: label || ' ',
    columns: [
      { header: 'STT', key: 'stt', width: 6, value: (_r, i) => i + 1 },
      { header: 'TÊN MÓN', key: 'name', width: 55 },
      { header: 'GIÁ BÁN 1 CÁI', key: 'price', width: 16, fmt: MONEY },
      { header: 'SỐ LƯỢNG', key: 'qty', width: 12, fmt: QTY },
    ],
    rows,
  });
  return wb.xlsx.writeBuffer();
}
