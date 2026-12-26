import { useState } from 'react';
import { NavLink, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { useFetch } from './components/ui.jsx';
import { useAuth } from './auth.jsx';
import { ROLE_NAMES } from './api.js';
import Icon from './components/Icon.jsx';
import Brand from './components/Brand.jsx';
import Login from './pages/Login.jsx';
import Repairs from './pages/Repairs.jsx';
import RepairDetail from './pages/RepairDetail.jsx';
import Parts from './pages/Parts.jsx';
import Inventory from './pages/Inventory.jsx';
import StockMoves from './pages/StockMoves.jsx';
import Partners from './pages/Partners.jsx';
import Ledger from './pages/Ledger.jsx';
import LedgerDetail from './pages/LedgerDetail.jsx';
import ExcelCenter from './pages/ExcelCenter.jsx';
import Users from './pages/Users.jsx';
import ChangePassword from './pages/ChangePassword.jsx';
import Cash from './pages/Cash.jsx';
import CashVoucher from './pages/CashVoucher.jsx';
import Invoice from './pages/Invoice.jsx';
import Settings from './pages/Settings.jsx';
import Acceptance from './pages/Acceptance.jsx';
import Books from './pages/Books.jsx';
import Sales from './pages/Sales.jsx';
import Slips from './pages/Slips.jsx';

const ALL = ['owner', 'accountant', 'staff'];
const MGR = ['owner', 'accountant'];

const MENU = [
  { to: '/repairs', label: 'Phiếu sửa chữa', icon: 'wrench', roles: ALL },
  { to: '/parts', label: 'Bảng giá bán', icon: 'tag', roles: ALL },
  { to: '/inventory', label: 'Tồn kho', icon: 'box', roles: ALL },
  { to: '/stock-in', label: 'Nhập kho', icon: 'in', roles: MGR },
  { to: '/partners', label: 'Khách hàng / NCC', icon: 'users', roles: ALL },
  { to: '/acceptance', label: 'Đọc hóa đơn PDF', icon: 'receipt', roles: MGR },
  { to: '/slips', label: 'Tổng hợp từ ảnh', icon: 'copy', roles: MGR },
  { to: '/books', label: 'Sổ sách tồn kho', icon: 'sheet', roles: MGR },
  { to: '/sales', label: 'Đã bán', icon: 'money', roles: MGR },
  { to: '/users', label: 'Nhân viên', icon: 'staff', roles: ['owner'] },
  { to: '/settings', label: 'Thông tin gara', icon: 'settings', roles: ['owner'] },
];

// So phieu dang cho chinh vai tro nay xu ly (lam moi moi khi chuyen trang)
const WAITING = { owner: 'pending', accountant: 'approved', staff: 'rejected' };
function RepairBadge({ role }) {
  const loc = useLocation();
  const { data } = useFetch('/repairs/counts', [loc.pathname, loc.search]);
  const n = data?.[WAITING[role]] || 0;
  return n ? <span className="nav-badge" title="Phiếu đang chờ bạn xử lý">{n}</span> : null;
}

// So yeu cau quen mat khau dang cho chu gara xu ly
function ResetBadge() {
  const loc = useLocation();
  const { data } = useFetch('/users/reset-requests', [loc.pathname]);
  const n = data?.length || 0;
  return n ? <span className="nav-badge" title="Yêu cầu cấp lại mật khẩu">{n}</span> : null;
}

function Guard({ roles, children }) {
  const { user } = useAuth();
  if (!roles.includes(user.role)) return <div className="empty err">Bạn không có quyền truy cập trang này.</div>;
  return children;
}

export default function App() {
  const { user, loading, logout } = useAuth();
  const [menuOpen, setMenuOpen] = useState(false);

  if (loading) return <div className="empty">Đang tải...</div>;
  if (!user) {
    return (
      <Routes>
        <Route path="*" element={<Login />} />
      </Routes>
    );
  }

  // Vua duoc cap mat khau tam: bat buoc dat mat khau moi truoc khi dung he thong
  if (user.must_change_password) return <ChangePassword forced />;

  const r = (path, el, roles = ALL) => <Route path={path} element={<Guard roles={roles}>{el}</Guard>} />;

  return (
    <div className={`layout ${menuOpen ? 'menu-open' : ''}`}>
      <aside className="sidebar" onClick={() => setMenuOpen(false)}>
        <Brand />
        <div className="nav-label">Điều hành</div>
        <nav>
          {MENU.filter((m) => m.roles.includes(user.role)).map((m) => (
            <NavLink key={m.to} to={m.to} end={m.end}>
              <Icon name={m.icon} /> <span>{m.label}</span>
              {m.to === '/repairs' && <RepairBadge role={user.role} />}
              {m.to === '/users' && <ResetBadge />}
            </NavLink>
          ))}
        </nav>
        <div className="me">
          <div className="me-avatar">{user.full_name.trim().split(/\s+/).pop()[0]?.toUpperCase()}</div>
          <div className="me-info">
            <div className="me-name">{user.full_name}</div>
            <div className="me-role">{ROLE_NAMES[user.role]}</div>
          </div>
          <NavLink to="/password" className="me-btn" title="Đổi mật khẩu"><Icon name="key" /></NavLink>
          <a href="#" className="me-btn" title="Đăng xuất" onClick={(e) => { e.preventDefault(); logout(); }}><Icon name="logout" /></a>
        </div>
      </aside>
      <main className="main">
        <button className="btn ghost burger" onClick={() => setMenuOpen((x) => !x)}><Icon name="menu" /></button>
        <Routes>
          <Route path="/" element={<Navigate to="/repairs" replace />} />
          {r('/repairs', <Repairs />)}
          {r('/repairs/:id', <RepairDetail />)}
          {r('/repairs/:id/invoice', <Invoice />)}
          {r('/parts', <Parts />)}
          {r('/inventory', <Inventory />)}
          {r('/stock-in', <StockMoves key="IN" type="IN" />, MGR)}
          {r('/stock-out', <StockMoves key="OUT" type="OUT" />, MGR)}
          {r('/partners', <Partners />)}
          {r('/cash', <Cash />, MGR)}
          {r('/cash/:id/print', <CashVoucher />, MGR)}
          {r('/ledger', <Ledger />, MGR)}
          {r('/ledger/:id', <LedgerDetail />, MGR)}
          {r('/excel', <ExcelCenter />, MGR)}
          {r('/acceptance', <Acceptance />, MGR)}
          {r('/books', <Books />, MGR)}
          {r('/sales', <Sales />, MGR)}
          {r('/slips', <Slips />, MGR)}
          {r('/users', <Users />, ['owner'])}
          {r('/password', <ChangePassword />)}
          {r('/settings', <Settings />, ['owner'])}
          <Route path="/login" element={<Navigate to="/" replace />} />
          <Route path="*" element={<div className="empty">Không tìm thấy trang</div>} />
        </Routes>
      </main>
    </div>
  );
}
