import ExcelJS from 'exceljs';

const MONEY = '#,##0';
const QTY = 'General';
const thin = { style: 'thin', color: { argb: 'FF6B7280' } };
const border = { top: thin, left: thin, bottom: thin, right: thin };
const headFill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE5E7EB' } };

const vnDate = (iso) => (iso ? iso.slice(0, 10).split('-').reverse().join('/') : '');

export const itemName = (it) =>
  it.kind === 'part' ? (it.description || it.part_name || '') : (it.description || 'Công thợ');

/**
 * Hoa don dich vu sua chua — 1 sheet kho A4 doc, in thang tu Excel (Ctrl+P).
 * inv: du lieu tu invoiceData() trong routes/repairs.js
 */
export async function invoiceWorkbook(inv) {
  const wb = new ExcelJS.Workbook();
  wb.creator = inv.garage.garage_name;
  const ws = wb.addWorksheet('Hoa don', {
    pageSetup: {
      paperSize: 9, orientation: 'portrait', fitToPage: true, fitToWidth: 1, fitToHeight: 0,
      margins: { left: 0.5, right: 0.5, top: 0.6, bottom: 0.6, header: 0.3, footer: 0.3 },
      horizontalCentered: true,
    },
    views: [{ showGridLines: false }],
  });
  ws.columns = [
    { width: 6 }, { width: 44 }, { width: 9 }, { width: 8 }, { width: 14 }, { width: 16 },
  ];
  ws.properties.defaultRowHeight = 18;
  const font = (bold = false, size = 11, extra = {}) => ({ name: 'Arial', size, bold, ...extra });

  let r = 1;
  const line = (text, opts = {}) => {
    const { from = 1, to = 6, bold = false, size = 11, align = 'left', italic = false, color } = opts;
    ws.mergeCells(r, from, r, to);
    const c = ws.getCell(r, from);
    c.value = text;
    c.font = font(bold, size, { italic, ...(color ? { color: { argb: color } } : {}) });
    c.alignment = { horizontal: align, vertical: 'middle', wrapText: true };
    return c;
  };

  // ---- Dau trang: thong tin gara + so hoa don ----
  const g = inv.garage;
  line(g.garage_name, { to: 4, bold: true, size: 13 });
  ws.mergeCells(r, 5, r, 6);
  Object.assign(ws.getCell(r, 5), { value: `Số: ${inv.code}` });
  ws.getCell(r, 5).font = font(true);
  ws.getCell(r, 5).alignment = { horizontal: 'right' };
  r++;
  if (g.address) { line(`Địa chỉ: ${g.address}`, { to: 4 }); r++; }
  const contact = [g.phone && `ĐT: ${g.phone}`, g.tax_code && `MST: ${g.tax_code}`].filter(Boolean).join('   ·   ');
  if (contact) { line(contact, { to: 4 }); r++; }
  r++;

  line('HÓA ĐƠN DỊCH VỤ SỬA CHỮA', { bold: true, size: 16, align: 'center' });
  ws.getRow(r).height = 26;
  r++;
  const d = (inv.completed_at || inv.received_at || '').slice(0, 10);
  if (d) {
    const [y, m, dd] = d.split('-');
    line(`Ngày ${dd} tháng ${m} năm ${y}`, { align: 'center', italic: true });
    r++;
  }
  r++;

  // ---- Khach hang & xe ----
  // Moi dong thong tin gop ca 6 cot: "Nhan: gia tri"
  const infoRow = (pairs) => {
    pairs.forEach(([label, value]) => {
      ws.mergeCells(r, 1, r, 6);
      const c = ws.getCell(r, 1);
      c.value = { richText: [{ text: label + ': ', font: font(true) }, { text: value || '', font: font() }] };
      c.alignment = { horizontal: 'left', vertical: 'middle', wrapText: true };
      r++;
    });
  };
  infoRow([
    ['Khách hàng', inv.customer?.name],
    ['Điện thoại', inv.customer?.phone],
    ['Địa chỉ', inv.customer?.address],
    ['Biển số', [inv.plate, inv.car_model && `Loại xe: ${inv.car_model}`, inv.odometer && `Số km: ${Number(inv.odometer).toLocaleString('vi-VN')}`].filter(Boolean).join('   ·   ')],
    ['Ngày nhận xe', vnDate(inv.received_at) + (inv.assigned_name ? `   ·   Thợ phụ trách: ${inv.assigned_name}` : '')],
  ].filter(([, v]) => v));
  r++;

  // ---- Bang hang muc ----
  const heads = ['STT', 'Nội dung', 'ĐVT', 'SL', 'Đơn giá', 'Thành tiền'];
  heads.forEach((h, i) => {
    const c = ws.getCell(r, i + 1);
    c.value = h;
    c.font = font(true);
    c.fill = headFill;
    c.border = border;
    c.alignment = { horizontal: 'center', vertical: 'middle' };
  });
  ws.getRow(r).height = 22;
  r++;

  const groups = [
    ['Phụ tùng, vật tư', inv.items.filter((i) => i.kind === 'part')],
    ['Công sửa chữa', inv.items.filter((i) => i.kind !== 'part')],
  ].filter(([, rows]) => rows.length);
  let stt = 0;
  for (const [title, rows] of groups) {
    if (groups.length > 1) {
      ws.mergeCells(r, 1, r, 6);
      const c = ws.getCell(r, 1);
      c.value = title;
      c.font = font(true, 11, { italic: true });
      c.border = border;
      r++;
    }
    for (const it of rows) {
      stt++;
      const vals = [stt, itemName(it), it.unit || (it.kind === 'part' ? '' : 'Lần'), it.qty, it.unit_price, { formula: `D${r}*E${r}`, result: it.qty * it.unit_price }];
      vals.forEach((v, i) => {
        const c = ws.getCell(r, i + 1);
        c.value = v;
        c.font = font();
        c.border = border;
        c.alignment = { vertical: 'middle', horizontal: i === 0 || i === 2 ? 'center' : i === 1 ? 'left' : 'right', wrapText: i === 1 };
        if (i === 3) c.numFmt = QTY;
        if (i >= 4) c.numFmt = MONEY;
      });
      r++;
    }
  }
  const totalRow = (label, value, bold = true) => {
    ws.mergeCells(r, 1, r, 5);
    const l = ws.getCell(r, 1);
    l.value = label;
    l.font = font(bold);
    l.alignment = { horizontal: 'right' };
    l.border = border;
    const c = ws.getCell(r, 6);
    c.value = value;
    c.numFmt = MONEY;
    c.font = font(bold);
    c.border = border;
    r++;
  };
  totalRow('TỔNG CỘNG', inv.total);
  if (inv.paid > 0) {
    totalRow('Đã thanh toán', inv.paid, false);
    totalRow('CÒN PHẢI THANH TOÁN', inv.remaining);
  }
  r++;
  ws.mergeCells(r, 1, r, 6);
  ws.getCell(r, 1).value = {
    richText: [
      { text: 'Bằng chữ: ', font: font(true) },
      { text: (inv.paid > 0 ? inv.remaining_words : inv.total_words) + '.', font: font(false, 11, { italic: true }) },
    ],
  };
  ws.getCell(r, 1).alignment = { wrapText: true };
  ws.getRow(r).height = 30;
  r++;
  if (g.bank_info) { line(`Thông tin chuyển khoản: ${g.bank_info}`); r++; }
  r++;

  // ---- Chu ky ----
  const sign = (col1, col2, text, opts = {}) => {
    ws.mergeCells(r, col1, r, col2);
    const c = ws.getCell(r, col1);
    c.value = text;
    c.font = font(!!opts.bold, 11, { italic: !!opts.italic });
    c.alignment = { horizontal: 'center' };
  };
  sign(1, 2, 'KHÁCH HÀNG', { bold: true });
  sign(4, 6, 'NGƯỜI LẬP HÓA ĐƠN', { bold: true });
  r++;
  sign(1, 2, '(Ký, ghi rõ họ tên)', { italic: true });
  sign(4, 6, '(Ký, ghi rõ họ tên)', { italic: true });
  r += 5;
  if (g.invoice_note) { line(g.invoice_note, { align: 'center', italic: true }); r++; }

  ws.pageSetup.printArea = `A1:F${r}`;
  return wb.xlsx.writeBuffer();
}
