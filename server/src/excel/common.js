/** Tien ich doc file Excel co cau truc "tu do" (tieu de, dong gop, cong thuc...). */

export const norm = (s) =>
  String(s ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toUpperCase()
    .replace(/\s+/g, ' ')
    .trim();

/** Gia tri "thuc" cua o: ket qua cong thuc, richText, hyperlink... */
export function cellValue(v) {
  if (v === null || v === undefined) return null;
  if (v instanceof Date) return v;
  if (typeof v === 'object') {
    if ('result' in v) return cellValue(v.result);
    if ('formula' in v || 'sharedFormula' in v) return null; // cong thuc chua co ket qua
    if (v.richText) return v.richText.map((t) => t.text).join('');
    if ('text' in v) return v.text;
    if (v.error) return null;
    return null;
  }
  return v;
}

export function cellText(v) {
  const x = cellValue(v);
  if (x === null) return '';
  if (x instanceof Date) return x.toISOString().slice(0, 10);
  return String(x).trim();
}

export function cellNumber(v) {
  const x = cellValue(v);
  if (x === null || x === '') return 0;
  if (typeof x === 'number') return x;
  // "1.234.567" hoac "1,234,567.5" hoac "10%"
  let s = String(x).replace(/\s|%/g, '');
  if (/^-?\d{1,3}(\.\d{3})+(,\d+)?$/.test(s)) s = s.replace(/\./g, '').replace(',', '.');
  else s = s.replace(/,/g, '');
  const n = Number(s);
  return Number.isFinite(n) ? n : 0;
}

const pad = (n) => String(n).padStart(2, '0');

/** Chuyen o ngay -> 'YYYY-MM-DD' (Date, so serial Excel, chuoi dd/mm/yyyy) */
export function cellDate(v) {
  const x = cellValue(v);
  if (x === null || x === '') return null;
  if (x instanceof Date) {
    if (isNaN(x)) return null;
    // exceljs tra ve Date UTC 00:00 — dung thanh phan UTC de khong lech mui gio
    return `${x.getUTCFullYear()}-${pad(x.getUTCMonth() + 1)}-${pad(x.getUTCDate())}`;
  }
  if (typeof x === 'number' && x > 20000 && x < 80000) {
    const d = new Date(Math.round((x - 25569) * 86400000));
    return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
  }
  const s = String(x).trim();
  let m = s.match(/^(\d{1,2})[/\-.](\d{1,2})[/\-.](\d{4})/);
  if (m) return `${m[3]}-${pad(m[2])}-${pad(m[1])}`;
  m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  return null;
}

/** Ma vat tu: so lon -> chuoi khong co ".0" */
export function cellCode(v) {
  const x = cellValue(v);
  if (x === null) return '';
  if (typeof x === 'number') return Number.isInteger(x) ? String(x) : String(x);
  return String(x).trim();
}

/**
 * Tim dong tieu de: dong dau tien (trong 20 dong dau) chua tat ca cac cot bat buoc.
 * spec: { key: ['TEN 1', 'TEN 2'] } — so khop chinh xac sau khi bo dau.
 * Tra ve { row, cols: { key: colNumber } } hoac null.
 */
export function findHeader(ws, spec, required) {
  const max = Math.min(ws.rowCount, 20);
  for (let r = 1; r <= max; r++) {
    const row = ws.getRow(r);
    const cols = {};
    row.eachCell({ includeEmpty: false }, (cell, c) => {
      const t = norm(cellText(cell.value));
      for (const [key, names] of Object.entries(spec)) {
        if (cols[key] === undefined && names.includes(t)) cols[key] = c;
      }
    });
    if (required.every((k) => cols[k] !== undefined)) return { row: r, cols };
  }
  return null;
}
