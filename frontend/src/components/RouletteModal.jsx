import { useEffect, useMemo, useRef, useState } from 'react';
import { apiFetch } from '../api.js';

export function RouletteModal({ onClose }) {
  const [loading, setLoading] = useState(true);
  const [movies, setMovies] = useState([]);
  const [genres, setGenres] = useState([]);
  const [error, setError] = useState('');

  const [unwatchedOnly, setUnwatchedOnly] = useState(true);
  const [genre, setGenre] = useState('All');
  const [maxRuntime, setMaxRuntime] = useState(0); // 0 = any

  const [spinning, setSpinning] = useState(false);
  const [picked, setPicked] = useState(null);
  const spinTimer = useRef(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  const isMobile = typeof navigator !== 'undefined' && /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);

  // Escape handler + unmount-only timer cleanup (never interrupted by parent poll re-renders)
  useEffect(() => {
    function onKey(e) {
      if (e.key === 'Escape') onCloseRef.current?.();
    }
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      if (spinTimer.current) {
        clearInterval(spinTimer.current);
        spinTimer.current = null;
      }
    };
  }, []);

  useEffect(() => {
    apiFetch('/api/plex/movies')
      .then((res) => {
        setMovies(Array.isArray(res?.movies) ? res.movies : []);
        setGenres(Array.isArray(res?.genres) ? res.genres : []);
      })
      .catch((err) => setError(err.message || 'Could not load Plex library.'))
      .finally(() => setLoading(false));
  }, []);

  const pool = useMemo(() => {
    return movies.filter((m) => {
      if (unwatchedOnly && m.watched) return false;
      if (genre !== 'All' && !m.genres.includes(genre)) return false;
      if (maxRuntime > 0 && (!m.durationMin || m.durationMin > maxRuntime)) return false;
      return true;
    });
  }, [movies, unwatchedOnly, genre, maxRuntime]);

  function stopSpinTimer() {
    if (spinTimer.current) {
      clearInterval(spinTimer.current);
      spinTimer.current = null;
    }
    setSpinning(false);
  }

  function spin() {
    if (!pool.length) return;
    stopSpinTimer();
    setSpinning(true);

    let ticks = 0;
    const totalTicks = 12;
    spinTimer.current = setInterval(() => {
      ticks++;
      const idx = Math.floor(Math.random() * pool.length);
      setPicked(pool[idx]);
      if (ticks >= totalTicks) {
        stopSpinTimer();
      }
    }, 75);
  }

  return (
    <div
      className="modal-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="modal-sheet roulette-sheet" role="dialog" aria-modal="true" aria-label="Movie Night Roulette">
        <div className="sheet-handle" />
        <button className="sheet-close" aria-label="Close" onClick={onClose}>
          <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true">
            <path d="M3.5 3.5l9 9M12.5 3.5l-9 9" />
          </svg>
        </button>

        <div className="roulette-body">
          <h2 className="sheet-title" style={{ marginBottom: 4 }}>Movie night roulette</h2>
          <div className="sheet-meta" style={{ marginBottom: 16 }}>
            {loading ? 'Loading Plex movies...' : `${pool.length} movie${pool.length === 1 ? '' : 's'} match`}
          </div>

          {error && <div className="login-error" style={{ marginBottom: 14 }}>{error}</div>}

          <div className="roulette-filters">
            <label className="sheet-toggle" style={{ marginBottom: 0 }}>
              <input
                type="checkbox"
                checked={unwatchedOnly}
                onChange={(e) => {
                  stopSpinTimer();
                  setUnwatchedOnly(e.target.checked);
                  setPicked(null);
                }}
              />
              <span>Unwatched only</span>
            </label>

            <div className="roulette-row">
              <select
                className="inline-select"
                value={genre}
                onChange={(e) => {
                  stopSpinTimer();
                  setGenre(e.target.value);
                  setPicked(null);
                }}
              >
                <option value="All">Any genre</option>
                {genres.map((g) => (
                  <option key={g} value={g}>{g}</option>
                ))}
              </select>

              <div className="filter-pills">
                {[
                  [0, 'Any'],
                  [90, '≤ 90m'],
                  [120, '≤ 120m'],
                ].map(([val, label]) => (
                  <button
                    key={val}
                    type="button"
                    className={`pill-btn ${maxRuntime === val ? 'active' : ''}`}
                    onClick={() => {
                      stopSpinTimer();
                      setMaxRuntime(val);
                      setPicked(null);
                    }}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className={`roulette-stage ${spinning ? 'spinning' : ''}`}>
            {picked ? (
              <div className="roulette-pick">
                {/* Only fetch Plex poster once the spin lands — avoids 12 wasted transcode requests */}
                {!spinning && picked.thumb ? (
                  <img className="roulette-poster" src={picked.thumb} alt={picked.title} />
                ) : (
                  <div className="roulette-poster" style={{ display: 'grid', placeItems: 'center', color: 'var(--gold)', fontSize: 12, fontWeight: 700 }}>
                    {spinning ? '•••' : ''}
                  </div>
                )}
                <div style={{ minWidth: 0, flex: 1 }}>
                  <h3 className="roulette-pick-title">{picked.title}</h3>
                  <div className="sheet-meta" style={{ marginBottom: 8 }}>
                    {picked.year}
                    {picked.durationMin ? ` · ${picked.durationMin}m` : ''}
                    {picked.rating ? ` · ★ ${picked.rating}` : ''}
                  </div>
                  {picked.genres?.length > 0 && (
                    <div className="sheet-meta" style={{ marginBottom: 8 }}>
                      {picked.genres.slice(0, 3).join(', ')}
                    </div>
                  )}
                  {picked.overview && !spinning && (
                    <p className="sheet-desc" style={{ marginBottom: 0, WebkitLineClamp: 3, display: '-webkit-box', WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>
                      {picked.overview}
                    </p>
                  )}
                </div>
              </div>
            ) : (
              <div className="empty-state" style={{ padding: '26px 12px' }}>
                {loading
                  ? 'Shuffling your library...'
                  : pool.length === 0
                  ? 'No movies match those filters. Try widening them.'
                  : 'Hit Spin to pick tonight’s movie.'}
              </div>
            )}
          </div>

          <div className="sheet-actions" style={{ marginTop: 16 }}>
            {picked && !spinning && (
              <a
                className="btn btn-plex"
                href={isMobile ? picked.appUrl : picked.webUrl}
                target={isMobile ? undefined : '_blank'}
                rel={isMobile ? undefined : 'noreferrer'}
              >
                Open in Plex
              </a>
            )}
            <button
              className="btn btn-primary"
              onClick={spin}
              disabled={loading || spinning || pool.length === 0}
            >
              {spinning ? 'Spinning...' : picked ? 'Spin again' : 'Spin'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
