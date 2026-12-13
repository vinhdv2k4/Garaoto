import { useState } from 'react';
import { useAuth } from '../auth.jsx';
import { api } from '../api.js';
import { PasswordInput } from '../components/ui.jsx';
import Icon from '../components/Icon.jsx';
import Brand from '../components/Brand.jsx';

// Quen mat khau: he thong khong gui email, nen gui yeu cau de chu gara cap lai mat khau tam
function ForgotForm({ initialUser, onBack }) {
  const [username, setUsername] = useState(initialUser);
  const [note, setNote] = useState('');
  const [sent, setSent] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await api.post('/auth/forgot', { username, note });
      setSent(true);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  if (sent) {
    return (
      <div className="login-card">
        <div className="login-brand"><Brand large sub="Quên mật khẩu" /></div>
        <div className="alert ok">
          Đã gửi yêu cầu cấp lại mật khẩu cho tài khoản <b>{username}</b>.<br />
          Hãy báo <b>chủ gara</b> vào mục <b>Nhân viên</b> để cấp mật khẩu tạm, sau đó đăng nhập và đặt mật khẩu mới.
        </div>
        <button type="button" className="btn primary block" onClick={onBack}>Quay lại đăng nhập</button>
      </div>
    );
  }

  return (
    <form className="login-card" onSubmit={submit}>
      <div className="login-brand"><Brand large sub="Quên mật khẩu" /></div>
      <p className="muted small" style={{ margin: 0 }}>
        Nhập tên đăng nhập của bạn. Chủ gara sẽ nhận được yêu cầu và cấp lại mật khẩu tạm.
      </p>
      <label className="field">
        <span>Tên đăng nhập</span>
        <input autoFocus autoComplete="username" value={username} onChange={(e) => setUsername(e.target.value)} required />
      </label>
      <label className="field">
        <span>Lời nhắn cho chủ gara (không bắt buộc)</span>
        <input value={note} maxLength={200} placeholder="VD: em là Tuấn, số ĐT 09xx..." onChange={(e) => setNote(e.target.value)} />
      </label>
      {error && <div className="alert err">{error}</div>}
      <button className="btn primary block" disabled={busy}>{busy ? 'Đang gửi...' : 'Gửi yêu cầu cấp lại mật khẩu'}</button>
      <button type="button" className="link-btn" onClick={onBack}>← Quay lại đăng nhập</button>
    </form>
  );
}

export default function Login() {
  const { login } = useAuth();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [forgot, setForgot] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await login(username, password);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="login-page">
      <div className="login-hero">
        <div className="login-kicker">Gara ô tô Lĩnh Nguyễn · Gia Lâm</div>
        <h1 className="login-title">
          <span className="silver">QUẢN LÝ XƯỞNG</span><br /><span className="orange">LĨNH NGUYỄN</span>
        </h1>
        <p className="login-lead">
          Tiếp nhận xe, phiếu sửa chữa, kho phụ tùng, công nợ khách hàng và báo cáo Excel, tất cả trong một nơi.
        </p>
        <div className="login-feats">
          <div><Icon name="wrench" size={22} /><span>Phiếu sửa chữa</span></div>
          <div><Icon name="box" size={22} /><span>Xuất – nhập – tồn</span></div>
          <div><Icon name="wallet" size={22} /><span>Công nợ</span></div>
          <div><Icon name="sheet" size={22} /><span>Excel</span></div>
        </div>
      </div>

      {forgot ? <ForgotForm initialUser={username} onBack={() => setForgot(false)} /> : (
      <form className="login-card" onSubmit={submit}>
        <div className="login-brand"><Brand large sub="Đăng nhập hệ thống quản lý" /></div>
        <label className="field">
          <span>Tên đăng nhập</span>
          <input autoFocus autoComplete="username" value={username} onChange={(e) => setUsername(e.target.value)} required />
        </label>
        <label className="field">
          <span className="field-row">Mật khẩu
            <button type="button" className="link-btn" onClick={() => { setForgot(true); setError(''); }}>Quên mật khẩu?</button>
          </span>
          <PasswordInput autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
        </label>
        {error && <div className="alert err">{error}</div>}
        <button className="btn primary block" disabled={busy}>{busy ? 'Đang đăng nhập...' : 'Đăng nhập'}</button>
      </form>
      )}
    </div>
  );
}
