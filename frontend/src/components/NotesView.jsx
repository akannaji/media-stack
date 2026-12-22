import { useState } from 'react';
import { formatDateShort } from '../api.js';

export function NotesView({ notes, isAdmin, onAddNote, onDeleteNote }) {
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
