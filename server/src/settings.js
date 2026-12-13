import { all, run } from './db.js';

// Thong tin gara mac dinh (chu gara sua trong muc "Thông tin gara")
export const SETTING_DEFAULTS = {
  garage_name: 'GARA Ô TÔ LĨNH NGUYỄN',
  address: 'Gia Lâm, Hà Nội',
  phone: '',
  tax_code: '',
  bank_info: '',
  invoice_note: 'Cảm ơn quý khách đã sử dụng dịch vụ!',
};

export function getSettings() {
  const s = { ...SETTING_DEFAULTS };
  for (const r of all('SELECT key, value FROM settings')) if (r.key in s) s[r.key] = r.value;
  return s;
}

export function saveSettings(values) {
  for (const k of Object.keys(SETTING_DEFAULTS)) {
    if (values[k] === undefined) continue;
    run('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
      k, String(values[k]).trim().slice(0, 300));
  }
}
