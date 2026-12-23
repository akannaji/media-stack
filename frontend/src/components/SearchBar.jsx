import { useState, useEffect, useRef } from 'react';
import { apiFetch, upgradePoster } from '../api.js';

function statusChip(status) {
  if (status === 'plex') return <span className="status-chip chip-plex">On Plex</span>;
  if (status === 'downloading') return <span className="status-chip chip-downloading">Downloading</span>;
  if (status === 'requested') return <span className="status-chip chip-requested">Requested</span>;
  return (
    <span className="status-chip chip-add">
      <svg width="11" height="11" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true">
        <path d="M8 3.25v9.5M3.25 8h9.5" />
      </svg>
      Add
    </span>
  );
}

export function SearchBar({ getItemStatus, onSelectItem }) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState([]);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const wrapRef = useRef(null);
  const timerRef = useRef(null);

  useEffect(() => {
    function handleClick(e) {
      if (wrapRef.current && !wrapRef.current.contains(e.target)) {
        setOpen(false);
      }
    }
    document.addEventListener('click', handleClick);
    return () => document.removeEventListener('click', handleClick);
  }, []);

  useEffect(() => {
    if (timerRef.current) clearTimeout(timerRef.current);
    const trimmed = query.trim();
    if (trimmed.length < 2) {
      setResults([]);
      setOpen(false);
      setLoading(false);
      return;
    }

    setLoading(true);
    setOpen(true);
    timerRef.current = setTimeout(async () => {
      try {
        const data = await apiFetch(`/api/search?q=${encodeURIComponent(trimmed)}`);
        setResults(Array.isArray(data) ? data.slice(0, 8) : []);
      } catch {
        setResults([]);
      } finally {
        setLoading(false);
      }
    }, 260);

    return () => clearTimeout(timerRef.current);
  }, [query]);

  return (
    <div className="search-hero-wrap" ref={wrapRef}>
      <svg
        className="search-hero-icon"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.2"
        aria-hidden="true"
      >
        <circle cx="11" cy="11" r="7" />
        <path d="m20 20-3.5-3.5" />
      </svg>

      <input
        className="search-hero-input"
        type="search"
        autoComplete="off"
        placeholder="Search any movie or TV show..."
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        onFocus={() => {
          if (query.trim().length >= 2) setOpen(true);
        }}
      />

      {open && (
        <div className="search-dropdown" role="listbox">
          {loading ? (
            <div className="search-ac-empty">Searching TMDB...</div>
          ) : results.length === 0 ? (
            <div className="search-ac-empty">No matches for &ldquo;{query.trim()}&rdquo;.</div>
          ) : (
            results.map((item) => {
              const st = getItemStatus(item);
              const poster = upgradePoster(item.poster);
              return (
                <button
                  key={item.id}
                  className="search-ac-row"
                  onClick={() => {
                    setOpen(false);
                    onSelectItem(item);
                  }}
                >
                  {poster ? (
                    <img className="search-ac-thumb" src={poster} alt="" />
                  ) : (
                    <div className="search-ac-thumb" />
                  )}
                  <div className="row-body">
                    <div className="row-title">{item.title}</div>
                    <div className="row-meta">
                      {item.type === 'tv' ? 'TV show' : 'Movie'}
                      {item.year ? ` · ${item.year}` : ''}
                    </div>
                  </div>
                  <div className="row-side">{statusChip(st)}</div>
                </button>
              );
            })
          )}
        </div>
      )}
    </div>
  );
}
