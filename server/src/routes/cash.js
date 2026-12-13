import { Router } from 'express';
import { all, get, run, tx } from '../db.js';
import { HttpError, allow, requireAuth } from '../auth.js';
import { idParam, isoDate, moneyWords, num, range, str, today } from '../util.js';
import { getSettings } from '../settings.js';

/*
 * So quy thu chi.
 *   Thu (IN):  tien khach tra (ghi kem phat sinh Co cong no), ban le, thu khac
 *   Chi (OUT): mua phu tung / tra NCC, luong, dien nuoc mat bang, dung cu, chi khac
 */
export const CATEGORIES = {
  IN: {
    customer: 'Thu tiền khách hàng',
    retail: 'Bán lẻ phụ tùng / dịch vụ',
    other_in: 'Thu khác',
  },
  OUT: {
    supplier: 'Mua phụ tùng / trả NCC',
    salary: 'Lương, thưởng thợ',
    rent: 'Mặt bằng, điện, nước',
    tools: 'Dụng cụ, thiết bị',
    other_out: 'Chi khác',
  },
};
export const METHODS = { cash: 'Tiền mặt', bank: 'Chuyển khoản' };

export const categoryName = (type, c) => CATEGORIES[type]?.[c] || c;

function nextCode(type, date) {
  const prefix = `${type === 'IN' ? 'PT' : 'PC'}${date.slice(2, 4)}${date.slice(5, 7)}-`;
  const last = get('SELECT code FROM cash_entries WHERE code LIKE ? ORDER BY code DESC LIMIT 1', prefix + '%');
  const n = last ? Number(last.code.slice(prefix.length)) + 1 : 1;
  return prefix + String(n).padStart(3, '0');
}

/**
 * Ghi mot phieu thu/chi. Thu tien khach (category customer) thi ghi them 1 dong Co vao so cong no,
 * tru khi da co san ledgerId (goi tu man hinh cong no).
 */
export function createCash(b, userId, { ledgerId = null } = {}) {
  const type = b.type === 'OUT' ? 'OUT' : 'IN';
  const category = String(b.category || '');
  if (!CATEGORIES[type][category]) throw new HttpError(400, 'Loại thu/chi không hợp lệ');
  const method = METHODS[b.method] ? b.method : 'cash';
  const amount = Math.round(num(b.amount, 'Số tiền', { min: 0, required: true }) * 100) / 100;
  if (!(amount > 0)) throw new HttpError(400, 'Số tiền phải lớn hơn 0');
  const date = isoDate(b.entry_date, 'Ngày') || today();
  const partnerId = b.partner_id ? idParam(b.partner_id) : null;
  if (partnerId && !get('SELECT id FROM partners WHERE id = ?', partnerId)) throw new HttpError(400, 'Khách hàng / NCC không tồn tại');
  const repairId = b.repair_order_id ? idParam(b.repair_order_id) : null;
  if (category === 'customer' && !partnerId) throw new HttpError(400, 'Thu tiền khách hàng thì phải chọn khách hàng');
  const description = str(b.description, 'Diễn giải') || categoryName(type, category);
  const person = str(b.person, 'Người nộp/nhận', { max: 120 });

  return tx(() => {
    let lid = ledgerId;
    if (!lid && type === 'IN' && category === 'customer') {
      const r = run(
        `INSERT INTO ledger (partner_id, entry_date, description, credit, source, created_by)
         VALUES (?, ?, ?, ?, 'payment', ?)`,
        partnerId, date, description, amount, userId,
      );
      lid = Number(r.lastInsertRowid);
    }
    const code = nextCode(type, date);
    const r = run(
      `INSERT INTO cash_entries (code, type, entry_date, category, method, amount, partner_id, person, description,
         repair_order_id, ledger_id, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      code, type, date, category, method, amount, partnerId, person, description, repairId, lid, userId,
    );
    return { id: Number(r.lastInsertRowid), code };
  });
}

/** Danh sach + tong hop so quy trong ky */
export function cashReport({ from, to, type = '', method = '', category = '', q = '' }) {
  const m = METHODS[method] ? method : null;
  const t = type === 'IN' || type === 'OUT' ? type : null;
  const c = category || null;
  const like = `%${q}%`;
  const opening = get(
    `SELECT COALESCE(SUM(CASE type WHEN 'IN' THEN amount ELSE -amount END), 0) AS v
     FROM cash_entries WHERE entry_date < ? AND (? IS NULL OR method = ?)`,
    from, m, m,
  ).v;
  const rows = all(
    `SELECT ce.*, pa.name AS partner_name, u.full_name AS created_name, ro.code AS repair_code
     FROM cash_entries ce
     LEFT JOIN partners pa ON pa.id = ce.partner_id
     LEFT JOIN users u ON u.id = ce.created_by
     LEFT JOIN repair_orders ro ON ro.id = ce.repair_order_id
     WHERE ce.entry_date BETWEEN ? AND ?
       AND (? IS NULL OR ce.method = ?) AND (? IS NULL OR ce.type = ?) AND (? IS NULL OR ce.category = ?)
       AND (ce.code LIKE ? OR ce.description LIKE ? OR ce.person LIKE ? OR COALESCE(pa.name, '') LIKE ?)
     ORDER BY ce.entry_date, ce.id`,
    from, to, m, m, t, t, c, c, like, like, like, like,
  ).map((r) => ({ ...r, category_name: categoryName(r.type, r.category), method_name: METHODS[r.method] }));

  // Tong thu/chi cua CA KY (khong phu thuoc loc loai/tim kiem) de ton quy luon dung
  const totals = get(
    `SELECT COALESCE(SUM(CASE WHEN type='IN' THEN amount END), 0) AS total_in,
            COALESCE(SUM(CASE WHEN type='OUT' THEN amount END), 0) AS total_out
     FROM cash_entries WHERE entry_date BETWEEN ? AND ? AND (? IS NULL OR method = ?)`,
    from, to, m, m,
  );
  const filtered = !!(t || c || q);
  if (!filtered) {
    let bal = opening;
    for (const r of rows) {
      bal += r.type === 'IN' ? r.amount : -r.amount;
      r.balance = bal;
    }
  }
  const byCategory = all(
    `SELECT type, category, SUM(amount) AS amount, COUNT(*) AS n FROM cash_entries
     WHERE entry_date BETWEEN ? AND ? AND (? IS NULL OR method = ?)
     GROUP BY type, category ORDER BY type, amount DESC`,
    from, to, m, m,
  ).map((r) => ({ ...r, name: categoryName(r.type, r.category) }));
  const byMethod = all(
    `SELECT method, COALESCE(SUM(CASE type WHEN 'IN' THEN amount ELSE -amount END), 0) AS balance
     FROM cash_entries WHERE entry_date <= ? GROUP BY method`,
    to,
  );
  const methodBal = Object.fromEntries(Object.keys(METHODS).map((k) => [k, byMethod.find((r) => r.method === k)?.balance || 0]));

  return {
    from, to, filtered, opening, rows,
    total_in: totals.total_in, total_out: totals.total_out,
    closing: opening + totals.total_in - totals.total_out,
    by_category: byCategory, by_method: methodBal,
  };
}

export function cashVoucher(id) {
  const e = get(
    `SELECT ce.*, pa.name AS partner_name, pa.phone AS partner_phone, pa.address AS partner_address,
       u.full_name AS created_name, ro.code AS repair_code
     FROM cash_entries ce
     LEFT JOIN partners pa ON pa.id = ce.partner_id
     LEFT JOIN users u ON u.id = ce.created_by
     LEFT JOIN repair_orders ro ON ro.id = ce.repair_order_id
     WHERE ce.id = ?`, id,
  );
  if (!e) throw new HttpError(404, 'Không tìm thấy phiếu thu/chi');
  return {
    ...e, category_name: categoryName(e.type, e.category), method_name: METHODS[e.method],
    amount_words: moneyWords(e.amount), garage: getSettings(),
  };
}

export const cashRouter = Router();
cashRouter.use(requireAuth, allow('owner', 'accountant'));

cashRouter.get('/meta', (_req, res) => res.json({ categories: CATEGORIES, methods: METHODS }));

cashRouter.get('/', (req, res) => {
  res.json(cashReport({
    ...range(req.query),
    type: req.query.type, method: req.query.method, category: str(req.query.category, 'Loại'),
    q: str(req.query.q, 'Từ khóa'),
  }));
});

cashRouter.get('/:id', (req, res) => res.json(cashVoucher(idParam(req.params.id))));

cashRouter.post('/', (req, res) => {
  res.status(201).json(createCash(req.body, req.user.id));
});

cashRouter.delete('/:id', (req, res) => {
  const e = get('SELECT * FROM cash_entries WHERE id = ?', idParam(req.params.id));
  if (!e) throw new HttpError(404, 'Không tìm thấy phiếu thu/chi');
  tx(() => {
    // Xoa luon dong Co cong no sinh ra cung phieu thu (cascade xoa phieu)
    if (e.ledger_id) run('DELETE FROM ledger WHERE id = ?', e.ledger_id);
    run('DELETE FROM cash_entries WHERE id = ?', e.id);
  });
  res.json({ ok: true });
});
