import path from 'node:path';
import { createRequire } from 'node:module';

/*
 * Doc anh phieu sua chua (co so khac gui qua Zalo) -> ngay, nha xe, bien so, tong tien.
 * Chay ngay tren may (tesseract, tieng Viet), khong gui anh ra ngoai, khong can mang.
 * Cach lam: bo nen vang + duong ke bang, doc 2-3 luot o cac co khac nhau roi so voi nhau; luot nao cung ra giong nhau moi coi la chac.
 * Khong chac thi ghi ten o do vao `unsure` de nguoi dung nhin lai anh.
 */
const require = createRequire(import.meta.url);
const WIDTHS = [1650, 1150, 2200];
const MAX_PIXELS = 60e6;
const MIN_DIGIT = 7.5; // chu so thap hon chung nay diem anh thi de nham 5/8, 0/9 -> bat nguoi dung nhin lai

const bare = (s) => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[đĐ]/g, 'd').toLowerCase();

// ---------------- Lam sach anh ----------------
/** Bo mau (nen vang, chu do thanh trang) va xoa duong ke bang -> canvas den trang */
function cleaned(img, createCanvas) {
  // Anh chup dien thoai qua lon thi thu nho truoc cho nhanh
  const k = Math.min(1, 2200 / img.width);
  const W = Math.round(img.width * k);
  const H = Math.round(img.height * k);
  const canvas = createCanvas(W, H);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, W, H);
  ctx.drawImage(img, 0, 0, W, H);
  const data = ctx.getImageData(0, 0, W, H);
  const px = data.data;
  const gray = new Uint8Array(W * H);
  for (let i = 0; i < gray.length; i++) gray[i] = px[i * 4]; // kenh do
  const line = new Uint8Array(W * H);
  // n duong song song, moi duong dai m diem: vet den lien tuc dai hon `min` la duong ke
  const scan = (n, m, at, min) => {
    for (let a = 0; a < n; a++) {
      let from = -1;
      let last = -1;
      for (let b = 0; b <= m; b++) {
        if (b < m && gray[at(a, b)] < 150) {
          if (from < 0) from = b;
          last = b;
        } else if (from >= 0 && (b - last > 2 || b === m)) {
          if (last - from >= min) {
            for (let j = from; j <= last; j++) for (let o = -1; o <= 1; o++) if (a + o >= 0 && a + o < n) line[at(a + o, j)] = 1;
          }
          from = -1;
        }
      }
    }
  };
  scan(H, W, (y, x) => y * W + x, Math.max(40, W * 0.09));
  scan(W, H, (x, y) => y * W + x, Math.max(24, W * 0.05));
  for (let i = 0; i < gray.length; i++) {
    px[i * 4] = px[i * 4 + 1] = px[i * 4 + 2] = line[i] ? 255 : gray[i];
    px[i * 4 + 3] = 255;
  }
  ctx.putImageData(data, 0, 0);

  // Cat bo le trang quanh phieu de chu duoc phong to toi da
  const cols = new Uint32Array(W);
  const rows = new Uint32Array(H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (gray[y * W + x] < 150) { cols[x]++; rows[y]++; }
  const edge = (a) => [a.findIndex((n) => n > 1), a.findLastIndex((n) => n > 1)];
  const [x0, x1] = edge(cols);
  const [y0, y1] = edge(rows);
  if (x0 < 0 || y0 < 0 || x1 - x0 < 50 || y1 - y0 < 50) return canvas;
  const m = 12;
  const out = createCanvas(x1 - x0 + 2 * m, y1 - y0 + 2 * m);
  const octx = out.getContext('2d');
  octx.fillStyle = '#fff';
  octx.fillRect(0, 0, out.width, out.height);
  octx.drawImage(canvas, m - x0, m - y0);
  return out;
}

function resized(canvas, width, createCanvas) {
  const s = width / canvas.width;
  const out = createCanvas(width, Math.round(canvas.height * s));
  const ctx = out.getContext('2d');
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(canvas, 0, 0, out.width, out.height);
  return out.toBuffer('image/png');
}

// ---------------- Hieu chu doc duoc ----------------
const pad = (n) => String(n).padStart(2, '0');

function findDate(lines) {
  for (const l of lines) {
    const m = bare(l).match(/ng.y\D{0,4}(\d{1,2})\D{0,4}th.ng\D{0,4}(\d{1,2})\D{0,6}n.\w{0,2}\D{0,4}(20\d{2})/) || l.match(/\b(\d{1,2})[/-](\d{1,2})[/-](20\d{2})\b/);
    if (!m) continue;
    const [d, mo, y] = [+m[1], +m[2], +m[3]];
    const t = new Date(Date.UTC(y, mo - 1, d));
    if (t.getUTCMonth() === mo - 1 && t.getUTCDate() === d) return `${y}-${pad(mo)}-${pad(d)}`;
  }
  return '';
}

const PLATE = /(?<![0-9A-Z])(\d{2})\s?([A-Z]{1,2})\s*[-–—.]?\s*(\d{3}[.\s]?\d{2}|\d{4})(?!\d)/;
function findPlate(lines) {
  const at = lines.findIndex((l) => /bks|bao du.ng xe/.test(bare(l)));
  for (const l of at < 0 ? lines : [lines[at], ...lines]) {
    const m = l.replace(/^.*BKS\s*[:;.]?/i, '').toUpperCase().match(PLATE);
    if (m) return `${m[1]}${m[2]} - ${m[3].replace(/\D/g, '')}`;
  }
  return '';
}

function findFleet(lines) {
  for (const l of lines) {
    const m = l.normalize('NFC').match(/nh\S{1,2}\s*x[eèéẻẽẹê]\s*[:;.]?\s*(.*)$/i);
    if (!m) continue;
    // Loi hay gap cua bo doc: "ư" thanh "ir"
    return m[1].replace(/ir(?=[ơờớởỡợ])/g, 'ư').replace(/IR(?=[ƠỜỚỞỠỢ])/g, 'Ư').replace(/^[^\p{L}\d]+|[^\p{L}\d)]+$/gu, '').replace(/\s+/g, ' ');
  }
  return '';
}

/** Cac so tien tren 1 dong: "1.250.000", "315,000" */
const moneys = (l) => [...l.replace(/(\d)\s*([.,])\s*(?=\d{3}(?!\d))/g, '$1$2').matchAll(/(?<![\d.,])\d{1,3}(?:[.,]\d{3})+(?![\d.,]*\d)/g)].map((m) => Number(m[0].replace(/\D/g, '')));

/** Cac dong hang: "3 Cao su càng A trên 4 300.000 1.200.000" -> { name, qty, price, amount } */
function findItems(lines) {
  const out = [];
  for (const l of lines) {
    if (/bks|bao du.ng xe/.test(bare(l))) continue;
    const at = l.search(/(?<![\d.,])\d{1,3}(?:\s*[.,]\s*\d{3})+(?!\d)/);
    const sums = moneys(l);
    // Bo so thu tu dau dong va so luong cuoi ten (so 1 hay bi doc thanh l, I, |, ])
    let name = (at < 0 ? l : l.slice(0, at)).replace(/^[\s|]*(\d{1,2}|[lI|\]])\s*[.,:]?\s+(?=\S)/, '').trim();
    let seen = null;
    if (at >= 0) {
      const m = name.match(/^(.*\S)\s+(\d+(?:[.,]\d+)?|[lI|\]!])$/);
      if (m) { name = m[1]; seen = /\d/.test(m[2]) ? Number(m[2].replace(',', '.')) : 1; }
    }
    name = name.replace(/^[^\p{L}\d(]+|[^\p{L}\d)"%+]+$/gu, '').replace(/\s+/g, ' ');
    if ((name.match(/\p{L}/gu) || []).length < 2) continue;
    if (!sums.length) {
      // Dong trong bang chi co ten, khong ghi tien: phai co so thu tu dau dong moi tinh la 1 mon
      if (/^\d{1,2}[.,]?\s+\p{L}{2}/u.test(l)) out.push({ name, qty: null, price: null, amount: null });
      continue;
    }
    const amount = sums[sums.length - 1];
    const price = sums.length > 1 ? sums[sums.length - 2] : amount;
    // So luong tinh tu thanh tien / don gia, chac hon chu so doc duoc ("3,5" hay bi doc thanh 35)
    const q = Math.round((amount / price) * 1000) / 1000;
    const fits = q > 0 && Math.abs(q * price - amount) < 1;
    out.push({ name, qty: fits ? q : seen ?? 1, price, amount });
  }
  return out;
}

function findTotal(lines) {
  const head = lines.findIndex((l) => /don\s*gia|thanh\s*tien|noi\s*d.ng/.test(bare(l)));
  const body = lines.slice(head + 1);
  const isSum = (l) => /t.ng\s*ti.n|c.ng\s*ti.n|ti.n\s*thanh|thu.\s*gtgt|gtgt/.test(bare(l));
  const first = body.findIndex(isSum);
  if (first < 0) return { total: null, proven: false, items: [] };
  const items = findItems(body.slice(0, first));
  const below = body.slice(first).filter(isSum).map((l) => moneys(l).pop()).filter(Boolean);
  if (!below.length) return { total: null, proven: false, items };
  const total = below[below.length - 1];
  const sum = items.reduce((n, it) => n + (it.amount || 0), 0);
  // Cong cac dong hang (them thue neu co) ra dung tong -> chac chan
  const taxed = below.length >= 3 && below[0] + below[1] === total && below[0] === sum;
  return { total, proven: sum === total || taxed, items };
}

export function parseSlip(text) {
  const lines = text.normalize('NFC').split('\n').map((l) => l.trim()).filter(Boolean);
  return { date: findDate(lines), plate: findPlate(lines), fleet: findFleet(lines), ...findTotal(lines) };
}

/** Gop nhieu luot doc: gia tri duoc nhieu luot dong y nhat; >= 2 luot giong nhau la chac */
function vote(reads, key) {
  const n = new Map();
  for (const r of reads) if (r[key]) n.set(r[key], (n.get(r[key]) || 0) + 1);
  const best = [...n].sort((a, b) => b[1] - a[1])[0];
  // Nha xe de trong (khach le): cac luot deu khong thay ten thi coi la doc xong
  const none = key === 'fleet' && !best && reads.length >= 2;
  return { value: best ? best[0] : key === 'total' ? null : '', sure: none || (!!best && best[1] >= 2) };
}

/** Lay cac dong hang cua luot cong ra dung tong; moi mon kem cac cach doc ten o nhung luot co cung so dong */
function pickItems(reads) {
  const best = reads.find((r) => r.proven) || [...reads].sort((a, b) => b.items.length - a.items.length)[0];
  const same = reads.filter((r) => r.items.length === best.items.length);
  return best.items.map((it, i) => ({ ...it, names: [it.name, ...same.filter((r) => r !== best).map((r) => r.items[i].name)] }));
}

/** Chieu cao chu so (diem anh goc) cua cac so tien doc duoc */
function digitHeight(blocks, scale) {
  const hs = [];
  for (const b of blocks || []) for (const p of b.paragraphs) for (const l of p.lines) for (const w of l.words) {
    if (/^\d{1,3}([.,]\d{3})+$/.test(w.text)) hs.push((w.bbox.y1 - w.bbox.y0) / scale);
  }
  hs.sort((a, b) => a - b);
  return hs.length ? hs[hs.length >> 1] : 0;
}

// ---------------- Bo doc chu ----------------
let worker = null;
let idle = null;
let queue = Promise.resolve();

async function getWorker() {
  if (!worker) {
    const { createWorker, OEM } = await import('tesseract.js');
    const langPath = path.join(path.dirname(require.resolve('@tesseract.js-data/vie/package.json')), '4.0.0_best_int');
    worker = await createWorker('vie', OEM.LSTM_ONLY, { langPath, cacheMethod: 'none', gzip: true, errorHandler: () => {} });
    await worker.setParameters({ tessedit_pageseg_mode: '6' });
  }
  return worker;
}

/** -> { date, plate, fleet, total, items: [{ names, qty, price, amount }], unsure: [ten o khong chac] }. Moi lan 1 anh */
export function readSlip(buffer) {
  const job = queue.then(() => read(buffer));
  queue = job.catch(() => {});
  return job;
}

async function read(buffer) {
  clearTimeout(idle);
  const { createCanvas, loadImage } = await import('@napi-rs/canvas');
  const img = await loadImage(buffer);
  if (!img.width || img.width * img.height > MAX_PIXELS) throw new Error('ảnh quá lớn');
  const canvas = cleaned(img, createCanvas);
  const shrink = Math.min(1, 2200 / img.width);
  const w = await getWorker();
  const reads = [];
  let out;
  let small = true;
  try {
    for (const width of WIDTHS) {
      const { data } = await w.recognize(resized(canvas, width, createCanvas), {}, { text: true, blocks: true });
      if (digitHeight(data.blocks, (width / canvas.width) * shrink) >= MIN_DIGIT) small = false;
      reads.push(parseSlip(data.text));
      const v = Object.fromEntries(['date', 'plate', 'fleet', 'total'].map((k) => [k, vote(reads, k)]));
      const proven = reads.find((r) => r.proven);
      if (proven) v.total = { value: proven.total, sure: true };
      out = { ...Object.fromEntries(Object.entries(v).map(([k, x]) => [k, x.value])), unsure: Object.keys(v).filter((k) => !v[k].sure) };
      if (!out.unsure.length) break;
    }
  } finally {
    // 5 phut khong dung thi tat bo doc cho nhe may
    idle = setTimeout(() => { worker?.terminate(); worker = null; }, 300000);
    idle.unref?.();
  }
  if (small) out.unsure = [...new Set([...out.unsure, 'date', 'plate', 'total'])];
  return { ...out, small, items: pickItems(reads) };
}
