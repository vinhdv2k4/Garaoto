import { HttpError } from './auth.js';

export const today = () => toISODate(new Date());

export function toISODate(d) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** Ngay dang YYYY-MM-DD hoac null */
export function isoDate(v, field = 'Ngày') {
  if (v === undefined || v === null || v === '') return null;
  const s = String(v).slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s) || isNaN(Date.parse(s))) throw new HttpError(400, `${field} không hợp lệ`);
  return s;
}

export function num(v, field, { min = -Infinity, required = false } = {}) {
  if (v === undefined || v === null || v === '') {
    if (required) throw new HttpError(400, `Thiếu ${field}`);
    return 0;
  }
  const n = Number(v);
  if (!Number.isFinite(n) || n < min) throw new HttpError(400, `${field} không hợp lệ`);
  return n;
}

export function str(v, field, { required = false, max = 500 } = {}) {
  const s = v === undefined || v === null ? '' : String(v).trim();
  if (required && !s) throw new HttpError(400, `Thiếu ${field}`);
  if (s.length > max) throw new HttpError(400, `${field} quá dài`);
  return s;
}

export function idParam(v) {
  const n = Number(v);
  if (!Number.isInteger(n) || n <= 0) throw new HttpError(400, 'ID không hợp lệ');
  return n;
}

/** Khoa so khop bien so: "14b - 04505" / "14B-04505" -> "14B04505" */
export const plateKey = (s) => String(s || '').toUpperCase().replace(/[^0-9A-Z]/g, '');

/** Chuan hoa cach viet bien so theo kieu gara dang dung: "14b-04505" -> "14B - 04505" */
export function normPlate(s) {
  const t = String(s || '').trim().replace(/\s+/g, ' ').toUpperCase();
  const m = t.match(/^(\d{2}[A-Z]{1,2}\d?)\s*[-.]?\s*(\d{3}\.?\d{2}|\d{4,5})$/);
  return m ? `${m[1]} - ${m[2]}` : t;
}

/** Khoang thoi gian mac dinh: dau thang hien tai -> hom nay */
export function range(q) {
  const now = new Date();
  const from = isoDate(q.from, 'Từ ngày') || toISODate(new Date(now.getFullYear(), now.getMonth(), 1));
  const to = isoDate(q.to, 'Đến ngày') || toISODate(new Date(now.getFullYear(), now.getMonth() + 1, 0));
  if (from > to) throw new HttpError(400, 'Từ ngày phải trước Đến ngày');
  return { from, to };
}

// ---- Doc so tien bang chu (in tren hoa don, phieu thu/chi) ----
const DIGITS = ['không', 'một', 'hai', 'ba', 'bốn', 'năm', 'sáu', 'bảy', 'tám', 'chín'];
const UNITS = ['', 'nghìn', 'triệu', 'tỷ', 'nghìn tỷ', 'triệu tỷ'];

function readGroup(n, full) {
  const h = Math.floor(n / 100);
  const t = Math.floor((n % 100) / 10);
  const u = n % 10;
  const out = [];
  if (h > 0 || full) out.push(DIGITS[h], 'trăm');
  if (t > 1) {
    out.push(DIGITS[t], 'mươi');
    if (u === 1) out.push('mốt');
    else if (u === 5) out.push('lăm');
    else if (u > 0) out.push(DIGITS[u]);
  } else if (t === 1) {
    out.push('mười');
    if (u === 5) out.push('lăm');
    else if (u > 0) out.push(DIGITS[u]);
  } else if (u > 0) {
    if (h > 0 || full) out.push('lẻ');
    out.push(DIGITS[u]);
  }
  return out.join(' ');
}

/** 1250000 -> "Một triệu hai trăm năm mươi nghìn đồng" */
export function moneyWords(amount) {
  let n = Math.round(Math.abs(Number(amount) || 0));
  if (n === 0) return 'Không đồng';
  const groups = [];
  while (n > 0) {
    groups.push(n % 1000);
    n = Math.floor(n / 1000);
  }
  const words = [];
  for (let i = groups.length - 1; i >= 0; i--) {
    if (!groups[i]) continue;
    words.push(readGroup(groups[i], i < groups.length - 1), UNITS[i]);
  }
  const s = words.filter(Boolean).join(' ').replace(/\s+/g, ' ').trim();
  return (Number(amount) < 0 ? 'Âm ' : '') + s.charAt(0).toUpperCase() + s.slice(1) + ' đồng';
}
