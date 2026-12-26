import fs from 'node:fs';
import path from 'node:path';
import JSZip from 'jszip';

/*
 * "BIEN BAN NGHIEM THU VA BAN GIAO" (Word) — dung chinh file mau cua gara (templates/bien-ban-nghiem-thu.docx,
 * lay tu "Lạng Sơn 866.docx"): chi thay ngay, bien so, thong tin BEN A va cac dong bang phu tung;
 * BEN B (gara), chu ky, phong chu, can le giu nguyen nhu file mau.
 */
export const TEMPLATE = path.resolve(import.meta.dirname, '../../templates/bien-ban-nghiem-thu.docx');

const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const unesc = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
const PARA = /<w:p(?:\s[^>]*)?>[\s\S]*?<\/w:p>/g;
const RUN = /<w:r(?:\s[^>]*)?>[\s\S]*?<\/w:r>/g;
const textOf = (xml) => unesc((xml.match(/<w:t(?:\s[^>]*)?>[^<]*<\/w:t>/g) || []).map((t) => t.replace(/<[^>]+>/g, '')).join(''));
const rPrOf = (run) => (run && run.match(/<w:rPr>[\s\S]*?<\/w:rPr>/)?.[0]) || '';

/** 1 run chu (ho tro \t -> tab) */
const mkRun = (rPr, text) => `<w:r>${rPr}${String(text).split('\t').map((t, i) => `${i ? '<w:tab/>' : ''}<w:t xml:space="preserve">${esc(t)}</w:t>`).join('')}</w:r>`;

/** Viet lai doan van: giu <w:p> + <w:pPr>, thay toan bo run bang cac doan [rPr, text] */
function rewrite(p, segments) {
  const head = p.match(/^<w:p(?:\s[^>]*)?>(?:<w:pPr>[\s\S]*?<\/w:pPr>)?/)[0];
  return head + segments.filter(([, t]) => t !== '' && t != null).map(([rPr, t]) => mkRun(rPr, t)).join('') + '</w:p>';
}

const fmtQty = (n) => (n === null || n === undefined || n === '' ? '' : Number.isInteger(Number(n)) ? String(Number(n)) : Number(n).toLocaleString('vi-VN'));

/** Doc thong tin BEN B (gara) tu file mau: ten + MST — de biet ben nao trong hoa don la "minh" */
export async function templateInfo() {
  const zip = await JSZip.loadAsync(fs.readFileSync(TEMPLATE));
  const xml = await zip.file('word/document.xml').async('string');
  const paras = (xml.match(PARA) || []).map(textOf);
  const b = paras.findIndex((t) => /^\s*BÊN B/i.test(t));
  const name = b >= 0 ? paras[b].replace(/^\s*BÊN B\s*:?\s*(\([^)]*\))?\s*/i, '').trim() : '';
  const tax = paras.slice(Math.max(b, 0)).find((t) => /Mã số thuế/i.test(t)) || '';
  return { name, tax_code: (tax.replace(/\s/g, '').match(/\d{10}(-\d{3})?/) || [''])[0] };
}

/**
 * data: { date: 'YYYY-MM-DD', city, plate, party: { name, tax_code, address, representative, position, phone },
 *         items: [{ name, qty, status, note }] }
 */
export async function acceptanceDocx(data) {
  const zip = await JSZip.loadAsync(fs.readFileSync(TEMPLATE));
  let xml = await zip.file('word/document.xml').async('string');
  const [y, m, d] = String(data.date || '').split('-');
  const A = data.party || {};

  // ---- Bang phu tung (bang dau tien): giu dong tieu de, nhan ban dong mau cho moi mon ----
  const tblMatch = xml.match(/<w:tbl>[\s\S]*?<\/w:tbl>/);
  if (tblMatch) {
    const tbl = tblMatch[0];
    const rows = tbl.match(/<w:tr(?:\s[^>]*)?>[\s\S]*?<\/w:tr>/g);
    const tpl = rows[1].replace(/\sw14:(paraId|textId)="[^"]*"/g, '');
    const cellsOf = (tr) => tr.match(/<w:tc>[\s\S]*?<\/w:tc>/g);
    const tplCells = cellsOf(tpl);
    const fallbackRPr = rPrOf((tplCells[2].match(RUN) || [])[0]);
    const setCell = (tc, text) => tc.replace(PARA, (p) => {
      const r = (p.match(RUN) || [])[0];
      return rewrite(p, [[rPrOf(r) || fallbackRPr, text]]);
    });
    const newRows = (data.items || []).map((it, i) => {
      const vals = [String(i + 1), it.name, fmtQty(it.qty), it.status || '', it.note || ''];
      let k = 0;
      return tpl.replace(/<w:tc>[\s\S]*?<\/w:tc>/g, (tc) => setCell(tc, vals[k++] ?? ''));
    });
    const start = tbl.indexOf(rows[0]) + rows[0].length;
    const last = rows[rows.length - 1];
    const end = tbl.lastIndexOf(last) + last.length;
    xml = xml.replace(tbl, tbl.slice(0, start) + newRows.join('') + tbl.slice(end));
  }

  // ---- Cac doan van ----
  let zone = ''; // '', 'A', 'B'
  xml = xml.replace(PARA, (p) => {
    const t = textOf(p);
    const runs = p.match(RUN) || [];
    const r0 = rPrOf(runs[0]);
    const longest = runs.reduce((a, r) => (textOf(r).length > textOf(a || '').length ? r : a), runs[0]);
    if (/^\s*BÊN A/i.test(t)) {
      zone = 'A';
      const label = textOf(runs[0]) || 'BÊN A: (Bên yêu cầu sửa chữa) ';
      return rewrite(p, [[r0, label.endsWith(' ') ? label : `${label} `], [rPrOf(runs[1]), A.name || '']]);
    }
    if (/^\s*BÊN B/i.test(t)) { zone = 'B'; return p; }
    if (d && /,\s*ngày\s+\d+\s+tháng\s+\d+\s+năm\s+\d+\s*$/i.test(t.trim()) && !/Hôm nay/i.test(t)) {
      return rewrite(p, [[r0, `${data.city || t.split(',')[0].trim()}, ngày ${d} tháng ${m} năm ${y}`]]);
    }
    if (/^\s*\(Xe ô tô, BKS/i.test(t)) {
      return rewrite(p, [[r0, `(Xe ô tô, BKS: ${data.plate || ''}`], [rPrOf(runs[runs.length - 1]), ')']]);
    }
    if (d && /^\s*Hôm nay ngày/i.test(t)) {
      const place = (t.match(/,\s*tại\s+(.*?),\s*chúng tôi/i) || [])[1] || '';
      return rewrite(p, [[r0, `Hôm nay ngày ${d} tháng ${m} năm ${y}${place ? `, tại ${place}` : ''}, chúng tôi gồm có:`]]);
    }
    if (zone !== 'A') return p;
    if (/^\s*Mã số thuế/i.test(t)) return rewrite(p, [[r0, 'Mã số thuế: '], [rPrOf(runs[1]) || r0, A.tax_code || '']]);
    if (/^\s*Địa chỉ/i.test(t)) return rewrite(p, [[r0, 'Địa chỉ: '], [rPrOf(longest) || r0, A.address || '']]);
    if (/^\s*Điện thoại/i.test(t)) return rewrite(p, [[r0, `Điện thoại: ${A.phone || ''}`]]);
    if (/^\s*Đại diện/i.test(t)) {
      return p
        .replace(/<w:t(?:\s[^>]*)?>Đại diện:\s*<\/w:t>/, `<w:t xml:space="preserve">Đại diện: ${esc(A.representative || '')}</w:t>`)
        .replace(/<w:t(?:\s[^>]*)?>Chức vụ:\s*<\/w:t>/, `<w:t xml:space="preserve">Chức vụ: ${esc(A.position || '')}</w:t>`);
    }
    return p;
  });

  zip.file('word/document.xml', xml);
  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
}
