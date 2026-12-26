import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';

export const DATA_DIR = process.env.DATA_DIR || path.resolve(import.meta.dirname, '../data');
fs.mkdirSync(DATA_DIR, { recursive: true });

export const db = new DatabaseSync(path.join(DATA_DIR, 'gara.db'));
db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');

// Quy trinh phieu sua chua:
// open (tho dang lap) -> pending (cho chu duyet) -> approved (cho ke toan xuat kho) -> done
// rejected: chu tra lai de tho sua; cancelled: huy
function repairOrdersTable(name) {
  return `CREATE TABLE IF NOT EXISTS ${name} (
  id INTEGER PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  customer_id INTEGER NOT NULL REFERENCES partners(id),
  plate TEXT NOT NULL DEFAULT '',
  car_model TEXT NOT NULL DEFAULT '',
  odometer TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','pending','approved','rejected','done','cancelled')),
  received_at TEXT NOT NULL,
  submitted_at TEXT,
  approved_by INTEGER REFERENCES users(id),
  approved_at TEXT,
  reject_reason TEXT NOT NULL DEFAULT '',
  completed_at TEXT,
  completed_by INTEGER REFERENCES users(id),
  assigned_to INTEGER REFERENCES users(id),
  mechanic_id INTEGER,
  note TEXT NOT NULL DEFAULT '',
  created_by INTEGER REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);`;
}

db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY,
  username TEXT NOT NULL UNIQUE COLLATE NOCASE,
  password_hash TEXT NOT NULL,
  full_name TEXT NOT NULL DEFAULT '',
  role TEXT NOT NULL CHECK (role IN ('owner','accountant','staff')),
  active INTEGER NOT NULL DEFAULT 1,
  must_change_password INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);

-- Yeu cau "quen mat khau": nhan vien gui tu trang dang nhap, chu gara xu ly
CREATE TABLE IF NOT EXISTS password_resets (
  id INTEGER PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  note TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','done','dismissed')),
  handled_by INTEGER REFERENCES users(id),
  handled_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);

CREATE TABLE IF NOT EXISTS parts (
  id INTEGER PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  unit TEXT NOT NULL DEFAULT '',
  price REAL NOT NULL DEFAULT 0,
  min_stock REAL NOT NULL DEFAULT 0,
  note TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);

CREATE TABLE IF NOT EXISTS partners (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL UNIQUE COLLATE NOCASE,
  kind TEXT NOT NULL DEFAULT 'customer' CHECK (kind IN ('customer','supplier','both')),
  phone TEXT NOT NULL DEFAULT '',
  address TEXT NOT NULL DEFAULT '',
  note TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);

CREATE TABLE IF NOT EXISTS import_batches (
  id INTEGER PRIMARY KEY,
  kind TEXT NOT NULL,
  filename TEXT NOT NULL,
  summary TEXT NOT NULL DEFAULT '',
  created_by INTEGER REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);

${repairOrdersTable('repair_orders')}

CREATE TABLE IF NOT EXISTS repair_items (
  id INTEGER PRIMARY KEY,
  order_id INTEGER NOT NULL REFERENCES repair_orders(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('labor','part')),
  part_id INTEGER REFERENCES parts(id),
  description TEXT NOT NULL DEFAULT '',
  qty REAL NOT NULL DEFAULT 1,
  unit_price REAL NOT NULL DEFAULT 0,
  note TEXT NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS stock_moves (
  id INTEGER PRIMARY KEY,
  type TEXT NOT NULL CHECK (type IN ('IN','OUT')),
  move_date TEXT NOT NULL,
  invoice_no TEXT NOT NULL DEFAULT '',
  partner_id INTEGER REFERENCES partners(id),
  part_id INTEGER NOT NULL REFERENCES parts(id),
  qty REAL NOT NULL,
  unit_price REAL NOT NULL DEFAULT 0,
  vat_rate REAL NOT NULL DEFAULT 0,
  note TEXT NOT NULL DEFAULT '',
  repair_order_id INTEGER REFERENCES repair_orders(id) ON DELETE CASCADE,
  import_id INTEGER REFERENCES import_batches(id) ON DELETE CASCADE,
  created_by INTEGER REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);
CREATE INDEX IF NOT EXISTS idx_moves_part ON stock_moves(part_id, move_date);
CREATE INDEX IF NOT EXISTS idx_moves_date ON stock_moves(type, move_date);

-- So cong no phai thu: debit = phat sinh no (ban hang), credit = phat sinh co (thu tien)
CREATE TABLE IF NOT EXISTS ledger (
  id INTEGER PRIMARY KEY,
  partner_id INTEGER NOT NULL REFERENCES partners(id),
  entry_date TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  qty REAL NOT NULL DEFAULT 0,
  unit_price REAL NOT NULL DEFAULT 0,
  debit REAL NOT NULL DEFAULT 0,
  credit REAL NOT NULL DEFAULT 0,
  source TEXT NOT NULL DEFAULT 'manual' CHECK (source IN ('manual','opening','payment','stock_out','repair','import')),
  stock_move_id INTEGER REFERENCES stock_moves(id) ON DELETE CASCADE,
  repair_order_id INTEGER REFERENCES repair_orders(id) ON DELETE CASCADE,
  import_id INTEGER REFERENCES import_batches(id) ON DELETE CASCADE,
  created_by INTEGER REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);
CREATE INDEX IF NOT EXISTS idx_ledger_partner ON ledger(partner_id, entry_date);

-- So quy thu chi (tien mat + chuyen khoan). Thu tien khach thi ghi kem 1 dong Co trong ledger (ledger_id).
CREATE TABLE IF NOT EXISTS cash_entries (
  id INTEGER PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  type TEXT NOT NULL CHECK (type IN ('IN','OUT')),
  entry_date TEXT NOT NULL,
  category TEXT NOT NULL,
  method TEXT NOT NULL DEFAULT 'cash' CHECK (method IN ('cash','bank')),
  amount REAL NOT NULL CHECK (amount > 0),
  partner_id INTEGER REFERENCES partners(id),
  person TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  repair_order_id INTEGER REFERENCES repair_orders(id) ON DELETE SET NULL,
  ledger_id INTEGER REFERENCES ledger(id) ON DELETE CASCADE,
  created_by INTEGER REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);
CREATE INDEX IF NOT EXISTS idx_cash_date ON cash_entries(entry_date, type);
CREATE INDEX IF NOT EXISTS idx_cash_repair ON cash_entries(repair_order_id);

-- Thong tin gara in tren hoa don / phieu thu chi
CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL DEFAULT ''
);
`);

// Nang cap DB cu: them cot bat buoc doi mat khau
if (!db.prepare('PRAGMA table_info(users)').all().some((c) => c.name === 'must_change_password')) {
  db.exec('ALTER TABLE users ADD COLUMN must_change_password INTEGER NOT NULL DEFAULT 0');
}

// Tho sua chua (chi la ten de phan cong, khong dang nhap), xe cua tung khach, lich su sua chua cu (nhap tu file tong hop)
db.exec(`
CREATE TABLE IF NOT EXISTS mechanics (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL UNIQUE COLLATE NOCASE,
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);

-- plate_key: bien so bo khoang trang/gach ("14B - 04505" -> "14B04505") de so khop
CREATE TABLE IF NOT EXISTS vehicles (
  id INTEGER PRIMARY KEY,
  partner_id INTEGER NOT NULL REFERENCES partners(id) ON DELETE CASCADE,
  plate TEXT NOT NULL,
  plate_key TEXT NOT NULL,
  car_model TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')),
  UNIQUE (partner_id, plate_key)
);

-- Lich su sua chua cu (truoc khi dung phan mem), chi de xem / xuat tong hop: khong anh huong kho, cong no
CREATE TABLE IF NOT EXISTS vehicle_history (
  id INTEGER PRIMARY KEY,
  partner_id INTEGER NOT NULL REFERENCES partners(id) ON DELETE CASCADE,
  plate TEXT NOT NULL,
  plate_key TEXT NOT NULL,
  entry_date TEXT,
  description TEXT NOT NULL DEFAULT '',
  qty REAL,
  unit_price REAL,
  amount REAL,
  note TEXT NOT NULL DEFAULT '',
  sort INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS vehicle_history_plate ON vehicle_history (partner_id, plate_key);
`);
// Duong dan file tong hop cua khach tren may (xuat = cap nhat vao file do)
if (!db.prepare('PRAGMA table_info(partners)').all().some((c) => c.name === 'summary_path')) {
  db.exec("ALTER TABLE partners ADD COLUMN summary_path TEXT NOT NULL DEFAULT ''");
}
// "Khách lẻ" (walk_in = 1): 1 dong co san dung chung cho xe la ghe sua, khong nam trong danh sach khach. Truoc day nguoi dung ghi la khach "S".
if (!db.prepare('PRAGMA table_info(partners)').all().some((c) => c.name === 'walk_in')) {
  db.exec('ALTER TABLE partners ADD COLUMN walk_in INTEGER NOT NULL DEFAULT 0');
}
if (!db.prepare('SELECT id FROM partners WHERE walk_in = 1').get()) {
  const had = db.prepare("SELECT id FROM partners WHERE name = 'Khách lẻ'").get();
  const s = had || db.prepare("SELECT id FROM partners WHERE name = 'S'").get();
  if (s) db.prepare("UPDATE partners SET name = 'Khách lẻ', kind = 'customer', walk_in = 1 WHERE id = ?").run(s.id);
  else db.exec("INSERT INTO partners (name, kind, walk_in) VALUES ('Khách lẻ', 'customer', 1)");
}
if (!db.prepare('PRAGMA table_info(repair_orders)').all().some((c) => c.name === 'mechanic_id')) {
  db.exec('ALTER TABLE repair_orders ADD COLUMN mechanic_id INTEGER REFERENCES mechanics(id)');
}

// Vat tu: loai xe (Transit / Transit doi cao / Solati / Xpander / Everest / Dùng chung, trong = chua phan loai) va khoa "ten|gia goc" cua dong nap tu file doanh thu
for (const col of ['car_type', 'price_ref']) {
  if (!db.prepare('PRAGMA table_info(parts)').all().some((c) => c.name === col)) {
    db.exec(`ALTER TABLE parts ADD COLUMN ${col} TEXT NOT NULL DEFAULT ''`);
  }
}

// Danh muc gom phu tung ('part') va cong tho ('labor': chi co ten + gia, khong co ton kho)
if (!db.prepare('PRAGMA table_info(parts)').all().some((c) => c.name === 'kind')) {
  db.exec("ALTER TABLE parts ADD COLUMN kind TEXT NOT NULL DEFAULT 'part'");
}

// Nang cap DB cu: ghi chu tung dong hang muc (cot "GHI CHÚ" tren phieu sua chua)
if (!db.prepare('PRAGMA table_info(repair_items)').all().some((c) => c.name === 'note')) {
  db.exec("ALTER TABLE repair_items ADD COLUMN note TEXT NOT NULL DEFAULT ''");
}

// Nang cap DB cu (truoc khi co quy trinh duyet): dung lai bang repair_orders voi trang thai moi
{
  const old = db.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='repair_orders'").get();
  if (old && !old.sql.includes("'pending'")) {
    db.exec('PRAGMA foreign_keys = OFF');
    db.exec('BEGIN');
    try {
      db.exec(repairOrdersTable('repair_orders_new'));
      db.exec(`INSERT INTO repair_orders_new (id, code, customer_id, plate, car_model, odometer, status, received_at,
                 completed_at, assigned_to, note, created_by, created_at)
               SELECT id, code, customer_id, plate, car_model, odometer,
                 CASE status WHEN 'in_progress' THEN 'open' ELSE status END,
                 received_at, completed_at, assigned_to, note, created_by, created_at FROM repair_orders`);
      db.exec('DROP TABLE repair_orders');
      db.exec('ALTER TABLE repair_orders_new RENAME TO repair_orders');
      db.exec('COMMIT');
    } catch (e) {
      db.exec('ROLLBACK');
      throw e;
    } finally {
      db.exec('PRAGMA foreign_keys = ON');
    }
  }
}

// Thue GTGT (%) cua phieu sua chua: phieu moi mac dinh 8. Phieu da hoan tat truoc khi co thue giu 0 vi cong no da ghi theo so cu.
if (!db.prepare('PRAGMA table_info(repair_orders)').all().some((c) => c.name === 'vat_rate')) {
  db.exec('ALTER TABLE repair_orders ADD COLUMN vat_rate REAL NOT NULL DEFAULT 8');
  db.exec("UPDATE repair_orders SET vat_rate = 0 WHERE status = 'done'");
}

const cache = new Map();
function stmt(sql) {
  let s = cache.get(sql);
  if (!s) {
    s = db.prepare(sql);
    cache.set(sql, s);
  }
  return s;
}

export const all = (sql, ...p) => stmt(sql).all(...p);
export const get = (sql, ...p) => stmt(sql).get(...p);
export const run = (sql, ...p) => stmt(sql).run(...p);

export function tx(fn) {
  db.exec('BEGIN');
  try {
    const r = fn();
    db.exec('COMMIT');
    return r;
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}

// So sach ton kho: nhung mon cua file hoa don da tru vao cot "Tồn cuối" cua file Excel ton kho (khong lien quan stock_moves)
// by_hand = 1: mon nguoi dung da tu tru trong Excel tu truoc, app chi ghi nho
db.exec(`CREATE TABLE IF NOT EXISTS book_outs (
  id INTEGER PRIMARY KEY,
  stock_file TEXT NOT NULL,
  line_key TEXT NOT NULL,
  sheet TEXT NOT NULL DEFAULT '',
  plate TEXT NOT NULL DEFAULT '',
  buyer TEXT NOT NULL DEFAULT '',
  name TEXT NOT NULL,
  qty REAL NOT NULL,
  price REAL NOT NULL DEFAULT 0,
  stock_code TEXT NOT NULL DEFAULT '',
  stock_name TEXT NOT NULL,
  stock_price REAL NOT NULL DEFAULT 0,
  before REAL,
  after REAL,
  by_hand INTEGER NOT NULL DEFAULT 0,
  created_by INTEGER REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
)`);

// Sheet ton kho da tru (1 file co the co nhieu sheet, moi thang 1 sheet). Trong = ghi nho truoc khi co cot nay
if (!db.prepare('PRAGMA table_info(book_outs)').all().some((c) => c.name === 'stock_sheet')) {
  db.exec("ALTER TABLE book_outs ADD COLUMN stock_sheet TEXT NOT NULL DEFAULT ''");
}

// Tong hop tu anh: moi anh phieu sua chua cua co so khac = 1 dong. unsure: ten cac o chua chac dung (date,fleet,plate,total)
db.exec(`CREATE TABLE IF NOT EXISTS slips (
  id INTEGER PRIMARY KEY,
  date TEXT NOT NULL DEFAULT '',
  fleet TEXT NOT NULL DEFAULT '',
  plate TEXT NOT NULL DEFAULT '',
  total INTEGER,
  unsure TEXT NOT NULL DEFAULT '',
  image TEXT NOT NULL,
  hash TEXT NOT NULL UNIQUE,
  created_by INTEGER REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
)`);

// Tung mon trong phieu: JSON [{ name, qty, price, amount }]. NULL = phieu them tu truoc, chua doc chi tiet
if (!db.prepare('PRAGMA table_info(slips)').all().some((c) => c.name === 'items')) db.exec('ALTER TABLE slips ADD COLUMN items TEXT');

/** Tim hoac tao doi tac theo ten. kind: customer | supplier */
export function ensurePartner(name, kind = 'customer') {
  name = String(name || '').trim();
  if (!name) return null;
  const p = get('SELECT id, kind FROM partners WHERE name = ?', name);
  if (p) {
    if (p.kind !== kind && p.kind !== 'both') run("UPDATE partners SET kind='both' WHERE id=?", p.id);
    return p.id;
  }
  return Number(run('INSERT INTO partners (name, kind) VALUES (?, ?)', name, kind).lastInsertRowid);
}

/*
 * Danh muc "parts" la BANG GIA BAN (de viet hoa don), khong phai hang trong kho.
 * real_stock = nhap/xuat cua rieng nhung mat hang da tung NHAP KHO. Phu tung chi co trong bang gia thi khong nam o day;
 * phieu sua lap truoc lan nhap dau tien cung khong tru vao kho.
 */
db.exec(`CREATE TEMP VIEW real_stock AS
  SELECT m.* FROM stock_moves m
  JOIN (SELECT part_id, MIN(id) AS first_in FROM stock_moves WHERE type = 'IN' GROUP BY part_id) f ON f.part_id = m.part_id
  WHERE m.type = 'IN' OR m.repair_order_id IS NULL OR m.id > f.first_in`);

/** Ghi so cong no tu mot dong xuat kho (neu co khach hang). */
export function ledgerFromMove(moveId, { importId = null, userId = null } = {}) {
  const m = get(
    `SELECT m.*, p.name AS part_name FROM stock_moves m JOIN parts p ON p.id = m.part_id WHERE m.id = ?`,
    moveId,
  );
  if (!m || m.type !== 'OUT' || !m.partner_id) return;
  const amount = Math.round(m.qty * m.unit_price * (1 + (m.vat_rate || 0) / 100) * 100) / 100;
  run(
    `INSERT INTO ledger (partner_id, entry_date, description, qty, unit_price, debit, source, stock_move_id, import_id, created_by)
     VALUES (?, ?, ?, ?, ?, ?, 'stock_out', ?, ?, ?)`,
    m.partner_id, m.move_date, m.part_name + (m.invoice_no ? ` (HĐ ${m.invoice_no})` : ''),
    m.qty, m.unit_price, amount, m.id, importId, userId,
  );
}
