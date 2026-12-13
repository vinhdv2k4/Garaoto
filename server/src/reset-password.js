// Dat lai mat khau tu dong lenh, dung khi CHU GARA quen mat khau (khong con ai co quyen dat lai).
// Cach dung (tai thu muc goc du an):  npm run reset-password -- chu
// In ra mat khau tam; dang nhap bang mat khau do roi he thong se bat doi mat khau moi.
import { get, run } from './db.js';
import { hashPassword, tempPassword } from './auth.js';

const username = process.argv[2];
if (!username) {
  console.log('Cách dùng: npm run reset-password -- <tên đăng nhập>');
  process.exit(1);
}
const u = get('SELECT id, username, full_name FROM users WHERE username = ?', username);
if (!u) {
  console.log(`Không tìm thấy tài khoản "${username}".`);
  process.exit(1);
}
const password = tempPassword();
run('UPDATE users SET password_hash = ?, must_change_password = 1, active = 1 WHERE id = ?', hashPassword(password), u.id);
run("UPDATE password_resets SET status = 'done', handled_at = datetime('now','localtime') WHERE user_id = ? AND status = 'pending'", u.id);
console.log(`Đã đặt lại mật khẩu cho ${u.username} (${u.full_name}).`);
console.log(`Mật khẩu tạm: ${password}`);
console.log('Đăng nhập bằng mật khẩu này, hệ thống sẽ yêu cầu đổi mật khẩu mới.');
