import { formatDateShort, upgradePoster } from '../api.js';

function statusChip(status) {
  if (status === 'done' || status === 'plex') return <span className="status-chip chip-plex">On Plex</span>;
  if (status === 'partial') return <span className="status-chip chip-partial">Partial</span>;
  if (status === 'downloading') return <span className="status-chip chip-downloading">Downloading</span>;
  if (status === 'failed' || status === 'error') return <span className="status-chip chip-error">Failed</span>;
  return <span className="status-chip chip-requested">Requested</span>;
}

export function QueueView({ active, history, getItemStatus, onSelectHistoryItem }) {
  return (
    <section>
      <div className="section-head">
        <h2 className="section-title">Downloading now</h2>
      </div>

      <div className="row-group">
        {active.length === 0 ? (
          <div className="empty-state">Nothing downloading right now.</div>
        ) : (
          active.map((dl) => (
            <div key={dl.hash} className="media-row" style={{ cursor: 'default' }}>
              <div className="row-body">
                <div className="row-title">{dl.name}</div>
                <div className="row-meta">
                  {dl.dlSpeed}
                  {dl.eta && dl.eta !== '—' ? ` · ${dl.eta} left` : ''}
                  {dl.size ? ` · ${dl.size}` : ''}
                </div>
                <div className="progress-track">
                  <div className="progress-fill" style={{ width: `${dl.progress || 0}%` }} />
                </div>
              </div>
              <div className="row-side">
                <span className="status-chip chip-downloading">{dl.progress || 0}%</span>
              </div>
            </div>
          ))
        )}
      </div>

      <div className="section-head">
        <h2 className="section-title">Recent requests</h2>
      </div>

      <div className="row-group">
        {history.length === 0 ? (
          <div className="empty-state">No requests yet.</div>
        ) : (
          history.map((row) => {
            const poster = upgradePoster(row.metadata?.poster);
            const requester = row.requested_by_name ? `Requested by ${row.requested_by_name} · ` : '';
            const rowItem = {
              id: `tmdb-${row.tmdb_id || row.id}`,
              sourceId: row.tmdb_id,
              title: row.title,
              type: row.type,
              year: row.metadata?.year || '',
              overview: row.metadata?.overview || '',
              poster: row.metadata?.poster || null,
              requestedBy: row.requested_by_name || null,
              dbStatus: row.status,
            };
            const liveStatus = getItemStatus ? getItemStatus(rowItem) : row.status;
            return (
              <button
                key={row.id}
                className="media-row"
                onClick={() => onSelectHistoryItem(rowItem)}
              >
                {poster ? (
                  <img className="row-thumb" src={poster} alt="" loading="lazy" decoding="async" />
                ) : (
                  <div className="row-thumb" />
                )}
                <div className="row-body">
                  <div className="row-title">{row.title}</div>
                  <div className="row-meta">
                    {requester}
                    {formatDateShort(row.added_at)}
                  </div>
                </div>
                <div className="row-side">{statusChip(liveStatus)}</div>
              </button>
            );
          })
        )}
      </div>
    </section>
  );
}
