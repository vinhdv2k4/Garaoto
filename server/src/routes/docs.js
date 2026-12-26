import { Router } from 'express';
import multer from 'multer';
import { HttpError, allow, requireAuth } from '../auth.js';
import { isoDate, str } from '../util.js';
import { getSettings, saveSettings } from '../settings.js';
import { atThisPc, cleanXlsxPath, pickXlsx, updateExcelFile } from '../excel/office.js';
import { invoiceNo, stockWorkbook } from '../docs/stock.js';
import { parseEInvoice } from '../docs/einvoice.js';
import { acceptanceDocx, templateInfo } from '../docs/acceptance.js';

// Bien ban nghiem thu & ban giao: doc PDF hoa don dien tu (co quan thue) -> file Word theo mau cua gara
export const docsRouter = Router();
docsRouter.use(requireAuth, allow('owner', 'accountant'));

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 15 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => cb(null, /\.pdf$/i.test(file.originalname) || file.mimetype === 'application/pdf'),
});

// Ten ngan cua cong ty de dat ten file: "CONG TY CO PHAN THUONG MAI VA VAN TAI THANH BINH VN" -> "Thanh Bình"
const FILLER = /^(CÔNG|TY|CTY|CỔ|PHẦN|TNHH|MTV|MỘT|THÀNH|VIÊN|TRÁCH|NHIỆM|HỮU|HẠN|THƯƠNG|MẠI|DỊCH|VỤ|VÀ|VẬN|TẢI|ĐẦU|TƯ|SẢN|XUẤT|XÂY|DỰNG|PHÁT|TRIỂN|KINH|DOANH|TẬP|ĐOÀN|CHI|NHÁNH|VN|VIỆT|NAM|&|-|,)$/i;
export function shortName(name) {
  const words = String(name || '').trim().split(/\s+/);
  let i = 0;
  while (i < words.length - 1 && FILLER.test(words[i])) i++;
  let rest = words.slice(i);
  while (rest.length > 1 && FILLER.test(rest[rest.length - 1])) rest = rest.slice(0, -1);
  return rest
    .map((w) => (/^[A-Z0-9]{2,4}$/.test(w) ? w : w.charAt(0).toUpperCase() + w.slice(1).toLowerCase()))
    .join(' ');
}

const isLabor = (name, unit) => /công|nhân công|sửa chữa|bảo dưỡng|dịch vụ|tiền công/i.test(name) || /^(lần|công|giờ|gói)$/i.test(unit || '');

docsRouter.post('/einvoice', upload.single('file'), async (req, res) => {
  if (!req.file) throw new HttpError(400, 'Hãy chọn file PDF hóa đơn');
  let inv;
  try {
    inv = await parseEInvoice(req.file.buffer);
  } catch (e) {
    throw new HttpError(400, `Không đọc được PDF: ${e.message}`);
  }
  const me = await templateInfo();
  // Ben A = ben khong phai gara (so theo MST cua gara trong file mau)
  const side = inv.seller.tax_code && inv.seller.tax_code === me.tax_code ? 'buyer'
    : inv.buyer.tax_code && inv.buyer.tax_code === me.tax_code ? 'seller' : 'buyer';
  const party = inv[side];
  const items = inv.items.map((it) => ({
    name: it.name,
    qty: it.qty ?? 1,
    status: isLabor(it.name, it.unit) ? (it.unit || 'Lần') : 'Mới 100%',
    note: '',
  }));
  res.json({
    invoice: inv,
    me,
    side,
    party: { name: party.name, tax_code: party.tax_code, address: party.address, phone: party.phone, representative: '', position: '' },
    items,
    plate: inv.plate,
    date: inv.date,
    city: getSettings().city || 'Hà Nội',
    file_name: [shortName(party.name), inv.number].filter(Boolean).join(' ') || 'Biên bản nghiệm thu',
    // Hoa don MUA hang (cong ty minh la ben mua) -> mac dinh dua vao tong hop ton kho
    kind: inv.buyer.tax_code && inv.buyer.tax_code === me.tax_code ? 'stock' : 'acceptance',
    stock: {
      number: inv.number,
      date: inv.date || '',
      seller: inv.seller.name,
      items: inv.items.map((it) => ({ name: it.name, unit: it.unit || '', qty: it.qty ?? 1, unit_price: it.unit_price ?? '' })),
    },
    stock_book_path: getSettings().stock_book_path,
  });
});

docsRouter.post('/acceptance.docx', async (req, res) => {
  const b = req.body || {};
  const items = (Array.isArray(b.items) ? b.items : [])
    .map((it, i) => ({
      name: str(it.name, `Dòng ${i + 1}: tên`, { max: 500 }),
      qty: it.qty === '' || it.qty === null || it.qty === undefined ? '' : Number(it.qty),
      status: str(it.status, `Dòng ${i + 1}: tình trạng`, { max: 100 }),
      note: str(it.note, `Dòng ${i + 1}: ghi chú`, { max: 300 }),
    }))
    .filter((it) => it.name);
  if (!items.length) throw new HttpError(400, 'Biên bản chưa có phụ tùng nào');
  const p = b.party || {};
  const buf = await acceptanceDocx({
    date: isoDate(b.date, 'Ngày') || new Date().toISOString().slice(0, 10),
    city: str(b.city, 'Nơi lập', { max: 100 }),
    plate: str(b.plate, 'Biển số', { max: 50 }),
    party: {
      name: str(p.name, 'Tên bên A', { required: true, max: 300 }),
      tax_code: str(p.tax_code, 'MST', { max: 30 }),
      address: str(p.address, 'Địa chỉ', { max: 500 }),
      representative: str(p.representative, 'Đại diện', { max: 100 }),
      position: str(p.position, 'Chức vụ', { max: 100 }),
      phone: str(p.phone, 'Điện thoại', { max: 100 }),
    },
    items,
  });
  const name = (str(b.file_name, 'Tên file', { max: 120 }) || 'Biên bản nghiệm thu').replace(/[\\/:*?"<>|]/g, '-');
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
  res.setHeader('Content-Disposition', `attachment; filename="bien-ban.docx"; filename*=UTF-8''${encodeURIComponent(`${name}.docx`)}`);
  res.send(buf);
});

// ----- Tong hop ton kho: vat tu tu hoa don mua hang -----
const num = (v, label) => {
  if (v === '' || v === null || v === undefined) return null;
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0) throw new HttpError(400, `${label} không hợp lệ`);
  return n;
};
function stockBody(b = {}) {
  const items = (Array.isArray(b.items) ? b.items : [])
    .map((it, i) => ({
      name: str(it.name, `Dòng ${i + 1}: tên hàng`, { max: 500 }),
      unit: str(it.unit, `Dòng ${i + 1}: ĐVT`, { max: 50 }),
      qty: num(it.qty, `Dòng ${i + 1}: số lượng`),
      unit_price: num(it.unit_price, `Dòng ${i + 1}: đơn giá`),
      force: !!it.force, // nguoi dung tick ghi du mon nay da co trong file
    }))
    .filter((it) => it.name);
  if (!items.length) throw new HttpError(400, 'Chưa có vật tư nào');
  return {
    number: str(b.number, 'Số hóa đơn', { max: 30 }),
    date: isoDate(b.date, 'Ngày hóa đơn') || '',
    seller: str(b.seller, 'Người bán', { max: 300 }),
    payment: str(b.payment, 'Loại thanh toán', { max: 50 }),
    items,
  };
}

docsRouter.put('/stock-path', (req, res) => {
  const p = cleanXlsxPath(req.body?.path, { mustExist: true });
  saveSettings({ stock_book_path: p });
  res.json({ stock_book_path: getSettings().stock_book_path });
});

docsRouter.post('/stock.xlsx', async (req, res) => {
  const d = stockBody(req.body);
  const buf = await stockWorkbook(d);
  const name = `Tồn kho - HĐ ${d.number || ''} ${shortName(d.seller)}`.replace(/[\\/:*?"<>|]/g, '-').replace(/\s+/g, ' ').trim();
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', `attachment; filename="ton-kho.xlsx"; filename*=UTF-8''${encodeURIComponent(`${name}.xlsx`)}`);
  res.send(Buffer.from(buf));
});

docsRouter.post('/stock/pick', async (req, res) => {
  if (!atThisPc(req)) throw new HttpError(400, 'Chỉ chọn file được trên máy đang chạy phần mềm. Ở máy khác hãy dán đường dẫn file.');
  const p = await pickXlsx(getSettings().stock_book_path);
  if (p) saveSettings({ stock_book_path: p });
  res.json({ path: p });
});

const stockPayload = (action, d) => {
  const book = getSettings().stock_book_path;
  if (!book) throw new HttpError(400, 'Chưa chọn file Excel tồn kho');
  return {
    action,
    path: cleanXlsxPath(book, { mustExist: true }),
    number: invoiceNo(d.number),
    date: d.date,
    payment: d.payment,
    rows: d.items.map((it) => [it.name, it.unit, it.qty, it.unit_price, it.force]),
  };
};

// Xem truoc: mon nao da co trong file, se viet tiep tu dong nao (khong ghi gi)
docsRouter.post('/stock/check', async (req, res) => {
  const payload = stockPayload('stock-check', stockBody(req.body));
  res.json({ ...(await updateExcelFile(payload)), path: payload.path });
});

// Viet tiep ngay duoi dong hang cuoi cung cua file ton kho da chon (file dang mo hay dong deu duoc)
docsRouter.post('/stock/to-file', async (req, res) => {
  const payload = stockPayload('stock', stockBody(req.body));
  res.json({ ...(await updateExcelFile(payload)), path: payload.path });
});
