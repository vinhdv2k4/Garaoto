import fs from 'node:fs';
import path from 'node:path';
import { Router } from 'express';
import { HttpError, allow, requireAuth } from '../auth.js';
import { DATA_DIR, all, run, tx } from '../db.js';
import { getSettings, saveSettings } from '../settings.js';
import { atThisPc, cleanXlsxPath, pickXlsx, updateExcelFile } from '../excel/office.js';
import { salesWorkbook } from '../excel/export.js';
import { readSales } from '../excel/sales.js';
import { matchLines, nameKey, noLoss, r3, readSold, readStock, stockSheets } from '../excel/book.js';

// So sach ton kho: tru cac mon da viet hoa don (file Excel) vao cot "Tồn cuối" cua file tong hop ton kho.
// Chi la so sach tren giay to, khong dung toi kho that / phieu sua chua cua phan mem
export const booksRouter = Router();
booksRouter.use(requireAuth, allow('owner', 'accountant'));

const FILES = {
  sold: { key: 'sold_book_path', title: 'Chọn file hóa đơn đã viết (vật liệu xuất ra)' },
  stock: { key: 'stock_book_path', title: 'Chọn file Excel tồn kho để trừ' },
  sales: { key: 'sales_book_path', title: 'Chọn file doanh thu' },
};
const fileOf = (kind) => {
  if (!Object.hasOwn(FILES, kind)) throw new HttpError(400, 'Loại file không hợp lệ');
  return FILES[kind];
};
const paths = () => { const s = getSettings(); return { sold_path: s.sold_book_path, stock_path: s.stock_book_path, sales_path: s.sales_book_path }; };

booksRouter.get('/', (req, res) => res.json({
  ...paths(),
  history: all(`SELECT id, stock_file, stock_sheet, sheet, plate, buyer, name, qty, price, stock_code, stock_name, stock_price, before, after, created_at
    FROM book_outs WHERE by_hand = 0 ORDER BY id DESC LIMIT 500`),
}));

booksRouter.post('/pick/:kind', async (req, res) => {
  if (!atThisPc(req)) throw new HttpError(400, 'Chỉ chọn file được trên máy đang chạy phần mềm. Ở máy khác hãy dán đường dẫn file.');
  const f = fileOf(req.params.kind);
  const p = await pickXlsx(getSettings()[f.key], f.title);
  if (p) saveSettings({ [f.key]: p });
  res.json(paths());
});

booksRouter.put('/path/:kind', (req, res) => {
  const f = fileOf(req.params.kind);
  saveSettings({ [f.key]: cleanXlsxPath(req.body?.path, { mustExist: true }) });
  res.json(paths());
});

// ----- Da ban: dem tung mon trong file doanh thu -----
booksRouter.get('/sales', async (_req, res) => {
  const p = paths().sales_path;
  res.json(p ? { path: p, ...(await readSales(cleanXlsxPath(p, { mustExist: true }))) } : { path: '', sheets: [], lines: [], notes: [] });
});

// Xuat dung nhung dong dang hien tren man hinh (da loc)
booksRouter.post('/sales/excel', async (req, res) => {
  const rows = (Array.isArray(req.body?.rows) ? req.body.rows : []).slice(0, 20000)
    .map((r) => ({ name: String(r.name || '').slice(0, 300), price: r.price === null ? null : Number(r.price) || 0, qty: Number(r.qty) || 0 }));
  if (!rows.length) throw new HttpError(400, 'Không có món nào để xuất');
  const label = String(req.body?.label || '').slice(0, 200);
  const name = `Da ban ${label}`.replace(/[\\/:*?"<>|]/g, '-').trim();
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', `attachment; filename="da-ban.xlsx"; filename*=UTF-8''${encodeURIComponent(`${name}.xlsx`)}`);
  res.send(Buffer.from(await salesWorkbook(rows, label)));
});

const bothPaths = () => {
  const p = paths();
  if (!p.sold_path || !p.stock_path) throw new HttpError(400, 'Hãy chọn đủ 2 file Excel');
  return [cleanXlsxPath(p.sold_path, { mustExist: true }), cleanXlsxPath(p.stock_path, { mustExist: true })];
};

// Cac sheet cua 2 file, nguoi dung tu chon sheet nao bi tru
booksRouter.post('/sheets', async (req, res) => {
  const [soldPath, stockPath] = bothPaths();
  const [sold, stock] = await Promise.all([readSold(soldPath), stockSheets(stockPath)]);
  const names = [...new Set(sold.map((l) => l.sheet))];
  res.json({
    stock,
    sold: names.map((name) => { const ls = sold.filter((l) => l.sheet === name); return { name, plate: ls[0].plate, buyer: ls[0].buyer, count: ls.length }; }),
  });
});

async function load(b = {}) {
  const [soldPath, stockPath] = bothPaths();
  const chosen = new Set(Array.isArray(b.sheets) ? b.sheets : []);
  if (!chosen.size) throw new HttpError(400, 'Hãy chọn ít nhất 1 sheet hóa đơn');
  const [sold, stock] = await Promise.all([readSold(soldPath), readStock(stockPath, b.stock_sheet)]);
  const records = all("SELECT id, line_key, stock_code, stock_name, qty FROM book_outs WHERE stock_file = ? COLLATE NOCASE AND stock_sheet IN (?, '')", stockPath, stock.sheet);
  return { stockPath, stock, records, chosen, lines: matchLines(sold, stock.rows, records, chosen) };
}

booksRouter.post('/read', async (req, res) => {
  const { stock, lines, chosen } = await load(req.body);
  res.json({ sheet: stock.sheet, stock: stock.rows, lines: lines.filter((l) => chosen.has(l.sheet)) });
});

booksRouter.post('/write', async (req, res) => {
  const { stockPath, stock, records, chosen, lines } = await load(req.body); // doc lai file, khong tin so lieu tren man hinh
  const byRow = new Map(stock.rows.map((r) => [r.row, r]));
  const byKey = new Map(lines.map((l) => [l.key, l]));
  const left = new Map();
  const items = (Array.isArray(req.body?.items) ? req.body.items : []).map((it) => {
    const line = byKey.get(it.key);
    const r = byRow.get(Number(it.row));
    const qty = r3(Number(it.qty));
    if (!line || !chosen.has(line.sheet) || line.status === 'done' || !r || r.code !== it.code || r.name !== it.name) throw new HttpError(409, 'File Excel vừa thay đổi. Bấm "Đọc lại" rồi kiểm tra lại nhé.');
    if (!(qty > 0)) throw new HttpError(400, `${line.name}: số lượng trừ không hợp lệ`);
    if (r.gone) throw new HttpError(400, `${r.name} (${r.code}) đang in đậm trong file tồn kho, tức là đã hết hàng, không trừ được`);
    if (!noLoss(line.price, r.price)) throw new HttpError(400, `${line.name}: giá tồn của ${r.code} cao hơn giá bán, không trừ được (lỗ)`);
    byKey.delete(it.key); // 1 mon chi tru 1 lan
    const before = left.get(r.row) ?? r.close ?? r.open;
    const after = r3(before - qty);
    if (after < 0) throw new HttpError(400, `${r.name} (${r.code}): tồn còn ${before}, không đủ để trừ ${qty}`);
    left.set(r.row, after);
    return { line, r, qty, before, after };
  });
  if (!items.length) throw new HttpError(400, 'Chưa chọn món nào để trừ');

  // Giu 1 ban sao file truoc khi ghi
  const dir = path.join(DATA_DIR, 'sao-luu-ton-kho');
  fs.mkdirSync(dir, { recursive: true });
  const d = new Date();
  const p2 = (n) => String(n).padStart(2, '0');
  const stamp = `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())} ${p2(d.getHours())}h${p2(d.getMinutes())}m${p2(d.getSeconds())}`;
  const backup = path.join(dir, `${path.basename(stockPath, path.extname(stockPath))} - truoc khi tru ${stamp}.xlsx`);

  const out = await updateExcelFile({
    action: 'stock-out', path: stockPath, backup, sheet: stock.sheet, col: stock.col,
    cells: [...left].map(([row, after]) => { const r = byRow.get(row); return { row, code: r.code, name: r.name, before: r.close, after }; }),
  });

  const save = (l, r, qty, before, after, byHand) => run(
    `INSERT INTO book_outs (stock_file, stock_sheet, line_key, sheet, plate, buyer, name, qty, price, stock_code, stock_name, stock_price, before, after, by_hand, created_by)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    stockPath, stock.sheet, l.key, l.sheet, l.plate, l.buyer, l.name, qty, l.price, r.code, r.name, r.price, before, after, byHand, req.user.id,
  );
  tx(() => {
    // Lan tru cu khong con khop voi file (file da dat lai) -> bo, de so ghi nho bang dung so trong file
    const used = (r) => (r.close === null ? 0 : r.open - r.close);
    for (const r of stock.rows) {
      const old = records.filter((x) => x.stock_code === r.code && nameKey(x.stock_name) === nameKey(r.name));
      if (old.length && used(r) + 0.001 < old.reduce((n, x) => n + x.qty, 0)) {
        for (const x of old) run('DELETE FROM book_outs WHERE id = ?', x.id);
      }
    }
    for (const it of items) save(it.line, it.r, it.qty, it.before, it.after, 0);
    // Mon nguoi dung da tru tay tu truoc: ghi nho luon, de hoa don khac cung ten khong bi hieu nham la da tru
    for (const l of byKey.values()) if (l.status === 'manual') { const r = byRow.get(l.row); save(l, r, l.take, r.close, r.close, 1); }
  });
  res.json({ lines: items.length, rows: left.size, wasOpen: out.wasOpen, backup });
});
