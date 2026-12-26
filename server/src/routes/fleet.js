import { Router } from 'express';
import multer from 'multer';
import { all, get, run, tx } from '../db.js';
import { HttpError, allow, requireAuth } from '../auth.js';
import { idParam, normPlate, plateKey, str } from '../util.js';
import { getSettings } from '../settings.js';
import { fleetWorkbook, parseFleetWorkbook, unitName } from '../excel/fleet.js';
import { cleanXlsxPath, updateExcelFile } from '../excel/office.js';

// ================= Tho sua chua (ten de phan cong, khong dang nhap) =================
export const mechanicsRouter = Router();
mechanicsRouter.use(requireAuth);

mechanicsRouter.get('/', (req, res) => {
  const withInactive = req.query.all === '1';
  res.json(all(`SELECT * FROM mechanics ${withInactive ? '' : 'WHERE active = 1'} ORDER BY active DESC, name`));
});

mechanicsRouter.post('/', allow('owner'), (req, res) => {
  const name = str(req.body?.name, 'Tên thợ', { required: true, max: 100 });
  if (get('SELECT id FROM mechanics WHERE name = ?', name)) throw new HttpError(400, `Thợ "${name}" đã có`);
  const r = run('INSERT INTO mechanics (name) VALUES (?)', name);
  res.status(201).json(get('SELECT * FROM mechanics WHERE id = ?', Number(r.lastInsertRowid)));
});

mechanicsRouter.put('/:id', allow('owner'), (req, res) => {
  const id = idParam(req.params.id);
  const cur = get('SELECT * FROM mechanics WHERE id = ?', id);
  if (!cur) throw new HttpError(404, 'Không tìm thấy thợ');
  const name = req.body?.name !== undefined ? str(req.body.name, 'Tên thợ', { required: true, max: 100 }) : cur.name;
  if (get('SELECT id FROM mechanics WHERE name = ? AND id <> ?', name, id)) throw new HttpError(400, `Thợ "${name}" đã có`);
  const active = req.body?.active !== undefined ? (req.body.active ? 1 : 0) : cur.active;
  run('UPDATE mechanics SET name = ?, active = ? WHERE id = ?', name, active, id);
  res.json(get('SELECT * FROM mechanics WHERE id = ?', id));
});

// ================= Xe cua khach + lich su sua chua =================
export const fleetRouter = Router();
fleetRouter.use(requireAuth);

/** Them xe cho khach neu chua co (goi khi luu phieu sua chua) */
export function upsertVehicle(partnerId, plate, carModel = '') {
  const key = plateKey(plate);
  if (!key) return;
  const cur = get('SELECT id, car_model FROM vehicles WHERE partner_id = ? AND plate_key = ?', partnerId, key);
  if (!cur) run('INSERT INTO vehicles (partner_id, plate, plate_key, car_model) VALUES (?, ?, ?, ?)', partnerId, normPlate(plate), key, carModel || '');
  else if (carModel && !cur.car_model) run('UPDATE vehicles SET car_model = ? WHERE id = ?', carModel, cur.id);
}

function partnerOf(id) {
  const p = get('SELECT * FROM partners WHERE id = ?', id);
  if (!p) throw new HttpError(404, 'Không tìm thấy khách hàng');
  return p;
}

/** Cac lan sua (lich su cu + phieu trong phan mem) cua khach, theo tung xe */
function visitsByPlate(partnerId, onlyKey = null) {
  const map = new Map(); // plate_key -> { plate, visits: [] }
  const bucket = (plate) => {
    const key = plateKey(plate);
    if (!map.has(key)) map.set(key, { plate: normPlate(plate), plate_key: key, visits: [] });
    return map.get(key);
  };
  for (const v of all('SELECT plate, plate_key FROM vehicles WHERE partner_id = ? ORDER BY plate', partnerId)) {
    if (!onlyKey || v.plate_key === onlyKey) bucket(v.plate);
  }

  // Lich su cu: gom theo (bien so, ngay) giu thu tu trong file
  const hist = all(
    `SELECT * FROM vehicle_history WHERE partner_id = ? ${onlyKey ? 'AND plate_key = ?' : ''} ORDER BY plate_key, sort`,
    ...(onlyKey ? [partnerId, onlyKey] : [partnerId]),
  );
  let last = null;
  for (const h of hist) {
    const b = bucket(h.plate);
    if (!last || last.b !== b || last.date !== h.entry_date) {
      last = { b, date: h.entry_date, visit: { date: h.entry_date, source: 'old', lines: [] } };
      b.visits.push(last.visit);
    }
    last.visit.lines.push({ description: h.description, qty: h.qty, unit_price: h.unit_price, amount: h.amount, note: h.note });
  }

  // Phieu sua chua trong phan mem (tru phieu huy)
  const orders = all(
    `SELECT ro.id, ro.code, ro.plate, ro.status, ro.received_at, ro.completed_at, m.name AS mechanic_name
     FROM repair_orders ro LEFT JOIN mechanics m ON m.id = ro.mechanic_id
     WHERE ro.customer_id = ? AND ro.status <> 'cancelled' AND ro.plate <> '' ORDER BY ro.received_at, ro.id`, partnerId,
  );
  for (const o of orders) {
    if (onlyKey && plateKey(o.plate) !== onlyKey) continue;
    const items = all('SELECT * FROM repair_items WHERE order_id = ? ORDER BY id', o.id);
    if (!items.length) continue;
    bucket(o.plate).visits.push({
      date: (o.completed_at || o.received_at || '').slice(0, 10),
      source: 'app', order_id: o.id, code: o.code, status: o.status,
      lines: items.map((it, k) => ({
        description: it.description, qty: it.qty, unit_price: it.unit_price, amount: it.qty * it.unit_price,
        note: [k === 0 && o.mechanic_name ? o.mechanic_name : '', it.note].filter(Boolean).join(' · '),
      })),
    });
  }
  for (const b of map.values()) b.visits.sort((x, y) => String(x.date || '').localeCompare(String(y.date || '')));
  return [...map.values()];
}

// Danh sach xe cua khach (cho o chon bien so khi lap phieu)
fleetRouter.get('/:partnerId/vehicles', (req, res) => {
  const pid = idParam(req.params.partnerId);
  const rows = all('SELECT id, plate, plate_key, car_model FROM vehicles WHERE partner_id = ? ORDER BY plate', pid);
  const stat = new Map(all(
    `SELECT plate_key, COUNT(DISTINCT COALESCE(entry_date, '')) AS visits, MAX(entry_date) AS last_date
     FROM vehicle_history WHERE partner_id = ? GROUP BY plate_key`, pid,
  ).map((s) => [s.plate_key, s]));
  for (const o of all("SELECT plate, received_at FROM repair_orders WHERE customer_id = ? AND status <> 'cancelled'", pid)) {
    const k = plateKey(o.plate);
    const s = stat.get(k) || { visits: 0, last_date: null };
    s.visits += 1;
    if (!s.last_date || o.received_at > s.last_date) s.last_date = o.received_at;
    stat.set(k, s);
  }
  res.json(rows.map((v) => ({ ...v, visits: stat.get(v.plate_key)?.visits || 0, last_date: stat.get(v.plate_key)?.last_date || null })));
});

// Lich su sua chua cua 1 xe
fleetRouter.get('/:partnerId/history', (req, res) => {
  const pid = idParam(req.params.partnerId);
  const key = plateKey(req.query.plate);
  if (!key) return res.json(null);
  const v = visitsByPlate(pid, key)[0] || null;
  if (v && req.user.role === 'staff') for (const vi of v.visits) for (const ln of vi.lines) { delete ln.unit_price; delete ln.amount; }
  res.json(v);
});

// Xuat file tong hop: moi xe 1 sheet (giong mau "NHAT HONG TONG HOP")
fleetRouter.get('/:partnerId/summary.xlsx', allow('owner', 'accountant'), async (req, res) => {
  const partner = partnerOf(idParam(req.params.partnerId));
  const vehicles = visitsByPlate(partner.id).filter((v) => v.visits.length || req.query.empty === '1');
  const buf = await fleetWorkbook({ garage: getSettings(), partner, vehicles });
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition',
    `attachment; filename="tong-hop.xlsx"; filename*=UTF-8''${encodeURIComponent(`${partner.name} - TỔNG HỢP.xlsx`)}`);
  res.send(Buffer.from(buf));
});

// ----- Cap nhat thang vao file tong hop cua khach (khong tao file moi) -----
fleetRouter.put('/:partnerId/summary-path', allow('owner', 'accountant'), (req, res) => {
  const partner = partnerOf(idParam(req.params.partnerId));
  const p = cleanXlsxPath(req.body?.path, { mustExist: true });
  run('UPDATE partners SET summary_path = ? WHERE id = ?', p, partner.id);
  res.json({ summary_path: p });
});

/** Cac dong cua 1 phieu theo dang file tong hop: [ngay, bien, don vi, noi dung, SL, don gia, ghi chu] */
function orderRows(o, unit) {
  const items = all('SELECT * FROM repair_items WHERE order_id = ? ORDER BY id', o.id);
  const date = (o.completed_at || o.received_at || '').slice(0, 10) || null;
  return items.map((it, k) => [
    k === 0 ? date : null,
    k === 0 ? o.plate : null,
    k === 0 ? unit : null,
    it.description,
    it.qty,
    it.unit_price,
    // Ma phieu o dong dau de lan sau nhan ra phieu da co trong file (khong ghi trung)
    [k === 0 ? o.code : '', k === 0 ? o.mechanic_name : '', it.note].filter(Boolean).join(' · '),
  ]);
}

// body.order_id: ghi 1 phieu (thay neu da co); khong co: ghi tat ca phieu hoan thanh chua co trong file
fleetRouter.post('/:partnerId/to-file', allow('owner', 'accountant'), async (req, res) => {
  const partner = partnerOf(idParam(req.params.partnerId));
  if (!partner.summary_path) throw new HttpError(400, 'Khách này chưa cài đường dẫn file tổng hợp');
  const one = req.body?.order_id ? idParam(req.body.order_id) : null;
  const orders = all(
    `SELECT ro.*, m.name AS mechanic_name FROM repair_orders ro LEFT JOIN mechanics m ON m.id = ro.mechanic_id
     WHERE ro.customer_id = ? AND ro.plate <> '' AND ${one ? "ro.id = ? AND ro.status <> 'cancelled'" : "ro.status = 'done'"}
     ORDER BY COALESCE(ro.completed_at, ro.received_at), ro.id`,
    ...(one ? [partner.id, one] : [partner.id]),
  );
  const unit = unitName(partner.name);
  const list = orders
    .map((o) => ({ code: o.code, plateKey: plateKey(o.plate), plateSheet: normPlate(o.plate).slice(0, 31), replace: !!one, rows: orderRows(o, unit) }))
    .filter((o) => o.rows.length && o.plateKey);
  if (!list.length) return res.json({ ok: true, added: [], skipped: ['Không có phiếu nào để ghi'], path: partner.summary_path });
  // File mau chua sheet trong cho cac xe (dung khi file chua co sheet bien so do)
  const plates = [...new Map(list.map((o) => [o.plateKey, { plate: o.plateSheet, visits: [] }])).values()];
  const template = Buffer.from(await fleetWorkbook({ garage: getSettings(), partner, vehicles: plates }));
  const r = await updateExcelFile({ action: 'summary', path: partner.summary_path, orders: list }, { templateFile: template });
  res.json({ ...r, path: partner.summary_path });
});

// Nhap file tong hop cu: them bien so + lich su sua chua cu (nhap lai se thay the lich su cu da nhap truoc do)
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 20 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => cb(null, /\.xlsx$/i.test(file.originalname)),
});

fleetRouter.post('/:partnerId/import', allow('owner', 'accountant'), upload.single('file'), async (req, res) => {
  const partner = partnerOf(idParam(req.params.partnerId));
  if (!req.file) throw new HttpError(400, 'Hãy chọn file Excel (.xlsx)');
  let parsed;
  try {
    parsed = await parseFleetWorkbook(req.file.buffer);
  } catch {
    throw new HttpError(400, 'Không đọc được file Excel');
  }
  if (!parsed.vehicles.length) throw new HttpError(400, 'File không có sheet biển số nào');
  let lines = 0;
  let newPlates = 0;
  tx(() => {
    run('DELETE FROM vehicle_history WHERE partner_id = ?', partner.id);
    for (const v of parsed.vehicles) {
      const key = plateKey(v.plate);
      if (!get('SELECT id FROM vehicles WHERE partner_id = ? AND plate_key = ?', partner.id, key)) newPlates++;
      upsertVehicle(partner.id, v.plate);
      v.rows.forEach((r, i) => {
        run(
          `INSERT INTO vehicle_history (partner_id, plate, plate_key, entry_date, description, qty, unit_price, amount, note, sort)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          partner.id, v.plate, key, r.entry_date, r.description.slice(0, 500), r.qty, r.unit_price, r.amount, r.note.slice(0, 500), i,
        );
        lines++;
      });
    }
  });
  res.json({ plates: parsed.vehicles.length, new_plates: newPlates, lines, skipped: parsed.skipped });
});
