import React, { useState, useRef, useEffect, useCallback } from 'react';

const TYPE_LABELS = {
  movie: { label: 'Movie',   color: '#7B61FF' },
  tv:    { label: 'TV Show', color: '#00E5FF' },
};

export function SearchBar({ onSelect }) {
  const [query,   setQuery]   = useState('');
  const [results, setResults] = useState([]);
  const [loading, setLoading] = useState(false);
  const [open,    setOpen]    = useState(false);
  const [focused, setFocused] = useState(-1);

  const debounceRef = useRef(null);
  const abortRef    = useRef(null);
  const inputRef    = useRef(null);
  const listRef     = useRef(null);

  const search = useCallback(async (q) => {
    if (q.length < 2) { setResults([]); setOpen(false); return; }
    if (abortRef.current) abortRef.current.abort();
    abortRef.current = new AbortController();
    setLoading(true);
    try {
      const res  = await fetch(`/api/search?q=${encodeURIComponent(q)}`, { signal: abortRef.current.signal });
      const data = await res.json();
      setResults(data);
      setOpen(data.length > 0);
      setFocused(-1);
    } catch (err) {
      if (err.name !== 'AbortError') { /* ignore */ }
    } finally { setLoading(false); }
  }, []);

  useEffect(() => {
    clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => search(query), 300);
    return () => clearTimeout(debounceRef.current);
  }, [query, search]);

  function handleKeyDown(e) {
    if (!open) return;
    if (e.key === 'ArrowDown') { e.preventDefault(); setFocused(f => Math.min(f + 1, results.length - 1)); }
    if (e.key === 'ArrowUp')   { e.preventDefault(); setFocused(f => Math.max(f - 1, 0)); }
    if (e.key === 'Enter' && focused >= 0) { pick(results[focused]); }
    if (e.key === 'Escape') { setOpen(false); }
  }

  function pick(item) {
    onSelect(item);
    setQuery('');
    setResults([]);
    setOpen(false);
  }

  return (
    <div style={{ position: 'relative', width: '100%' }}>
      <div style={wrapStyle}>
        <SearchIcon />
        <input
          ref={inputRef}
          value={query}
          onChange={e => setQuery(e.target.value)}
          onKeyDown={handleKeyDown}
          onFocus={() => results.length && setOpen(true)}
          onBlur={() => setTimeout(() => setOpen(false), 150)}
          placeholder="Search movies and TV shows…"
          style={inputStyle}
          aria-label="Search for media"
          aria-autocomplete="list"
          aria-expanded={open}
          autoComplete="off"
        />
        {loading && <Spinner />}
      </div>

      {open && (
        <ul ref={listRef} style={dropStyle} role="listbox">
          {results.map((r, i) => {
            const typeInfo = TYPE_LABELS[r.type] || TYPE_LABELS.movie;
            return (
              <li
                key={r.id}
                role="option"
                aria-selected={i === focused}
                style={{
                  ...itemStyle,
                  background: i === focused ? 'rgba(123,97,255,0.1)' : 'transparent',
                  borderLeft: i === focused ? '2px solid var(--violet)' : '2px solid transparent',
                }}
                onMouseDown={() => pick(r)}
                onMouseEnter={() => setFocused(i)}
              >
                {r.poster
                  ? <img src={r.poster} alt="" style={posterStyle} />
                  : <div style={{ ...posterStyle, background: 'var(--surface2)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '18px' }}>🎬</div>
                }
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <span style={{ fontFamily: 'var(--font-display)', fontWeight: 600, fontSize: '14px', color: 'var(--text)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                      {r.title}
                    </span>
                    {r.year && <span style={{ color: 'var(--muted)', fontSize: '12px', flexShrink: 0 }}>{r.year}</span>}
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 3 }}>
                    <TypeBadge type={r.type} />
                    {r.author && <span style={{ fontSize: '12px', color: 'var(--muted)' }}>{r.author}</span>}
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

function TypeBadge({ type }) {
  const info = TYPE_LABELS[type] || TYPE_LABELS.movie;
  return (
    <span style={{
      fontSize:      '10px',
      fontWeight:     700,
      letterSpacing: '0.08em',
      textTransform: 'uppercase',
      color:          info.color,
      background:     info.color + '18',
      borderRadius:   4,
      padding:       '2px 7px',
      border:        `1px solid ${info.color}30`,
    }}>
      {info.label}
    </span>
  );
}

export function TypeSelector({ value, onChange }) {
  return (
    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
      {Object.entries(TYPE_LABELS).map(([key, t]) => (
        <button
          key={key}
          onClick={() => onChange(key)}
          style={{
            padding:       '4px 14px',
            borderRadius:   20,
            border:        `1px solid ${value === key ? t.color : 'var(--border)'}`,
            background:     value === key ? t.color + '18' : 'transparent',
            color:          value === key ? t.color : 'var(--muted)',
            fontFamily:    'var(--font-display)',
            fontSize:      '12px',
            fontWeight:     700,
            cursor:        'pointer',
            transition:    'all 0.15s',
            letterSpacing: '0.04em',
            boxShadow:      value === key ? `0 0 12px ${t.color}30` : 'none',
          }}
        >
          {t.label}
        </button>
      ))}
    </div>
  );
}

const wrapStyle = {
  display:        'flex',
  alignItems:     'center',
  background:     'var(--surface)',
  border:         '1px solid var(--border)',
  borderRadius:    14,
  padding:        '0 18px',
  gap:             12,
  transition:     'border-color 0.2s, box-shadow 0.2s',
  backdropFilter: 'blur(12px)',
};

const inputStyle = {
  flex:       1,
  background: 'transparent',
  border:     'none',
  outline:    'none',
  color:      'var(--text)',
  fontFamily: 'var(--font-body)',
  fontSize:   '16px',
  fontWeight:  400,
  padding:    '16px 0',
};

const dropStyle = {
  position:    'absolute',
  top:         'calc(100% + 8px)',
  left:         0,
  right:        0,
  background:  'rgba(10, 10, 24, 0.95)',
  border:      '1px solid rgba(123,97,255,0.2)',
  borderRadius: 14,
  overflow:    'hidden',
  zIndex:       200,
  maxHeight:   '400px',
  overflowY:   'auto',
  listStyle:   'none',
  backdropFilter: 'blur(20px)',
  boxShadow:   '0 20px 60px rgba(0,0,0,0.7), 0 0 0 1px rgba(123,97,255,0.05)',
};

const itemStyle = {
  display:    'flex',
  alignItems: 'center',
  gap:        12,
  padding:    '10px 14px',
  cursor:     'pointer',
  transition: 'background 0.1s, border-left 0.1s',
};

const posterStyle = {
  width:        42,
  height:       60,
  objectFit:   'cover',
  borderRadius:  6,
  flexShrink:   0,
};

function SearchIcon() {
  return (
    <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="var(--muted)" strokeWidth="2" strokeLinecap="round">
      <circle cx="11" cy="11" r="8"/><path d="m21 21-4.35-4.35"/>
    </svg>
  );
}

function Spinner() {
  return (
    <div style={{
      width: 16, height: 16,
      border: '2px solid rgba(123,97,255,0.2)',
      borderTopColor: 'var(--violet)',
      borderRadius: '50%',
      animation: 'spin 0.6s linear infinite',
      flexShrink: 0,
    }} />
  );
}
