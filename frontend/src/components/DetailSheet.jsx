import { useEffect, useState } from 'react';
import { apiFetch, upgradePoster, upgradeBackdrop } from '../api.js';

const ISSUE_REASONS = [
  'Bad audio',
  'Wrong file',
  'Missing subtitles',
  "Won't play",
  'Other',
];

export function DetailSheet({ item, status, meta, onClose, onRequest, onReportIssue, onGoQueue }) {
  const [submitting, setSubmitting] = useState(false);
  const [collection, setCollection] = useState(null);
  const [monitorCollection, setMonitorCollection] = useState(false);
  const [plexLinks, setPlexLinks] = useState(null);
  const [loadingPlexLink, setLoadingPlexLink] = useState(false);

  const [reportOpen, setReportOpen] = useState(false);
  const [reportReason, setReportReason] = useState('Bad audio');
  const [reportNote, setReportNote] = useState('');
  const [reporting, setReporting] = useState(false);
  const [reported, setReported] = useState(false);

  useEffect(() => {
    function onKey(e) {
      if (e.key === 'Escape') onClose();
    }
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  useEffect(() => {
    setCollection(null);
    setMonitorCollection(false);
    setPlexLinks(null);
    setReportOpen(false);
    setReportReason('Bad audio');
    setReportNote('');
    setReported(false);

    if (item?.type === 'movie' && item.sourceId && status === 'none') {
      apiFetch(`/api/collection?tmdbId=${item.sourceId}`)
        .then((res) => {
          if (res?.collection) setCollection(res.collection);
        })
        .catch(() => {});
    }
    if (item && status === 'plex') {
      setLoadingPlexLink(true);
      const params = new URLSearchParams({
        type: item.type === 'tv' ? 'tv' : 'movie',
        title: item.title || '',
        year: item.year || '',
        tmdbId: item.sourceId || '',
      });
      apiFetch(`/api/library/plex-link?${params.toString()}`)
        .then((res) => {
          if (res) setPlexLinks(res);
        })
        .catch(() => {})
        .finally(() => setLoadingPlexLink(false));
    }
  }, [item, status]);

  if (!item) return null;

  const poster = upgradePoster(item.poster);
  const backdrop = upgradeBackdrop(item.backdrop) || poster;
  const isMobile = typeof navigator !== 'undefined' && /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
  const fallbackWebUrl = 'https://app.plex.tv/desktop';
  const plexUrl = plexLinks?.found
    ? (isMobile ? plexLinks.appUrl : plexLinks.webUrl)
    : fallbackWebUrl;

  async function handleRequest() {
    setSubmitting(true);
    try {
      await onRequest(item, monitorCollection);
    } finally {
      setSubmitting(false);
    }
  }

  async function handleSubmitReport(e) {
    e.preventDefault();
    if (!onReportIssue) return;
    setReporting(true);
    try {
      await onReportIssue({
        title: item.title,
        type: item.type === 'tv' ? 'tv' : 'movie',
        tmdbId: item.sourceId || item.tmdb_id || null,
        year: item.year || null,
        reason: reportReason,
        note: reportNote.trim() || null,
      });
      setReported(true);
      setReportOpen(false);
    } finally {
      setReporting(false);
    }
  }

  let statusNote = null;
  if (status === 'plex') {
    statusNote = meta?.requestedBy
      ? `Ready on Plex · Requested by ${meta.requestedBy}`
      : 'Ready on Plex.';
  } else if (status === 'downloading') {
    statusNote = meta?.requestedBy
      ? `Downloading now · Requested by ${meta.requestedBy}`
      : 'Downloading now.';
  } else if (status === 'requested') {
    statusNote = meta?.requestedBy
      ? `Queued for download · Requested by ${meta.requestedBy}`
      : 'Queued for download.';
  }

  return (
    <div
      className="modal-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="modal-sheet" role="dialog" aria-modal="true" aria-label={item.title}>
        <div className="sheet-handle" />
        <button className="sheet-close" aria-label="Close" onClick={onClose}>
          <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true">
            <path d="M3.5 3.5l9 9M12.5 3.5l-9 9" />
          </svg>
        </button>

        <div className="sheet-hero">
          {backdrop && <img src={backdrop} alt="" />}
        </div>

        <div className="sheet-body">
          <div className="sheet-header">
            {poster ? (
              <img className="sheet-poster" src={poster} alt={item.title} />
            ) : (
              <div className="sheet-poster" />
            )}
            <div>
              <h2 className="sheet-title">{item.title}</h2>
              <div className="sheet-meta">
                {item.type === 'tv' ? 'TV show' : 'Movie'}
                {item.year ? ` · ${item.year}` : ''}
                {item.rating ? ` · ★ ${item.rating}` : ''}
              </div>
            </div>
          </div>

          {item.overview && <p className="sheet-desc">{item.overview}</p>}

          {statusNote && <div className="sheet-note">{statusNote}</div>}

          {status === 'none' && collection && collection.movieCount > 1 && (
            <label className="sheet-toggle">
              <input
                type="checkbox"
                checked={monitorCollection}
                onChange={(e) => setMonitorCollection(e.target.checked)}
              />
              <span>
                Request whole collection: <strong>{collection.name}</strong> ({collection.movieCount} movies)
              </span>
            </label>
          )}

          {reportOpen && (
            <form className="issue-form" onSubmit={handleSubmitReport}>
              <div className="issue-reasons">
                {ISSUE_REASONS.map((r) => (
                  <button
                    key={r}
                    type="button"
                    className={`pill-btn ${reportReason === r ? 'active' : ''}`}
                    onClick={() => setReportReason(r)}
                  >
                    {r}
                  </button>
                ))}
              </div>
              <input
                className="inline-input"
                style={{ width: '100%', marginTop: 10 }}
                type="text"
                placeholder="Optional note (e.g. audio out of sync at 12m)"
                value={reportNote}
                onChange={(e) => setReportNote(e.target.value)}
                maxLength={280}
              />
              <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
                <button className="btn btn-primary btn-sm" type="submit" disabled={reporting}>
                  {reporting ? 'Sending...' : 'Send report'}
                </button>
                <button className="btn btn-secondary btn-sm" type="button" onClick={() => setReportOpen(false)}>
                  Cancel
                </button>
              </div>
            </form>
          )}

          <div className="sheet-actions">
            {status === 'plex' ? (
              loadingPlexLink ? (
                <button className="btn btn-plex" disabled>
                  Finding in Plex...
                </button>
              ) : (
                <a className="btn btn-plex" href={plexUrl} target={isMobile ? undefined : '_blank'} rel={isMobile ? undefined : 'noreferrer'}>
                  Open in Plex
                </a>
              )
            ) : status === 'downloading' || status === 'requested' ? (
              <button
                className="btn btn-secondary"
                onClick={() => {
                  onClose();
                  onGoQueue();
                }}
              >
                View in Queue
              </button>
            ) : (
              <button className="btn btn-primary" onClick={handleRequest} disabled={submitting}>
                {submitting
                  ? 'Requesting...'
                  : `Request ${item.type === 'tv' ? 'show' : 'movie'}`}
              </button>
            )}
            <button className="btn btn-secondary" onClick={onClose}>
              Close
            </button>
          </div>

          {status === 'plex' && !reportOpen && (
            <div style={{ marginTop: 12, textAlign: 'center' }}>
              {reported ? (
                <span className="sheet-meta" style={{ color: '#7EE0B0' }}>Issue reported to admin.</span>
              ) : (
                <button
                  className="link-muted-btn"
                  onClick={() => setReportOpen(true)}
                >
                  Report an issue with this {item.type === 'tv' ? 'show' : 'movie'}
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
