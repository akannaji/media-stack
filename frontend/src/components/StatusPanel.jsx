import React, { useEffect, useState } from 'react';

const STATE_COLORS = {
  downloading: '#00FF94',
  seeding:     '#7B61FF',
  complete:    '#00FF94',
  paused:      '#FFB800',
  queued:      '#5a5a8a',
  error:       '#FF4D6A',
  stalled:     '#FF8C42',
  checking:    '#00E5FF',
  moving:      '#00E5FF',
};

const TYPE_COLORS = { movie: '#7B61FF', tv: '#00E5FF' };
const PAGE_SIZE = 5;

export function StatusPanel({ onSelect }) {
  const [data,     setData]     = useState({ active: [], history: [] });
  const [recs,     setRecs]     = useState([]);
  const [loading,  setLoading]  = useState(true);
  const [tab,      setTab]      = useState('active');
  const [recPage,  setRecPage]  = useState(0);
  const [expanded, setExpanded] = useState(null);

  useEffect(() => {
    let mounted = true;
    const load = async () => {
      try {
        const res = await fetch('/api/status');
        const d   = await res.json();
        if (mounted) { setData(d); setLoading(false); }
      } catch { if (mounted) setLoading(false); }
    };
    load();
    const interval = setInterval(load, 5000);
    return () => { mounted = false; clearInterval(interval); };
  }, []);

  useEffect(() => {
    if (tab !== 'foryou' || recs.length) return;
    fetch('/api/recommendations').then(r => r.json()).then(setRecs).catch(() => {});
  }, [tab]);

  const recVisible   = recs.slice(recPage * PAGE_SIZE, recPage * PAGE_SIZE + PAGE_SIZE);
  const recPageCount = Math.ceil(recs.length / PAGE_SIZE);

  const tabs = [
    ['active',  'Active',     data.active.length],
    ['history', 'Recent',     null],
    ['foryou',  'For You',    null],
  ];

  return (
    <section style={panelStyle}>
      <div style={tabBarStyle}>
        {tabs.map(([key, label, count]) => (
          <button
            key={key}
            onClick={() => setTab(key)}
            style={{
              ...tabBtnStyle,
              color:       tab === key ? 'var(--text)' : 'var(--muted)',
              borderBottom: tab === key
                ? '2px solid var(--accent)'
                : '2px solid transparent',
            }}
          >
            {label}
            {count > 0 && <span style={badgeStyle}>{count}</span>}
          </button>
        ))}
      </div>

      <div style={{ minHeight: 60 }}>
        {loading && tab !== 'foryou'
          ? <EmptyState text="Loading…" />
          : tab === 'active'
            ? <ActiveList items={data.active} />
            : tab === 'history'
              ? <HistoryList items={data.history} />
              : (
                <ForYouList
                  items={recVisible}
                  page={recPage}
                  pageCount={recPageCount}
                  expanded={expanded}
                  onToggle={id => setExpanded(e => e === id ? null : id)}
                  onSelect={onSelect}
                  onPage={p => { setRecPage(p); setExpanded(null); }}
                />
              )
        }
      </div>
    </section>
  );
}

function EmptyState({ text }) {
  return <p style={{ color: 'var(--muted)', padding: '20px 0', fontSize: '14px', fontStyle: 'italic' }}>{text}</p>;
}

function ActiveList({ items }) {
  if (!items.length) return <EmptyState text="No active downloads." />;
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      {items.map(t => <TorrentRow key={t.hash} t={t} />)}
    </div>
  );
}

function TorrentRow({ t }) {
  const color = STATE_COLORS[t.state] || '#5a5a8a';
  return (
    <div style={torrentRowStyle}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 10 }}>
        <span style={{ fontFamily: 'var(--font-display)', fontWeight: 600, fontSize: '13px', flex: 1, marginRight: 10, wordBreak: 'break-all', lineHeight: 1.4 }}>
          {t.name}
        </span>
        <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexShrink: 0 }}>
          <span style={{ ...statePillStyle, background: (t.source === 'usenet' ? '#f59e0b' : '#5a5a8a') + '18', color: t.source === 'usenet' ? '#f59e0b' : '#5a5a8a', border: `1px solid ${t.source === 'usenet' ? '#f59e0b' : '#5a5a8a'}30` }}>
            {t.source === 'usenet' ? 'usenet' : 'torrent'}
          </span>
          <span style={{ ...statePillStyle, background: color + '18', color, border: `1px solid ${color}30` }}>
            {t.state}
          </span>
        </div>
      </div>
      <div style={progressBg}>
        <div style={{
          ...progressFill,
          width:     `${t.progress}%`,
          background: `linear-gradient(90deg, ${color}, ${color}aa)`,
          boxShadow:  `0 0 8px ${color}66`,
        }} />
      </div>
      <div style={{ display: 'flex', gap: 16, marginTop: 8, fontSize: '12px', color: 'var(--muted)', fontFeatureSettings: '"tnum"' }}>
        <span style={{ color }}>{t.progress}%</span>
        <span>{t.size}</span>
        <span>↓ {t.dlSpeed}</span>
        {t.eta !== '—' && <span>ETA {t.eta}</span>}
      </div>
    </div>
  );
}

function HistoryList({ items }) {
  if (!items.length) return <EmptyState text="No downloads yet." />;
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
      {items.map(r => <HistoryRow key={r.id} r={r} />)}
    </div>
  );
}

function HistoryRow({ r }) {
  const meta  = r.metadata || {};
  const color = TYPE_COLORS[r.type] || '#5a5a8a';
  return (
    <div style={historyRowStyle}>
      {meta.poster
        ? <img src={meta.poster} alt="" style={{ width: 34, height: 50, objectFit: 'cover', borderRadius: 6, flexShrink: 0 }} />
        : <div style={{ width: 34, height: 50, background: 'var(--surface2)', borderRadius: 6, flexShrink: 0 }} />
      }
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontFamily: 'var(--font-display)', fontWeight: 600, fontSize: '14px', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
          {r.title} {meta.year && <span style={{ color: 'var(--muted)', fontWeight: 400, fontSize: '13px' }}>({meta.year})</span>}
        </div>
        <div style={{ display: 'flex', gap: 8, marginTop: 4, alignItems: 'center' }}>
          <span style={{ fontSize: '10px', fontWeight: 700, letterSpacing: '0.08em', textTransform: 'uppercase', color, background: color + '18', padding: '2px 7px', borderRadius: 4, border: `1px solid ${color}30` }}>
            {r.type}
          </span>
          <span style={{ fontSize: '12px', color: 'var(--muted)' }}>
            {new Date(r.added_at).toLocaleDateString()}
          </span>
        </div>
      </div>
      <span style={{ fontSize: '11px', color: 'var(--muted)', flexShrink: 0 }}>{r.status}</span>
    </div>
  );
}

function ForYouList({ items, page, pageCount, expanded, onToggle, onSelect, onPage }) {
  if (!items.length) return <EmptyState text="Download something first to get recommendations." />;
  return (
    <div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        {items.map(item => (
          <RecCard
            key={item.id}
            item={item}
            expanded={expanded === item.id}
            onToggle={() => onToggle(item.id)}
            onSelect={onSelect}
          />
        ))}
      </div>
      {pageCount > 1 && <Pagination page={page} pageCount={pageCount} onPage={onPage} />}
    </div>
  );
}

function RecCard({ item, expanded, onToggle, onSelect }) {
  const color = TYPE_COLORS[item.type] || '#5a5a8a';
  return (
    <div style={{ ...cardStyle, cursor: 'pointer', borderColor: expanded ? 'rgba(123,97,255,0.3)' : 'var(--border)' }} onClick={onToggle}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
        {item.poster
          ? <img src={item.poster} alt="" style={miniPosterStyle} />
          : <div style={{ ...miniPosterStyle, background: 'var(--surface2)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>🎬</div>
        }
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <span style={{ fontFamily: 'var(--font-display)', fontWeight: 600, fontSize: '14px', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
              {item.title}
            </span>
            {item.year && <span style={{ color: 'var(--muted)', fontSize: '12px', flexShrink: 0 }}>({item.year})</span>}
          </div>
          <div style={{ display: 'flex', gap: 6, marginTop: 4, alignItems: 'center' }}>
            <span style={{ fontSize: '10px', fontWeight: 700, letterSpacing: '0.08em', textTransform: 'uppercase', color, background: color + '18', padding: '2px 7px', borderRadius: 4, border: `1px solid ${color}30` }}>
              {item.type === 'tv' ? 'TV Show' : 'Movie'}
            </span>
            {item.rating && <span style={{ fontSize: '11px', color: 'var(--muted)' }}>⭐ {item.rating}</span>}
            <span style={{ fontSize: '11px', color: 'var(--muted)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>because of {item.basedOn}</span>
          </div>
        </div>
        <span style={{ color: 'var(--muted)', fontSize: '11px', flexShrink: 0, transition: 'transform 0.2s', transform: expanded ? 'rotate(180deg)' : 'none' }}>▾</span>
      </div>
      {expanded && (
        <div style={{ marginTop: 14, paddingTop: 14, borderTop: '1px solid var(--border)' }} onClick={e => e.stopPropagation()}>
          {item.backdrop && <img src={item.backdrop} alt="" style={{ width: '100%', borderRadius: 10, marginBottom: 12, objectFit: 'cover', maxHeight: 140 }} />}
          {item.overview && <p style={{ color: 'var(--muted)', fontSize: '13px', marginBottom: 12, lineHeight: 1.6 }}>{item.overview}</p>}
          <button onClick={() => onSelect(item)} style={addBtnStyle}>+ Add to Queue</button>
        </div>
      )}
    </div>
  );
}

function Pagination({ page, pageCount, onPage }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 10, marginTop: 16 }}>
      <button onClick={() => onPage(page - 1)} disabled={page === 0} style={{ ...pageBtnStyle, opacity: page === 0 ? 0.3 : 1 }}>←</button>
      <span style={{ color: 'var(--muted)', fontSize: '13px', fontFamily: 'var(--font-display)', minWidth: 50, textAlign: 'center' }}>{page + 1} / {pageCount}</span>
      <button onClick={() => onPage(page + 1)} disabled={page >= pageCount - 1} style={{ ...pageBtnStyle, opacity: page >= pageCount - 1 ? 0.3 : 1 }}>→</button>
    </div>
  );
}

// ── Styles ────────────────────────────────────────────────────────────────────

const panelStyle = {
  marginTop:   40,
  background:  'var(--surface)',
  borderRadius: 16,
  padding:     '0 24px 24px',
  border:      '1px solid var(--border)',
};

const tabBarStyle = {
  display:      'flex',
  borderBottom: '1px solid var(--border)',
  marginBottom: 20,
  gap:          4,
};

const tabBtnStyle = {
  background:    'none',
  border:        'none',
  padding:       '16px 16px 12px',
  cursor:        'pointer',
  fontFamily:    'var(--font-display)',
  fontSize:      '13px',
  fontWeight:     600,
  letterSpacing: '0.02em',
  display:       'flex',
  alignItems:    'center',
  gap:            6,
  transition:    'color 0.15s',
};

const badgeStyle = {
  background:   'var(--accent)',
  color:        '#000',
  borderRadius:  10,
  fontSize:     '10px',
  fontWeight:    700,
  padding:      '1px 6px',
  lineHeight:   '16px',
};

const torrentRowStyle = {
  background:    'var(--surface2)',
  borderRadius:   10,
  padding:       '14px 16px',
  border:        '1px solid var(--border)',
};

const historyRowStyle = {
  display:     'flex',
  alignItems:  'center',
  gap:          12,
  padding:     '10px 0',
  borderBottom: '1px solid var(--border)',
};

const statePillStyle = {
  fontSize:      '10px',
  fontWeight:     700,
  textTransform: 'uppercase',
  letterSpacing: '0.06em',
  padding:       '2px 8px',
  borderRadius:   10,
  flexShrink:     0,
};

const progressBg = {
  width:        '100%',
  height:        4,
  background:   'rgba(255,255,255,0.05)',
  borderRadius:  2,
  overflow:     'hidden',
};

const progressFill = {
  height:       '100%',
  borderRadius:  2,
  transition:   'width 0.5s ease',
};

const cardStyle = {
  background:    'var(--surface2)',
  border:        '1px solid var(--border)',
  borderRadius:   10,
  padding:       '12px 14px',
  transition:    'border-color 0.15s',
};

const miniPosterStyle = {
  width:        34,
  height:       50,
  objectFit:   'cover',
  borderRadius:  6,
  flexShrink:   0,
};

const addBtnStyle = {
  background:    'transparent',
  border:        '1px solid var(--accent)',
  borderRadius:   8,
  padding:       '6px 18px',
  color:         'var(--accent)',
  fontFamily:    'var(--font-display)',
  fontWeight:     700,
  fontSize:      '13px',
  cursor:        'pointer',
  transition:    'all 0.15s',
  letterSpacing: '0.03em',
};

const pageBtnStyle = {
  background:    'transparent',
  border:        '1px solid var(--border)',
  borderRadius:   8,
  padding:       '6px 14px',
  color:         'var(--muted)',
  fontFamily:    'var(--font-display)',
  fontWeight:     600,
  fontSize:      '14px',
  cursor:        'pointer',
  transition:    'all 0.15s',
};
