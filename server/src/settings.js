import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR, all, run } from './db.js';

// Thong tin gara mac dinh (chu gara sua trong muc "Thông tin gara")
export const SETTING_DEFAULTS = {
  garage_name: 'GARA Ô TÔ LĨNH NGUYỄN',
  address: 'Gia Lâm, Hà Nội',
  phone: '',
  tax_code: '',
  bank_info: '',
  city: 'Hà Nội', // "Hà Nội, Ngày ... Tháng ... Năm ..." tren phieu sua chua
  warranty_note: 'BẢO HÀNH PHỤ TÙNG THAY THẾ (6 THÁNG) (KHÔNG BẢO HÀNH LỖI SỬ DỤNG)',
  invoice_note: 'Mọi phát sinh trong quá trình BDSC chúng tôi sẽ thông báo cụ thể đến quý khách hàng',
  // File so phieu sua chua (VD "PHIEU SUA CHUA BEO .xlsx"): moi phieu 1 sheet, xuat la cap nhat vao file nay
  invoice_book_path: '',
  // File TONG HOP TON KHO: doc PDF hoa don mua hang -> them dong vat tu vao cuoi sheet dau tien
  stock_book_path: '',
  // File hoa don da viet (moi sheet 1 bao gia): vat lieu xuat ra de tru vao file ton kho (muc So sach ton kho)
  sold_book_path: '',
  // File doanh thu cua co so (moi thang 1 sheet): dem tung mon da ban duoc bao nhieu (muc Da ban)
  sales_book_path: '',
};

export function getSettings() {
  const s = { ...SETTING_DEFAULTS };
  for (const r of all('SELECT key, value FROM settings')) if (r.key in s) s[r.key] = r.value;
  s.has_logo = !!getImage('logo');
  s.has_qr = !!getImage('qr');
  return s;
}

export function saveSettings(values) {
  for (const k of Object.keys(SETTING_DEFAULTS)) {
    if (values[k] === undefined) continue;
    run('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
      k, String(values[k]).trim().slice(0, 300));
  }
}

// ----- Anh in tren phieu sua chua: logo gara (goc trai) + ma QR chuyen khoan (canh so tai khoan) -----
// Luu thanh file trong thu muc data: invoice-logo.png / invoice-qr.jpeg ...
export const IMAGE_KINDS = ['logo', 'qr'];
const EXTS = ['png', 'jpeg'];
const imageFile = (kind, ext) => path.join(DATA_DIR, `invoice-${kind}.${ext}`);

/** { buffer, extension } hoac null neu chua tai anh */
export function getImage(kind) {
  for (const ext of EXTS) {
    const f = imageFile(kind, ext);
    if (fs.existsSync(f)) return { buffer: fs.readFileSync(f), extension: ext };
  }
  return null;
}

export function saveImage(kind, buffer, extension) {
  removeImage(kind);
  fs.writeFileSync(imageFile(kind, extension), buffer);
}

export function removeImage(kind) {
  for (const ext of EXTS) fs.rmSync(imageFile(kind, ext), { force: true });
}
