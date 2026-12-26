import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { HttpError } from '../auth.js';

const SCRIPT = path.join(import.meta.dirname, 'excel-update.ps1');

/** Duong dan file Excel nguoi dung nhap (bo dau ngoac kep khi copy "Copy as path" tu Explorer) */
export function cleanXlsxPath(v, { mustExist = false } = {}) {
  const s = String(v || '').trim().replace(/^"(.*)"$/, '$1').trim();
  if (!s) return '';
  if (!path.isAbsolute(s)) throw new HttpError(400, 'Đường dẫn phải đầy đủ, VD: C:\\Users\\...\\Downloads\\TEN FILE.xlsx');
  if (!/\.xlsx$/i.test(s)) throw new HttpError(400, 'Chỉ hỗ trợ file .xlsx');
  if (!fs.existsSync(path.dirname(s))) throw new HttpError(400, `Không có thư mục: ${path.dirname(s)}`);
  if (mustExist && !fs.existsSync(s)) throw new HttpError(400, `Không tìm thấy file: ${s}`);
  return path.normalize(s);
}

// Moi lan chi 1 thao tac Excel (tranh 2 lenh cung dieu khien Excel)
let queue = Promise.resolve();

/**
 * Ghi vao file Excel co san qua Excel (COM) — chay duoc ca khi file dang mo.
 * files: { name: Buffer } se duoc ghi ra thu muc tam va truyen duong dan vao payload[key]
 */
export function updateExcelFile(payload, files = {}) {
  if (process.platform !== 'win32') return Promise.reject(new HttpError(400, 'Cập nhật thẳng vào file chỉ chạy trên Windows có cài Excel'));
  const job = queue.then(() => run(payload, files));
  queue = job.catch(() => {});
  return job;
}

async function run(payload, files) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gara-xl-'));
  try {
    const body = { ...payload };
    for (const [key, buf] of Object.entries(files)) {
      const f = path.join(dir, `${key}.xlsx`);
      fs.writeFileSync(f, buf);
      body[key] = f;
    }
    const pf = path.join(dir, 'payload.json');
    fs.writeFileSync(pf, JSON.stringify(body), 'utf8');
    const out = await new Promise((resolve, reject) => {
      execFile(
        'powershell.exe',
        ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', SCRIPT, pf],
        { timeout: 120000, windowsHide: true, encoding: 'utf8', maxBuffer: 4 * 1024 * 1024 },
        (err, stdout, stderr) => {
          const line = String(stdout || '').trim().split(/\r?\n/).filter((l) => l.startsWith('{')).pop();
          if (line) {
            try { return resolve(JSON.parse(line)); } catch { /* roi xuong bao loi */ }
          }
          reject(new HttpError(409, `Không điều khiển được Excel: ${err?.killed ? 'quá thời gian' : (stderr || err?.message || 'không rõ lỗi').toString().slice(0, 300)}`));
        },
      );
    });
    if (!out.ok) throw new HttpError(409, out.error || 'Không cập nhật được file');
    return out;
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

// Chi mo hop chon file khi nguoi dung ngoi ngay tai may chay phan mem (khong phai qua link Internet / may khac)
export const atThisPc = (req) => /^(localhost|127\.0\.0\.1)(:|$)/i.test(req.headers.host || '')
  && !req.headers['cf-connecting-ip'] && !req.headers['x-forwarded-for'];

let picking = false;
/** Mo hop chon file cua Windows tren may chay phan mem; tra ve duong dan, '' neu bam Huy */
export async function pickXlsx(startPath = '', title = '') {
  if (process.platform !== 'win32') throw new HttpError(400, 'Chọn file chỉ chạy trên Windows');
  if (picking) throw new HttpError(409, 'Cửa sổ chọn file đang mở sẵn — hãy chọn file ở cửa sổ đó');
  picking = true;
  try {
    const out = await new Promise((resolve, reject) => {
      execFile(
        'powershell.exe',
        ['-NoProfile', '-STA', '-ExecutionPolicy', 'Bypass', '-File', path.join(import.meta.dirname, 'pick-xlsx.ps1'), '-StartPath', startPath, '-Title', title],
        { timeout: 300000, windowsHide: true, encoding: 'utf8' },
        (err, stdout) => {
          try { resolve(JSON.parse(String(stdout).trim().split(/\r?\n/).pop())); } catch { reject(new HttpError(409, err?.killed ? 'Quá lâu chưa chọn file' : 'Không mở được cửa sổ chọn file')); }
        },
      );
    });
    return out.path ? cleanXlsxPath(out.path, { mustExist: true }) : '';
  } finally {
    picking = false;
  }
}
