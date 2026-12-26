import { useState } from 'react';
import { api, ROLE_NAMES } from '../api.js';
import { useAuth } from '../auth.jsx';
import { Field, Loading, Modal, PasswordInput, useAction, useFetch, useToast } from '../components/ui.jsx';
import Icon from '../components/Icon.jsx';

// Hien mat khau tam vua tao (chi hien 1 lan) de chu gara bao cho nhan vien
function TempPassword({ data, onClose }) {
  const toast = useToast();
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(data.password);
      toast.ok('Đã sao chép mật khẩu tạm');
    } catch {
      toast.err('Không sao chép được, hãy chép tay');
    }
  };
  return (
    <Modal title="Đã cấp lại mật khẩu" onClose={onClose}>
      <div className="form">
        <p style={{ margin: 0 }}>
          Mật khẩu tạm của <b>{data.user.full_name}</b> (<span className="mono">{data.user.username}</span>):
        </p>
        <div className="temp-pw">
          <span className="mono">{data.password}</span>
          <button type="button" className="btn sm" onClick={copy}><Icon name="copy" size={15} /> Sao chép</button>
        </div>
        <div className="alert warn">
          Mật khẩu này <b>chỉ hiện một lần</b>. Hãy báo trực tiếp cho nhân viên (gặp mặt hoặc gọi điện).
          Khi đăng nhập bằng mật khẩu tạm, hệ thống sẽ bắt họ đặt mật khẩu mới.
        </div>
        <div className="actions end"><button className="btn primary" onClick={onClose}>Xong</button></div>
      </div>
    </Modal>
  );
}

function UserForm({ u, onClose, onSaved }) {
  const [f, setF] = useState(u ? { ...u, password: '' } : { username: '', full_name: '', role: 'staff', password: '' });
  const [run, busy] = useAction();
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const submit = async (e) => {
    e.preventDefault();
    const body = { full_name: f.full_name, role: f.role, password: f.password || undefined };
    await run(() => (u ? api.put(`/users/${u.id}`, body) : api.post('/users', { ...body, username: f.username })), 'Đã lưu');
    onSaved();
  };
  return (
    <Modal title={u ? `Sửa: ${u.username}` : 'Thêm nhân viên'} onClose={onClose}>
      <form className="form grid2" onSubmit={submit}>
        {!u && <Field label="Tên đăng nhập *"><input value={f.username} onChange={set('username')} required autoFocus /></Field>}
        <Field label="Họ tên *"><input value={f.full_name} onChange={set('full_name')} required /></Field>
        <Field label="Vai trò">
          <select value={f.role} onChange={set('role')}>
            {Object.entries(ROLE_NAMES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </Field>
        <Field label={u ? 'Đặt lại mật khẩu (bỏ trống = giữ nguyên)' : 'Mật khẩu * (≥ 6 ký tự)'}>
          <PasswordInput value={f.password} onChange={set('password')} required={!u} minLength={6} autoComplete="new-password" />
        </Field>
        <div className="actions end span2">
          <button type="button" className="btn ghost" onClick={onClose}>Hủy</button>
          <button className="btn primary" disabled={busy}>Lưu</button>
        </div>
      </form>
    </Modal>
  );
}

/** Danh sach tho sua chua: chi la ten de chon "Tho phu trach" tren phieu, khong co tai khoan dang nhap */
function Mechanics() {
  const { data, error, reload } = useFetch('/mechanics?all=1');
  const [name, setName] = useState('');
  const [run, busy] = useAction();
  const add = async (e) => {
    e.preventDefault();
    await run(() => api.post('/mechanics', { name }), `Đã thêm thợ ${name}`);
    setName('');
    reload();
  };
  const rename = async (m) => {
    const n = prompt('Tên thợ', m.name);
    if (!n || n.trim() === m.name) return;
    await run(() => api.put(`/mechanics/${m.id}`, { name: n }), 'Đã đổi tên');
    reload();
  };
  const toggle = async (m) => {
    await run(() => api.put(`/mechanics/${m.id}`, { active: !m.active }), m.active ? 'Đã ẩn thợ khỏi danh sách chọn' : 'Đã hiện lại');
    reload();
  };
  return (
    <div className="card" style={{ marginBottom: 16 }}>
      <div className="card-head">
        <div>
          <h3>Thợ sửa chữa</h3>
          <div className="card-sub">Tên thợ để chọn ở ô “Thợ phụ trách” trên phiếu sửa chữa. Thợ không cần tài khoản đăng nhập.</div>
        </div>
      </div>
      <form className="toolbar" onSubmit={add} style={{ marginTop: 10 }}>
        <input placeholder="Tên thợ mới..." value={name} onChange={(e) => setName(e.target.value)} maxLength={100} />
        <button className="btn primary" disabled={busy || !name.trim()}>+ Thêm thợ</button>
      </form>
      {!data ? <Loading error={error} /> : !data.length ? <div className="muted">Chưa có thợ nào</div> : (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 10 }}>
          {data.map((m) => (
            <span key={m.id} className={`badge ${m.active ? 'role-staff' : ''}`} style={{ display: 'inline-flex', gap: 6, alignItems: 'center', padding: '6px 10px', opacity: m.active ? 1 : 0.55 }}>
              <b>{m.name}</b>{!m.active && ' (đã ẩn)'}
              <button type="button" className="btn ghost sm" onClick={() => rename(m)} title="Đổi tên">Sửa</button>
              <button type="button" className="btn ghost sm" onClick={() => toggle(m)}>{m.active ? 'Ẩn' : 'Hiện'}</button>
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

export default function Users() {
  const { user } = useAuth();
  const { data, error, reload } = useFetch('/users');
  const [edit, setEdit] = useState(null);
  const [temp, setTemp] = useState(null);
  const [run] = useAction();
  const reqs = useFetch('/users/reset-requests');

  const resetPw = async (u) => {
    if (!confirm(`Cấp lại mật khẩu cho ${u.full_name} (${u.username})?\nMật khẩu cũ sẽ không dùng được nữa.`)) return;
    const r = await run(() => api.post(`/users/${u.id}/reset-password`));
    setTemp({ password: r.password, user: { full_name: u.full_name, username: u.username } });
    reload();
    reqs.reload();
  };
  const dismiss = async (r) => {
    await run(() => api.post(`/users/reset-requests/${r.id}/dismiss`), 'Đã bỏ qua yêu cầu');
    reqs.reload();
    reload();
  };

  const toggle = async (u) => {
    await run(() => api.put(`/users/${u.id}`, { active: !u.active }), u.active ? 'Đã khóa tài khoản' : 'Đã mở khóa');
    reload();
  };

  return (
    <div className="page">
      <div className="page-head">
        <h2>Nhân viên & phân quyền</h2>
        <button className="btn primary" onClick={() => setEdit({})}>+ Thêm nhân viên</button>
      </div>
      <div className="card hint">
        <b>Chủ gara</b>: toàn quyền, tự lập và hoàn tất phiếu sửa chữa, quản lý nhân viên. <b>Kế toán</b>: lập/hoàn tất phiếu, kho, xuất Excel.
        <b> Tài khoản Thợ</b> (nếu cần đăng nhập): tiếp nhận xe, chọn phụ tùng và gửi phiếu cho chủ gara, xem bảng giá bán & tồn kho.
      </div>
      <Mechanics />
      {reqs.data?.length > 0 && (
        <div className="card flush reset-reqs">
          <div className="card-head pad">
            <div>
              <h3><Icon name="key" size={17} /> Yêu cầu cấp lại mật khẩu <span className="badge st-pending">{reqs.data.length}</span></h3>
              <div className="card-sub">Nhân viên bấm "Quên mật khẩu?" ở trang đăng nhập. Hãy xác nhận đúng người rồi mới cấp lại.</div>
            </div>
          </div>
          <table className="tbl">
            <thead><tr><th>Nhân viên</th><th>Vai trò</th><th>Lời nhắn</th><th>Thời gian</th><th /></tr></thead>
            <tbody>
              {reqs.data.map((r) => (
                <tr key={r.id}>
                  <td><b>{r.full_name}</b><div className="sub-line mono">{r.username}</div></td>
                  <td><span className={`badge role-${r.role}`}>{ROLE_NAMES[r.role]}</span></td>
                  <td>{r.note || <span className="muted">—</span>}</td>
                  <td className="nowrap">{r.created_at}</td>
                  <td className="nowrap r">
                    <button className="btn primary sm" onClick={() => resetPw({ id: r.user_id, full_name: r.full_name, username: r.username })}>Cấp mật khẩu tạm</button>
                    <button className="btn ghost sm" onClick={() => dismiss(r)}>Bỏ qua</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {!data ? <Loading error={error} /> : (
        <div className="card flush">
          <table className="tbl">
            <thead><tr><th>Tên đăng nhập</th><th>Họ tên</th><th>Vai trò</th><th>Trạng thái</th><th>Ngày tạo</th><th /></tr></thead>
            <tbody>
              {data.map((u) => (
                <tr key={u.id} className={u.active ? '' : 'muted'}>
                  <td className="mono">{u.username}</td><td>{u.full_name}</td>
                  <td><span className={`badge role-${u.role}`}>{ROLE_NAMES[u.role]}</span></td>
                  <td>
                    {u.active ? 'Hoạt động' : 'Đã khóa'}
                    {u.reset_pending > 0 && <div><span className="badge st-pending">Xin cấp lại MK</span></div>}
                    {u.must_change_password ? <div><span className="badge st-open">Chờ đổi mật khẩu</span></div> : null}
                  </td>
                  <td>{u.created_at}</td>
                  <td className="nowrap r">
                    <button className="btn ghost sm" onClick={() => setEdit(u)}>Sửa</button>
                    {u.id !== user.id && <button className="btn ghost sm" onClick={() => resetPw(u)}>Cấp lại MK</button>}
                    {u.id !== user.id && <button className="btn ghost sm" onClick={() => toggle(u)}>{u.active ? 'Khóa' : 'Mở khóa'}</button>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {temp && <TempPassword data={temp} onClose={() => setTemp(null)} />}
      {edit && <UserForm u={edit.id ? edit : null} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); reload(); }} />}
    </div>
  );
}
