import ExcelJS from 'exceljs';
import { get, run, tx, ensurePartner, ledgerFromMove } from '../db.js';
import { HttpError } from '../auth.js';
import { norm, cellText, cellNumber, cellDate, cellCode, findHeader } from './common.js';

const PART_SPEC = {
  code: ['MA VAT TU', 'MA VT', 'MA PHU TUNG', 'MA HANG'],
  name: ['TEN VAT TU', 'TEN VT', 'TEN PHU TUNG', 'TEN HANG'],
  unit: ['DVT', 'DON VI TINH', 'DON VI'],
  price: ['DON GIA', 'GIA', 'GIA BAN'],
  min_stock: ['TON TOI THIEU'],
  note: ['GHI CHU'],
};

const MOVE_SPEC = {
  date: ['NGAY', 'NGAY CHUNG TU', 'NGAY HD'],
  invoice: ['SO HD', 'SO HOA DON', 'SO CHUNG TU', 'SO PHIEU'],
  partner: ['TEN KHACH', 'KHACH HANG', 'TEN KHACH HANG', 'NHA CUNG CAP', 'TEN NCC', 'NCC', 'DOI TAC'],
  code: PART_SPEC.code,
  name: PART_SPEC.name,
  unit: PART_SPEC.unit,
  qty: ['SL', 'SO LUONG'],
  price: ['DON GIA'],
  vat: ['VAT', '% VAT', 'THUE SUAT', 'VAT (%)'],
};

const LEDGER_SPEC = {
  date: ['NGAY HACH TOAN', 'NGAY', 'NGAY CHUNG TU'],
  desc: ['DIEN GIAI', 'NOI DUNG'],
  qty: ['SO LUONG', 'SL'],
  price: ['DON GIA'],
  debit: ['NO', 'PHAT SINH NO', 'PS NO'],
  credit: ['CO', 'PHAT SINH CO', 'PS CO'],
  balance: ['SO DU NO', 'SO DU'],
};

/**
 * Nhap file Excel.
 * kind: auto | parts | stock_in | stock_out | ledger
 * options: { recordDebt, partnerName }
 */
export async function importWorkbook(buffer, filename, kind, userId, options = {}) {
  const wb = new ExcelJS.Workbook();
  try {
    await wb.xlsx.load(buffer);
  } catch {
    throw new HttpError(400, 'Không đọc được file. Hãy dùng file Excel .xlsx');
  }

  // Phan loai tung sheet
  const jobs = [];
  wb.eachSheet((ws) => {
    const sname = norm(ws.name);
    const ledgerH = findHeader(ws, LEDGER_SPEC, ['desc', 'debit', 'credit']);
    const moveH = findHeader(ws, MOVE_SPEC, ['code', 'qty']);
    const partH = findHeader(ws, PART_SPEC, ['code', 'name']);

    if ((kind === 'auto' || kind === 'ledger') && ledgerH) return jobs.push({ ws, type: 'ledger', h: ledgerH });
    if (kind === 'ledger') return;
    if (moveH && kind !== 'parts') {
      let type = kind === 'stock_in' ? 'IN' : kind === 'stock_out' ? 'OUT' : null;
      if (!type) type = sname.includes('NHAP') ? 'IN' : sname.includes('XUAT') ? 'OUT' : null;
      if (type) return jobs.push({ ws, type, h: moveH });
      return jobs.push({ ws, type: 'unknown_move' });
    }
    if (partH && (kind === 'auto' || kind === 'parts') && !sname.includes('TON')) {
      return jobs.push({ ws, type: 'parts', h: partH });
    }
  });

  if (!jobs.length) {
    throw new HttpError(400, 'Không nhận ra dữ liệu trong file. Kiểm tra lại dòng tiêu đề cột (VD: "MÃ VT", "SL", "Diễn giải"...)');
  }
  // Danh muc vat tu phai nhap truoc nhap/xuat kho
  const order = { parts: 0, IN: 1, OUT: 2, ledger: 3, unknown_move: 4 };
  jobs.sort((a, b) => order[a.type] - order[b.type]);

  const stats = { parts_created: 0, parts_updated: 0, stock_in: 0, stock_out: 0, ledger: 0, duplicates: 0, skipped: 0 };
  const warnings = [];
  const warn = (msg) => { if (warnings.length < 100) warnings.push(msg); };

  const batchId = tx(() => {
    const batchId = Number(run(
      'INSERT INTO import_batches (kind, filename, created_by) VALUES (?, ?, ?)', kind, filename, userId,
    ).lastInsertRowid);
    const maxMove = get('SELECT COALESCE(MAX(id), 0) AS v FROM stock_moves').v;
    const maxLedger = get('SELECT COALESCE(MAX(id), 0) AS v FROM ledger').v;

    for (const job of jobs) {
      if (job.type === 'parts') importParts(job, stats, warn);
      else if (job.type === 'IN' || job.type === 'OUT') importMoves(job, stats, warn, { batchId, userId, maxMove, ...options });
      else if (job.type === 'ledger') importLedger(job, stats, warn, { batchId, userId, maxLedger, ...options });
      else warn(`Sheet "${job.ws.name}": có dữ liệu nhập/xuất nhưng không rõ là NHẬP hay XUẤT — hãy chọn loại file khi tải lên`);
    }

    const total = stats.parts_created + stats.parts_updated + stats.stock_in + stats.stock_out + stats.ledger;
    if (!total) {
      run('DELETE FROM import_batches WHERE id = ?', batchId);
      return null;
    }
    run('UPDATE import_batches SET summary = ? WHERE id = ?', JSON.stringify(stats), batchId);
    return batchId;
  });

  return { batch_id: batchId, stats, warnings };
}

function rowGetter(ws, cols) {
  return (r) => {
    const row = ws.getRow(r);
    return (key) => (cols[key] ? row.getCell(cols[key]).value : null);
  };
}

/**
 * Lam sach ten vat tu tu Excel: bo doan ", mã: <ma>" trung voi cot ma VT va dau phay/cham thua o cuoi.
 * VD: "Bộ lọc nhiên liệu chính, mã: 8981941190" -> "Bộ lọc nhiên liệu chính"; "Lọc nhớt động cơ, " -> "Lọc nhớt động cơ"
 */
export function cleanPartName(name, code) {
  let s = String(name || '').trim();
  if (code) {
    const esc = String(code).replace(/[.*+?^${}()|[\]\\]/g, (ch) => '\\' + ch);
    s = s.replace(new RegExp('[,;\\s-]*\\(?\\s*mã\\s*:?\\s*' + esc + '\\s*\\)?\\s*$', 'i'), '');
  }
  return s.replace(/[\s,;.\-]+$/, '').trim();
}

function importParts({ ws, h }, stats, warn) {
  const at = rowGetter(ws, h.cols);
  for (let r = h.row + 1; r <= ws.rowCount; r++) {
    const c = at(r);
    const code = cellCode(c('code'));
    if (!code) continue;
    const name = cleanPartName(cellText(c('name')), code);
    const unit = cellText(c('unit'));
    const price = cellNumber(c('price'));
    const minStock = cellNumber(c('min_stock'));
    const note = cellText(c('note'));
    const ex = get('SELECT * FROM parts WHERE code = ?', code);
    if (ex) {
      run(
        'UPDATE parts SET name=?, unit=?, price=?, min_stock=?, note=? WHERE id=?',
        name || ex.name, unit || ex.unit, price || ex.price, h.cols.min_stock ? minStock : ex.min_stock, note || ex.note, ex.id,
      );
      stats.parts_updated++;
    } else {
      if (!name) { warn(`Sheet "${ws.name}" dòng ${r}: mã ${code} thiếu tên vật tư — bỏ qua`); stats.skipped++; continue; }
      run('INSERT INTO parts (code, name, unit, price, min_stock, note) VALUES (?, ?, ?, ?, ?, ?)', code, name, unit, price, minStock, note);
      stats.parts_created++;
    }
  }
}

function importMoves({ ws, type, h }, stats, warn, { batchId, userId, maxMove, recordDebt }) {
  const at = rowGetter(ws, h.cols);
  for (let r = h.row + 1; r <= ws.rowCount; r++) {
    const c = at(r);
    const code = cellCode(c('code'));
    const qty = cellNumber(c('qty'));
    if (!code && !qty) continue;
    if (!code && norm(cellText(c('name'))) === 'CONG') continue; // dong tong cong
    const where = `Sheet "${ws.name}" dòng ${r}`;
    if (!code) { warn(`${where}: thiếu mã vật tư — bỏ qua`); stats.skipped++; continue; }
    if (!(qty > 0)) { warn(`${where}: số lượng không hợp lệ — bỏ qua`); stats.skipped++; continue; }
    const date = cellDate(c('date'));
    if (!date) { warn(`${where}: thiếu/sai ngày — bỏ qua`); stats.skipped++; continue; }

    let part = get('SELECT * FROM parts WHERE code = ?', code);
    if (!part) {
      const name = cleanPartName(cellText(c('name')), code);
      if (!name) { warn(`${where}: mã ${code} chưa có trong danh mục và không có tên — bỏ qua`); stats.skipped++; continue; }
      run('INSERT INTO parts (code, name, unit, price) VALUES (?, ?, ?, ?)', code, name, cellText(c('unit')), cellNumber(c('price')));
      part = get('SELECT * FROM parts WHERE code = ?', code);
      stats.parts_created++;
    }
    const price = h.cols.price ? cellNumber(c('price')) : part.price;
    let vat = cellNumber(c('vat'));
    if (vat > 0 && vat < 1) vat = Math.round(vat * 10000) / 100; // 0.1 -> 10%
    const invoice = cellText(c('invoice'));
    const partnerId = ensurePartner(cellText(c('partner')), type === 'IN' ? 'supplier' : 'customer');

    const dup = get(
      `SELECT id FROM stock_moves WHERE id <= ? AND type=? AND move_date=? AND invoice_no=? AND part_id=? AND qty=? AND unit_price=?`,
      maxMove, type, date, invoice, part.id, qty, price,
    );
    if (dup) { stats.duplicates++; continue; }

    const id = Number(run(
      `INSERT INTO stock_moves (type, move_date, invoice_no, partner_id, part_id, qty, unit_price, vat_rate, import_id, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      type, date, invoice, partnerId, part.id, qty, price, vat, batchId, userId,
    ).lastInsertRowid);
    if (type === 'OUT' && recordDebt) ledgerFromMove(id, { importId: batchId, userId });
    stats[type === 'IN' ? 'stock_in' : 'stock_out']++;
  }
}

function findCustomerName(ws) {
  for (let r = 1; r <= Math.min(ws.rowCount, 12); r++) {
    let found = null;
    ws.getRow(r).eachCell((cell) => {
      if (found) return;
      const t = cellText(cell.value);
      const m = t.match(/(?:tên\s+)?khách hàng\s*:\s*(.+?)(?:,\s*tài khoản.*)?$/i);
      if (m) found = m[1];
    });
    if (found) return found.replace(/\*+\s*$/, '').trim();
  }
  return null;
}

function importLedger({ ws, h }, stats, warn, { batchId, userId, maxLedger, partnerName }) {
  const name = (partnerName || '').trim() || findCustomerName(ws);
  if (!name) {
    warn(`Sheet "${ws.name}": không tìm thấy tên khách hàng (dòng "Khách hàng: ...") — hãy nhập tên khách khi tải lên`);
    return;
  }
  const partnerId = ensurePartner(name, 'customer');
  const at = rowGetter(ws, h.cols);
  let openingInFile = null;
  const rows = [];

  for (let r = h.row + 1; r <= ws.rowCount; r++) {
    const c = at(r);
    const desc = cellText(c('desc'));
    const nd = norm(desc);
    const date = cellDate(c('date'));
    const dateText = norm(cellText(c('date')));
    if (nd === 'SO DU DAU KY' || dateText === 'SO DU DAU KY') {
      openingInFile = cellNumber(c('balance')) || cellNumber(c('debit')) - cellNumber(c('credit'));
      continue;
    }
    if (!date) continue; // dong tieu de nhom, "Cong", "Tong cong"...
    const debit = cellNumber(c('debit'));
    const credit = cellNumber(c('credit'));
    if (!debit && !credit) { stats.skipped++; continue; }
    rows.push({ date, desc, qty: cellNumber(c('qty')), price: cellNumber(c('price')), debit, credit });
  }
  if (!rows.length) { warn(`Sheet "${ws.name}": không có dòng phát sinh nào`); return; }

  // Can doi so du dau ky: neu so du hien co truoc ngay dau tien khac so du trong file -> ghi but toan dieu chinh
  const first = rows.reduce((m, x) => (x.date < m ? x.date : m), rows[0].date);
  if (openingInFile !== null) {
    const cur = get('SELECT COALESCE(SUM(debit-credit),0) AS v FROM ledger WHERE partner_id=? AND entry_date < ?', partnerId, first).v;
    const diff = Math.round((openingInFile - cur) * 100) / 100;
    if (diff !== 0) {
      const d = new Date(first + 'T00:00:00Z');
      d.setUTCDate(d.getUTCDate() - 1);
      run(
        `INSERT INTO ledger (partner_id, entry_date, description, debit, credit, source, import_id, created_by)
         VALUES (?, ?, 'Số dư đầu kỳ (từ file Excel)', ?, ?, 'opening', ?, ?)`,
        partnerId, d.toISOString().slice(0, 10), Math.max(diff, 0), Math.max(-diff, 0), batchId, userId,
      );
      stats.ledger++;
    }
  }

  for (const x of rows) {
    const dup = get(
      `SELECT id FROM ledger WHERE id <= ? AND partner_id=? AND entry_date=? AND description=? AND debit=? AND credit=?`,
      maxLedger, partnerId, x.date, x.desc, x.debit, x.credit,
    );
    if (dup) { stats.duplicates++; continue; }
    run(
      `INSERT INTO ledger (partner_id, entry_date, description, qty, unit_price, debit, credit, source, import_id, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'import', ?, ?)`,
      partnerId, x.date, x.desc, x.qty, x.price, x.debit, x.credit, batchId, userId,
    );
    stats.ledger++;
  }
}
