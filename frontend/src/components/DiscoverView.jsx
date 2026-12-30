import { useRef, useState } from 'react';
import { upgradePoster, posterSrcSet, upgradeBackdrop, backdropSrcSet } from '../api.js';

function PosterBadge({ status }) {
  if (status === 'plex') return <span className="poster-badge badge-plex">On Plex</span>;
  if (status === 'partial') return <span className="poster-badge badge-partial">Partial</span>;
  if (status === 'downloading') return <span className="poster-badge badge-downloading">Downloading</span>;
  if (status === 'requested') return <span className="poster-badge badge-requested">Requested</span>;
  return (
    <span className="poster-badge badge-add" aria-hidden="true">
      <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">
        <path d="M8 3.25v9.5M3.25 8h9.5" />
      </svg>
    </span>
  );
}

const SKELETON_COUNT = 12;

export function DiscoverView({
  items,
  loading,
  forYou,
  getItemStatus,
  onSelectItem,
  onQuickRequest,
  onOpenRoulette,
}) {
  const [filter, setFilter] = useState('all');
  const railRef = useRef(null);

  const featured = items.find((i) => i.backdrop) || items[0] || null;
  const featuredStatus = featured ? getItemStatus(featured) : 'none';
  const featuredBackdrop = featured
    ? upgradeBackdrop(featured.backdrop) || upgradePoster(featured.poster)
    : null;
  const featuredSrcSet = featured?.backdrop ? backdropSrcSet(featured.backdrop) : undefined;

  const filtered = items.filter((i) => (filter === 'all' ? true : i.type === filter));
  const recItems = forYou?.items || [];

  function scrollRail(dir) {
    const el = railRef.current;
    if (!el) return;
    el.scrollBy({ left: dir * Math.max(320, el.clientWidth * 0.72), behavior: 'smooth' });
  }

  return (
    <section>
      {loading && !featured ? (
        <div className="hero skeleton" aria-hidden="true" />
      ) : (
        featured && (
          <article className="hero">
            {featuredBackdrop && (
              <img
                className="hero-bg"
                src={featuredBackdrop}
                srcSet={featuredSrcSet}
                sizes="(max-width: 767px) 100vw, 1224px"
                fetchPriority="high"
                decoding="async"
                alt=""
              />
            )}
            <div className="hero-scrim" />
            <div className="hero-content">
              <div className="hero-meta">
                <span>Featured</span>
                <span>{featured.type === 'tv' ? 'TV show' : 'Movie'}</span>
                {featured.year && <span>{featured.year}</span>}
                {featured.rating && <span>★ {featured.rating}</span>}
              </div>
              <h1 className="hero-title">{featured.title}</h1>
              {featured.overview && <p className="hero-desc">{featured.overview}</p>}
              <div className="hero-actions">
                {featuredStatus === 'plex' ? (
                  <button className="btn btn-plex" onClick={() => onSelectItem(featured)}>
                    On Plex · Open
                  </button>
                ) : featuredStatus === 'partial' ? (
                  <button className="btn btn-secondary" onClick={() => onSelectItem(featured)}>
                    Partial · Open
                  </button>
                ) : featuredStatus === 'requested' || featuredStatus === 'downloading' ? (
                  <button className="btn btn-secondary" onClick={() => onSelectItem(featured)}>
                    {featuredStatus === 'downloading' ? 'Downloading' : 'Requested'}
                  </button>
                ) : (
                  <button className="btn btn-primary" onClick={() => onQuickRequest(featured)}>
                    Request {featured.type === 'tv' ? 'show' : 'movie'}
                  </button>
                )}
                <button className="btn btn-secondary" onClick={() => onSelectItem(featured)}>
                  Details
                </button>
              </div>
            </div>
          </article>
        )
      )}

      <div className="roulette-strip">
        <div className="roulette-strip-text">
          <strong>Can’t decide what to watch?</strong>
          <span>Spin a movie already on Plex.</span>
        </div>
        <button className="btn btn-gold-outline btn-sm" onClick={onOpenRoulette}>
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M21 12a9 9 0 1 1-2.64-6.36" />
            <polyline points="21 3 21 9 15 9" />
          </svg>
          Spin
        </button>
      </div>

      {recItems.length > 0 && (
        <div className="rail-section">
          <div className="section-head">
            <h2 className="section-title">Picked for you</h2>
            <div className="rail-arrows">
              <button type="button" className="rail-arrow-btn" aria-label="Scroll left" onClick={() => scrollRail(-1)}>
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <polyline points="15 18 9 12 15 6" />
                </svg>
              </button>
              <button type="button" className="rail-arrow-btn" aria-label="Scroll right" onClick={() => scrollRail(1)}>
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <polyline points="9 18 15 12 9 6" />
                </svg>
              </button>
            </div>
          </div>
          <div className="poster-rail" ref={railRef}>
            {recItems.map((item) => {
              const st = getItemStatus(item);
              const poster = upgradePoster(item.poster, 'w342');
              return (
                <button
                  key={`${item.type}-${item.id}`}
                  className="poster-card poster-rail-card"
                  onClick={() => onSelectItem(item)}
                >
                  <div className="poster-frame">
                    {poster ? (
                      <img
                        src={poster}
                        srcSet={posterSrcSet(item.poster)}
                        sizes="150px"
                        alt={item.title}
                        loading="lazy"
                        decoding="async"
                      />
                    ) : (
                      <div className="poster-placeholder">{item.title}</div>
                    )}
                    <PosterBadge status={st} />
                  </div>
                  <div className="poster-title">{item.title}</div>
                  <div className="poster-sub">
                    {item.basedOn ? `Like ${item.basedOn}` : (item.type === 'tv' ? 'TV show' : 'Movie')}
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}

      <div className="section-head">
        <h2 className="section-title">Trending this week</h2>
        <div className="filter-pills">
          {[
            ['all', 'All'],
            ['movie', 'Movies'],
            ['tv', 'TV'],
          ].map(([key, label]) => (
            <button
              key={key}
              className={`pill-btn ${filter === key ? 'active' : ''}`}
              onClick={() => setFilter(key)}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {loading && items.length === 0 ? (
        <div className="poster-grid" aria-busy="true">
          {Array.from({ length: SKELETON_COUNT }).map((_, idx) => (
            <div key={idx} className="poster-card" aria-hidden="true">
              <div className="poster-frame skeleton" />
              <div className="skeleton-line" style={{ width: '78%' }} />
              <div className="skeleton-line short" style={{ width: '48%' }} />
            </div>
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <div className="empty-state">Nothing to show here right now.</div>
      ) : (
        <div className="poster-grid">
          {filtered.map((item) => {
            const st = getItemStatus(item);
            const poster = upgradePoster(item.poster, 'w342');
            return (
              <button key={item.id} className="poster-card" onClick={() => onSelectItem(item)}>
                <div className="poster-frame">
                  {poster ? (
                    <img
                      src={poster}
                      srcSet={posterSrcSet(item.poster)}
                      sizes="(max-width: 767px) 46vw, (max-width: 959px) 23vw, 15vw"
                      alt={item.title}
                      loading="lazy"
                      decoding="async"
                    />
                  ) : (
                    <div className="poster-placeholder">{item.title}</div>
                  )}
                  <PosterBadge status={st} />
                </div>
                <div className="poster-title">{item.title}</div>
                <div className="poster-sub">
                  {item.type === 'tv' ? 'TV show' : 'Movie'}
                  {item.year ? ` · ${item.year}` : ''}
                </div>
              </button>
            );
          })}
        </div>
      )}
    </section>
  );
}
