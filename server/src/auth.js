import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import bcrypt from 'bcryptjs';
import { DATA_DIR, get, run } from './db.js';

function loadSecret() {
  if (process.env.JWT_SECRET) return process.env.JWT_SECRET;
  const file = path.join(DATA_DIR, 'jwt-secret.key');
  if (!fs.existsSync(file)) fs.writeFileSync(file, crypto.randomBytes(48).toString('hex'));
  return fs.readFileSync(file, 'utf8').trim();
}
const SECRET = loadSecret();

export const ROLES = { owner: 'Chủ gara', accountant: 'Kế toán', staff: 'Thợ' };

export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export const hashPassword = (pw) => bcrypt.hashSync(pw, 10);
export const checkPassword = (pw, hash) => bcrypt.compareSync(pw, hash);

export function signToken(user) {
  return jwt.sign({ id: user.id, role: user.role }, SECRET, { expiresIn: '12h' });
}

export function publicUser(u) {
  return {
    id: u.id, username: u.username, full_name: u.full_name, role: u.role, active: !!u.active,
    must_change_password: !!u.must_change_password,
  };
}

/** Mat khau tam 8 ky tu de doc (bo cac ky tu de nham 0/O, 1/l/I). */
export function tempPassword() {
  const chars = 'abcdefghjkmnpqrstuvwxyz23456789';
  return Array.from(crypto.randomBytes(8), (b) => chars[b % chars.length]).join('');
}

/** Bat buoc dang nhap. Doc lai user tu DB de khoa tai khoan / doi quyen co hieu luc ngay. */
export function requireAuth(req, _res, next) {
  const h = req.headers.authorization || '';
  const token = h.startsWith('Bearer ') ? h.slice(7) : req.query.token;
  if (!token) throw new HttpError(401, 'Chưa đăng nhập');
  let payload;
  try {
    payload = jwt.verify(token, SECRET);
  } catch {
    throw new HttpError(401, 'Phiên đăng nhập đã hết hạn');
  }
  const user = get('SELECT * FROM users WHERE id = ?', payload.id);
  if (!user || !user.active) throw new HttpError(401, 'Tài khoản không còn hoạt động');
  req.user = publicUser(user);
  // Vua duoc chu gara dat lai mat khau: chi cho phep goi /api/auth/* (xem thong tin, doi mat khau)
  if (user.must_change_password && !req.originalUrl.startsWith('/api/auth/')) {
    throw new HttpError(403, 'Bạn cần đổi mật khẩu mới trước khi tiếp tục');
  }
  next();
}

export const allow = (...roles) => (req, _res, next) => {
  if (!roles.includes(req.user.role)) throw new HttpError(403, 'Bạn không có quyền thực hiện thao tác này');
  next();
};

/** Tao 3 tai khoan mac dinh khi DB con trong. */
export function seedUsers() {
  const n = get('SELECT COUNT(*) AS n FROM users').n;
  if (n > 0) return;
  const defaults = [
    ['chu', 'Chủ gara', 'owner'],
    ['ketoan', 'Kế toán', 'accountant'],
    ['nhanvien', 'Nhân viên', 'staff'],
  ];
  for (const [u, name, role] of defaults) {
    run('INSERT INTO users (username, password_hash, full_name, role) VALUES (?, ?, ?, ?)', u, hashPassword('123456'), name, role);
  }
  console.log('Đã tạo tài khoản mặc định: chu / ketoan / nhanvien (mật khẩu 123456) — hãy đổi mật khẩu.');
}
