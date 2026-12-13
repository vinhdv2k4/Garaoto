import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../api.js';
import Icon from './Icon.jsx';

// ---------- Thong bao ----------
const ToastCtx = createContext(null);

export function ToastProvider({ children }) {
  const [items, setItems] = useState([]);
  const push = useCallback((msg, type = 'ok') => {
    const id = Math.random();
    setItems((x) => [...x, { id, msg, type }]);
    setTimeout(() => setItems((x) => x.filter((i) => i.id !== id)), type === 'err' ? 6000 : 3000);
  }, []);
  const value = useMemo(() => ({ ok: (m) => push(m, 'ok'), err: (m) => push(m, 'err') }), [push]);
  return (
    <ToastCtx.Provider value={value}>
      {children}
      <div className="toasts">
        {items.map((t) => <div key={t.id} className={`toast ${t.type}`}>{t.msg}</div>)}
      </div>
    </ToastCtx.Provider>
  );
}
export const useToast = () => useContext(ToastCtx);

// ---------- Tai du lieu ----------
export function useFetch(url, deps = []) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!url) return;
    let alive = true;
    setLoading(true);
    api.get(url)
      .then((d) => alive && (setData(d), setError(null)))
      .catch((e) => alive && setError(e.message))
      .finally(() => alive && setLoading(false));
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [url, tick, ...deps]);
  return { data, loading, error, reload: () => setTick((t) => t + 1), setData };
}

/** Bao mot thao tac async: hien loi bang toast */
export function useAction() {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const run = async (fn, okMsg) => {
    setBusy(true);
    try {
      const r = await fn();
      if (okMsg) toast.ok(okMsg);
      return r;
    } catch (e) {
      toast.err(e.message);
      throw e;
    } finally {
      setBusy(false);
    }
  };
  return [run, busy];
}

// ---------- Hop thoai ----------
export function Modal({ title, onClose, children, wide }) {
  useEffect(() => {
    const h = (e) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [onClose]);
  return (
    <div className="modal-bg" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={`modal ${wide ? 'wide' : ''}`}>
        <div className="modal-head">
          <h3>{title}</h3>
          <button className="btn ghost" onClick={onClose}>✕</button>
        </div>
        <div className="modal-body">{children}</div>
      </div>
    </div>
  );
}

/** O nhap mat khau co nut con mat de hien/an. */
export function PasswordInput({ value, onChange, ...rest }) {
  const [show, setShow] = useState(false);
  return (
    <div className="pw-input">
      <input type={show ? 'text' : 'password'} value={value} onChange={onChange} {...rest} />
      <button type="button" className="pw-eye" tabIndex={-1} title={show ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
        onClick={(e) => { e.preventDefault(); setShow((s) => !s); }}>
        <Icon name={show ? 'eyeOff' : 'eye'} size={17} />
      </button>
    </div>
  );
}

export function Field({ label, children, span }) {
  return (
    <label className={`field ${span ? 'span' + span : ''}`}>
      <span>{label}</span>
      {children}
    </label>
  );
}

export function DateRange({ value, onChange }) {
  return (
    <div className="daterange">
      <input type="date" value={value.from} onChange={(e) => onChange({ ...value, from: e.target.value })} />
      <span>→</span>
      <input type="date" value={value.to} onChange={(e) => onChange({ ...value, to: e.target.value })} />
    </div>
  );
}

export function Loading({ error }) {
  if (error) return <div className="empty err">{error}</div>;
  return <div className="empty">Đang tải...</div>;
}

export function Empty({ children = 'Chưa có dữ liệu' }) {
  return <div className="empty">{children}</div>;
}

/**
 * O chon co tim kiem.
 * options: [{ value, label, sub }]
 */
export function SearchSelect({ options, value, onChange, placeholder = 'Gõ để tìm...', onCreate, disabled }) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const ref = useRef(null);
  const selected = options.find((o) => String(o.value) === String(value));

  useEffect(() => {
    const h = (e) => ref.current && !ref.current.contains(e.target) && setOpen(false);
    document.addEventListener('mousedown', h);
    return () => document.removeEventListener('mousedown', h);
  }, []);

  const lower = q.toLowerCase();
  const filtered = options
    .filter((o) => !q || o.label.toLowerCase().includes(lower) || String(o.sub || '').toLowerCase().includes(lower))
    .slice(0, 50);

  return (
    <div className="ss" ref={ref}>
      <input
        disabled={disabled}
        value={open ? q : selected?.label || ''}
        placeholder={selected ? selected.label : placeholder}
        onFocus={() => { setOpen(true); setQ(''); }}
        onClick={() => setOpen(true)}
        onChange={(e) => setQ(e.target.value)}
      />
      {open && (
        // preventDefault: o chon nam trong <label>, click vao danh sach se lam label focus lai o nhap
        <div className="ss-list" onClick={(e) => e.preventDefault()} onMouseDown={(e) => e.preventDefault()}>
          {filtered.map((o) => (
            <div key={o.value} className="ss-item" onMouseDown={() => { onChange(o.value, o); setOpen(false); ref.current.querySelector('input').blur(); }}>
              <div>{o.label}</div>
              {o.sub && <small>{o.sub}</small>}
            </div>
          ))}
          {!filtered.length && <div className="ss-item muted">Không có kết quả</div>}
          {onCreate && q.trim() && (
            <div className="ss-item create" onMouseDown={async () => { setOpen(false); await onCreate(q.trim()); }}>
              + Thêm mới “{q.trim()}”
            </div>
          )}
        </div>
      )}
    </div>
  );
}
