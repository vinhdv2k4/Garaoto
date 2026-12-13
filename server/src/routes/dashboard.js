import { Router } from 'express';
import { all, get } from '../db.js';
import { requireAuth } from '../auth.js';
import { range } from '../util.js';
import { inventory } from './stock.js';

export const dashboardRouter = Router();
dashboardRouter.use(requireAuth);

dashboardRouter.get('/', (req, res) => {
  const { from, to } = range(req.query);
  const repairs = all('SELECT status, COUNT(*) AS n FROM repair_orders GROUP BY status');
  const count = (s) => repairs.find((r) => r.status === s)?.n || 0;
  const recentRepairs = all(
    `SELECT ro.id, ro.code, ro.plate, ro.status, ro.received_at, pa.name AS customer_name
     FROM repair_orders ro JOIN partners pa ON pa.id = ro.customer_id
     WHERE ro.status IN ('open','pending','approved','rejected') ORDER BY ro.id DESC LIMIT 10`,
  );
  const inv = inventory({ from, to });
  const lowStock = inv
    .filter((r) => r.closing < 0 || (r.min_stock > 0 && r.closing < r.min_stock))
    .slice(0, 20)
    .map(({ id, code, name, unit, closing, min_stock }) => ({ id, code, name, unit, closing, min_stock }));

  const base = {
    from, to,
    repairs_open: count('open'),
    repairs_pending: count('pending'),
    repairs_approved: count('approved'),
    repairs_rejected: count('rejected'),
    repairs_done_period: get(
      "SELECT COUNT(*) AS n FROM repair_orders WHERE status='done' AND completed_at BETWEEN ? AND ?", from, to,
    ).n,
    parts_count: inv.length,
    recent_repairs: recentRepairs,
    low_stock: lowStock,
  };
  if (req.user.role === 'staff') return res.json(base);

  const led = get(
    `SELECT COALESCE(SUM(CASE WHEN entry_date BETWEEN ? AND ? AND source <> 'opening' THEN debit END),0) AS revenue,
            COALESCE(SUM(CASE WHEN entry_date BETWEEN ? AND ? THEN credit END),0) AS collected,
            COALESCE(SUM(CASE WHEN entry_date <= ? THEN debit - credit END),0) AS receivable
     FROM ledger`, from, to, from, to, to,
  );
  const purchases = get(
    `SELECT COALESCE(SUM(qty * unit_price * (1 + vat_rate/100)),0) AS v FROM stock_moves WHERE type='IN' AND move_date BETWEEN ? AND ?`,
    from, to,
  ).v;
  // Doanh thu theo ngay trong ky
  const daily = all(
    `SELECT entry_date AS date, SUM(CASE WHEN source <> 'opening' THEN debit ELSE 0 END) AS revenue, SUM(credit) AS collected
     FROM ledger WHERE entry_date BETWEEN ? AND ? GROUP BY entry_date ORDER BY entry_date`, from, to,
  );
  const topDebtors = all(
    `SELECT pa.id, pa.name, SUM(l.debit - l.credit) AS balance FROM ledger l JOIN partners pa ON pa.id = l.partner_id
     WHERE l.entry_date <= ? GROUP BY pa.id HAVING balance > 0 ORDER BY balance DESC LIMIT 8`, to,
  );
  res.json({
    ...base,
    revenue: led.revenue,
    collected: led.collected,
    receivable: led.receivable,
    purchases,
    stock_value: inv.reduce((s, r) => s + r.value, 0),
    daily,
    top_debtors: topDebtors,
  });
});
