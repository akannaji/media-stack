import React, { useState } from 'react';

export function VpnBanner({ vpn }) {
  const [busy, setBusy] = useState(false);

  if (vpn.loading) return null;

  const secured    = vpn.connected;
  const connecting = vpn.connecting;

  const dotColor = secured ? '#00FF94' : connecting ? '#FFB800' : '#FF4D6A';
  const label    = secured
    ? `Secured${vpn.server ? ` · ${vpn.server}` : ' via NordVPN'}`
    : connecting
      ? 'VPN Connecting…'
      : 'VPN Disconnected · Downloads Disabled';

  async function handleToggle() {
    setBusy(true);
    try {
      await fetch(secured ? '/api/vpn/disconnect' : '/api/vpn/connect', { method: 'POST' });
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <style>{pulseKeyframes}</style>
      <div style={bannerStyle} role="status" aria-live="polite">
        <div style={innerStyle}>
          <span style={{ ...dotStyle, background: dotColor, boxShadow: `0 0 8px ${dotColor}, 0 0 16px ${dotColor}55` }} />
          <span style={labelStyle}>{label}</span>
          <button
            style={{
              ...btnStyle,
              borderColor: dotColor,
              color:       dotColor,
              opacity:     (busy || connecting) ? 0.5 : 1,
            }}
            onClick={handleToggle}
            disabled={busy || connecting}
          >
            {busy ? '…' : secured ? 'Disconnect' : connecting ? 'Connecting…' : 'Connect'}
          </button>
        </div>
      </div>
    </>
  );
}

const pulseKeyframes = `
  @keyframes pulse {
    0%, 100% { opacity: 1; transform: scale(1); }
    50%       { opacity: 0.5; transform: scale(0.8); }
  }
`;

const bannerStyle = {
  width:          '100%',
  background:     'var(--banner-bg)',
  borderBottom:   '1px solid var(--border)',
  backdropFilter: 'blur(12px)',
  position:       'sticky',
  top:             0,
  zIndex:          100,
  transition:      'background 0.5s ease',
};

const innerStyle = {
  maxWidth:       860,
  margin:         '0 auto',
  padding:        '10px 24px',
  display:        'flex',
  alignItems:     'center',
  justifyContent: 'center',
  gap:            10,
};

const dotStyle = {
  width:        8,
  height:       8,
  borderRadius: '50%',
  flexShrink:   0,
  animation:    'pulse 2.5s ease-in-out infinite',
};

const labelStyle = {
  fontFamily:    'var(--font-body)',
  fontSize:      '13px',
  fontWeight:    500,
  color:         'var(--banner-txt)',
  letterSpacing: '0.01em',
};

const btnStyle = {
  border:        '1px solid',
  borderRadius:   6,
  padding:       '3px 12px',
  background:    'transparent',
  fontFamily:    'var(--font-display)',
  fontWeight:     700,
  fontSize:      '11px',
  letterSpacing: '0.06em',
  textTransform: 'uppercase',
  cursor:        'pointer',
  transition:    'all 0.15s',
  flexShrink:     0,
};
