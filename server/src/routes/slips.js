import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Router } from 'express';
import multer from 'multer';
import { HttpError, allow, requireAuth } from '../auth.js';
import { DATA_DIR, all, get, run } from '../db.js';
import { getSettings } from '../settings.js';
import { idParam, isoDate, normPlate, num, str, toISODate } from '../util.js';
import { readSlip } from '../docs/slip-image.js';
import { slipsDetailWorkbook, slipsWorkbook } from '../excel/slips.js';

// Tong hop tu anh: anh phieu sua chua cua co so khac gui -> moi anh 1 dong (ngay, nha xe, bien so, tong tien) -> file Excel moi nha xe 1 sheet.
// Chi la giay to, khong dung toi phieu / kho / cong no cua phan mem
export const slipsRouter = Router();
slipsRouter.use(requireAuth, allow('owner', 'accountant'));

const DIR = path.join(DATA_DIR, 'anh-phieu');
const TYPES = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/bmp': 'bmp' };
const FIELDS = ['date', 'fleet', 'plate', 'total', 'items'];
const WALK_IN = 'KHÁCH LẺ';

const bare = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[đĐ]/g, 'd').toLowerCase();
/** "HẠ LONG - STAR" = "Hạ Long Star." */
const fleetKey = (s) => bare(s).replace(/[^a-z0-9]/g, '');
const cleanFleet = (s) => String(s || '').normalize('NFC').replace(/^\s*nhà xe\s+/i, '').replace(/[\s.,:;]+$/, '').replace(/\s+/g, ' ').trim().toUpperCase();

function distance(a, b) {
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[b.length];
}

/** Ten nha xe da biet: cac anh da duoc nguoi dung kiem tra + danh sach khach hang */
function knownFleets() {
  const m = new Map();
  for (const r of all("SELECT fleet AS name FROM slips WHERE fleet <> '' AND unsure = '' ORDER BY id DESC")) if (!m.has(fleetKey(r.name))) m.set(fleetKey(r.name), r.name);
  for (const r of all("SELECT name FROM partners WHERE walk_in = 0 AND kind <> 'supplier'")) if (!m.has(fleetKey(r.name))) m.set(fleetKey(r.name), cleanFleet(r.name));
  return m;
}

/** Ten doc tu anh hay sai dau -> lay cach viet da biet. sure = trung khop, khong thi de nguoi dung nhin lai */
function matchFleet(name) {
  const clean = cleanFleet(name);
  const key = fleetKey(clean);
  if (!key) return { fleet: '', sure: true };
  const known = knownFleets();
  if (known.has(key)) return { fleet: known.get(key), sure: true };
  // Bo doc hay nham A thanh 4, O thanh 0
  const loose = (s) => s.replace(/4/g, 'a').replace(/0/g, 'o');
  const near = [...known].map(([k, n]) => ({ n, len: k.length, d: distance(loose(key), loose(k)) })).filter((x) => x.len >= 4 && x.d <= Math.floor(x.len * 0.3)).sort((a, b) => a.d - b.d);
  return { fleet: near.length && (near.length === 1 || near[0].d < near[1].d) ? near[0].n : clean, sure: false };
}

/** Chu doc duoc cua ten mon -> cach viet trong Bang gia ban neu khop (bo doc hay sai dau, dinh chu). sure = khop hoac cac luot doc giong nhau */
function nameMatcher() {
  const known = new Map();
  for (const { name } of all('SELECT name FROM parts')) {
    const n = name.normalize('NFC').trim();
    const k = fleetKey(n);
    if (k.length >= 3) known.set(k, [...(known.get(k) || []), n]);
  }
  const digits = (s) => s.replace(/\D/g, '');
  return (names) => {
    const list = names.map((n) => n.normalize('NFC'));
    for (const n of list) if (known.get(fleetKey(n))?.some((k) => k.toLowerCase() === n.toLowerCase())) return { name: n, sure: true };
    for (const n of list) {
      const ks = known.get(fleetKey(n));
      if (ks) return { name: [...ks].sort((a, b) => distance(a.toLowerCase(), n.toLowerCase()) - distance(b.toLowerCase(), n.toLowerCase()))[0], sure: true };
    }
    const times = (n) => list.filter((x) => x === n).length;
    const top = [...list].sort((a, b) => times(b) - times(a))[0];
    const key = fleetKey(top);
    const max = Math.floor(key.length * 0.12);
    const near = max ? [...known].filter(([k]) => Math.abs(k.length - key.length) <= max && digits(k) === digits(key)).map(([k, ks]) => ({ n: ks[0], d: distance(k, key) })).filter((x) => x.d <= max).sort((a, b) => a.d - b.d) : [];
    if (near.length && times(top) < 2) return { name: near[0].n, sure: false };
    return { name: top, sure: times(top) >= 2 };
  };
}

function itemsFrom(read) {
  const match = nameMatcher();
  let sure = true;
  const items = read.items.map(({ names, qty, price, amount }) => {
    const m = match(names);
    if (!m.sure) sure = false;
    return { name: m.name.charAt(0).toUpperCase() + m.name.slice(1), qty, price, amount };
  });
  return { items, sure };
}

const parseItems = (r) => (r.items ? JSON.parse(r.items) : null);
/** Tien chenh giua tong cua phieu va cac mon cong lai: { diff, label }; label '' = lech khong ro ly do */
function gap(items, total) {
  const sum = items.reduce((n, it) => n + (it.amount || 0), 0);
  const diff = (total || 0) - sum;
  const rate = sum && diff > 0 ? [8, 10, 5].find((p) => Math.abs((sum * p) / 100 - diff) <= 1) : 0;
  return { diff, label: rate ? `Thuế GTGT ${rate}%` : '' };
}
const adds = (items, total) => { const g = gap(items, total); return items.length > 0 && (!g.diff || !!g.label); };

const out = (r) => {
  const items = parseItems(r);
  return { ...r, items, gap: items ? gap(items, r.total) : null, unsure: r.unsure ? r.unsure.split(',') : [] };
};
const rowOf = (id) => {
  const r = get('SELECT * FROM slips WHERE id = ?', id);
  if (!r) throw new HttpError(404, 'Không tìm thấy phiếu này');
  return r;
};
const monthOf = (v) => {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(String(v || ''))) throw new HttpError(400, 'Hãy chọn tháng');
  return String(v);
};

// Phieu trong thang + phieu chua ro ngay (luon hien de khoi bi bo quen)
slipsRouter.get('/', (req, res) => {
  const rows = all("SELECT * FROM slips WHERE date LIKE ? OR date = '' ORDER BY date, id", `${monthOf(req.query.month)}-%`);
  res.json({ rows: rows.map(out), fleets: [...knownFleets().values()].sort((a, b) => a.localeCompare(b, 'vi')) });
});

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 20 * 1024 * 1024, files: 1 },
  fileFilter: (_req, file, cb) => (TYPES[file.mimetype] ? cb(null, true) : cb(new HttpError(400, 'Chỉ đọc được ảnh JPG, PNG, WEBP'))),
});

slipsRouter.post('/', upload.single('file'), async (req, res) => {
  if (!req.file) throw new HttpError(400, 'Hãy chọn ảnh phiếu');
  const hash = crypto.createHash('sha256').update(req.file.buffer).digest('hex');
  const same = () => get('SELECT * FROM slips WHERE hash = ?', hash);
  if (same()) return res.json({ duplicate: true, row: out(same()) });
  let s;
  try {
    s = await readSlip(req.file.buffer);
  } catch (e) {
    console.error('Doc anh phieu:', e);
    throw new HttpError(400, 'Không mở được ảnh này');
  }
  if (same()) return res.json({ duplicate: true, row: out(same()) }); // cung anh gui 2 lan lien tiep

  const unsure = new Set(s.unsure);
  const f = matchFleet(s.fleet);
  if (f.sure) unsure.delete('fleet'); else unsure.add('fleet');
  if (!f.fleet) unsure.add('fleet'); // khong thay ten: co the la khach le, cung co the doc sot
  const now = new Date();
  const old = new Date(now.getFullYear() - 1, now.getMonth(), now.getDate());
  if (s.date && (s.date > toISODate(now) || s.date < toISODate(old))) unsure.add('date');

  const { items, sure } = itemsFrom(s);
  if (!sure || !adds(items, s.total)) unsure.add('items');

  const image = `${hash.slice(0, 32)}.${TYPES[req.file.mimetype]}`;
  fs.mkdirSync(DIR, { recursive: true });
  fs.writeFileSync(path.join(DIR, image), req.file.buffer);
  const r = run('INSERT INTO slips (date, fleet, plate, total, unsure, image, hash, items, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
    s.date, f.fleet, s.plate, s.total, FIELDS.filter((k) => unsure.has(k)).join(','), image, hash, JSON.stringify(items), req.user.id);
  res.status(201).json({ duplicate: false, row: out(rowOf(Number(r.lastInsertRowid))) });
});

// Sua o nao thi o do coi nhu da kiem tra; ok = true: da nhin anh, tat ca deu dung
slipsRouter.put('/:id', (req, res) => {
  const cur = rowOf(idParam(req.params.id));
  const b = req.body || {};
  const v = {
    date: b.date === undefined ? cur.date : isoDate(b.date) || '',
    fleet: b.fleet === undefined ? cur.fleet : cleanFleet(str(b.fleet, 'Nhà xe', { max: 100 })),
    plate: b.plate === undefined ? cur.plate : normPlate(str(b.plate, 'Biển số', { max: 30 })),
    total: b.total === undefined ? cur.total : b.total === null || b.total === '' ? null : Math.round(num(b.total, 'Tổng tiền', { min: 0 })),
  };
  let items = parseItems(cur);
  if (b.items !== undefined) {
    if (!Array.isArray(b.items) || b.items.length > 200) throw new HttpError(400, 'Danh sách món không hợp lệ');
    const n = (x, f) => (x === null || x === undefined || x === '' ? null : num(x, f, { min: 0 }));
    items = b.items.map((it) => {
      const qty = n(it?.qty, 'Số lượng');
      const price = n(it?.price, 'Đơn giá');
      return { name: str(it?.name, 'Tên món', { max: 300 }), qty, price, amount: qty === null || price === null ? null : Math.round(qty * price) };
    });
  }
  let unsure = cur.unsure ? cur.unsure.split(',') : [];
  unsure = b.ok ? [] : unsure.filter((k) => b[k] === undefined);
  // O bat buoc con trong thi van phai nhac
  for (const k of ['date', 'plate', 'total']) if ((v[k] === '' || v[k] === null) && !unsure.includes(k)) unsure.push(k);
  // Sua mon / sua tong ma cong lai van khong khop thi nhac tiep
  if (!b.ok && items && (b.items !== undefined || b.total !== undefined) && !adds(items, v.total) && !unsure.includes('items')) unsure.push('items');
  run('UPDATE slips SET items = ?, date = ?, fleet = ?, plate = ?, total = ?, unsure = ? WHERE id = ?', items ? JSON.stringify(items) : null, v.date, v.fleet, v.plate, v.total, FIELDS.filter((k) => unsure.includes(k)).join(','), cur.id);
  res.json(out(rowOf(cur.id)));
});

// Phieu them tu truoc khi co ban day du: doc bo sung cac mon tu anh da luu, khong dung toi ngay / xe / tien da kiem tra
slipsRouter.post('/:id/items', async (req, res) => {
  const id = idParam(req.params.id);
  const cur = rowOf(id);
  if (cur.items) return res.json(out(cur));
  let got = { items: [], sure: false };
  try {
    got = itemsFrom(await readSlip(fs.readFileSync(path.join(DIR, path.basename(cur.image)))));
  } catch (e) {
    console.error('Doc chi tiet phieu:', e.message);
  }
  const now = rowOf(id); // trong luc doc anh co the da sua
  if (now.items) return res.json(out(now));
  const unsure = now.unsure ? now.unsure.split(',') : [];
  if (!got.sure || !adds(got.items, now.total)) unsure.push('items');
  run('UPDATE slips SET items = ?, unsure = ? WHERE id = ?', JSON.stringify(got.items), FIELDS.filter((k) => unsure.includes(k)).join(','), id);
  res.json(out(rowOf(id)));
});

slipsRouter.delete('/:id', (req, res) => {
  const cur = rowOf(idParam(req.params.id));
  run('DELETE FROM slips WHERE id = ?', cur.id);
  fs.rmSync(path.join(DIR, path.basename(cur.image)), { force: true });
  res.json({ ok: true });
});

slipsRouter.get('/:id/image', (req, res) => {
  const file = path.join(DIR, path.basename(rowOf(idParam(req.params.id)).image));
  if (!fs.existsSync(file)) throw new HttpError(404, 'Ảnh không còn trên máy này');
  res.setHeader('Cache-Control', 'private, max-age=86400');
  res.type(path.extname(file)).send(fs.readFileSync(file));
});

slipsRouter.post('/excel', async (req, res) => {
  const month = monthOf(req.body?.month);
  const rows = all('SELECT * FROM slips WHERE date LIKE ? ORDER BY date, id', `${month}-%`);
  if (!rows.length) throw new HttpError(400, 'Tháng này chưa có phiếu nào');
  const full = req.body?.full === true;
  if (full && rows.some((r) => !r.items)) throw new HttpError(400, 'Còn phiếu chưa đọc xong các món, đợi một chút rồi xuất lại');
  const miss = rows.filter((r) => !r.plate || r.total === null);
  if (miss.length) throw new HttpError(400, `Còn ${miss.length} phiếu thiếu biển số hoặc tổng tiền, hãy điền nốt rồi xuất`);
  const m = new Map();
  for (const r of rows) {
    const key = fleetKey(r.fleet);
    if (!m.has(key)) m.set(key, { name: r.fleet || WALK_IN, rows: [] });
    const items = parseItems(r) || [];
    m.get(key).rows.push({ ...r, items, gap: gap(items, r.total) });
  }
  const fleets = [...m.values()].sort((a, b) => a.name.localeCompare(b.name, 'vi'));
  const [y, mo] = month.split('-');
  const buf = await (full ? slipsDetailWorkbook({ garage: getSettings(), month: Number(mo), fleets }) : slipsWorkbook({ garage: getSettings(), month: Number(mo), fleets }));
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', `attachment; filename="cong-no.xlsx"; filename*=UTF-8''${encodeURIComponent(`CÔNG NỢ THÁNG ${Number(mo)}-${y}${full ? ' - ĐẦY ĐỦ' : ''}.xlsx`)}`);
  res.send(Buffer.from(buf));
});
