import { useState } from 'react';
import { formatDateShort } from '../api.js';

export function NotesView({
  notes,
  issues,
  isAdmin,
  onAddNote,
  onDeleteNote,
  onResolveIssue,
  onDeleteIssue,
}) {
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);

  async function submit(e) {
    e.preventDefault();
    const trimmed = text.trim();
    if (!trimmed) return;
    setSending(true);
    try {
      await onAddNote(trimmed);
      setText('');
    } finally {
      setSending(false);
    }
  }

  return (
    <section>
      {isAdmin && (
        <>
          <div className="section-head">
            <h2 className="section-title">Reported issues</h2>
          </div>
          <div className="panel">
            {(!issues || issues.length === 0) ? (
              <div className="empty-state">No reported issues.</div>
            ) : (
              issues.map((iss) => (
                <div key={iss.id} className="note-item">
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 4 }}>
                      <strong style={{ fontSize: 14 }}>{iss.title}</strong>
                      <span className={`status-chip ${iss.status === 'resolved' ? 'chip-plex' : 'chip-error'}`}>
                        {iss.status === 'resolved' ? 'Resolved' : iss.reason}
                      </span>
                    </div>
                    {iss.note && <p className="note-text">{iss.note}</p>}
                    <div className="note-meta">
                      {iss.reported_by_name ? `${iss.reported_by_name} · ` : ''}
                      {iss.status === 'resolved' ? `${iss.reason} · ` : ''}
                      {formatDateShort(iss.created_at)}
                    </div>
                  </div>
                  <div style={{ display: 'flex', gap: 6, flexShrink: 0 }}>
                    <button
                      className="btn btn-secondary btn-sm"
                      onClick={() => onResolveIssue(iss.id, iss.status !== 'resolved')}
                    >
                      {iss.status === 'resolved' ? 'Reopen' : 'Resolve'}
                    </button>
                    <button
                      className="btn btn-danger-ghost btn-sm"
                      onClick={() => onDeleteIssue(iss.id)}
                    >
                      Delete
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </>
      )}

      <div className="section-head">
        <h2 className="section-title">Notes</h2>
      </div>

      <form className="panel" onSubmit={submit}>
        <textarea
          className="note-textarea"
          placeholder="Leave a note or suggest a change for the site..."
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
        <button className="btn btn-primary" type="submit" disabled={sending || !text.trim()}>
          {sending ? 'Sending...' : 'Send note'}
        </button>
      </form>

      <div className="panel">
        {notes.length === 0 ? (
          <div className="empty-state">No notes yet.</div>
        ) : (
          notes.map((n) => (
            <div key={n.id} className="note-item">
              <div>
                <p className="note-text">{n.message}</p>
                <div className="note-meta">
                  {n.created_by_name ? `${n.created_by_name} · ` : ''}
                  {formatDateShort(n.added_at)}
                </div>
              </div>
              {isAdmin && (
                <button className="btn btn-secondary btn-sm" onClick={() => onDeleteNote(n.id)}>
                  Delete
                </button>
              )}
            </div>
          ))
        )}
      </div>
    </section>
  );
}
