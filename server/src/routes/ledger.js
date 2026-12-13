import { Router } from 'express';
import { all, get, run } from '../db.js';
import { HttpError, allow, requireAuth } from '../auth.js';
import { idParam, isoDate, num, range, str, today } from '../util.js';
import { createCash } from './cash.js';

export const ledgerRouter = Router();
ledgerRouter.use(requireAuth, allow('owner', 'accountant'));

/** Tong hop cong no tat ca khach trong ky */
export function ledgerSummary({ from, to, q = '' }) {
  const like = `%${q}%`;
  return all(
    `SELECT pa.id, pa.name, pa.phone,
       COALESCE(SUM(CASE WHEN l.entry_date < ? THEN l.debit - l.credit END), 0) AS opening,
       COALESCE(SUM(CASE WHEN l.entry_date BETWEEN ? AND ? THEN l.debit END), 0) AS debit,
       COALESCE(SUM(CASE WHEN l.entry_date BETWEEN ? AND ? THEN l.credit END), 0) AS credit
     FROM partners pa JOIN ledger l ON l.partner_id = pa.id AND l.entry_date <= ?
     WHERE pa.name LIKE ?
     GROUP BY pa.id ORDER BY pa.name`,
    from, from, to, from, to, to, like,
  ).map((r) => ({ ...r, closing: r.opening + r.debit - r.credit }));
}

/** So chi tiet cong no mot khach trong ky (giong file Excel "Chi tiet cong no phai thu") */
export function ledgerDetail(partnerId, { from, to }) {
  const partner = get('SELECT * FROM partners WHERE id = ?', partnerId);
  if (!partner) throw new HttpError(404, 'Không tìm thấy khách hàng');
  const opening = get(
    'SELECT COALESCE(SUM(debit - credit), 0) AS v FROM ledger WHERE partner_id = ? AND entry_date < ?', partnerId, from,
  ).v;
  let bal = opening;
  const entries = all(
    `SELECT id, entry_date, description, qty, unit_price, debit, credit, source, stock_move_id, repair_order_id, import_id
     FROM ledger WHERE partner_id = ? AND entry_date BETWEEN ? AND ? ORDER BY entry_date, id`,
    partnerId, from, to,
  ).map((e) => {
    bal += e.debit - e.credit;
    return { ...e, balance: bal };
  });
  const sum = (k) => entries.reduce((s, e) => s + e[k], 0);
  return {
    partner, from, to, opening, entries,
    total_qty: sum('qty'), total_debit: sum('debit'), total_credit: sum('credit'), closing: bal,
  };
}

ledgerRouter.get('/', (req, res) => {
  res.json(ledgerSummary({ ...range(req.query), q: str(req.query.q, 'Từ khóa') }));
});

ledgerRouter.get('/:partnerId', (req, res) => {
  res.json(ledgerDetail(idParam(req.params.partnerId), range(req.query)));
});

// Ghi tay: thu tien (payment), ban hang/phat sinh no (manual), so du dau ky (opening)
ledgerRouter.post('/', (req, res) => {
  const b = req.body;
  const partnerId = idParam(b.partner_id);
  if (!get('SELECT id FROM partners WHERE id = ?', partnerId)) throw new HttpError(400, 'Khách hàng không tồn tại');
  const source = ['manual', 'payment', 'opening'].includes(b.source) ? b.source : 'manual';
  const qty = num(b.qty, 'Số lượng', { min: 0 });
  const unitPrice = num(b.unit_price, 'Đơn giá', { min: 0 });
  let debit = num(b.debit, 'Phát sinh nợ', { min: 0 });
  let credit = num(b.credit, 'Phát sinh có', { min: 0 });
  if (source === 'payment') debit = 0;
  if (source === 'manual' && !debit && qty && unitPrice) debit = qty * unitPrice;
  if (!debit && !credit) throw new HttpError(400, 'Số tiền phải lớn hơn 0');
  const desc = str(b.description, 'Diễn giải') ||
    (source === 'payment' ? 'Thu tiền' : source === 'opening' ? 'Số dư đầu kỳ' : '');
  const date = isoDate(b.entry_date) || today();
  // Thu tien khach: mac dinh ghi luon vao so quy (phieu thu) de khop tien vao
  const toCash = source === 'payment' && b.to_cash !== false;
  const id = Number(run(
    `INSERT INTO ledger (partner_id, entry_date, description, qty, unit_price, debit, credit, source, created_by)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    partnerId, date, desc, qty, unitPrice, debit, credit, source, req.user.id,
  ).lastInsertRowid);
  if (toCash) {
    try {
      createCash({
        type: 'IN', category: 'customer', method: b.method, amount: credit, entry_date: date,
        partner_id: partnerId, description: desc,
      }, req.user.id, { ledgerId: id });
    } catch (e) {
      run('DELETE FROM ledger WHERE id = ?', id);
      throw e;
    }
  }
  res.status(201).json({ id });
});

ledgerRouter.delete('/entry/:id', (req, res) => {
  const e = get('SELECT * FROM ledger WHERE id = ?', idParam(req.params.id));
  if (!e) throw new HttpError(404, 'Không tìm thấy bút toán');
  if (e.stock_move_id) throw new HttpError(400, 'Bút toán sinh từ phiếu xuất kho — hãy xóa dòng xuất kho tương ứng');
  if (e.repair_order_id) throw new HttpError(400, 'Bút toán sinh từ phiếu sửa chữa — hãy mở lại phiếu sửa chữa');
  run('DELETE FROM ledger WHERE id = ?', e.id);
  res.json({ ok: true });
});
