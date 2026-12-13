import { Router } from 'express';
import multer from 'multer';
import { all, get, run } from '../db.js';
import { HttpError, allow, requireAuth } from '../auth.js';
import { idParam, range, str } from '../util.js';
import { importWorkbook } from '../excel/import.js';
import * as X from '../excel/export.js';

export const excelRouter = Router();
excelRouter.use(requireAuth, allow('owner', 'accountant'));

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 20 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => cb(null, /\.xlsx$/i.test(file.originalname)),
});

// Khoang ngay chung tu cua cac dong da nhap (de mo dung ky xem lai: file cu thuong khong phai thang hien tai)
function batchRanges(id) {
  return get(
    `SELECT
       (SELECT MIN(move_date) FROM stock_moves WHERE import_id = ?1 AND type = 'IN')  AS in_from,
       (SELECT MAX(move_date) FROM stock_moves WHERE import_id = ?1 AND type = 'IN')  AS in_to,
       (SELECT MIN(move_date) FROM stock_moves WHERE import_id = ?1 AND type = 'OUT') AS out_from,
       (SELECT MAX(move_date) FROM stock_moves WHERE import_id = ?1 AND type = 'OUT') AS out_to,
       (SELECT MIN(entry_date) FROM ledger WHERE import_id = ?1) AS ledger_from,
       (SELECT MAX(entry_date) FROM ledger WHERE import_id = ?1) AS ledger_to`,
    id,
  );
}

excelRouter.post('/import', upload.single('file'), async (req, res) => {
  if (!req.file) throw new HttpError(400, 'Hãy chọn file Excel (.xlsx)');
  const kind = ['auto', 'parts', 'stock_in', 'stock_out', 'ledger'].includes(req.body.kind) ? req.body.kind : 'auto';
  // Trinh duyet gui kem ten file (utf8) vi multer co the giai ma ten goc sai tieng Viet
  const filename = str(req.body.filename, 'Tên file') || req.file.originalname;
  const result = await importWorkbook(req.file.buffer, filename, kind, req.user.id, {
    recordDebt: req.body.record_debt !== 'false',
    partnerName: str(req.body.partner_name, 'Tên khách hàng'),
  });
  res.json({ ...result, ranges: result.batch_id ? batchRanges(result.batch_id) : null });
});

excelRouter.get('/imports', (_req, res) => {
  res.json(all(
    `SELECT b.*, u.full_name AS user_name,
       (SELECT COUNT(*) FROM stock_moves WHERE import_id = b.id) AS moves,
       (SELECT COUNT(*) FROM ledger WHERE import_id = b.id) AS ledger_rows
     FROM import_batches b LEFT JOIN users u ON u.id = b.created_by ORDER BY b.id DESC LIMIT 200`,
  ).map((b) => ({ ...b, ranges: batchRanges(b.id) })));
});

// Hoan tac mot lan nhap: xoa cac dong nhap/xuat kho + cong no da tao (vat tu moi tao duoc giu lai)
excelRouter.delete('/imports/:id', (req, res) => {
  const r = run('DELETE FROM import_batches WHERE id = ?', idParam(req.params.id));
  if (!r.changes) throw new HttpError(404, 'Không tìm thấy lần nhập');
  res.json({ ok: true });
});

function send(res, buf, name) {
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', `attachment; filename="export.xlsx"; filename*=UTF-8''${encodeURIComponent(name)}`);
  res.send(Buffer.from(buf));
}

const tag = ({ from, to }) => `${from}_${to}`;

excelRouter.get('/export/parts', async (_req, res) => send(res, await X.exportParts(), 'Danh muc vat tu.xlsx'));

excelRouter.get('/export/moves', async (req, res) => {
  const type = req.query.type === 'OUT' ? 'OUT' : 'IN';
  const rg = range(req.query);
  send(res, await X.exportMoves(type, rg.from, rg.to, str(req.query.q, 'Từ khóa')),
    `${type === 'IN' ? 'Nhap kho' : 'Xuat kho'} ${tag(rg)}.xlsx`);
});

excelRouter.get('/export/inventory', async (req, res) => {
  const rg = range(req.query);
  send(res, await X.exportInventory(rg.from, rg.to, str(req.query.q, 'Từ khóa')), `Ton kho ${tag(rg)}.xlsx`);
});

excelRouter.get('/export/inventory-workbook', async (req, res) => {
  const rg = range(req.query);
  send(res, await X.exportInventoryWorkbook(rg.from, rg.to), `Xuat nhap ton ${tag(rg)}.xlsx`);
});

excelRouter.get('/export/ledger', async (req, res) => {
  const rg = range(req.query);
  send(res, await X.exportLedgerSummary(rg.from, rg.to), `Tong hop cong no ${tag(rg)}.xlsx`);
});

excelRouter.get('/export/ledger/:partnerId', async (req, res) => {
  const rg = range(req.query);
  send(res, await X.exportLedgerDetail(idParam(req.params.partnerId), rg.from, rg.to), `Chi tiet cong no ${tag(rg)}.xlsx`);
});

excelRouter.get('/export/cash', async (req, res) => {
  const rg = range(req.query);
  const method = ['cash', 'bank'].includes(req.query.method) ? req.query.method : '';
  send(res, await X.exportCash(rg.from, rg.to, method), `So quy thu chi ${tag(rg)}.xlsx`);
});
