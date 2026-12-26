import { Router } from 'express';
import { all, get, run, tx } from '../db.js';
import { HttpError, allow, requireAuth } from '../auth.js';
import { idParam, isoDate, moneyWords, normPlate, num, str, today } from '../util.js';
import { createCash } from './cash.js';
import { upsertVehicle } from './fleet.js';
import { getSettings } from '../settings.js';
import { INVOICE_SHEETS, invoiceWorkbook } from '../excel/invoice.js';
import { updateExcelFile } from '../excel/office.js';

/*
 * Quy trinh phieu sua chua:
 *   Chu gara/ke toan: tu lap phieu -> "Hoan tat" (POST /:id/complete) chuyen thang sang done
 *   (xuat kho + ghi cong no ngay, thay tong tien/da thu/con no luon). Cac buoc duoi chi con
 *   dung khi nhan vien tu lap phieu va gui len.
 *   open      Dang lap phieu, chon phu tung                       (moi nguoi sua duoc)
 *   pending   Da gui duyet, cho CHU GARA duyet                   (chu/ke toan con sua gia duoc)
 *   approved  Chu da duyet, cho KE TOAN kiem ton kho & xuat kho
 *   done      Ke toan da xuat kho + ghi cong no
 *   rejected  Chu tra lai (co ly do)npm -> tho sua roi gui duyet lai
 *   cancelled Da huy
 */
export const repairsRouter = Router();
repairsRouter.use(requireAuth);

const STATUSES = ['open', 'pending', 'approved', 'rejected', 'done', 'cancelled'];
const now = () => new Date().toLocaleString('sv-SE').slice(0, 19); // YYYY-MM-DD HH:mm:ss gio may
const isMgr = (u) => u.role === 'owner' || u.role === 'accountant';

// null = phu tung chi co trong bang gia, chua tung nhap kho -> khong theo doi ton
function stockOf(partId) {
  return get(
    "SELECT SUM(CASE WHEN type='IN' THEN qty ELSE -qty END) AS v FROM real_stock WHERE part_id = ?", partId,
  ).v;
}

function loadOrder(id) {
  const o = get(
    `SELECT ro.*, pa.name AS customer_name, pa.walk_in, pa.phone AS customer_phone,
       COALESCE(m.name, u.full_name) AS assigned_name, c.full_name AS created_name,
       a.full_name AS approved_name, d.full_name AS completed_name
     FROM repair_orders ro JOIN partners pa ON pa.id = ro.customer_id
     LEFT JOIN mechanics m ON m.id = ro.mechanic_id
     LEFT JOIN users u ON u.id = ro.assigned_to
     LEFT JOIN users c ON c.id = ro.created_by
     LEFT JOIN users a ON a.id = ro.approved_by
     LEFT JOIN users d ON d.id = ro.completed_by
     WHERE ro.id = ?`, id,
  );
  if (!o) throw new HttpError(404, 'Không tìm thấy phiếu sửa chữa');
  o.items = all(
    `SELECT ri.*, p.code AS part_code, p.name AS part_name, p.unit
     FROM repair_items ri LEFT JOIN parts p ON p.id = ri.part_id WHERE ri.order_id = ? ORDER BY ri.id`, id,
  );
  // Ton kho hien tai cua tung phu tung (de thoi/ke toan kiem tra). Phieu da xuat thi ton da tru roi.
  for (const it of o.items) if (it.part_id) it.stock = stockOf(it.part_id);
  o.subtotal = o.items.reduce((s, i) => s + i.qty * i.unit_price, 0);
  o.vat = Math.round((o.subtotal * o.vat_rate) / 100);
  o.total = o.subtotal + o.vat; // so tien khach phai tra, da gom thue GTGT
  // Cac lan thu tien cua phieu (tu so quy)
  o.payments = all(
    `SELECT ce.id, ce.code, ce.entry_date, ce.amount, ce.method, ce.description, u.full_name AS created_name
     FROM cash_entries ce LEFT JOIN users u ON u.id = ce.created_by
     WHERE ce.repair_order_id = ? AND ce.type = 'IN' ORDER BY ce.entry_date, ce.id`, id,
  );
  o.paid = o.payments.reduce((s, p) => s + p.amount, 0);
  o.remaining = Math.max(0, Math.round((o.total - o.paid) * 100) / 100);
  return o;
}

repairsRouter.get('/counts', (_req, res) => {
  const rows = all('SELECT status, COUNT(*) AS n FROM repair_orders GROUP BY status');
  res.json(Object.fromEntries(STATUSES.map((s) => [s, rows.find((r) => r.status === s)?.n || 0])));
});

repairsRouter.get('/', (req, res) => {
  const like = `%${str(req.query.q, 'Từ khóa')}%`;
  const status = STATUSES.includes(req.query.status) ? req.query.status : null;
  res.json(all(
    `SELECT ro.id, ro.code, ro.plate, ro.car_model, ro.status, ro.received_at, ro.submitted_at, ro.completed_at,
       pa.name AS customer_name, COALESCE(m.name, u.full_name) AS assigned_name, c.full_name AS created_name,
       COALESCE((SELECT SUM(qty * unit_price) + ROUND(SUM(qty * unit_price) * ro.vat_rate / 100) FROM repair_items WHERE order_id = ro.id), 0) AS total,
       (SELECT COUNT(*) FROM repair_items WHERE order_id = ro.id AND kind = 'part') AS part_lines,
       COALESCE((SELECT SUM(amount) FROM cash_entries WHERE repair_order_id = ro.id AND type = 'IN'), 0) AS paid
     FROM repair_orders ro JOIN partners pa ON pa.id = ro.customer_id
     LEFT JOIN mechanics m ON m.id = ro.mechanic_id
     LEFT JOIN users u ON u.id = ro.assigned_to
     LEFT JOIN users c ON c.id = ro.created_by
     WHERE (ro.code LIKE ? OR ro.plate LIKE ? OR pa.name LIKE ? OR ro.car_model LIKE ?)
       AND (? IS NULL OR ro.status = ?)
     ORDER BY ro.id DESC LIMIT 500`,
    like, like, like, like, status, status,
  ));
});

repairsRouter.get('/:id', (req, res) => res.json(loadOrder(idParam(req.params.id))));

// ----- Hoa don (in / xuat Excel) -----
function invoiceData(id) {
  const o = loadOrder(id);
  if (o.status === 'cancelled') throw new HttpError(400, 'Phiếu đã hủy, không xuất hóa đơn');
  const customer = get('SELECT name, phone, address FROM partners WHERE id = ?', o.customer_id);
  return { ...o, customer, garage: getSettings(), total_words: moneyWords(o.total), remaining_words: moneyWords(o.remaining) };
}

repairsRouter.get('/:id/invoice', (req, res) => res.json(invoiceData(idParam(req.params.id))));

repairsRouter.get('/:id/invoice.xlsx', async (req, res) => {
  const inv = invoiceData(idParam(req.params.id));
  const buf = await invoiceWorkbook(inv);
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition',
    `attachment; filename="invoice.xlsx"; filename*=UTF-8''${encodeURIComponent(`Phiếu sửa chữa ${inv.code}${inv.plate ? ' ' + inv.plate : ''}.xlsx`)}`);
  res.send(Buffer.from(buf));
});

// Ghi phieu vao file so phieu sua chua (cai trong Thong tin gara) thay vi tai file moi: moi phieu 2 sheet (CÓ V, KHÔNG V)
repairsRouter.post('/:id/to-file', allow('owner', 'accountant'), async (req, res) => {
  const inv = invoiceData(idParam(req.params.id));
  const book = inv.garage.invoice_book_path;
  if (!book) throw new HttpError(400, 'Chưa cài đường dẫn file phiếu sửa chữa (Thông tin gara)');
  const base = `${inv.code}${inv.plate ? ' ' + inv.plate.replace(/ - /g, '-') : ''}`.replace(/[\\/?*[\]:]/g, '-');
  const sheetNames = INVOICE_SHEETS.map((s) => `${base.slice(0, 30 - s.length)} ${s}`); // ten sheet toi da 31 ky tu
  const r = await updateExcelFile(
    { action: 'invoice', path: book, sheetNames },
    { tempFile: Buffer.from(await invoiceWorkbook(inv)) },
  );
  res.json({ ...r, path: book });
});

// ----- Thu tien cua phieu: ghi so quy (thu) + phat sinh Co cong no khach -----
repairsRouter.post('/:id/pay', allow('owner', 'accountant'), (req, res) => {
  const o = loadOrder(idParam(req.params.id));
  if (o.status === 'cancelled') throw new HttpError(400, 'Phiếu đã hủy');
  const amount = num(req.body?.amount, 'Số tiền', { min: 0, required: true });
  if (amount > o.remaining + 0.005 && !req.body?.allow_over) {
    throw new HttpError(400, `Số tiền lớn hơn số còn phải thu (${o.remaining.toLocaleString('vi-VN')})`);
  }
  createCash({
    type: 'IN', category: 'customer', method: req.body?.method, amount,
    entry_date: req.body?.entry_date, partner_id: o.customer_id, repair_order_id: o.id,
    person: req.body?.person || o.customer_name,
    description: str(req.body?.description, 'Diễn giải') || `Thu tiền phiếu sửa chữa ${o.code}${o.plate ? ' – ' + o.plate : ''}`,
  }, req.user.id);
  res.status(201).json(loadOrder(o.id));
});

function nextCode() {
  const ym = today().slice(2, 7).replace('-', '');
  const last = get('SELECT code FROM repair_orders WHERE code LIKE ? ORDER BY code DESC LIMIT 1', `SC${ym}-%`);
  const n = last ? Number(last.code.split('-')[1]) + 1 : 1;
  return `SC${ym}-${String(n).padStart(3, '0')}`;
}

function mechanicParam(v) {
  if (!v) return null;
  const id = idParam(v);
  if (!get('SELECT id FROM mechanics WHERE id = ?', id)) throw new HttpError(400, 'Thợ phụ trách không tồn tại');
  return id;
}

function orderBody(b) {
  const customerId = idParam(b.customer_id);
  if (!get('SELECT id FROM partners WHERE id = ?', customerId)) throw new HttpError(400, 'Khách hàng không tồn tại');
  const items = (Array.isArray(b.items) ? b.items : []).map((it, i) => {
    const kind = it.kind === 'part' ? 'part' : 'labor';
    let partId = null;
    let description = str(it.description, `Dòng ${i + 1}: nội dung`);
    if (kind === 'part') {
      const p = get("SELECT id, name FROM parts WHERE id = ? AND kind = 'part'", idParam(it.part_id));
      if (!p) throw new HttpError(400, `Dòng ${i + 1}: phụ tùng không tồn tại`);
      partId = p.id;
      description ||= p.name;
    } else if (!description) throw new HttpError(400, `Dòng ${i + 1}: thiếu nội dung công việc`);
    return {
      kind, part_id: partId, description,
      qty: num(it.qty, `Dòng ${i + 1}: số lượng`, { min: 0.0001, required: true }),
      unit_price: num(it.unit_price, `Dòng ${i + 1}: đơn giá`, { min: 0 }),
      note: str(it.note, `Dòng ${i + 1}: ghi chú`, { max: 200 }),
    };
  });
  return {
    customer_id: customerId,
    plate: normPlate(str(b.plate, 'Biển số', { max: 30 })),
    car_model: str(b.car_model, 'Loại xe', { max: 100 }),
    odometer: str(b.odometer, 'Số km', { max: 30 }),
    received_at: isoDate(b.received_at, 'Ngày nhận xe') || today(),
    assigned_to: b.assigned_to ? idParam(b.assigned_to) : null,
    mechanic_id: mechanicParam(b.mechanic_id),
    note: str(b.note, 'Ghi chú', { max: 2000 }),
    items,
  };
}

function saveItems(orderId, items) {
  run('DELETE FROM repair_items WHERE order_id = ?', orderId);
  for (const it of items) {
    run(
      'INSERT INTO repair_items (order_id, kind, part_id, description, qty, unit_price, note) VALUES (?, ?, ?, ?, ?, ?, ?)',
      orderId, it.kind, it.part_id, it.description, it.qty, it.unit_price, it.note,
    );
  }
}

function saveOrder(id, o) {
  run(
    `UPDATE repair_orders SET customer_id=?, plate=?, car_model=?, odometer=?, received_at=?, assigned_to=?, mechanic_id=?, note=? WHERE id=?`,
    o.customer_id, o.plate, o.car_model, o.odometer, o.received_at, o.assigned_to, o.mechanic_id, o.note, id,
  );
  saveItems(id, o.items);
  upsertVehicle(o.customer_id, o.plate, o.car_model);
}

/** Ai duoc sua phieu o trang thai nao */
function assertEditable(order, user) {
  if (order.status === 'open' || order.status === 'rejected') return;
  if ((order.status === 'pending' || order.status === 'approved') && isMgr(user)) return; // chu/ke toan sua truc tiep
  const msg = {
    pending: 'Phiếu đang chờ chủ gara duyệt, không thể sửa',
    approved: 'Phiếu đã được duyệt, không thể sửa',
    done: 'Phiếu đã xuất kho, không thể sửa',
    cancelled: 'Phiếu đã hủy',
  }[order.status];
  throw new HttpError(400, msg || 'Không thể sửa phiếu');
}

function setStatus(id, from, to, extra = '', ...params) {
  const r = run(`UPDATE repair_orders SET status = ?${extra} WHERE id = ? AND status IN (${from.map(() => '?').join(',')})`,
    to, ...params, id, ...from);
  if (!r.changes) throw new HttpError(409, 'Trạng thái phiếu đã thay đổi, hãy tải lại trang');
}

// ----- Lap phieu -----
repairsRouter.post('/', (req, res) => {
  const o = orderBody(req.body);
  const submit = req.body.submit === true;
  if (submit && !o.items.length) throw new HttpError(400, 'Phiếu chưa có hạng mục nào');
  const id = tx(() => {
    const r = run(
      `INSERT INTO repair_orders (code, customer_id, plate, car_model, odometer, status, received_at, submitted_at, assigned_to, mechanic_id, note, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      nextCode(), o.customer_id, o.plate, o.car_model, o.odometer, submit ? 'pending' : 'open', o.received_at,
      submit ? now() : null, o.assigned_to, o.mechanic_id, o.note, req.user.id,
    );
    const id = Number(r.lastInsertRowid);
    saveItems(id, o.items);
    upsertVehicle(o.customer_id, o.plate, o.car_model);
    return id;
  });
  res.status(201).json(loadOrder(id));
});

repairsRouter.put('/:id', (req, res) => {
  const id = idParam(req.params.id);
  assertEditable(loadOrder(id), req.user);
  const o = orderBody(req.body);
  tx(() => saveOrder(id, o));
  res.json(loadOrder(id));
});

// ----- Tho gui duyet (co the kem noi dung moi nhat cua phieu) -----
repairsRouter.post('/:id/submit', (req, res) => {
  const id = idParam(req.params.id);
  const cur = loadOrder(id);
  if (cur.status !== 'open' && cur.status !== 'rejected') throw new HttpError(400, 'Chỉ gửi duyệt được phiếu đang lập hoặc bị từ chối');
  tx(() => {
    if (req.body?.customer_id) saveOrder(id, orderBody(req.body));
    const n = get('SELECT COUNT(*) AS n FROM repair_items WHERE order_id = ?', id).n;
    if (!n) throw new HttpError(400, 'Phiếu chưa có hạng mục nào');
    setStatus(id, ['open', 'rejected'], 'pending', ", submitted_at = ?, reject_reason = ''", now());
  });
  res.json(loadOrder(id));
});

// ----- Chu gara duyet / tu choi -----
repairsRouter.post('/:id/approve', allow('owner'), (req, res) => {
  const id = idParam(req.params.id);
  if (loadOrder(id).status !== 'pending') throw new HttpError(400, 'Chỉ duyệt được phiếu đang chờ duyệt');
  setStatus(id, ['pending'], 'approved', ', approved_by = ?, approved_at = ?', req.user.id, now());
  res.json(loadOrder(id));
});

repairsRouter.post('/:id/reject', allow('owner'), (req, res) => {
  const id = idParam(req.params.id);
  if (!['pending', 'approved'].includes(loadOrder(id).status)) throw new HttpError(400, 'Chỉ từ chối được phiếu đang chờ duyệt hoặc đã duyệt');
  const reason = str(req.body?.reason, 'Lý do', { required: true, max: 1000 });
  setStatus(id, ['pending', 'approved'], 'rejected', ', reject_reason = ?, approved_by = NULL, approved_at = NULL', reason);
  res.json(loadOrder(id));
});

// ----- Chu gara/ke toan hoan tat phieu: xuat kho + ghi cong no ngay (khong can qua buoc duyet) -----
const FINALIZABLE = ['open', 'rejected', 'pending', 'approved'];
repairsRouter.post('/:id/complete', allow('owner', 'accountant'), (req, res) => {
  const id = idParam(req.params.id);
  if (!FINALIZABLE.includes(loadOrder(id).status)) throw new HttpError(400, 'Phiếu đã hoàn thành hoặc đã hủy');
  // Luu noi dung moi nhat cua phieu (neu gui kem) truoc khi xuat kho
  if (req.body?.customer_id) {
    const body = orderBody(req.body);
    tx(() => saveOrder(id, body));
  }
  const o = loadOrder(id);
  if (!o.items.length) throw new HttpError(400, 'Phiếu chưa có hạng mục nào');
  const date = isoDate(req.body?.completed_at, 'Ngày xuất kho') || today();

  // Gop so luong theo phu tung de kiem tra ton
  const need = new Map();
  for (const it of o.items) if (it.kind === 'part') need.set(it.part_id, (need.get(it.part_id) || 0) + it.qty);
  const short = [...need].map(([pid, q]) => ({ pid, q, stock: stockOf(pid) })).filter((x) => x.stock !== null && x.stock < x.q);
  if (short.length && !req.body?.force) {
    const names = short.map((x) => {
      const it = o.items.find((i) => i.part_id === x.pid);
      return `${it.part_name}: tồn ${x.stock}, cần ${x.q}`;
    });
    throw new HttpError(409, `Không đủ tồn kho — ${names.join('; ')}`);
  }

  tx(() => {
    for (const it of o.items) {
      if (it.kind === 'part') {
        run(
          `INSERT INTO stock_moves (type, move_date, invoice_no, partner_id, part_id, qty, unit_price, note, repair_order_id, created_by)
           VALUES ('OUT', ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          date, o.code, o.customer_id, it.part_id, it.qty, it.unit_price, `Phiếu sửa chữa ${o.code}`, id, req.user.id,
        );
      }
      run(
        `INSERT INTO ledger (partner_id, entry_date, description, qty, unit_price, debit, source, repair_order_id, created_by)
         VALUES (?, ?, ?, ?, ?, ?, 'repair', ?, ?)`,
        o.customer_id, date, `[${o.code}${o.plate ? ' ' + o.plate : ''}] ${it.description}`,
        it.qty, it.unit_price, it.qty * it.unit_price, id, req.user.id,
      );
    }
    if (o.vat > 0) {
      run(
        `INSERT INTO ledger (partner_id, entry_date, description, qty, unit_price, debit, source, repair_order_id, created_by)
         VALUES (?, ?, ?, 1, ?, ?, 'repair', ?, ?)`,
        o.customer_id, date, `[${o.code}${o.plate ? ' ' + o.plate : ''}] Thuế GTGT ${o.vat_rate}%`, o.vat, o.vat, id, req.user.id,
      );
    }
    setStatus(id, FINALIZABLE, 'done',
      ", completed_at = ?, completed_by = ?, reject_reason = '', approved_by = COALESCE(approved_by, ?), approved_at = COALESCE(approved_at, ?)",
      date, req.user.id, req.user.id, now());
  });
  res.json(loadOrder(id));
});

// Mo lai phieu da xuat kho: hoan kho + xoa cong no, quay ve "dang lap" de sua tiep
repairsRouter.post('/:id/reopen', allow('owner', 'accountant'), (req, res) => {
  const id = idParam(req.params.id);
  const o = loadOrder(id);
  if (o.status !== 'done' && o.status !== 'cancelled') throw new HttpError(400, 'Chỉ mở lại được phiếu đã xuất kho hoặc đã hủy');
  tx(() => {
    run('DELETE FROM ledger WHERE repair_order_id = ?', id);
    run('DELETE FROM stock_moves WHERE repair_order_id = ?', id);
    run('UPDATE repair_orders SET status=?, completed_at=NULL, completed_by=NULL, vat_rate=8 WHERE id=?', 'open', id);
  });
  res.json(loadOrder(id));
});

repairsRouter.post('/:id/cancel', (req, res) => {
  const id = idParam(req.params.id);
  const o = loadOrder(id);
  if (o.status === 'done') throw new HttpError(400, 'Phiếu đã xuất kho — cần mở lại trước khi hủy');
  if (!isMgr(req.user) && !['open', 'rejected'].includes(o.status)) {
    throw new HttpError(403, 'Phiếu đã gửi duyệt, chỉ chủ gara/kế toán được hủy');
  }
  setStatus(id, ['open', 'pending', 'approved', 'rejected'], 'cancelled');
  res.json(loadOrder(id));
});

repairsRouter.delete('/:id', allow('owner', 'accountant'), (req, res) => {
  const id = idParam(req.params.id);
  const o = loadOrder(id);
  if (o.status === 'done') throw new HttpError(400, 'Phiếu đã xuất kho — cần mở lại trước khi xóa');
  run('DELETE FROM repair_orders WHERE id = ?', id);
  res.json({ ok: true });
});
