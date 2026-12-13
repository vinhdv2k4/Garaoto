import { useState } from 'react';
import Icon from './Icon.jsx';

export const GARAGE_NAME = 'Lĩnh Nguyễn';

/**
 * Logo gara. Dat file logo vao client/public/logo.png (nen trong suot la dep nhat).
 * Neu chua co file thi hien chu "LĨNH NGUYỄN" voi mau bac + cam giong logo.
 */
export default function Brand({ sub = 'Gara ô tô · Gia Lâm', large = false }) {
  const [hasLogo, setHasLogo] = useState(true);
  return (
    <div className={`brand ${large ? 'large' : ''}`}>
      {hasLogo ? (
        <img className="brand-logo" src="/logo.png" alt={`Gara ${GARAGE_NAME}`} onError={() => setHasLogo(false)} />
      ) : (
        <div className="brand-text">
          <div className="brand-mark"><Icon name="wrench" size={large ? 24 : 20} stroke={2.4} /></div>
          <div>
            <div className="brand-name"><span className="silver">LĨNH</span> <span className="orange">NGUYỄN</span></div>
            {sub && <div className="brand-sub">{sub}</div>}
          </div>
        </div>
      )}
    </div>
  );
}
