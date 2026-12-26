/*
 * Doc hoa don dien tu (PDF tai tu trang tra cuu cua co quan thue / nha cung cap HDDT:
 * EasyInvoice, MISA, Viettel, VNPT...). Cac mau khac nhau nhung deu co cac nhan tieng Viet giong nhau:
 *   ben ban (dau trang) - "HOA DON GIA TRI GIA TANG" - Ngay .. thang .. nam .. - Ky hieu / So
 *   ben mua: "Ten don vi", "Ma so thue", "Dia chi"
 *   bang hang: STT | Ten hang hoa, dich vu | Don vi tinh | So luong | Don gia | Thanh tien
 *   "Cong tien hang", "Thue suat GTGT", "Tong cong tien thanh toan"
 * Cach doc: lay chu kem toa do (pdf.js), gom thanh dong theo y, chia cot bang theo vi tri tieu de cot.
 */

let pdfjs;
async function loadPdfjs() {
  pdfjs ||= await import('pdfjs-dist/legacy/build/pdf.mjs');
  return pdfjs;
}

/** Cac dong chu cua PDF (tren xuong duoi, qua nhieu trang). item: { x, w, s } */
async function pdfLines(buffer) {
  const { getDocument } = await loadPdfjs();
  const task = getDocument({ data: new Uint8Array(buffer), useSystemFonts: true, verbosity: 0, isEvalSupported: false });
  const doc = await task.promise;
  const lines = [];
  for (let p = 1; p <= doc.numPages; p++) {
    const page = await doc.getPage(p);
    const tc = await page.getTextContent();
    const rows = [];
    for (const it of tc.items) {
      if (!it.str || !it.str.trim()) continue;
      const y = it.transform[5];
      let row = rows.find((r) => Math.abs(r.y - y) <= 2.5);
      if (!row) rows.push((row = { y, items: [] }));
      row.items.push({ x: it.transform[4], w: it.width || 0, s: it.str.normalize('NFC') });
    }
    rows.sort((a, b) => b.y - a.y);
    for (const r of rows) {
      r.items.sort((a, b) => a.x - b.x);
      // Noi cac manh chu sat nhau (pdf hay cat giua tu: "Ngân h" + "à" + "ng")
      const merged = [];
      for (const it of r.items) {
        const last = merged[merged.length - 1];
        if (last && it.x - (last.x + last.w) < 1.5) {
          last.s += it.s;
          last.w = it.x + it.w - last.x;
        } else merged.push({ ...it });
      }
      lines.push({ page: p, y: r.y, items: merged, text: merged.map((i) => i.s).join(' ').replace(/\s+/g, ' ').trim() });
    }
    page.cleanup();
  }
  await task.destroy();
  return lines;
}

/** Gia tri sau dau ":" (dau tien) cua dong */
const after = (text) => {
  const i = text.indexOf(':');
  return i >= 0 ? text.slice(i + 1).trim() : '';
};
const taxCode = (s) => {
  const m = String(s || '').replace(/\s+/g, '').match(/\d{10}(-\d{3})?/);
  return m ? m[0] : '';
};
/** So kieu Viet Nam: "5.500.000" / "1,5" / "2" */
export function vnNumber(s) {
  let t = String(s || '').replace(/\s/g, '');
  if (!/\d/.test(t)) return null;
  if (/^-?[\d.]+,\d+$/.test(t)) t = t.replace(/\./g, '').replace(',', '.');
  else if (/^-?\d{1,3}(\.\d{3})+$/.test(t)) t = t.replace(/\./g, '');
  else if (/^-?\d{1,3}(,\d{3})+(\.\d+)?$/.test(t)) t = t.replace(/,/g, '');
  else t = t.replace(',', '.');
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}

/** Thong tin 1 ben (ten / MST / dia chi / dien thoai) tu cac dong cua phan do */
function party(lines, { nameLabel }) {
  const out = { name: '', tax_code: '', address: '', phone: '', account: '' };
  for (const l of lines) {
    const t = l.text;
    if (/Hình thức thanh toán|Payment method/i.test(t)) continue;
    if (!out.name && nameLabel.test(t) && after(t)) out.name = after(t);
    else if (!out.tax_code && /Mã số thuế|MST|Tax code/i.test(t)) out.tax_code = taxCode(after(t) || t);
    else if (!out.address && /^Địa chỉ|Address/i.test(t)) out.address = after(t);
    else if (!out.phone && /Điện thoại|Tel|Phone/i.test(t)) out.phone = (after(t).match(/[\d .()+-]{8,}/) || [''])[0].trim();
    else if (!out.account && /Tài khoản|A\/C/i.test(t)) out.account = after(t);
  }
  return out;
}

/** Dong danh so cot: "1 2 3 4 5 6 = 4 x 5 ...", "(1) (2) ... (6)=(4)x(5)", "A B C" */
function isNumberingRow(l) {
  return l.items.length > 2 && l.items.every((it) => /^(\(?\d{1,2}\)?(\s*[=x×*+-]\s*\(?\d{1,2}\)?)*|[A-Z])$/i.test(it.s.trim()));
}
const NOTE_ROW = /\bBKS\b|Biển số|biển kiểm soát|^SỬA CHỮA,? BẢO DƯỠNG/i;

const PLATE =/\b(\d{2}[A-Z]{1,2}\d?)\s*[-.]?\s*(\d{3}\.?\d{2}|\d{4,5})\b/;

export async function parseEInvoice(buffer) {
  const lines = await pdfLines(buffer);
  if (!lines.length) throw new Error('PDF không có chữ (có thể là ảnh scan)');
  const idx = (re, from = 0) => lines.findIndex((l, i) => i >= from && re.test(l.text));

  const titleAt = idx(/HÓA ĐƠN|HOÁ ĐƠN|INVOICE/i);
  const headerAt = idx(/\bSTT\b|^TT\b/i);
  const tableAt = headerAt >= 0 && /Tên hàng|hàng hóa|hàng hoá|dịch vụ|Description/i.test(lines[headerAt].text)
    ? headerAt
    : lines.findIndex((l) => /\bSTT\b/i.test(l.text) && /Tên hàng|hàng hóa|hàng hoá|dịch vụ/i.test(l.text));
  const buyerAt = idx(/Họ tên người mua|Tên người mua|Người mua hàng|Đơn vị mua|Buyer/i, Math.max(0, titleAt));

  // ---- Ben ban: tu dau trang den truoc phan ben mua ----
  const sellerLines = lines.slice(0, buyerAt > 0 ? buyerAt : Math.max(titleAt, 0));
  const seller = party(sellerLines, { nameLabel: /Đơn vị bán|Tên người bán|Người bán|Seller|Tên đơn vị/i });
  if (!seller.name) {
    const first = sellerLines.find((l) => /CÔNG TY|CTY|DOANH NGHIỆP|HỘ KINH DOANH|CỬA HÀNG|CHI NHÁNH/i.test(l.text) && !/:/.test(l.text));
    seller.name = first ? first.text : '';
  }
  // ---- Ben mua: tu nhan "nguoi mua" den bang hang ----
  const buyerLines = buyerAt >= 0 ? lines.slice(buyerAt, tableAt > buyerAt ? tableAt : buyerAt + 8) : [];
  const buyer = party(buyerLines, { nameLabel: /Tên đơn vị|Đơn vị mua|Company name|Tên công ty/i });
  if (!buyer.name) {
    const person = buyerLines.find((l) => /Họ tên người mua|Buyer/i.test(l.text) && after(l.text));
    buyer.name = person ? after(person.text) : '';
  }
  buyer.buyer_person = (buyerLines.find((l) => /Họ tên người mua/i.test(l.text)) || { text: '' }).text;
  buyer.buyer_person = after(buyer.buyer_person);

  // ---- Ngay, ky hieu, so ----
  let date = null;
  for (const l of lines.slice(0, tableAt > 0 ? tableAt : 40)) {
    const m = l.text.match(/Ngày\D{0,20}?(\d{1,2})\D{1,25}?(\d{1,2})\D{1,25}?(\d{4})/i);
    if (m) {
      date = `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
      break;
    }
  }
  const serialLine = lines.find((l) => /Ký hiệu|Serial/i.test(l.text));
  const serial = serialLine ? (after(serialLine.text).split(/\s+/)[0] || '') : '';
  const noLine = lines.find((l) => /^Số\s*(\(No\.?\))?\s*:|Số hóa đơn|Invoice No/i.test(l.text));
  const number = noLine ? (after(noLine.text).match(/\d+/) || [''])[0] : '';

  // ---- Bang hang ----
  const items = [];
  const notes = [];
  let totals = { subtotal: null, vat_rate: '', vat: null, total: null };
  if (tableAt >= 0) {
    // Tieu de cot co the nam tren 2-3 dong ("Đơn / vị tính", "Số / lượng", "(Unit)"...):
    // gom cac dong sat dong tieu de (cung trang), roi gom chu theo cot (khoang x chong nhau).
    const sameBand = (l, ref) => l && l.page === ref.page && Math.abs(l.y - ref.y) <= 12;
    let bandFrom = tableAt;
    while (sameBand(lines[bandFrom - 1], lines[bandFrom]) && !/:/.test(lines[bandFrom - 1].text)) bandFrom--;
    let bandTo = tableAt;
    while (
      sameBand(lines[bandTo + 1], lines[bandTo]) &&
      !isNumberingRow(lines[bandTo + 1]) &&
      !/^\d+$/.test(lines[bandTo + 1].items[0].s.trim())
    ) bandTo++;
    const band = lines.slice(bandFrom, bandTo + 1);
    const bandTexts = new Set(band.map((l) => l.text));

    const clusters = [];
    for (const it of band.flatMap((l, li) => l.items.map((x) => ({ ...x, li }))).sort((a, b) => a.x - b.x)) {
      const c = clusters[clusters.length - 1];
      if (c && it.x <= c.r + 2) {
        c.parts.push(it);
        c.r = Math.max(c.r, it.x + it.w);
      } else clusters.push({ l: it.x, r: it.x + it.w, parts: [it] });
    }
    for (const c of clusters) c.label = c.parts.sort((a, b) => a.li - b.li || a.x - b.x).map((p) => p.s).join(' ').replace(/\s+/g, ' ').trim();
    // Gan ten cot theo nhan; cot khong nhan ra (thue suat, chiet khau...) van giu cho rieng
    const rules = [
      ['stt', /\bSTT\b|^TT\b|\(No\.?\)/i],
      ['name', /Tên hàng|hàng hóa|hàng hoá|dịch vụ|Diễn giải|Description/i],
      ['unit', /Đơn vị|ĐVT/i],
      ['qty', /Số lượng|\bSL\b|Quantity/i],
      ['price', /Đơn giá|Unit price/i],
      ['amount', /Thành tiền|Amount/i, /sau thuế|đã có thuế|gồm thuế/i],
      ['tax', /Tiền thuế|VAT amount/i],
      ['total', /sau thuế|đã có thuế|gồm thuế|Tổng cộng/i],
    ];
    for (const [k, re, not] of rules) {
      const c = clusters.find((x) => !x.k && re.test(x.label) && !(not && not.test(x.label)));
      if (c) c.k = k;
    }
    // Ranh gioi cot = giua khoang trong giua 2 tieu de ke nhau (cot STT hep, cot ten rong
    // nen khong dung "tam gan nhat": ten ngan "Chân máy" se bi hut sang cot STT)
    const cols = clusters.map((c, i) => ({
      k: c.k || `x${i}`,
      end: i < clusters.length - 1 ? (c.r + clusters[i + 1].l) / 2 : Infinity,
    }));
    const colOf = (it) => {
      const c = it.x + it.w / 2;
      const k = (cols.find((x) => c < x.end) || cols[cols.length - 1]).k;
      // Cot STT chi chua so; chu ngan can le trai ("Bánh đà") co the lot vao vung STT -> la ten hang
      if (k === 'stt' && !/^\d{1,4}\.?$/.test(it.s.trim()) && cols.some((x) => x.k === 'name')) return 'name';
      return k;
    };

    const rows = [];
    for (let i = bandTo + 1; i < lines.length; i++) {
      const l = lines[i];
      if (/Cộng tiền hàng|Tổng cộng|Tổng tiền|Tổng hợp|Sub ?total|Cộng tiền|Total/i.test(l.text)) break;
      if (bandTexts.has(l.text) || isNumberingRow(l)) continue; // tieu de lap lai o trang sau / dong "1 2 3 ... 6 = 4 x 5"
      if (/Tên hàng|Name of goods|\(Unit\)|\(No\.\)/i.test(l.text)) continue;
      const cells = {};
      for (const it of l.items) {
        const k = colOf(it);
        cells[k] = cells[k] ? `${cells[k]} ${it.s}` : it.s;
      }
      rows.push({ y: l.y, page: l.page, cells });
    }
    // Dong ghi chu trong bang (khong STT), VD "SỬA CHỮA, BẢO DƯỠNG XE Ô TÔ BKS: 29K - 13421":
    // khong phai mon hang -> bo ra, chi dung de lay bien so.
    const isAnchor = (r) => /^\d+$/.test((r.cells.stt || '').trim());
    for (let i = 0; i < rows.length; ) {
      if (isAnchor(rows[i])) { i++; continue; }
      let j = i + 1;
      while (j < rows.length && !isAnchor(rows[j]) && rows[j].page === rows[j - 1].page && rows[j - 1].y - rows[j].y < 14) j++;
      const text = rows.slice(i, j).map((r) => Object.values(r.cells).join(' ')).join(' ').replace(/\s+/g, ' ').trim();
      if (NOTE_ROW.test(text)) {
        notes.push(text);
        rows.splice(i, j - i);
      } else i = j;
    }
    // Dong co STT la mot mon hang; dong chi co chu o cot ten la phan noi tiep cua mon gan nhat
    const anchors = rows.filter((r) => /^\d+$/.test((r.cells.stt || '').trim()));
    for (const a of anchors) a.parts = [a];
    for (const r of rows) {
      if (anchors.includes(r)) continue;
      const near = anchors
        .filter((a) => a.page === r.page)
        .sort((a, b) => Math.abs(a.y - r.y) - Math.abs(b.y - r.y))[0];
      if (near && Math.abs(near.y - r.y) < 30) near.parts.push(r);
      else if (r.cells.name) {
        // Dong khong STT (ghi chu trong bang, VD "Bien so xe ...") -> giu thanh 1 dong rieng
        anchors.push({ ...r, parts: [r], loose: true });
      }
    }
    anchors.sort((a, b) => a.page - b.page || b.y - a.y);
    for (const a of anchors) {
      a.parts.sort((x, y) => y.y - x.y);
      const get = (k) => a.parts.map((p) => p.cells[k]).filter(Boolean).join(' ').replace(/\s+/g, ' ').trim();
      const name = get('name');
      if (!name) continue;
      items.push({
        stt: a.loose ? null : Number(a.cells.stt),
        name,
        unit: get('unit'),
        qty: vnNumber(get('qty')),
        unit_price: vnNumber(get('price')),
        amount: vnNumber(get('amount')),
      });
    }
    // ---- Tong tien ---- (so nam o cot nao thi la tien do: thanh tien / tien thue / sau thue)
    for (const l of lines.slice(bandTo + 1)) {
      const vals = l.items.map((i) => ({ n: vnNumber(i.s), k: colOf(i) })).filter((x) => x.n !== null && x.n >= 1000);
      const lastNum = vals.length ? vals[vals.length - 1].n : null;
      const inCol = (k) => (vals.find((x) => x.k === k) || { n: null }).n;
      if (totals.subtotal === null && /Cộng tiền hàng|Sub ?total/i.test(l.text)) {
        totals.subtotal = inCol('amount') ?? (vals[0] ? vals[0].n : null);
        if (totals.vat === null) totals.vat = inCol('tax');
        if (totals.total === null) totals.total = inCol('total');
      }
      if (!/chịu thuế/i.test(l.text) && /Thuế suất/i.test(l.text)) {
        const m = l.text.match(/(\d+(?:[.,]\d+)?)\s*%|KCT|\bKKKNT\b/i);
        if (m) totals.vat_rate = m[0];
      }
      if (totals.vat === null && /Tiền thuế GTGT|VAT amount/i.test(l.text) && !/Thành tiền/i.test(l.text)) totals.vat = lastNum;
      if (totals.total === null && /Tổng cộng tiền thanh toán|Tổng tiền thanh toán|Total payment/i.test(l.text)) totals.total = lastNum;
      // Bang "Tổng hợp" (FPT...): dong "Tổng cộng  <truoc thue>  <tien thue>  <thanh toan>"
      if (totals.subtotal === null && /^Tổng cộng\b(?! tiền)/i.test(l.text) && vals.length >= 2) {
        totals.subtotal = vals[0].n;
        if (vals.length >= 3) totals.vat = vals[1].n;
        totals.total = vals[vals.length - 1].n;
      }
    }
    // Mau co cot "Thuế suất" trong bang: lay neu moi dong cung mot muc
    const rates = new Set(rows.map((r) => Object.values(r.cells).find((v) => /^\d+(?:[.,]\d+)?%$/.test(String(v).trim()))).filter(Boolean));
    if (rates.size === 1) totals.vat_rate = [...rates][0];
    if (totals.total === null && totals.subtotal !== null) totals.total = totals.subtotal + (totals.vat || 0);
  }

  // ---- Bien so xe (neu hoa don co ghi): uu tien trong bang hang, sau do toan van ----
  const plateIn = (s) => {
    const m = String(s).toUpperCase().match(PLATE);
    return m ? `${m[1]} - ${m[2]}` : '';
  };
  let plate = '';
  for (const n of notes) if (!plate) plate = plateIn(n);
  for (const it of items) if (!plate &&/BKS|biển|xe/i.test(it.name)) plate = plateIn(it.name);
  for (const l of lines) if (!plate && /BKS|Biển số|biển kiểm soát/i.test(l.text)) plate = plateIn(l.text);

  return { seller, buyer, date, serial, number, items, totals, plate };
}
