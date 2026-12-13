import { Router } from 'express';
import { all, get, run } from '../db.js';
import {
  HttpError, allow, checkPassword, hashPassword, publicUser, requireAuth, signToken, tempPassword, ROLES,
} from '../auth.js';
import { idParam, str } from '../util.js';

export const authRouter = Router();

authRouter.post('/login', (req, res) => {
  const username = str(req.body.username, 'Tên đăng nhập', { required: true });
  const password = String(req.body.password || '');
  const u = get('SELECT * FROM users WHERE username = ?', username);
  if (!u || !checkPassword(password, u.password_hash)) throw new HttpError(401, 'Sai tên đăng nhập hoặc mật khẩu');
  if (!u.active) throw new HttpError(403, 'Tài khoản đã bị khóa');
  res.json({ token: signToken(u), user: publicUser(u) });
});

authRouter.get('/me', requireAuth, (req, res) => res.json(req.user));

authRouter.post('/change-password', requireAuth, (req, res) => {
  const u = get('SELECT * FROM users WHERE id = ?', req.user.id);
  // Vua duoc dat lai mat khau thi khong can nhap mat khau cu (da dang nhap bang mat khau tam)
  if (!u.must_change_password && !checkPassword(String(req.body.old_password || ''), u.password_hash)) {
    throw new HttpError(400, 'Mật khẩu hiện tại không đúng');
  }
  const pw = String(req.body.new_password || '');
  if (pw.length < 6) throw new HttpError(400, 'Mật khẩu mới phải có ít nhất 6 ký tự');
  if (checkPassword(pw, u.password_hash)) throw new HttpError(400, 'Mật khẩu mới phải khác mật khẩu hiện tại');
  run('UPDATE users SET password_hash = ?, must_change_password = 0 WHERE id = ?', hashPassword(pw), u.id);
  res.json({ ok: true, user: publicUser({ ...u, must_change_password: 0 }) });
});

// Quen mat khau: khong co email nen gui yeu cau cho chu gara dat lai.
// Luon tra cung mot cau tra loi de khong lo ten dang nhap nao ton tai.
const forgotHits = new Map(); // ip -> [thoi diem]
authRouter.post('/forgot', (req, res) => {
  const now = Date.now();
  const hits = (forgotHits.get(req.ip) || []).filter((t) => now - t < 15 * 60 * 1000);
  if (hits.length >= 5) throw new HttpError(429, 'Bạn gửi quá nhiều yêu cầu, hãy thử lại sau 15 phút');
  forgotHits.set(req.ip, [...hits, now]);

  const username = str(req.body.username, 'Tên đăng nhập', { required: true, max: 50 });
  const note = String(req.body.note || '').trim().slice(0, 200);
  const u = get('SELECT id, active FROM users WHERE username = ?', username);
  if (u && u.active) {
    const pending = get("SELECT id FROM password_resets WHERE user_id = ? AND status = 'pending'", u.id);
    if (pending) run('UPDATE password_resets SET note = ?, created_at = datetime(\'now\',\'localtime\') WHERE id = ?', note, pending.id);
    else run('INSERT INTO password_resets (user_id, note) VALUES (?, ?)', u.id, note);
  }
  res.json({ ok: true });
});

// ---- Quan ly nhan vien: chi chu gara ----
export const usersRouter = Router();
usersRouter.use(requireAuth);

// Danh sach rut gon cho moi nguoi (de chon nguoi phu trach phieu sua chua)
usersRouter.get('/brief', (_req, res) => {
  res.json(all('SELECT id, full_name, role FROM users WHERE active = 1 ORDER BY full_name'));
});

usersRouter.use(allow('owner'));

const role = (v) => {
  if (!ROLES[v]) throw new HttpError(400, 'Vai trò không hợp lệ');
  return v;
};

usersRouter.get('/', (_req, res) => {
  res.json(all(`SELECT id, username, full_name, role, active, must_change_password, created_at,
    (SELECT COUNT(*) FROM password_resets r WHERE r.user_id = users.id AND r.status = 'pending') AS reset_pending
    FROM users ORDER BY id`));
});

// Yeu cau quen mat khau dang cho xu ly
usersRouter.get('/reset-requests', (_req, res) => {
  res.json(all(`SELECT r.id, r.user_id, r.note, r.created_at, u.username, u.full_name, u.role
    FROM password_resets r JOIN users u ON u.id = r.user_id
    WHERE r.status = 'pending' ORDER BY r.id DESC`));
});

usersRouter.post('/reset-requests/:id/dismiss', (req, res) => {
  const r = run(
    "UPDATE password_resets SET status = 'dismissed', handled_by = ?, handled_at = datetime('now','localtime') WHERE id = ? AND status = 'pending'",
    req.user.id, idParam(req.params.id),
  );
  if (!r.changes) throw new HttpError(404, 'Yêu cầu không còn chờ xử lý');
  res.json({ ok: true });
});

// Chu gara dat lai mat khau: tao mat khau tam, nhan vien phai doi o lan dang nhap tiep theo
usersRouter.post('/:id/reset-password', (req, res) => {
  const id = idParam(req.params.id);
  if (id === req.user.id) throw new HttpError(400, 'Hãy dùng chức năng Đổi mật khẩu cho tài khoản của bạn');
  const u = get('SELECT id FROM users WHERE id = ?', id);
  if (!u) throw new HttpError(404, 'Không tìm thấy nhân viên');
  const password = tempPassword();
  run('UPDATE users SET password_hash = ?, must_change_password = 1 WHERE id = ?', hashPassword(password), id);
  run(
    "UPDATE password_resets SET status = 'done', handled_by = ?, handled_at = datetime('now','localtime') WHERE user_id = ? AND status = 'pending'",
    req.user.id, id,
  );
  res.json({ password });
});

usersRouter.post('/', (req, res) => {
  const username = str(req.body.username, 'Tên đăng nhập', { required: true, max: 50 });
  if (!/^[a-zA-Z0-9_.]+$/.test(username)) throw new HttpError(400, 'Tên đăng nhập chỉ gồm chữ không dấu, số, dấu _ và .');
  const pw = String(req.body.password || '');
  if (pw.length < 6) throw new HttpError(400, 'Mật khẩu phải có ít nhất 6 ký tự');
  if (get('SELECT id FROM users WHERE username = ?', username)) throw new HttpError(400, 'Tên đăng nhập đã tồn tại');
  const r = run(
    'INSERT INTO users (username, password_hash, full_name, role) VALUES (?, ?, ?, ?)',
    username, hashPassword(pw), str(req.body.full_name, 'Họ tên', { required: true }), role(req.body.role),
  );
  res.status(201).json({ id: Number(r.lastInsertRowid) });
});

usersRouter.put('/:id', (req, res) => {
  const id = idParam(req.params.id);
  const u = get('SELECT * FROM users WHERE id = ?', id);
  if (!u) throw new HttpError(404, 'Không tìm thấy nhân viên');
  const newRole = req.body.role !== undefined ? role(req.body.role) : u.role;
  const active = req.body.active !== undefined ? (req.body.active ? 1 : 0) : u.active;
  if (id === req.user.id && (newRole !== 'owner' || !active)) {
    throw new HttpError(400, 'Không thể tự hạ quyền hoặc tự khóa tài khoản của mình');
  }
  run(
    'UPDATE users SET full_name = ?, role = ?, active = ? WHERE id = ?',
    req.body.full_name !== undefined ? str(req.body.full_name, 'Họ tên', { required: true }) : u.full_name,
    newRole, active, id,
  );
  if (req.body.password) {
    if (String(req.body.password).length < 6) throw new HttpError(400, 'Mật khẩu phải có ít nhất 6 ký tự');
    // Chu gara dat mat khau cho nguoi khac -> nguoi do phai doi lai khi dang nhap
    run('UPDATE users SET password_hash = ?, must_change_password = ? WHERE id = ?',
      hashPassword(String(req.body.password)), id === req.user.id ? 0 : 1, id);
    run("UPDATE password_resets SET status = 'done', handled_by = ?, handled_at = datetime('now','localtime') WHERE user_id = ? AND status = 'pending'",
      req.user.id, id);
  }
  res.json({ ok: true });
});
