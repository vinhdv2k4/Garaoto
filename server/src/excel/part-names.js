// Gop cac cach ghi khac nhau cua cung mot mon trong file doanh thu (go nham, viet tat, goi hai ten) ve 1 ten.
// Giu dau tieng Viet khi so: bo dau thi "dầu" va "đầu" thanh mot. Them cach ghi moi vao 2 bang duoi day.

// Loi go: sua tung cum chu
const TYPOS = [
  [/náy phát/, 'máy phát'], [/địa tu/, 'đại tu'], [/may ở/, 'may ơ'], [/giơng/, 'gioăng'], [/duầ/, 'dầu'], [/xicgh/, 'xích'], [/tỹ/, 'tỳ'],
  [/kiim/, 'kim'], [/díeesel/, 'diesel'], [/hoad/, 'hoà'], [/dầu lanh$/, 'dầu lạnh'], [/phánh/, 'phanh'], [/năp/, 'nắp'], [/xuốt/, 'suốt'],
  [/^bơn/, 'bơm'], [/qủa/, 'quả'], [/píttong/, 'pít tông'], [/^côngt /, 'công '], [/tháy/, 'thay'], [/tắtc/, 'tắc'], [/^cúc điều/, 'cục điều'],
  [/cáo áp/, 'cao áp'], [/phớp/, 'phớt'], [/ốc bắnt vồi ohun dầu|^ốc vòi phun dầu/, 'ốc bắt vòi phun dầu'], [/buzi/, 'bugi'],
  [/^supast$|^suppats$/, 'suppat'], [/châm kim/, 'chân kim'], [/ urbo/, ' turbo'], [/dàn cò/, 'giàn cò'], [/tay của/, 'tay cửa'],
  [/^long nhiên/, 'lọc nhiên'], [/puli/, 'puly'], [/com pa/, 'compa'], [/sử lý/, 'xử lý'], [/tháo cầu máy/, 'tháo cẩu máy'], [/làm giơ/, 'làm rơ'],
  [/thay thay/, 'thay'], [/tăm bông/, 'tăng bông'], [/hộp s,/, 'hộp số,'], [/đốt 4/, 'DOT 4'], [/^bô gioăng/, 'bộ gioăng'],
  [/^b may ơ/, 'bi may ơ'], [/^bi may (?=trước|sau)/, 'bi may ơ '], [/may oă/, 'may ơ'], [/^bà ép/, 'bàn ép'], [/côcn|ôcn/, 'côn'], [/báh đà/, 'bánh đà'], [/báng răng/, 'bánh răng'],
  [/^băng zích/, 'băng dích'], [/bảo dường/, 'bảo dưỡng'], [/chữa thập/, 'chữ thập'], [/btreo/, 'treo'], [/^bi tì/, 'bi tỳ'], [/tỳ sát/, 'tỳ sắt'],
  [/cuora|curroa/, 'curoa'], [/^dầy máy/, 'dầu máy'], [/tubrro|tubro|tubo|turro/, 'turbo'], [/đièu/, 'điều'], [/khển/, 'khiển'], [/đktb/, 'điều khiển turbo'],
  [/giảm sóc/, 'giảm xóc'], [/^điã/, 'đĩa'], [/(phanh|tay) sua/, '$1 sau'], [/buloong|bu lông|bu lônhg/, 'bulong'], [/tắc ké|tăc kê|tắc ke$/, 'tắc kê'],
  [/katnich/, 'katanich'], [/đóng nóng/, 'đóng nòng'], [/^(sup pát|supast|supas|supat|supát|súpat|suppast|súppat)/, 'suppat'], [/ghíp|ghip/, 'ghít'],
  [/mát phát|máy pahst/, 'máy phát'], [/^puy /, 'puly '], [/^(rotun|rtuyn|rotuyn tuyn)/, 'rotuyn'], [/nướcm|nuớc/, 'nước'], [/xử lí/, 'xử lý'],
  [/xin nhan|xinhan/, 'xi nhan'], [/dàn (lạnh|nóng)/, 'giàn $1'], [/quạt gió giàn/, 'quạt giàn'], [/thanh (rêu|rail)/, 'thanh rai'], [/^bớm/, 'bơm'],
  [/pit tông|pít tong|pittong/, 'pít tông'], [/pít tông (- )?xéc măng/, 'pít tông + xéc măng'], [/cabi /, 'ca bi '], [/^căt/, 'cắt'], [/sữa chữa|ửa chữa/, 'sửa chữa'],
  [/ssửa/, 'sửa'], [/^côg /, 'công '], [/áp xuất/, 'áp suất'], [/^cáo su/, 'cao su'], [/ hân kim/, ' chân kim'], [/phnah/, 'phanh'], [/đàu/, 'đầu'],
  [/điêu hoà|điều hào/, 'điều hoà'], [/^lọ diesel/, 'lọc diesel'], [/^lóc gió/, 'lọc gió'], [/động sơ/, 'động cơ'], [/cac đăng/, 'các đăng'], [/đường ông/, 'đường ống'],
  [/^vụm/, 'cụm'], [/bơim/, 'bơm'], [/đuổi/, 'đuôi'], [/^bơm đầu/, 'bơm dầu'], [/^đèn lét|đèn tets/, 'đèn tét'], [/^(đường ống|ống đường) nước/, 'ống nước'],
  [/ bãi$/, ' (bãi)'], [/van hằng nhiệt/, 'van hàn nhiệt'], [/gtam/, 'tam'],
];

// Cung mot mon nhung goi ten khac
const SAME = {
  'bulong tắc kê': ['ốc tắc kê'],
  'phớt ghít': ['phớt gíp', 'phớt gips'],
  'phớt gông kim': ['phớt ốc gông kim'],
  'lọc gió động cơ': ['lọc gió'],
  'lọc gió điều hoà': ['lọc điều hoà'],
  'lọc dầu': ['lọc dầu máy', 'lọc dầu mang về', 'lọc dầu nhớt'],
  'lọc diesel': ['lọc dầu diesel', 'thay lọc diesel'],
  'nước làm mát': ['nước mát', 'nước làm mát mang về'],
  'dầu ly tâm quạt': ['dầu ly tâm', 'đổ dầu ly tâm', 'đổ dầu ly tâm quạt'],
  'dung dịch ngâm bầu bô': ['dung dịch ngâm bầu', 'dung dịch ngâm bô', 'ngâm bô'],
  'chổi gạt mưa': ['gạt mưa'],
  'đĩa phanh trước': ['đĩa trước'],
  'đĩa phanh sau': ['đĩa sau'],
  'puly trục cơ': ['puly đầu trục cơ'],
  'tăng curoa tổng': ['tăng tổng'],
  'bi máy phát': ['bi đầu + đuôi máy phát', 'bi đầu máy phát'],
  'phớt đầu trục cơ': ['phớt đầu'],
  'phớt đuôi trục cơ': ['phớt đuôi'],
  'bơm dầu máy': ['bơm dầu'],
  'cảm biến trục cam': ['cảm biến cam'],
  'chun bô': ['ống chun bô'],
  'bô bin': ['bô bin máy 1', 'môbin'],
  'tuy ô dầu hồi kim phun': ['dầu hồi kim phun', 'tuy ô đường dầu hồi kim phun'],
  'ống dầu hồi kim phun': ['ống đường hồi kim phun', 'đường ống dầu hồi kim phun'],
  'dầu cầu': ['bổ sung dầu cầu', 'thay dầu cầu'],
  'dầu máy': ['bổ sung dầu máy', 'dầu máy bổ sung', 'dầu máy mang về', 'thay dầu máy', 'dầu máy (2 lần)', 'dầu máy 9, 5'],
  'dầu số': ['bổ sung dầu số', 'dầu hộp số'],
  'dầu phanh': ['bổ sung dầu phanh'],
  'dầu máy + lọc dầu (trọn gói)': ['dầu máy lọc dầu', 'dầu máy + lọc dầu', 'dầu máy lọc dầu (dầu 5000 km)', 'dầu máy, lọc dầu', 'dầu máy + lọc', 'dầu + lọc dầu'],
  'dầu cầu + dầu số': ['dầu cầu + số', 'dầu số + dầu cầu'],
  'dầu trợ lực lái': ['dầu trợ lực'],
  'bơm trợ lực lái': ['bơm trợ lực'],
  'bình dầu trợ lực': ['bình dầu trợ lực lái'],
  'vòi phun dầu nhớt': ['vòi phun dầu'],
  'ốc bắt vòi phun dầu': ['ốc bắt vòi phun dầu nhớt', 'ốc bắt vòi'],
  'nước xúc giàn': ['nước xúc rửa giàn'],
  'phớt đầu + đuôi': ['phớt đầu + đuôi trục cơ'],
  'con đội': ['con đội supat'],
  'ống dầu hồi turbo': ['đường dầu hồi turbo'],
  'bóng đèn cốt': ['bóng đèn cos'],
  'bóng đèn xi nhan': ['bóng xi nhan', 'bóng đèn xi nhan trước'],
  'giảm xóc sau': ['mang về giảm xóc sau'],
  'rotuyn trụ đứng': ['rotuyn trụ đứng trước'],
  'công hạ hộp số': ['công hạ số'],
  'công hạ hộp số thay bánh đà': ['công hạ số thay bánh đà'],
  'công thay dầu máy + lọc dầu': ['công thay dầu + lọc', 'công thay dầu + lọc dầu', 'công thay dầu máy lọc dầu', 'công thay dầu máy, lọc dầu'],
  'công thay dầu số + lọc dầu': ['công thay dầu số, lọc dầu'],
  'cân chỉnh kim phun': ['cân kim', 'cân chỉnh kim'],
  'phay mặt máy': ['phay mặt'],
  'xe cứu hộ cao tốc': ['xe cứu hộ cao tốc (gia lộc)'],
  'tăng phanh tay': ['công tăng phanh tay'],
  'bảo dưỡng má phanh trước': ['công bảo dưỡng má phanh trước'],
};
const ALIAS = new Map(Object.entries(SAME).flatMap(([to, from]) => from.map((f) => [f, to])));

// Ben lai / ben phu cua cac mon nay la cung mot hang -> bo chu chi ben. Kinh, guong, cua... thi giu rieng tung ben
const BOTH_SIDES = /^((cụm )?bi may ơ|rotuyn|phớt láp|đĩa (phanh )?sau|đĩa phanh|bóng đèn|ống turbo ngắn|cúp ben|cao su|càng a|giảm xóc|cụm phanh|bulong tắc kê)/;

// Cong tho, dich vu (khong phai vat lieu)
const LABOR = /^(công(?! tắc)|bảo dưỡng|cân (bơm|chỉnh|kim)|đóng nòng|phay|mài|đánh bóng|hàn |ép |xử lý|vệ sinh|tháo|hạ hộp|chạy|cắt khí|đốt|khí thải|tăng phanh tay|xe cứu hộ|đi cứu hộ|cứu hộ|thu hộ|làm rơ|chỉnh |láng |đảo lốp|treo lốp|lập trình|quay đồng hồ|tua |sửa |thử giàn|kiểm tra|gò |đục bô|cấy ốc|chế đầu|đấu |đâu điện|hạ bình|đóng đường|trừ nợ)/i;
export const isService = (name) => LABOR.test(name);

/** "Bi may ở trước (lái)" -> "Bi may ơ trước" */
export function partName(raw) {
  let k = String(raw).normalize('NFC').toLowerCase().replace(/\s+/g, ' ')
    .replace(/òa/g, 'oà').replace(/óa/g, 'oá').replace(/ỏa/g, 'oả').replace(/õa/g, 'oã').replace(/ọa/g, 'oạ')
    .replace(/\s*\+\s*/g, ' + ').replace(/\s*,\s*/g, ', ').replace(/[\s.,;:+]+$/, '').trim();
  for (const [a, b] of TYPOS) k = k.replace(a, b);
  k = k.replace(/\((lái|phụ|phải|trái)\)/, '$1');
  if (/^càng a.*làm lại/.test(k)) k = 'càng a làm lại';
  if (BOTH_SIDES.test(k)) k = k.replace(/ (lái|trái|phải|phụ) \(thường\)$/, '').replace(/ (bên )?(lái|phụ|phải|trái)$/, '');
  k = ALIAS.get(k) || k;
  k = k.charAt(0).toUpperCase() + k.slice(1);
  return k.replace(/([cC]àng|đầu|rọ) a(?= |$)/g, '$1 A').replace(/(^| |\()(abs|pcm|erg|acm|ac|km)(?=$| |\))/g, (_, a, b) => a + b.toUpperCase());
}

const bare = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/đ/g, 'd');
/** Hai ten chi lech 1 ky tu (thieu / thua / sai 1 chu, dao 2 chu canh nhau) hoac chi lech dau */
function oneSlip(a, b) {
  if (a.replace(/\D/g, '') !== b.replace(/\D/g, '')) return false; // "số 1" va "số 2" la hai mon
  if (bare(a) === bare(b)) return true;
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  const x = a.slice(i);
  const y = b.slice(i);
  return x.slice(1) === y.slice(1) || x.slice(1) === y || x === y.slice(1) || (x[0] === y[1] && x[1] === y[0] && x.slice(2) === y.slice(2));
}

/** Loi go chua co trong bang: ten hiem, lech 1 ky tu voi 1 ten hay gap VA cung don gia -> lay ten hay gap. Sua thang vao lines */
export function mergeSlips(lines) {
  const seen = new Map(); // ten -> { n, prices }
  for (const l of lines) {
    const e = seen.get(l.name) || { n: 0, prices: new Set() };
    e.n++;
    if (l.price !== null) e.prices.add(l.price);
    seen.set(l.name, e);
  }
  const common = [...seen].filter(([, e]) => e.n >= 3).sort((a, b) => b[1].n - a[1].n);
  const fix = new Map();
  for (const [name, e] of seen) {
    if (e.n > 2 || name.length < 6) continue;
    const to = common.find(([other, o]) => o.n >= 3 * e.n && [...e.prices].some((p) => o.prices.has(p)) && oneSlip(name.toLowerCase(), other.toLowerCase()));
    if (to) fix.set(name, to[0]);
  }
  for (const l of lines) l.name = fix.get(l.name) || l.name;
  return fix;
}
