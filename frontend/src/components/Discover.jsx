import React, { useEffect, useState } from 'react';

const TYPE_COLORS = { movie: '#7B61FF', tv: '#00E5FF' };
const TYPE_LABELS = { movie: 'Movie', tv: 'TV Show' };
const PAGE_SIZE   = 5;

export function Discover({ onSelect }) {
  const [items,    setItems]    = useState([]);
  const [filter,   setFilter]   = useState('all');
  const [loading,  setLoading]  = useState(true);
  const [page,     setPage]     = useState(0);
  const [expanded, setExpanded] = useState(null);

  useEffect(() => {
    fetch('/api/discover')
      .then(r => r.json())
      .then(d => { setItems(d); setLoading(false); })
      .catch(() => setLoading(false));
  }, []);

  const filtered  = filter === 'all' ? items : items.filter(i => i.type === filter);
  const pageCount = Math.ceil(filtered.length / PAGE_SIZE);
  const visible   = filtered.slice(page * PAGE_SIZE, page * PAGE_SIZE + PAGE_SIZE);

  function handleFilter(f) { setFilter(f); setPage(0); setExpanded(null); }
  function toggleExpand(id) { setExpanded(e => e === id ? null : id); }

  return (
    <section style={sectionStyle}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 18 }}>
        <h2 style={headingStyle}>Trending This Week</h2>
        <div style={{ display: 'flex', gap: 6 }}>
          {['all', 'movie', 'tv'].map(f => {
            const active = filter === f;
            const color  = f === 'movie' ? '#7B61FF' : f === 'tv' ? '#00E5FF' : 'var(--accent)';
            return (
              <button key={f} onClick={() => handleFilter(f)} style={{
                padding:      '4px 12px',
                borderRadius:  20,
                border:       `1px solid ${active ? color : 'var(--border)'}`,
                background:    active ? color + '18' : 'transparent',
                color:         active ? color : 'var(--muted)',
                fontFamily:   'var(--font-display)',
                fontSize:     '11px',
                fontWeight:    700,
                cursor:       'pointer',
                transition:   'all 0.15s',
                letterSpacing: '0.04em',
                boxShadow:     active ? `0 0 10px ${color}25` : 'none',
              }}>
                {f === 'all' ? 'All' : f === 'movie' ? 'Movies' : 'TV'}
              </button>
            );
          })}
        </div>
      </div>

      {loading && <p style={{ color: 'var(--muted)', fontSize: '14px', fontStyle: 'italic' }}>Loading…</p>}

      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        {visible.map(item => (
          <DiscoverCard
            key={item.id}
            item={item}
            expanded={expanded === item.id}
            onToggle={() => toggleExpand(item.id)}
            onSelect={onSelect}
          />
        ))}
      </div>

      {pageCount > 1 && (
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 10, marginTop: 18 }}>
          <button
            onClick={() => { setPage(p => p - 1); setExpanded(null); }}
            disabled={page === 0}
            style={{ ...pageBtnStyle, opacity: page === 0 ? 0.3 : 1 }}
          >←</button>
          <span style={{ color: 'var(--muted)', fontSize: '13px', fontFamily: 'var(--font-display)', minWidth: 50, textAlign: 'center' }}>
            {page + 1} / {pageCount}
          </span>
          <button
            onClick={() => { setPage(p => p + 1); setExpanded(null); }}
            disabled={page >= pageCount - 1}
            style={{ ...pageBtnStyle, opacity: page >= pageCount - 1 ? 0.3 : 1 }}
          >→</button>
        </div>
      )}
    </section>
  );
}

function DiscoverCard({ item, expanded, onToggle, onSelect }) {
  const color = TYPE_COLORS[item.type] || '#5a5a8a';

  return (
    <div
      style={{
        ...cardStyle,
        borderColor: expanded ? `${color}40` : 'var(--border)',
        boxShadow:   expanded ? `0 0 20px ${color}10` : 'none',
        cursor:      'pointer',
      }}
      onClick={onToggle}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
        {item.poster
          ? <img src={item.poster} alt="" style={posterStyle} />
          : <div style={{ ...posterStyle, background: 'var(--surface2)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>🎬</div>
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
              {TYPE_LABELS[item.type]}
            </span>
            {item.rating && <span style={{ fontSize: '11px', color: 'var(--muted)' }}>⭐ {item.rating}</span>}
          </div>
        </div>
        <span style={{ color: 'var(--muted)', fontSize: '11px', flexShrink: 0, transition: 'transform 0.2s', transform: expanded ? 'rotate(180deg)' : 'none' }}>▾</span>
      </div>

      {expanded && (
        <div style={{ marginTop: 14, paddingTop: 14, borderTop: `1px solid ${color}20` }} onClick={e => e.stopPropagation()}>
          {item.backdrop && (
            <img src={item.backdrop} alt="" style={{ width: '100%', borderRadius: 10, marginBottom: 12, objectFit: 'cover', maxHeight: 160 }} />
          )}
          {item.overview && (
            <p style={{ color: 'var(--muted)', fontSize: '13px', marginBottom: 14, lineHeight: 1.6 }}>
              {item.overview}
            </p>
          )}
          <button onClick={() => onSelect(item)} style={{ ...addBtnStyle, borderColor: color, color }}>
            + Add to Queue
          </button>
        </div>
      )}
    </div>
  );
}

const sectionStyle = {
  background:    'var(--surface)',
  border:        '1px solid var(--border)',
  borderRadius:   16,
  padding:       '24px',
};

const headingStyle = {
  fontFamily:  'var(--font-display)',
  fontWeight:   800,
  fontSize:    '17px',
  lineHeight:   1.4,
  margin:       0,
  color:       'var(--text)',
};

const cardStyle = {
  background:    'var(--surface2)',
  border:        '1px solid var(--border)',
  borderRadius:   10,
  padding:       '12px 14px',
  transition:    'border-color 0.15s, box-shadow 0.15s',
};

const posterStyle = {
  width:        34,
  height:       50,
  objectFit:   'cover',
  borderRadius:  6,
  flexShrink:   0,
};

const addBtnStyle = {
  background:    'transparent',
  border:        '1px solid',
  borderRadius:   8,
  padding:       '6px 18px',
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
