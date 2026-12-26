import { Router } from 'express';
import { all, get, run } from '../db.js';
import { HttpError, allow, requireAuth } from '../auth.js';
import { idParam, num, str } from '../util.js';

// ================= VAT TU / PHU TUNG =================
export const partsRouter = Router();
partsRouter.use(requireAuth);

partsRouter.get('/', (req, res) => {
  const q = `%${str(req.query.q, 'Từ khóa')}%`;
  res.json(all(
    `SELECT p.*,
       (SELECT SUM(CASE WHEN type='IN' THEN qty ELSE -qty END) FROM real_stock WHERE part_id = p.id) AS stock
     FROM parts p
     WHERE p.code LIKE ? OR p.name LIKE ?
     ORDER BY p.name COLLATE NOCASE, p.price LIMIT 5000`, q, q,
  ));
});

/** Ma tiep theo khi de trong: cong tho CT0001..., phu tung GB0001... */
function nextCode(kind) {
  const prefix = kind === 'labor' ? 'CT' : 'GB';
  const n = get('SELECT MAX(CAST(SUBSTR(code, 3) AS INTEGER)) AS n FROM parts WHERE code GLOB ?', `${prefix}[0-9]*`).n || 0;
  return `${prefix}${String(n + 1).padStart(4, '0')}`;
}

function partBody(b, kind) {
  return [
    str(b.code, 'Mã vật tư', { max: 100 }) || nextCode(kind),
    str(b.name, 'Tên vật tư', { required: true }),
    str(b.unit, 'ĐVT', { max: 30 }),
    num(b.price, 'Đơn giá', { min: 0 }),
    num(b.min_stock, 'Tồn tối thiểu', { min: 0 }),
    str(b.note, 'Ghi chú'),
    str(b.car_type, 'Loại xe', { max: 50 }),
  ];
}

partsRouter.post('/', allow('owner', 'accountant'), (req, res) => {
  const kind = req.body.kind === 'labor' ? 'labor' : 'part';
  const v = partBody(req.body, kind);
  if (get('SELECT id FROM parts WHERE code = ?', v[0])) throw new HttpError(400, `Mã vật tư ${v[0]} đã tồn tại`);
  const r = run('INSERT INTO parts (code, name, unit, price, min_stock, note, car_type, kind) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', ...v, kind);
  res.status(201).json({ id: Number(r.lastInsertRowid) });
});

partsRouter.put('/:id', allow('owner', 'accountant'), (req, res) => {
  const id = idParam(req.params.id);
  const v = partBody(req.body, get('SELECT kind FROM parts WHERE id = ?', id)?.kind);
  const dup = get('SELECT id FROM parts WHERE code = ? AND id <> ?', v[0], id);
  if (dup) throw new HttpError(400, `Mã vật tư ${v[0]} đã tồn tại`);
  const r = run('UPDATE parts SET code=?, name=?, unit=?, price=?, min_stock=?, note=?, car_type=? WHERE id=?', ...v, id);
  if (!r.changes) throw new HttpError(404, 'Không tìm thấy vật tư');
  res.json({ ok: true });
});

// Sua nhanh gia / loai xe ngay tren bang danh muc
partsRouter.patch('/:id', allow('owner', 'accountant'), (req, res) => {
  const id = idParam(req.params.id);
  const p = get('SELECT price, car_type FROM parts WHERE id = ?', id);
  if (!p) throw new HttpError(404, 'Không tìm thấy vật tư');
  const price = req.body.price === undefined ? p.price : num(req.body.price, 'Đơn giá', { min: 0, required: true });
  const carType = req.body.car_type === undefined ? p.car_type : str(req.body.car_type, 'Loại xe', { max: 50 });
  run('UPDATE parts SET price = ?, car_type = ? WHERE id = ?', price, carType, id);
  res.json({ price, car_type: carType });
});

partsRouter.delete('/:id', allow('owner', 'accountant'), (req, res) => {
  const id = idParam(req.params.id);
  const used = get(
    'SELECT (SELECT COUNT(*) FROM stock_moves WHERE part_id=?) + (SELECT COUNT(*) FROM repair_items WHERE part_id=?) AS n', id, id,
  ).n;
  if (used) throw new HttpError(400, 'Vật tư đã có phát sinh nhập/xuất hoặc trong phiếu sửa chữa, không thể xóa');
  run('DELETE FROM parts WHERE id = ?', id);
  res.json({ ok: true });
});

// ================= KHACH HANG / NHA CUNG CAP =================
export const partnersRouter = Router();
partnersRouter.use(requireAuth);

partnersRouter.get('/', (req, res) => {
  const q = `%${str(req.query.q, 'Từ khóa')}%`;
  const kind = req.query.kind;
  const rows = all(
    `SELECT p.*,
       COALESCE((SELECT SUM(debit - credit) FROM ledger WHERE partner_id = p.id), 0) AS balance,
       (SELECT COUNT(*) FROM vehicles WHERE partner_id = p.id) AS vehicles
     FROM partners p
     WHERE (p.name LIKE ? OR p.phone LIKE ?)
     ORDER BY p.name LIMIT 2000`, q, q,
  ).filter((p) => !kind || p.kind === kind || p.kind === 'both');
  // Nhan vien khong xem cong no
  if (req.user.role === 'staff') rows.forEach((r) => delete r.balance);
  res.json(rows);
});

function partnerBody(b) {
  const kind = b.kind || 'customer';
  if (!['customer', 'supplier', 'both'].includes(kind)) throw new HttpError(400, 'Loại đối tác không hợp lệ');
  return [
    str(b.name, 'Tên', { required: true }),
    kind,
    str(b.phone, 'Số điện thoại', { max: 50 }),
    str(b.address, 'Địa chỉ'),
    str(b.note, 'Ghi chú'),
  ];
}

function notWalkIn(id) {
  if (get('SELECT walk_in FROM partners WHERE id = ?', id)?.walk_in) throw new HttpError(400, '"Khách lẻ" là mục có sẵn của phần mềm, không sửa hay xóa được');
}

partnersRouter.post('/', (req, res) => {
  const v = partnerBody(req.body);
  if (get('SELECT id FROM partners WHERE name = ?', v[0])) throw new HttpError(400, `"${v[0]}" đã tồn tại`);
  const r = run('INSERT INTO partners (name, kind, phone, address, note) VALUES (?, ?, ?, ?, ?)', ...v);
  res.status(201).json({ id: Number(r.lastInsertRowid) });
});

partnersRouter.put('/:id', (req, res) => {
  const id = idParam(req.params.id);
  notWalkIn(id);
  const v = partnerBody(req.body);
  if (get('SELECT id FROM partners WHERE name = ? AND id <> ?', v[0], id)) throw new HttpError(400, `"${v[0]}" đã tồn tại`);
  const r = run('UPDATE partners SET name=?, kind=?, phone=?, address=?, note=? WHERE id=?', ...v, id);
  if (!r.changes) throw new HttpError(404, 'Không tìm thấy');
  res.json({ ok: true });
});

partnersRouter.delete('/:id', allow('owner', 'accountant'), (req, res) => {
  const id = idParam(req.params.id);
  notWalkIn(id);
  const used = get(
    `SELECT (SELECT COUNT(*) FROM stock_moves WHERE partner_id=?) + (SELECT COUNT(*) FROM ledger WHERE partner_id=?)
          + (SELECT COUNT(*) FROM repair_orders WHERE customer_id=?) AS n`, id, id, id,
  ).n;
  if (used) throw new HttpError(400, 'Đối tác đã có phát sinh giao dịch, không thể xóa');
  run('DELETE FROM partners WHERE id = ?', id);
  res.json({ ok: true });
});
