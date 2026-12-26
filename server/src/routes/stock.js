import { Router } from 'express';
import { all, get, run, tx, ledgerFromMove } from '../db.js';
import { HttpError, allow, requireAuth } from '../auth.js';
import { idParam, isoDate, num, range, str, today } from '../util.js';

export const stockRouter = Router();
stockRouter.use(requireAuth);

export function listMoves({ type, from, to, q = '', partner_id }) {
  const like = `%${q}%`;
  return all(
    `SELECT m.*, p.code AS part_code, p.name AS part_name, p.unit, pa.name AS partner_name,
       m.qty * m.unit_price AS amount,
       m.qty * m.unit_price * m.vat_rate / 100 AS vat_amount,
       m.qty * m.unit_price * (1 + m.vat_rate / 100) AS total,
       ro.code AS repair_code
     FROM stock_moves m
     JOIN parts p ON p.id = m.part_id
     LEFT JOIN partners pa ON pa.id = m.partner_id
     LEFT JOIN repair_orders ro ON ro.id = m.repair_order_id
     WHERE m.type = ? AND m.move_date BETWEEN ? AND ?
       AND (p.code LIKE ? OR p.name LIKE ? OR m.invoice_no LIKE ? OR IFNULL(pa.name,'') LIKE ?)
       AND (? IS NULL OR m.partner_id = ?)
     ORDER BY m.move_date, m.id`,
    type, from, to, like, like, like, like, partner_id ?? null, partner_id ?? null,
  );
}

/** Bao cao ton kho (chi hang da tung nhap kho): ton dau ky, nhap, xuat, ton cuoi theo khoang ngay */
export function inventory({ from, to, q = '' }) {
  const like = `%${q}%`;
  return all(
    `SELECT p.id, p.code, p.name, p.unit, p.price, p.min_stock, p.price_ref,
       COALESCE(SUM(CASE WHEN m.move_date < ? THEN (CASE WHEN m.type='IN' THEN m.qty ELSE -m.qty END) END), 0) AS opening,
       COALESCE(SUM(CASE WHEN m.type='IN'  AND m.move_date BETWEEN ? AND ? THEN m.qty END), 0) AS qty_in,
       COALESCE(SUM(CASE WHEN m.type='OUT' AND m.move_date BETWEEN ? AND ? THEN m.qty END), 0) AS qty_out
     FROM parts p LEFT JOIN real_stock m ON m.part_id = p.id AND m.move_date <= ?
     WHERE p.kind = 'part' AND p.id IN (SELECT part_id FROM real_stock) AND (p.code LIKE ? OR p.name LIKE ?)
     GROUP BY p.id ORDER BY p.name`,
    from, from, to, from, to, to, like, like,
  ).map((r) => {
    const closing = r.opening + r.qty_in - r.qty_out;
    return { ...r, closing, value: closing * r.price };
  });
}

stockRouter.get('/moves', (req, res) => {
  const type = req.query.type === 'OUT' ? 'OUT' : 'IN';
  const { from, to } = range(req.query);
  res.json(listMoves({
    type, from, to, q: str(req.query.q, 'Từ khóa'),
    partner_id: req.query.partner_id ? idParam(req.query.partner_id) : null,
  }));
});

// Ngay co phat sinh gan nhat (de goi y khi ky dang xem khong co dong nao)
stockRouter.get('/moves-latest', (req, res) => {
  const type = req.query.type === 'OUT' ? 'OUT' : 'IN';
  res.json(get('SELECT MAX(move_date) AS date, COUNT(*) AS total FROM stock_moves WHERE type = ?', type));
});

stockRouter.get('/inventory', (req, res) => {
  const { from, to } = range(req.query);
  const rows = inventory({ from, to, q: str(req.query.q, 'Từ khóa') });
  if (req.user.role === 'staff') rows.forEach((r) => { delete r.value; });
  res.json(rows);
});

function moveBody(b) {
  const part = get("SELECT id FROM parts WHERE id = ? AND kind = 'part'", idParam(b.part_id));
  if (!part) throw new HttpError(400, 'Vật tư không tồn tại');
  return {
    move_date: isoDate(b.move_date) || today(),
    invoice_no: str(b.invoice_no, 'Số HĐ', { max: 100 }),
    partner_id: b.partner_id ? idParam(b.partner_id) : null,
    part_id: part.id,
    qty: num(b.qty, 'Số lượng', { min: 0.0001, required: true }),
    unit_price: num(b.unit_price, 'Đơn giá', { min: 0 }),
    vat_rate: num(b.vat_rate, 'VAT', { min: 0 }),
    note: str(b.note, 'Ghi chú'),
  };
}

// Tao nhieu dong cung luc (mot phieu nhap/xuat)
stockRouter.post('/moves', allow('owner', 'accountant'), (req, res) => {
  const type = req.body.type === 'OUT' ? 'OUT' : 'IN';
  const lines = Array.isArray(req.body.lines) ? req.body.lines : [req.body];
  if (!lines.length) throw new HttpError(400, 'Chưa có dòng nào');
  const header = req.body;
  const recordDebt = header.record_debt !== false;
  const ids = tx(() => lines.map((l) => {
    const m = moveBody({
      move_date: header.move_date, invoice_no: header.invoice_no, partner_id: header.partner_id, note: header.note, ...l,
    });
    const r = run(
      `INSERT INTO stock_moves (type, move_date, invoice_no, partner_id, part_id, qty, unit_price, vat_rate, note, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      type, m.move_date, m.invoice_no, m.partner_id, m.part_id, m.qty, m.unit_price, m.vat_rate, m.note, req.user.id,
    );
    const id = Number(r.lastInsertRowid);
    if (type === 'OUT' && recordDebt) ledgerFromMove(id, { userId: req.user.id });
    return id;
  }));
  res.status(201).json({ ids });
});

function editableMove(id) {
  const m = get('SELECT * FROM stock_moves WHERE id = ?', id);
  if (!m) throw new HttpError(404, 'Không tìm thấy dòng nhập/xuất');
  if (m.repair_order_id) throw new HttpError(400, 'Dòng này sinh ra từ phiếu sửa chữa — hãy sửa trên phiếu sửa chữa');
  return m;
}

stockRouter.put('/moves/:id', allow('owner', 'accountant'), (req, res) => {
  const id = idParam(req.params.id);
  const old = editableMove(id);
  const m = moveBody(req.body);
  tx(() => {
    const hadDebt = get('SELECT id FROM ledger WHERE stock_move_id = ?', id);
    run(
      `UPDATE stock_moves SET move_date=?, invoice_no=?, partner_id=?, part_id=?, qty=?, unit_price=?, vat_rate=?, note=? WHERE id=?`,
      m.move_date, m.invoice_no, m.partner_id, m.part_id, m.qty, m.unit_price, m.vat_rate, m.note, id,
    );
    if (hadDebt) {
      run('DELETE FROM ledger WHERE stock_move_id = ?', id);
      ledgerFromMove(id, { importId: old.import_id, userId: req.user.id });
    }
  });
  res.json({ ok: true });
});

stockRouter.delete('/moves/:id', allow('owner', 'accountant'), (req, res) => {
  const id = idParam(req.params.id);
  editableMove(id);
  run('DELETE FROM stock_moves WHERE id = ?', id); // ledger lien quan tu xoa (ON DELETE CASCADE)
  res.json({ ok: true });
});
