import fs from 'node:fs';
import path from 'node:path';
import JSZip from 'jszip';

/*
 * Phieu sua chua Excel — dung chinh 2 sheet mau cua gara (templates/phieu-sua-chua.xlsx, tach tu "PHIẾU SỬA CHỮA BÉO"):
 *   sheet 1 "CÓ V"    : sheet "CÓ V" cua file mau, co thue GTGT 8%
 *   sheet 2 "KHÔNG V" : sheet "4444444" cua file mau, co logo, khong cong thue
 * Chi dien ngay, don vi nha xe, bien so, cac dong hang va tong tien; chu, khung, co cot, anh giu nguyen nhu mau.
 * Muon doi mau: sua thang file templates/phieu-sua-chua.xlsx (giu nguyen vi tri cac dong).
 */
export const TEMPLATE = path.resolve(import.meta.dirname, '../../templates/phieu-sua-chua.xlsx');
export const INVOICE_SHEETS = ['CÓ V', 'KHÔNG V'];

const DEFAULT_VAT = 8;
/*
 * Vi tri trong tung sheet mau. first: dong hang dau tien; slots: so dong hang co san (ngay sau do la cong / thue / tong);
 * date, customer, car: o can dien; name, note: so ky tu vua 1 dong cua cot NOI DUNG / GHI CHU (tinh chieu cao khi ten dai)
 */
const LAYOUTS = [
  { vat: true, first: 9, slots: 3, date: 'B5', customer: 'A6', car: 'A8', name: 34, note: 11 },
  { vat: false, first: 8, slots: 5, date: 'C4', customer: 'A5', car: 'A7', name: 42, note: 16 },
];

// Khach le (xe la ghe sua): khong ghi ten tren phieu
const customerName = (inv) => (inv.walk_in ? '' : (inv.customer?.name || inv.customer_name || '').trim().toUpperCase());

const esc = (s) => String(s ?? '').replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const itemName = (it) => (it.kind === 'part' ? (it.description || it.part_name || '') : (it.description || 'Công thợ'));

const cell = (ref, s, v) => {
  const a = `<c r="${ref}" s="${s}"`;
  if (v === null || v === undefined || v === '') return `${a}/>`;
  if (typeof v === 'object') return `${a}${typeof v.v === 'string' ? ' t="str"' : ''}><f>${esc(v.f)}</f><v>${v.v}</v></c>`;
  if (typeof v === 'number') return `${a}><v>${v}</v></c>`;
  return `${a} t="inlineStr"><is><t xml:space="preserve">${esc(v)}</t></is></c>`;
};

const rowRe = (r) => new RegExp(`<row r="${r}"[^>]*?(?:/>|>[\\s\\S]*?</row>)`);
const setCell = (xml, ref, v) =>
  xml.replace(new RegExp(`<c r="${ref}" s="(\\d+)"[^>]*?(?:/>|>[\\s\\S]*?</c>)`), (_, s) => cell(ref, s, v));

function fillSheet(xml, inv, items, at) {
  const { first: FIRST, slots: SLOTS, vat: withVat } = at;
  const n = Math.max(items.length, SLOTS);
  const extra = n - SLOTS;
  const last = FIRST + n - 1;

  // Style tung cot + chieu cao cac dong mau: dong dau = dong co hang, dong thu 2 = dong trong
  const tpl = Array.from({ length: SLOTS }, (_, k) => xml.match(rowRe(FIRST + k))[0]);
  const styles = (row) => [...row.matchAll(/<c r="[A-F]\d+" s="(\d+)"/g)].map((m) => m[1]);
  const height = (row) => Number(row.match(/ ht="([\d.]+)"/)[1]);
  const [filled, empty] = [styles(tpl[0]), styles(tpl[1])];

  const rows = Array.from({ length: n }, (_, k) => {
    const r = FIRST + k;
    const it = items[k];
    const src = k === 0 ? tpl[0] : k === n - 1 ? tpl[SLOTS - 1] : tpl[Math.min(k, SLOTS - 2)];
    const name = it ? itemName(it) : '';
    const lines = it ? Math.max(Math.ceil(name.length / at.name), Math.ceil((it.note || '').length / at.note)) : 1;
    const ht = lines > 1 ? Math.max(height(src), lines * 24 + 6) : height(src);
    const s = it ? filled : empty;
    // Chua co don gia thi de trong (khong in dau "-")
    const amount = it?.unit_price ? { f: `C${r}*D${r}`, v: it.qty * it.unit_price } : { f: `IF(D${r}="","",C${r}*D${r})`, v: '' };
    const vals = [k + 1, name, it?.qty, it?.unit_price || null, amount, it?.note];
    return `<row r="${r}" ht="${ht}" customHeight="1">${vals.map((v, i) => cell(`${'ABCDEF'[i]}${r}`, s[i], v)).join('')}</row>`;
  }).join('');

  // Cac dong duoi bang hang lui xuong `extra` dong
  const shift = (r) => (r >= FIRST + SLOTS ? r + extra : r);
  const start = xml.indexOf(tpl[0]);
  const end = xml.indexOf(tpl[SLOTS - 1]) + tpl[SLOTS - 1].length;
  const below = xml.slice(end, xml.indexOf('</sheetData>'))
    .replace(/<row r="(\d+)"/g, (_, r) => `<row r="${shift(+r)}"`)
    .replace(/<c r="([A-Z]+)(\d+)"/g, (_, c, r) => `<c r="${c}${shift(+r)}"`);
  const tail = xml.slice(xml.indexOf('</sheetData>'))
    .replace(/<mergeCell ref="([A-Z]+)(\d+):([A-Z]+)(\d+)"/g, (_, a, b, c, d) => `<mergeCell ref="${a}${shift(+b)}:${c}${shift(+d)}"`);
  let out = (xml.slice(0, start) + rows + below + tail).replace(/<dimension [^>]*>/, '');

  const d = (inv.completed_at || inv.received_at || '').slice(0, 10).split('-');
  out = setCell(out, at.date, d.length === 3 ? `${inv.garage.city || 'Hà Nội'}, Ngày ${d[2]} Tháng ${d[1]} Năm ${d[0]}` : '');
  out = setCell(out, at.customer, `Đơn vị nhà xe: ${customerName(inv)}`);
  out = setCell(out, at.car, `SỬA CHỮA BẢO DƯỠNG XE Ô TÔ BKS: ${inv.plate || ''}`);

  const rate = inv.vat_rate || DEFAULT_VAT;
  const sum = items.reduce((t, it) => t + it.qty * it.unit_price, 0);
  const vat = withVat ? Math.round((sum * rate) / 100) : 0;
  const t = last + 1;
  // Sheet khong thue: de trong so tien o dong "CỘNG TIỀN HÀNG", chi ghi tong cuoi cung
  const sumCell = { f: `SUM(E${FIRST}:E${last})`, v: sum };
  out = setCell(out, `E${t}`, withVat ? sumCell : null);
  out = setCell(out, `A${t + 1}`, `THUẾ GTGT ${rate}%`);
  out = setCell(out, `E${t + 1}`, withVat ? { f: `ROUND(E${t}*${rate}%,0)`, v: vat } : null);
  out = setCell(out, `E${t + 2}`, withVat ? { f: `E${t}+E${t + 1}`, v: sum + vat } : sumCell);
  return { xml: out, extra };
}

/** inv: du lieu tu invoiceData() trong routes/repairs.js -> Buffer file .xlsx 2 sheet */
export async function invoiceWorkbook(inv) {
  const zip = await JSZip.loadAsync(fs.readFileSync(TEMPLATE));
  // Phu tung truoc, cong tho sau
  const items = [...inv.items.filter((i) => i.kind === 'part'), ...inv.items.filter((i) => i.kind !== 'part')];
  for (const [k, at] of LAYOUTS.entries()) {
    const f = `xl/worksheets/sheet${k + 1}.xml`;
    const { xml, extra } = fillSheet(await zip.file(f).async('string'), inv, items, at);
    zip.file(f, xml);
    // Anh QR nam duoi bang -> lui theo; logo o dau trang giu nguyen
    const df = `xl/drawings/drawing${k + 1}.xml`;
    const drawing = await zip.file(df).async('string');
    zip.file(df, drawing.replace(/<xdr:row>(\d+)<\/xdr:row>/g, (_, r) => `<xdr:row>${+r >= at.first + at.slots - 1 ? +r + extra : r}</xdr:row>`));
  }
  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
}
