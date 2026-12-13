import { useState } from 'react';
import { api } from '../api.js';
import { useAuth } from '../auth.jsx';
import Brand from '../components/Brand.jsx';
import { Field, PasswordInput, useAction } from '../components/ui.jsx';

// Danh gia do manh mat khau don gian: do dai + da dang ky tu
function strength(pw) {
  if (!pw) return null;
  let s = 0;
  if (pw.length >= 8) s++;
  if (pw.length >= 12) s++;
  if (/[a-z]/.test(pw) && /[A-Z]/.test(pw)) s++;
  if (/\d/.test(pw)) s++;
  if (/[^a-zA-Z0-9]/.test(pw)) s++;
  if (pw.length < 6) return { level: 0, text: 'Quá ngắn (cần ít nhất 6 ký tự)' };
  if (s <= 1) return { level: 1, text: 'Yếu' };
  if (s <= 3) return { level: 2, text: 'Trung bình' };
  return { level: 3, text: 'Mạnh' };
}

/**
 * Doi mat khau.
 * forced = true: vua duoc chu gara cap lai mat khau tam -> bat buoc doi, khong can nhap mat khau cu.
 */
export default function ChangePassword({ forced = false }) {
  const { user, setUser, logout } = useAuth();
  const [f, setF] = useState({ old_password: '', new_password: '', confirm: '' });
  const [err, setErr] = useState('');
  const [run, busy] = useAction();
  const set = (k) => (e) => { setF({ ...f, [k]: e.target.value }); setErr(''); };
  const st = strength(f.new_password);
  const mismatch = f.confirm && f.new_password !== f.confirm;

  const submit = async (e) => {
    e.preventDefault();
    if (f.new_password.length < 6) return setErr('Mật khẩu mới phải có ít nhất 6 ký tự');
    if (f.new_password !== f.confirm) return setErr('Mật khẩu nhập lại không khớp');
    try {
      const r = await run(() => api.post('/auth/change-password', f), 'Đã đổi mật khẩu');
      setF({ old_password: '', new_password: '', confirm: '' });
      if (r?.user) setUser(r.user);
    } catch {
      /* loi da hien bang thong bao */
    }
  };

  const form = (
    <form className="card form pw-card" onSubmit={submit}>
      {forced && (
        <div className="alert warn">
          Chủ gara vừa cấp lại mật khẩu tạm cho tài khoản <b>{user.username}</b>. Hãy đặt mật khẩu mới để tiếp tục sử dụng.
        </div>
      )}
      {!forced && (
        <Field label="Mật khẩu hiện tại">
          <PasswordInput value={f.old_password} onChange={set('old_password')} required autoComplete="current-password" autoFocus />
        </Field>
      )}
      <Field label="Mật khẩu mới (ít nhất 6 ký tự)">
        <PasswordInput value={f.new_password} onChange={set('new_password')} required minLength={6}
          autoComplete="new-password" autoFocus={forced} />
      </Field>
      {st && (
        <div className={`pw-meter lv${st.level}`}>
          <div className="pw-bars"><i /><i /><i /></div>
          <span>{st.text}</span>
        </div>
      )}
      <Field label="Nhập lại mật khẩu mới">
        <PasswordInput value={f.confirm} onChange={set('confirm')} required autoComplete="new-password" />
      </Field>
      {mismatch && <div className="field-err">Mật khẩu nhập lại chưa khớp</div>}
      {err && <div className="alert err">{err}</div>}
      <div className="actions">
        <button className="btn primary" disabled={busy}>{busy ? 'Đang lưu...' : 'Lưu mật khẩu mới'}</button>
        {forced && <button type="button" className="btn ghost" onClick={logout}>Đăng xuất</button>}
      </div>
      <p className="muted small">Mẹo: dùng từ 8 ký tự trở lên, kết hợp chữ hoa, chữ thường và số. Không dùng chung mật khẩu với Zalo/Facebook.</p>
    </form>
  );

  if (forced) {
    return (
      <div className="forced-pw">
        <div className="forced-pw-box">
          <div className="login-brand"><Brand large sub="Đặt mật khẩu mới" /></div>
          {form}
        </div>
      </div>
    );
  }

  return (
    <div className="page narrow">
      <div className="page-head">
        <div>
          <div className="kicker">Tài khoản · {user.username}</div>
          <h2>Đổi mật khẩu</h2>
        </div>
      </div>
      {form}
    </div>
  );
}
