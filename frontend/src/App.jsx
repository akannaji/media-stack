import React, { useState, useEffect, useRef } from 'react';
import { VpnBanner }      from './components/VpnBanner.jsx';
import { SearchBar, TypeSelector } from './components/SearchBar.jsx';
import { StatusPanel }    from './components/StatusPanel.jsx';
import { FeatureRequest } from './components/FeatureRequest.jsx';
import { Discover }       from './components/Discover.jsx';
import { MagnetDrop }    from './components/MagnetDrop.jsx';
import { useVpnStatus } from './hooks/useVpnStatus.js';

export default function App() {
  const vpn = useVpnStatus();

  useEffect(() => {
    if (vpn.loading) return;
    document.body.classList.toggle('vpn-off', !vpn.connected);
  }, [vpn.connected, vpn.loading]);

  const [selected,       setSelected]       = useState(null);
  const [toast,          setToast]          = useState(null);
  const [collection,     setCollection]     = useState(null);
  const [colLoading,     setColLoading]     = useState(false);
  const [notifications,  setNotifications]  = useState([]);
  const [notifsOpen,     setNotifsOpen]     = useState(false);

  // Poll for import notifications from Radarr/Sonarr webhooks
  useEffect(() => {
    const poll = async () => {
      try {
        const res    = await fetch('/api/webhook');
        const events = await res.json();
        if (events.length > 0) {
          const e       = events[0];
          const quality = e.quality ? ` · ${e.quality}` : '';
          const yearStr = e.year ? ` (${e.year})` : '';
          const msg     = e.eventType === 'Grab'
            ? `⬇ Grabbing: ${e.title}${yearStr}${quality}`
            : `✓ Imported: ${e.title}${yearStr}${quality}`;
          showToast(msg, 'success');
          await fetch(`/api/webhook/${e.id}`, { method: 'DELETE' });
        }
      } catch {}
    };
    const interval = setInterval(poll, 5000);
    return () => clearInterval(interval);
  }, []);

  function handleSelect(item) {
    setSelected(item);
    setCollection(null);
    if (item.type === 'movie' && item.sourceId) {
      setColLoading(true);
      fetch(`/api/collection?tmdbId=${item.sourceId}`)
        .then(r => r.json())
        .then(d => setCollection(d.collection || null))
        .catch(() => {})
        .finally(() => setColLoading(false));
    }
  }

  function handleTypeChange(newType) {
    setSelected(s => s ? { ...s, type: newType } : s);
    if (newType !== 'movie') setCollection(null);
  }

  async function handleDownload(monitorCollection = false) {
    if (!selected) return;
    if (!vpn.connected) {
      showToast(vpn.connecting ? 'VPN is still connecting…' : 'Connect VPN before downloading.', 'error');
      return;
    }
    try {
      const res  = await fetch('/api/download', {
        method:  'POST',
        headers: { 'Content-Type': 'application/json' },
        body:    JSON.stringify({ item: selected, vpnConnected: vpn.connected, monitorCollection }),
      });
      const data = await res.json();
      if (res.ok) {
        const label = monitorCollection && collection
          ? `"${collection.name}" collection added!`
          : `"${selected.title}" added to the queue!`;
        showToast(label, 'success');
        setSelected(null);
        setCollection(null);
      } else {
        showToast(data.message || 'Download failed.', 'error');
      }
    } catch {
      showToast('Could not reach the server.', 'error');
    }
  }

  function showToast(msg, type = 'success', duration = 4000) {
    setToast({ msg, type });
    setTimeout(() => setToast(null), duration);
    setNotifications(prev => [
      { id: Date.now(), msg, type, ts: new Date(), seen: false },
      ...prev,
    ].slice(0, 50));
  }

  function clearNotification(id) {
    setNotifications(prev => prev.filter(n => n.id !== id));
  }

  function clearAllNotifications() {
    setNotifications([]);
    setNotifsOpen(false);
  }

  function openNotifs() {
    setNotifsOpen(o => !o);
    setNotifications(prev => prev.map(n => ({ ...n, seen: true })));
  }

  const unreadCount = notifications.filter(n => !n.seen).length;

  return (
    <>
      <style>{globalAnimations}</style>
      <VpnBanner vpn={vpn} />

      <div className="app-inner">
        {/* Header */}
        <header style={headerStyle}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <div style={logoRowStyle}>
              <div style={logoIconStyle}>
                <svg width="28" height="28" viewBox="0 0 32 32" fill="none">
                  <path d="M8 10h16M8 16h10M8 22h12" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round"/>
                  <circle cx="24" cy="22" r="5" fill="var(--accent)" opacity="0.9"/>
                  <path d="M22 22l1.5 1.5 3-3" stroke="#000" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"/>
                </svg>
              </div>
              <div>
                <h1 style={titleStyle}>Gemini, Help Me Steal That</h1>
                <p style={subtitleStyle}>Search · Request · Download</p>
              </div>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <NotificationBell
                count={unreadCount}
                open={notifsOpen}
                notifications={notifications}
                onToggle={openNotifs}
                onClear={clearNotification}
                onClearAll={clearAllNotifications}
                onClose={() => setNotifsOpen(false)}
              />
              <StackLinks />
              <a
                href="https://app.plex.tv/desktop/#!"
                target="_blank"
                rel="noopener noreferrer"
                style={plexLinkStyle}
              >
                <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor">
                  <path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm-1 14H9V8l7 4-7 4z"/>
                </svg>
                Open Plex
              </a>
            </div>
          </div>
        </header>

        {/* Search */}
        <section style={{ marginBottom: 28 }}>
          <SearchBar onSelect={handleSelect} />
        </section>

        {/* Selected item card */}
        {selected && (
          <div style={selectedCardStyle}>
            {selected.poster && (
              <img src={selected.poster} alt="" style={selectedPosterStyle} />
            )}
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={selectedTitleStyle}>
                {selected.title}
                {selected.year && (
                  <span style={{ color: 'var(--muted)', fontWeight: 400, fontSize: '16px', marginLeft: 8 }}>
                    ({selected.year})
                  </span>
                )}
              </div>
              {selected.overview && (
                <p style={selectedOverviewStyle}>{selected.overview}</p>
              )}
              {collection && (
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 10 }}>
                  <span style={{ fontSize: '11px', fontWeight: 700, letterSpacing: '0.06em', textTransform: 'uppercase', color: '#00E5FF', background: 'rgba(0,229,255,0.1)', padding: '2px 8px', borderRadius: 4, border: '1px solid rgba(0,229,255,0.2)' }}>
                    Collection
                  </span>
                  <span style={{ fontSize: '13px', color: 'var(--muted)' }}>{collection.name} · {collection.movieCount} films</span>
                </div>
              )}
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                <span style={{ fontSize: '12px', color: 'var(--muted)', letterSpacing: '0.05em', textTransform: 'uppercase', fontWeight: 600 }}>Type</span>
                <TypeSelector value={selected.type} onChange={handleTypeChange} />
              </div>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8, flexShrink: 0 }}>
              <button
                onClick={() => handleDownload(false)}
                disabled={!vpn.connected}
                style={{
                  ...downloadBtnStyle,
                  opacity:    vpn.connected ? 1 : 0.35,
                  cursor:     vpn.connected ? 'pointer' : 'not-allowed',
                  background: vpn.connected
                    ? 'linear-gradient(135deg, var(--violet) 0%, #9b7dff 100%)'
                    : 'var(--surface2)',
                  color:      vpn.connected ? '#fff' : 'var(--muted)',
                  boxShadow:  vpn.connected ? '0 0 24px var(--violet-glow)' : 'none',
                }}
              >
                {vpn.connected ? 'Download' : 'VPN Off'}
              </button>
              {collection && vpn.connected && (
                <button
                  onClick={() => handleDownload(true)}
                  style={{
                    ...downloadBtnStyle,
                    background: 'linear-gradient(135deg, #00b894 0%, #00E5FF 100%)',
                    color:      '#000',
                    boxShadow:  '0 0 20px rgba(0,229,255,0.25)',
                    fontSize:   '12px',
                    padding:    '8px 14px',
                    whiteSpace: 'nowrap',
                  }}
                  title={`Download all ${collection.movieCount} films in ${collection.name}`}
                >
                  {colLoading ? '…' : `+ Full Collection (${collection.movieCount})`}
                </button>
              )}
              <button onClick={() => { setSelected(null); setCollection(null); }} style={cancelBtnStyle}>
                Cancel
              </button>
            </div>
          </div>
        )}

        {/* Status panel */}
        <StatusPanel onSelect={handleSelect} />

        {/* Discover */}
        <div style={{ marginTop: 28 }}>
          <Discover onSelect={handleSelect} />
        </div>

        {/* Magnet drop */}
        <div style={{ marginTop: 28 }}>
          <MagnetDrop />
        </div>

        {/* Feature requests */}
        <div style={{ marginTop: 28 }}>
          <FeatureRequest />
        </div>
      </div>

      {/* Toast */}
      {toast && (
        <div style={{
          ...toastStyle,
          background:  toast.type === 'error'
            ? 'rgba(255,77,106,0.1)'
            : 'rgba(0,255,148,0.08)',
          borderColor: toast.type === 'error' ? '#FF4D6A' : '#00FF94',
          color:       toast.type === 'error' ? '#FF4D6A' : '#00FF94',
          boxShadow:   toast.type === 'error'
            ? '0 0 30px rgba(255,77,106,0.2)'
            : '0 0 30px rgba(0,255,148,0.15)',
        }}>
          {toast.msg}
        </div>
      )}
    </>
  );
}

function NotificationBell({ count, open, notifications, onToggle, onClear, onClearAll, onClose }) {
  const ref = useRef(null);

  useEffect(() => {
    function handleClick(e) {
      if (ref.current && !ref.current.contains(e.target)) onClose();
    }
    document.addEventListener('mousedown', handleClick);
    return () => document.removeEventListener('mousedown', handleClick);
  }, [onClose]);

  function formatTime(ts) {
    const d = new Date(ts);
    return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  }

  return (
    <div ref={ref} style={{ position: 'relative' }}>
      <button
        onClick={onToggle}
        style={{
          position:   'relative',
          display:    'flex',
          alignItems: 'center',
          justifyContent: 'center',
          width:       38,
          height:      38,
          borderRadius: 10,
          border:      `1px solid ${open ? 'rgba(123,97,255,0.4)' : 'var(--border)'}`,
          background:   open ? 'rgba(123,97,255,0.1)' : 'transparent',
          color:        open ? 'var(--accent)' : 'var(--muted)',
          cursor:      'pointer',
          transition:  'all 0.15s',
        }}
      >
        <span style={{ fontSize: '16px', lineHeight: 1 }}>💀</span>
        {count > 0 && (
          <span style={{
            position:   'absolute',
            top:        -5,
            right:      -5,
            background: 'var(--violet)',
            color:      '#fff',
            borderRadius: '50%',
            fontSize:   '10px',
            fontWeight:  700,
            width:       18,
            height:      18,
            display:    'flex',
            alignItems: 'center',
            justifyContent: 'center',
            boxShadow:  '0 0 8px rgba(123,97,255,0.6)',
          }}>
            {count > 9 ? '9+' : count}
          </span>
        )}
      </button>

      {open && (
        <div style={{
          position:   'absolute',
          top:        'calc(100% + 8px)',
          right:       0,
          width:       320,
          background: '#0d0d1e',
          border:     '1px solid rgba(123,97,255,0.2)',
          borderRadius: 14,
          zIndex:      300,
          boxShadow:  '0 16px 40px rgba(0,0,0,0.6)',
          animation:  'fadeIn 0.15s ease',
          overflow:   'hidden',
        }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '14px 16px 10px', borderBottom: '1px solid rgba(255,255,255,0.06)' }}>
            <span style={{ fontFamily: 'var(--font-display)', fontWeight: 700, fontSize: '14px', color: 'var(--text)' }}>Notifications</span>
            {notifications.length > 0 && (
              <button onClick={onClearAll} style={{ background: 'transparent', border: 'none', color: 'var(--muted)', fontSize: '12px', cursor: 'pointer', fontFamily: 'var(--font-display)', fontWeight: 600 }}>
                Clear all
              </button>
            )}
          </div>
          <div style={{ maxHeight: 340, overflowY: 'auto' }}>
            {notifications.length === 0 ? (
              <p style={{ color: 'var(--muted)', fontSize: '13px', padding: '20px 16px', fontStyle: 'italic', textAlign: 'center' }}>No notifications yet.</p>
            ) : (
              notifications.map(n => (
                <div key={n.id} style={{
                  display:    'flex',
                  alignItems: 'flex-start',
                  gap:         10,
                  padding:    '10px 16px',
                  borderBottom: '1px solid rgba(255,255,255,0.04)',
                  background:  n.seen ? 'transparent' : 'rgba(123,97,255,0.05)',
                }}>
                  <span style={{ fontSize: '15px', flexShrink: 0, marginTop: 1 }}>
                    {n.type === 'error' ? '⚠' : '✓'}
                  </span>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <p style={{ margin: 0, fontSize: '13px', color: 'var(--text)', lineHeight: 1.5 }}>{n.msg}</p>
                    <span style={{ fontSize: '11px', color: 'var(--muted)' }}>{formatTime(n.ts)}</span>
                  </div>
                  <button onClick={() => onClear(n.id)} style={{ background: 'transparent', border: 'none', color: 'var(--muted)', cursor: 'pointer', fontSize: '13px', flexShrink: 0, padding: '0 2px', lineHeight: 1 }}>✕</button>
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}

const NAS_HOST = window.location.hostname;
const STACK_LINKS = [
  { label: 'Radarr',      url: `http://${NAS_HOST}:7878`, color: '#f5c518' },
  { label: 'Sonarr',      url: `http://${NAS_HOST}:8989`, color: '#35c5f4' },
  { label: 'Shelfarr',    url: `http://${NAS_HOST}:5056`, color: '#00b0a0' },
  { label: 'Prowlarr',    url: `http://${NAS_HOST}:9696`, color: '#ff7b00' },
  { label: 'qBittorrent', url: `http://${NAS_HOST}:8080`, color: '#6ec9f5' },
  { label: 'Seerr',       url: `http://${NAS_HOST}:5055`, color: '#c084fc' },
  { label: 'SABnzbd',          url: `http://${NAS_HOST}:8090`,  color: '#f59e0b' },
  { label: 'Audiobookshelf',  url: `http://${NAS_HOST}:13378`, color: '#00b0a0' },
];

function StackLinks() {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);

  useEffect(() => {
    function handleClick(e) {
      if (ref.current && !ref.current.contains(e.target)) setOpen(false);
    }
    document.addEventListener('mousedown', handleClick);
    return () => document.removeEventListener('mousedown', handleClick);
  }, []);

  return (
    <div ref={ref} style={{ position: 'relative' }}>
      <button
        onClick={() => setOpen(o => !o)}
        style={{
          display:       'flex',
          alignItems:    'center',
          gap:            6,
          padding:       '8px 14px',
          borderRadius:   10,
          border:        `1px solid ${open ? 'rgba(123,97,255,0.4)' : 'var(--border)'}`,
          background:     open ? 'rgba(123,97,255,0.1)' : 'transparent',
          color:          open ? 'var(--accent)' : 'var(--muted)',
          fontFamily:    'var(--font-display)',
          fontWeight:     700,
          fontSize:      '13px',
          cursor:        'pointer',
          transition:    'all 0.15s',
          letterSpacing: '0.03em',
        }}
      >
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round">
          <rect x="2" y="3" width="20" height="14" rx="2"/><path d="M8 21h8M12 17v4"/>
        </svg>
        Stack
        <span style={{ fontSize: '10px', transition: 'transform 0.2s', transform: open ? 'rotate(180deg)' : 'none', display: 'inline-block' }}>▾</span>
      </button>

      {open && (
        <div style={{
          position:   'absolute',
          top:        'calc(100% + 8px)',
          right:       0,
          background: '#0d0d1e',
          border:     '1px solid rgba(123,97,255,0.2)',
          borderRadius: 12,
          padding:    '8px',
          minWidth:    160,
          zIndex:      300,
          boxShadow:  '0 16px 40px rgba(0,0,0,0.6)',
          animation:  'fadeIn 0.15s ease',
        }}>
          {STACK_LINKS.map(link => (
            <a
              key={link.label}
              href={link.url}
              target="_blank"
              rel="noopener noreferrer"
              style={{
                display:       'flex',
                alignItems:    'center',
                gap:            10,
                padding:       '8px 12px',
                borderRadius:   8,
                color:         'var(--text)',
                textDecoration: 'none',
                fontFamily:    'var(--font-display)',
                fontWeight:     600,
                fontSize:      '13px',
                transition:    'background 0.1s',
              }}
              onMouseEnter={e => e.currentTarget.style.background = 'rgba(255,255,255,0.05)'}
              onMouseLeave={e => e.currentTarget.style.background = 'transparent'}
            >
              <span style={{ width: 8, height: 8, borderRadius: '50%', background: link.color, flexShrink: 0, boxShadow: `0 0 6px ${link.color}` }} />
              {link.label}
            </a>
          ))}
        </div>
      )}
    </div>
  );
}

const globalAnimations = `
  @keyframes spin    { to { transform: rotate(360deg); } }
  @keyframes slideUp { from { transform: translateY(16px) translateX(-50%); opacity: 0; } to { transform: translateY(0) translateX(-50%); opacity: 1; } }
  @keyframes fadeIn  { from { opacity: 0; transform: translateY(8px); } to { opacity: 1; transform: translateY(0); } }
`;

const headerStyle = {
  padding: '52px 0 36px',
};

const logoRowStyle = {
  display:    'flex',
  alignItems: 'center',
  gap:        16,
};

const logoIconStyle = {
  width:        52,
  height:       52,
  borderRadius: 14,
  background:   'var(--violet-dim)',
  border:       '1px solid rgba(123,97,255,0.25)',
  display:      'flex',
  alignItems:   'center',
  justifyContent: 'center',
  color:        'var(--accent)',
  flexShrink:   0,
  boxShadow:    '0 0 20px var(--violet-glow)',
};

const titleStyle = {
  fontFamily:    'var(--font-display)',
  fontWeight:    800,
  fontSize:      '24px',
  letterSpacing: '-0.02em',
  background:    'linear-gradient(135deg, #fff 0%, var(--accent) 60%, var(--cyan) 100%)',
  WebkitBackgroundClip: 'text',
  WebkitTextFillColor:  'transparent',
  backgroundClip:       'text',
  lineHeight:    1.2,
};

const subtitleStyle = {
  color:      'var(--muted)',
  fontSize:   '13px',
  marginTop:  4,
  letterSpacing: '0.08em',
  textTransform: 'uppercase',
  fontWeight: 500,
};

const selectedCardStyle = {
  display:      'flex',
  gap:          20,
  background:   'var(--surface)',
  border:       '1px solid rgba(123,97,255,0.25)',
  borderRadius:  16,
  padding:      '20px',
  marginBottom:  28,
  animation:    'fadeIn 0.2s ease',
  backdropFilter: 'blur(12px)',
  boxShadow:    '0 0 40px rgba(123,97,255,0.08)',
};

const selectedPosterStyle = {
  width:        72,
  height:       104,
  objectFit:    'cover',
  borderRadius:  10,
  flexShrink:   0,
  boxShadow:    '0 8px 24px rgba(0,0,0,0.5)',
};

const selectedTitleStyle = {
  fontFamily:  'var(--font-display)',
  fontWeight:  700,
  fontSize:    '20px',
  marginBottom: 6,
  color:       'var(--text)',
};

const selectedOverviewStyle = {
  color:        'var(--muted)',
  fontSize:     '13px',
  marginBottom: 14,
  lineHeight:   1.6,
  display:      '-webkit-box',
  WebkitLineClamp: 2,
  WebkitBoxOrient: 'vertical',
  overflow:     'hidden',
};

const downloadBtnStyle = {
  border:        'none',
  borderRadius:   10,
  padding:       '10px 24px',
  fontFamily:    'var(--font-display)',
  fontWeight:     700,
  fontSize:      '14px',
  letterSpacing: '0.04em',
  transition:    'all 0.2s',
  minWidth:       110,
};

const plexLinkStyle = {
  display:       'flex',
  alignItems:    'center',
  gap:            7,
  padding:       '8px 16px',
  borderRadius:   10,
  border:        '1px solid rgba(229, 160, 13, 0.3)',
  background:    'rgba(229, 160, 13, 0.07)',
  color:         '#E5A00D',
  fontFamily:    'var(--font-display)',
  fontWeight:     700,
  fontSize:      '13px',
  letterSpacing: '0.03em',
  textDecoration: 'none',
  transition:    'all 0.2s',
  flexShrink:     0,
};

const cancelBtnStyle = {
  border:       '1px solid var(--border)',
  borderRadius:  10,
  padding:      '8px 24px',
  background:   'transparent',
  color:        'var(--muted)',
  fontFamily:   'var(--font-display)',
  fontSize:     '13px',
  cursor:       'pointer',
  transition:   'all 0.15s',
};

const toastStyle = {
  position:      'fixed',
  bottom:         28,
  left:          '50%',
  transform:     'translateX(-50%)',
  border:        '1px solid',
  borderRadius:   12,
  padding:       '12px 28px',
  fontSize:      '14px',
  fontWeight:     600,
  fontFamily:    'var(--font-display)',
  letterSpacing: '0.02em',
  zIndex:         999,
  animation:     'slideUp 0.25s ease',
  whiteSpace:    'nowrap',
  backdropFilter: 'blur(12px)',
};
