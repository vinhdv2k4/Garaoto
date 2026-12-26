import ExcelJS from 'exceljs';

/*
 * Tong hop ton kho: cac mon vat tu doc tu hoa don MUA hang (PDF) -> dong trong file "TONG_HOP_TON_KHO".
 * Cot giong phan cuoi sheet ton kho cua gara:
 *   B So hoa don | C Ngay hoa don | D Ten hang | E DVT | F So luong | G Don gia (truoc thue) | H (ton con lai, de trong) | I Thanh toan
 */

/** "00014090" -> 14090 (so) ; giu nguyen neu khong phai so */
export function invoiceNo(v) {
  const s = String(v ?? '').trim();
  return /^\d{1,15}$/.test(s) ? Number(s) : s;
}

/** File Excel rieng cung mau (khi chua cai duong dan file ton kho) */
export async function stockWorkbook({ number, date, seller, payment, items }) {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Tồn kho', { views: [{ state: 'frozen', ySplit: 4 }] });
  ws.columns = [1.44, 14.33, 14.33, 41.55, 9, 10.66, 17.66, 10.88, 16].map((width) => ({ width }));
  const font = { name: 'Times New Roman', size: 12 };
  const thin = { style: 'thin', color: { indexed: 64 } };
  const border = { top: thin, left: thin, bottom: thin, right: thin };

  ws.mergeCells('A1:I1');
  ws.getCell('A1').value = 'TỔNG HỢP TỒN KHO';
  ws.getCell('A1').font = { ...font, size: 14, bold: true };
  ws.getCell('A1').alignment = { horizontal: 'center' };
  ws.mergeCells('A2:I2');
  ws.getCell('A2').value = `Kho: KHO VẬT TƯ; Hóa đơn số ${number || '...'} ngày ${vn(date) || '...'}${seller ? ` — ${seller}` : ''}`;
  ws.getCell('A2').font = { ...font, italic: true };
  ws.getCell('A2').alignment = { horizontal: 'center' };

  const head = ['', 'Số hóa đơn', 'Ngày', 'Tên hàng', 'ĐVT', 'Số lượng', 'Đơn giá', 'Tồn còn', ...(payment ? ['Thanh toán'] : [])];
  const cols = payment ? 9 : 8;
  ws.getRow(4).values = head;
  ws.getRow(4).height = 20;
  for (let c = 2; c <= cols; c++) {
    const cell = ws.getCell(4, c);
    cell.font = { ...font, bold: true };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFC2CFF8' } };
    cell.border = border;
    cell.alignment = { horizontal: 'center', vertical: 'middle' };
  }
  const acct = (d) => `_(* #,##0${d}_);_(* (#,##0${d});_(* "-"??_);_(@_)`;
  items.forEach((it, i) => {
    const r = ws.getRow(5 + i);
    r.values = ['', invoiceNo(number), vn(date), it.name, it.unit, it.qty ?? null, it.unit_price ?? null, null, payment || null];
    r.height = 22.05;
    for (let c = 2; c <= cols; c++) {
      const cell = r.getCell(c);
      cell.font = font;
      cell.border = border;
      cell.alignment = { horizontal: c >= 6 && c < 9 ? 'right' : 'left', vertical: 'middle' };
    }
    r.getCell(6).numFmt = acct(Number.isInteger(Number(it.qty)) ? '' : '.0');
    r.getCell(7).numFmt = acct('');
  });
  return wb.xlsx.writeBuffer();
}

/** "2026-11-30" -> "30/11/2026" */
export function vn(iso) {
  const m = String(iso || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : '';
}
