import React, { useEffect, useState } from 'react';

const TYPE_COLORS = { movie: '#818cf8', tv: '#34d399', book: '#fbbf24', audiobook: '#f472b6' };
const TYPE_LABELS = { movie: 'Movie', tv: 'TV Show', book: 'Book', audiobook: 'Audiobook' };
const PAGE_SIZE   = 5;

export function Library() {
  const [items,    setItems]    = useState([]);
  const [page,     setPage]     = useState(0);
  const [expanded, setExpanded] = useState(null);
  const [loading,  setLoading]  = useState(true);

  useEffect(() => {
    fetch('/api/history')
      .then(r => r.json())
      .then(d => { setItems(d); setLoading(false); })
      .catch(() => setLoading(false));
  }, []);

  const pageCount = Math.ceil(items.length / PAGE_SIZE);
  const visible   = items.slice(page * PAGE_SIZE, page * PAGE_SIZE + PAGE_SIZE);

  return (
    <div style={sectionStyle}>
      <h2 style={headingStyle}>Previously Downloaded</h2>

      {loading && <p style={{ color: 'var(--muted)', fontSize: '13px' }}>Loading…</p>}
      {!loading && items.length === 0 && (
        <p style={{ color: 'var(--muted)', fontSize: '13px' }}>Nothing downloaded yet.</p>
      )}

      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        {visible.map(item => {
          const meta  = item.metadata || {};
          const color = TYPE_COLORS[item.type] || '#94a3b8';
          const open  = expanded === item.id;
          return (
            <div
              key={item.id}
              style={{ ...cardStyle, cursor: 'pointer' }}
              onClick={() => setExpanded(e => e === item.id ? null : item.id)}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                {meta.poster
                  ? <img src={meta.poster} alt="" style={posterStyle} />
                  : <div style={{ ...posterStyle, background: 'var(--surface2)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '14px' }}>🎬</div>
                }
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontFamily: 'var(--font-display)', fontWeight: 600, fontSize: '13px', color: 'var(--text)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                    {item.title} {meta.year && <span style={{ color: 'var(--muted)', fontWeight: 400 }}>({meta.year})</span>}
                  </div>
                  <span style={{ fontSize: '10px', fontWeight: 600, textTransform: 'uppercase', color, background: color + '22', padding: '1px 5px', borderRadius: 3 }}>
                    {TYPE_LABELS[item.type]}
                  </span>
                </div>
                <span style={{ color: 'var(--muted)', fontSize: '11px', flexShrink: 0, transition: 'transform 0.2s', transform: open ? 'rotate(180deg)' : 'none' }}>▾</span>
              </div>

              {open && (
                <div style={{ marginTop: 10, paddingTop: 10, borderTop: '1px solid var(--border)' }} onClick={e => e.stopPropagation()}>
                  {meta.overview && (
                    <p style={{ color: 'var(--muted)', fontSize: '12px', margin: '0 0 8px', lineHeight: 1.5 }}>
                      {meta.overview}
                    </p>
                  )}
                  <span style={{ fontSize: '11px', color: 'var(--muted)' }}>
                    Added {new Date(item.added_at).toLocaleDateString()}
                  </span>
                </div>
              )}
            </div>
          );
        })}
      </div>

      {pageCount > 1 && (
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8, marginTop: 12 }}>
          <button onClick={() => { setPage(p => p - 1); setExpanded(null); }} disabled={page === 0} style={{ ...pageBtnStyle, opacity: page === 0 ? 0.3 : 1 }}>←</button>
          <span style={{ color: 'var(--muted)', fontSize: '12px', fontFamily: 'var(--font-display)' }}>{page + 1} / {pageCount}</span>
          <button onClick={() => { setPage(p => p + 1); setExpanded(null); }} disabled={page >= pageCount - 1} style={{ ...pageBtnStyle, opacity: page >= pageCount - 1 ? 0.3 : 1 }}>→</button>
        </div>
      )}
    </div>
  );
}

const sectionStyle = {
  background:   'var(--surface)',
  border:       '1px solid var(--border)',
  borderRadius:  16,
  padding:      '20px',
  height:       'fit-content',
};

const headingStyle = {
  fontFamily:   'var(--font-display)',
  fontWeight:    800,
  fontSize:     '16px',
  margin:       '0 0 14px',
  color:        'var(--text)',
};

const cardStyle = {
  background:   'var(--surface2, #1a1a1a)',
  border:       '1px solid var(--border)',
  borderRadius:  10,
  padding:      '10px',
};

const posterStyle = {
  width:        32,
  height:       46,
  objectFit:   'cover',
  borderRadius:  5,
  flexShrink:   0,
};

const pageBtnStyle = {
  background:   'transparent',
  border:       '1px solid var(--border)',
  borderRadius:  6,
  padding:      '4px 10px',
  color:        'var(--muted)',
  fontFamily:   'var(--font-display)',
  fontWeight:    600,
  fontSize:     '12px',
  cursor:       'pointer',
};
