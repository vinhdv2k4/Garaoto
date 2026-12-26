const TOKEN_KEY = 'gara_token';

export const getToken = () => localStorage.getItem(TOKEN_KEY);
export const setToken = (t) => (t ? localStorage.setItem(TOKEN_KEY, t) : localStorage.removeItem(TOKEN_KEY));

async function request(method, url, body) {
  const headers = {};
  const token = getToken();
  if (token) headers.Authorization = `Bearer ${token}`;
  let payload = body;
  if (body && !(body instanceof FormData)) {
    headers['Content-Type'] = 'application/json';
    payload = JSON.stringify(body);
  }
  const res = await fetch('/api' + url, { method, headers, body: payload });
  if (res.status === 401 && !url.startsWith('/auth/login')) {
    setToken(null);
    window.location.href = '/login';
    throw new Error('Phiên đăng nhập đã hết hạn');
  }
  const data = res.headers.get('content-type')?.includes('json') ? await res.json() : null;
  if (!res.ok) throw new Error(data?.error || `Lỗi ${res.status}`);
  return data;
}

// Loai xe nhan sua
export const CAR_TYPES = ['Transit', 'Transit đời cao bánh đơn', 'Transit đời cao bánh kép', 'Solati', 'Xpander', 'Everest'];
// Vat tu lap duoc cho moi loai xe
export const SHARED = 'Dùng chung';
// Vat tu lap duoc cho ca Transit doi cao banh don va banh kep (cung la loai xe cua cac phieu cu, truoc khi tach 2 loai)
const TALL = 'Transit đời cao';
// Loai xe gan cho vat tu trong Bang gia ban
export const PART_TYPES = ['Transit', TALL, ...CAR_TYPES.slice(1), SHARED];
export const partTypeLabel = (t) => (t === TALL ? `${TALL} (cả đơn và kép)` : t);
/** Vat tu gan loai partType hop voi xe carType: 0 = dung xe, 1 = chung Transit doi cao, 2 = dung chung, 3 = chua chon loai, -1 = do cua xe khac */
export const fitRank = (partType, carType) => {
  if (partType === carType) return 0;
  if (!partType) return 3;
  if (partType === SHARED) return 2;
  return (partType === TALL && carType.startsWith(TALL)) || (carType === TALL && partType.startsWith(TALL)) ? 1 : -1;
};

export const api = {
  get: (url) => request('GET', url),
  post: (url, body) => request('POST', url, body),
  put: (url, body) => request('PUT', url, body),
  patch: (url, body) => request('PATCH', url, body),
  del: (url) => request('DELETE', url),
};

export const qs = (o) => {
  const p = new URLSearchParams();
  Object.entries(o).forEach(([k, v]) => v !== undefined && v !== null && v !== '' && p.set(k, v));
  const s = p.toString();
  return s ? '?' + s : '';
};

/** Gui JSON (POST) va tai file tra ve (VD file Word sinh tu du lieu dang sua) */
export async function downloadPost(url, body) {
  const res = await fetch('/api' + url, {
    method: 'POST',
    headers: { Authorization: `Bearer ${getToken()}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const d = await res.json().catch(() => null);
    throw new Error(d?.error || 'Không tạo được file');
  }
  const m = (res.headers.get('content-disposition') || '').match(/filename\*=UTF-8''([^;]+)/);
  const blob = await res.blob();
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = m ? decodeURIComponent(m[1]) : 'file';
  a.click();
  URL.revokeObjectURL(a.href);
}

/** Tai file Excel tu API (kem token) */
export async function download(url) {
  const res = await fetch('/api' + url, { headers: { Authorization: `Bearer ${getToken()}` } });
  if (!res.ok) {
    const d = await res.json().catch(() => null);
    throw new Error(d?.error || 'Không tải được file');
  }
  const cd = res.headers.get('content-disposition') || '';
  const m = cd.match(/filename\*=UTF-8''([^;]+)/);
  const name = m ? decodeURIComponent(m[1]) : 'export.xlsx';
  const blob = await res.blob();
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  URL.revokeObjectURL(a.href);
}

// ---- Dinh dang ----
export const fmt = (n, d = 0) =>
  Number(n || 0).toLocaleString('vi-VN', { maximumFractionDigits: d });
export const fmtQty = (n) => fmt(n, 2);
export const vnDate = (iso) => (iso ? iso.slice(0, 10).split('-').reverse().join('/') : '');

const pad = (n) => String(n).padStart(2, '0');
export const isoDate = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const today = () => isoDate(new Date());
export const monthRange = (d = new Date()) => ({
  from: isoDate(new Date(d.getFullYear(), d.getMonth(), 1)),
  to: isoDate(new Date(d.getFullYear(), d.getMonth() + 1, 0)),
});

export const ROLE_NAMES = { owner: 'Chủ gara', accountant: 'Kế toán', staff: 'Thợ' };
export const STATUS_NAMES = {
  open: 'Đang lập', pending: 'Chờ duyệt', approved: 'Đã duyệt – chờ xuất kho', rejected: 'Bị từ chối', done: 'Hoàn thành', cancelled: 'Đã hủy',
};

/** Ky dang xem: lay tu ?from=&to= tren dia chi (link tu trang Excel), khong co thi la thang hien tai */
export function rangeFromUrl() {
  const p = new URLSearchParams(window.location.search);
  const ok = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s || '');
  return ok(p.get('from')) && ok(p.get('to')) ? { from: p.get('from'), to: p.get('to') } : monthRange();
}

/** Ca thang chua ngay iso */
export const monthOf = (iso) => monthRange(new Date(iso + 'T00:00:00'));
