// Nap bang gia ban vat tu tu file "doanh thu thang ..." (cot: NOI DUNG PHU TUNG | SL | DON GIA) vao danh muc vat tu.
//   node src/import-price-list.js "<file.xlsx>"          chi xem truoc, khong ghi
//   node src/import-price-list.js "<file.xlsx>" --ghi    them cac dong con thieu vao gara.db (tu sao luu truoc)
//   node src/import-price-list.js "<file.xlsx>" --thay   thay bang gia cu bang file nay: them dong moi, xoa dong cu khong co trong file
//                                                        (giu vat tu da co trong phieu / kho, vat tu tu them tay, loai xe va gia da sua)
// - Cung ten nhung khac gia (xe Transit / Solati) -> moi gia 1 dong, loai xe de trong cho nguoi dung gan.
// - Dong cong tho / dich vu vao cung danh muc voi kind = 'labor' (ma CTnnnn). Bo dong khong co gia, dong khong phai cong (tru no, thu ho...). Chay lai khong tao trung, khong dung toi gia/loai da sua.
import path from 'node:path';
import ExcelJS from 'exceljs';
import { DATA_DIR, all, db, run, tx } from './db.js';
import { cellNumber, cellText, findHeader } from './excel/common.js';

const [file, flag] = process.argv.slice(2);
if (!file) throw new Error('Thieu duong dan file Excel');

const key = (s) => s.normalize('NFC').toLowerCase().replace(/\s+/g, ' ').trim();
// Loi go hay gap trong so doanh thu -> cach viet chung
const TYPOS = [
  [/^(côngt|côg) /g, 'công '], [/(^| )(s[ửu] l[ýí]|xử lí)(?= |$)/g, '$1xử lý'], [/công ửa/g, 'công sửa'], [/giamr xóc/g, 'giảm xóc'], [/làm giơ đăng/g, 'làm rơ các đăng'], [/giơ (khớp |)các đăng/g, 'rơ $1các đăng'],
  [/máy phanh sau/g, 'má phanh sau'], [/chảy sầu/g, 'chảy dầu'], [/tháo tháo/g, 'tháo'], [/thay thay/g, 'thay'], [/điều hào/g, 'điều hoà'], [/ép ông/g, 'ép ống'], [/khí tải/g, 'khí thải'],
  [/(^| )(rotun|rtuyn|rotuyn tuyn|rotuyntuyn)(?= |$)/g, '$1rotuyn'], [/(^| )(supast|suppast|suppats?|supas|súppat|supát|súpat)(?= |$)/g, '$1supat'],
  [/curroa|cuora/g, 'curoa'], [/(^| )(tubo|tubro|tubrro|turro|urbo)(?= |$)/g, '$1turbo'], [/katanich/g, 'katnich'], [/xuốt phanh/g, 'suốt phanh'],
  [/(^| )(puli|puy)(?= )/g, '$1puly'], [/giảm sóc/g, 'giảm xóc'], [/(^| )bi tì(?= |$)/g, '$1bi tỳ'], [/(^| )dàn(?= )/g, '$1giàn'], [/^dầy máy$|^dàu máy$/g, 'dầu máy'],
  [/báh đà/g, 'bánh đà'], [/báng răng/g, 'bánh răng'], [/bà ép/g, 'bàn ép'], [/lá (ôcn|côcn)/g, 'lá côn'], [/nướcm mát/g, 'nước mát'], [/(mát|náy) phát|máy pahst/g, 'máy phát'],
  [/bơn nước/g, 'bơm nước'], [/(dích|zích) đề/g, 'dích đề'], [/^buzi$/g, 'bugi'], [/xinhan|xin nhan/g, 'xi nhan'], [/giơng/g, 'gioăng'], [/gioăng gtam/g, 'gioăng tam'],
  [/(^| )(gíp|gips|ghít|ghip)(?= |$)/g, '$1ghíp'], [/cjoior/g, 'chổi'], [/díeesel/g, 'diesel'], [/^lọ diesel/g, 'lọc diesel'], [/kiim phun/g, 'kim phun'], [/điều hoad/g, 'điều hoà'],
  [/^b may ơ/g, 'bi may ơ'], [/may oă/g, 'may ơ'], [/phớp láp/g, 'phớt láp'], [/tăng xicgh/g, 'tăng xích'], [/xích (bơim dầu|bơm duầ)/g, 'xích bơm dầu'], [/phanh sua/g, 'phanh sau'],
  [/má phnah/g, 'má phanh'], [/vụm van/g, 'cụm van'], [/động sơ/g, 'động cơ'], [/điều khển/g, 'điều khiển'], [/tuy o|(^| )ty ô/g, '$1tuy ô'], [/trục am$/g, 'trục cam'], [/long đen hân/g, 'long đen chân'], [/châm kim/g, 'chân kim'],
];
const fixTypo = (s) => TYPOS.reduce((x, [re, to]) => x.replace(re, to), s);
// Khoa gop ten: bo dau, ngoac, dau cau, khoang trang ("Phớt láp sau (lái)" = "Phớt láp sau lái"). Rieng "Lốc" (may nen) khac "Lọc".
const loose = (s) => fixTypo(key(s)).replace(/^lốc/, 'maynen').normalize('NFD').replace(/đ/g, 'd').replace(/[^a-z0-9]+/g, '');
const LABOR = new RegExp('^(' + [
  'công(?! tắ)', 'côngt', 'côg', 'bảo d[ưu][ỡờ]ng', 'vệ sinh', 'chạy', 'cân ', 'làm ', 'láng', 'mài', 'nạp', 'phay', 'sửa', 'thay', 'kiểm tra', 'lập trình', 'gò ', 'cấy ', 'chế ',
  'tháo', 'ép', 'đánh bóng', 'đóng', 'hàn', 'c[ắă]t khí', 'tán ', 'đảo lốp', 'đấu đèn', 'đốt', 'đục', 'hạ bình', 'hạ hộp', 'ngâm', 's[ửu] l[ýí]', 'xử l[ýí]', 'cứu hộ', 'đi cứu hộ', 'gửi', 'xe \\d',
  'quay đồng hồ', 'thu hộ', 'thử', 'treo lốp', 'trừ nợ', 'tua', 'xe cứu hộ', 'chỉnh', 'tăng phanh tay',
].join('|') + ')');

// Khong phai cong viec ban cho khach -> khong nap
const NOT_WORK = /^(trừ nợ|thu hộ|gửi|xe \d|công$|công thay$|công sửa chữa bồi dưỡng)/;
// Cong tho: sua loi go ngay trong ten hien thi
const laborName = (s) => {
  const x = TYPOS.reduce((t, [re, to]) => t.replace(new RegExp(re.source, 'gi'), to), s);
  return x[0].toUpperCase() + x.slice(1);
};

const wb = new ExcelJS.Workbook();
await wb.xlsx.readFile(file);
const names = new Map(); // key -> { spell: Map(ten -> so lan), prices: Map(gia -> so lan) }
const bump = (m, k) => m.set(k, (m.get(k) || 0) + 1);
const st = { rows: 0, noPrice: 0, labor: 0, skip: 0 };
for (const ws of wb.worksheets) {
  const h = findHeader(ws, { name: ['NOI DUNG PHU TUNG'], price: ['DON GIA'] }, ['name', 'price']);
  if (!h) { console.log(`Bo qua sheet "${ws.name}": khong thay cot NOI DUNG PHU TUNG / DON GIA`); continue; }
  for (let r = h.row + 1; r <= ws.rowCount; r++) {
    const name = cellText(ws.getRow(r).getCell(h.cols.name).value).normalize('NFC').replace(/\s+/g, ' ').trim();
    if (!name) continue;
    st.rows++;
    const price = cellNumber(ws.getRow(r).getCell(h.cols.price).value);
    const labor = LABOR.test(key(name));
    if (NOT_WORK.test(key(name))) { st.skip++; continue; }
    if (!(price > 0)) { st.noPrice++; continue; }
    if (labor) st.labor++;
    const k = loose(name);
    if (!names.has(k)) names.set(k, { labor, spell: new Map(), prices: new Map() });
    bump(names.get(k).spell, name);
    bump(names.get(k).prices, price);
  }
}

// Nhieu lan nhat; bang nhau thi lay cach viet du dau hon
const bestName = (m) => {
  const clean = [...m].filter(([n]) => fixTypo(key(n)) === key(n));
  return top(clean.length ? new Map(clean) : m);
};
const top = (m) => [...m].sort((a, b) => b[1] - a[1] || String(b[0]).normalize('NFD').length - String(a[0]).normalize('NFD').length)[0][0];
const items = [];
for (const [k, e] of names) {
  const common = top(e.prices);
  for (const [price, n] of e.prices) {
    const odd = !e.labor && e.prices.size > 1 && (price >= common * 5 || price <= common / 5);
    items.push({ ref: `${k}|${price}`, kind: e.labor ? 'labor' : 'part', name: e.labor ? laborName(bestName(e.spell)) : bestName(e.spell), price, note: `Giá bán ${n} lần (${path.basename(file, '.xlsx')})${odd ? ' — KIỂM TRA LẠI GIÁ' : ''}`, odd });
  }
}
items.sort((a, b) => a.name.localeCompare(b.name, 'vi') || a.price - b.price);

console.log(`Dong co noi dung: ${st.rows} | cong tho: ${st.labor} | khong phai cong, bo qua: ${st.skip} | khong co gia: ${st.noPrice}`);
console.log(`Ten vat tu: ${names.size} | ten co nhieu gia: ${[...names.values()].filter((e) => e.prices.size > 1).length} | dong ten+gia: ${items.length} (cong tho ${items.filter((i) => i.kind === 'labor').length})`);
console.log('Gia bat thuong:\n' + items.filter((i) => i.odd).map((i) => `  ${i.name}: ${i.price}`).join('\n'));

// So voi bang gia dang co: khoa = ten (da gop) + gia goc
const want = new Map(items.map((i) => [i.ref, i]));
const keep = new Map(); // ref -> dong dang co
const extra = []; // dong cu khong con can
const old = all(`SELECT p.*, (SELECT COUNT(*) FROM stock_moves WHERE part_id = p.id) + (SELECT COUNT(*) FROM repair_items WHERE part_id = p.id) AS used
  FROM parts p WHERE price_ref <> '' ORDER BY used DESC, car_type <> '' DESC, id`);
for (const p of old) {
  const ref = `${loose(p.name)}|${p.price_ref.split('|').pop()}`;
  if (want.has(ref) && !keep.has(ref)) keep.set(ref, p);
  else extra.push(p);
}
const fresh = items.filter((i) => !keep.has(i.ref));
const drop = flag === '--thay' ? extra.filter((p) => !p.used) : [];
console.log(`Giu: ${keep.size} | them moi: ${fresh.length} | xoa: ${drop.length} | khong co trong file nhung dang dung nen giu: ${extra.filter((p) => p.used).map((p) => p.name + ' ' + p.price).join(', ') || '(khong)'}`);
const lost = drop.filter((p) => p.car_type);
if (lost.length) console.log('Dong da gan loai xe se bi xoa: ' + lost.map((p) => `${p.name} ${p.price} ${p.car_type}`).join(', '));

if (flag === '--ghi' || flag === '--thay') {
  const bak = path.join(DATA_DIR, `gara-truoc-khi-nap-gia-${Date.now()}.db`);
  db.exec(`VACUUM INTO '${bak.replaceAll("'", "''")}'`);
  tx(() => {
    for (const p of drop) run('DELETE FROM parts WHERE id = ?', p.id);
    if (flag === '--thay') for (const [ref, p] of keep) run('UPDATE parts SET name = ?, note = ?, price_ref = ? WHERE id = ?', want.get(ref).name, want.get(ref).note, ref, p.id);
    const last = (pre) => all('SELECT code FROM parts WHERE code GLOB ?', `${pre}[0-9]*`).reduce((m, r) => Math.max(m, parseInt(r.code.slice(2), 10) || 0), 0);
    const no = { GB: last('GB'), CT: last('CT') };
    for (const i of fresh) {
      const pre = i.kind === 'labor' ? 'CT' : 'GB';
      run('INSERT INTO parts (code, name, price, note, price_ref, kind) VALUES (?, ?, ?, ?, ?, ?)', `${pre}${String(++no[pre]).padStart(4, '0')}`, i.name, i.price, i.note, i.ref, i.kind);
    }
  });
  console.log(`DA GHI. Ban sao luu: ${bak}`);
}
