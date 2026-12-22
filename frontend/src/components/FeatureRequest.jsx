import React, { useState, useEffect } from 'react';

export function FeatureRequest() {
  const [text,      setText]      = useState('');
  const [status,    setStatus]    = useState(null);
  const [loading,   setLoading]   = useState(false);
  const [showInbox, setShowInbox] = useState(false);
  const [requests,  setRequests]  = useState([]);
  const [fetching,  setFetching]  = useState(false);

  async function handleSubmit(e) {
    e.preventDefault();
    if (!text.trim()) return;
    setLoading(true);
    try {
      const res = await fetch('/api/requests', {
        method:  'POST',
        headers: { 'Content-Type': 'application/json' },
        body:    JSON.stringify({ message: text.trim() }),
      });
      if (res.ok) { setStatus('sent'); setText(''); setTimeout(() => setStatus(null), 4000); }
      else setStatus('error');
    } catch { setStatus('error'); }
    finally { setLoading(false); }
  }

  async function loadRequests() {
    setFetching(true);
    try {
      const res  = await fetch('/api/requests');
      const data = await res.json();
      setRequests(data);
    } finally { setFetching(false); }
  }

  async function deleteRequest(id) {
    await fetch(`/api/requests/${id}`, { method: 'DELETE' });
    setRequests(r => r.filter(x => x.id !== id));
  }

  function toggleInbox() {
    if (!showInbox) loadRequests();
    setShowInbox(v => !v);
  }

  return (
    <section style={sectionStyle}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6 }}>
        <h2 style={headingStyle}>Got a Request?</h2>
        <button onClick={toggleInbox} style={inboxBtnStyle}>
          {showInbox ? 'Hide Inbox' : 'Inbox'}
        </button>
      </div>
      <p style={subtitleStyle}>
        Let your extremely handsome husband and his smart friend Claude know what you want to see 💅
      </p>

      <form onSubmit={handleSubmit} style={formStyle}>
        <textarea
          value={text}
          onChange={e => setText(e.target.value)}
          placeholder="I want to watch…"
          rows={3}
          style={textareaStyle}
        />
        <button
          type="submit"
          disabled={loading || !text.trim()}
          style={{
            ...submitBtnStyle,
            opacity: (!text.trim() || loading) ? 0.35 : 1,
            cursor:  (!text.trim() || loading) ? 'not-allowed' : 'pointer',
          }}
        >
          {loading ? 'Sending…' : 'Send Request'}
        </button>
      </form>

      {status === 'sent'  && <p style={{ ...feedbackStyle, color: '#00FF94' }}>✓ Sent! He'll get right on it. 😘</p>}
      {status === 'error' && <p style={{ ...feedbackStyle, color: '#FF4D6A' }}>Something went wrong. Try again.</p>}

      {showInbox && (
        <div style={inboxStyle}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 14 }}>
            <span style={{ fontFamily: 'var(--font-display)', fontWeight: 700, fontSize: '14px', color: 'var(--text)' }}>
              Inbox {requests.length > 0 && <span style={{ color: 'var(--muted)', fontWeight: 400 }}>({requests.length})</span>}
            </span>
            <button onClick={loadRequests} style={refreshBtnStyle} disabled={fetching}>
              {fetching ? '…' : '↻ Refresh'}
            </button>
          </div>
          {requests.length === 0 && !fetching && (
            <p style={{ color: 'var(--muted)', fontSize: '13px', fontStyle: 'italic' }}>No requests yet.</p>
          )}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {requests.map(r => (
              <div key={r.id} style={requestRowStyle}>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <p style={{ margin: 0, fontSize: '14px', color: 'var(--text)', lineHeight: 1.5 }}>{r.message}</p>
                  <span style={{ fontSize: '11px', color: 'var(--muted)', marginTop: 4, display: 'block' }}>
                    {new Date(r.added_at).toLocaleString()}
                  </span>
                </div>
                <button onClick={() => deleteRequest(r.id)} style={deleteBtnStyle} title="Delete">✕</button>
              </div>
            ))}
          </div>
        </div>
      )}
    </section>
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

const subtitleStyle = {
  color:        'var(--muted)',
  fontSize:     '13px',
  marginBottom: 18,
  lineHeight:   1.6,
};

const formStyle = {
  display:       'flex',
  flexDirection: 'column',
  gap:            12,
};

const textareaStyle = {
  background:     'var(--surface2)',
  border:         '1px solid var(--border)',
  borderRadius:    10,
  padding:        '12px 14px',
  color:          'var(--text)',
  fontSize:       '14px',
  fontFamily:     'var(--font-body)',
  lineHeight:      1.6,
  resize:         'vertical',
  outline:        'none',
  transition:     'border-color 0.2s, box-shadow 0.2s',
};

const submitBtnStyle = {
  alignSelf:     'flex-start',
  background:    'linear-gradient(135deg, var(--violet) 0%, #9b7dff 100%)',
  border:        'none',
  borderRadius:   10,
  padding:       '10px 24px',
  fontFamily:    'var(--font-display)',
  fontWeight:     700,
  fontSize:      '14px',
  letterSpacing: '0.03em',
  color:         '#fff',
  transition:    'all 0.2s',
  boxShadow:     '0 0 20px rgba(123,97,255,0.3)',
};

const feedbackStyle = {
  marginTop:   10,
  fontSize:    '13px',
  fontWeight:   600,
  fontFamily:  'var(--font-display)',
};

const inboxBtnStyle = {
  background:    'transparent',
  border:        '1px solid var(--border)',
  borderRadius:   8,
  padding:       '5px 14px',
  color:         'var(--muted)',
  fontSize:      '12px',
  fontFamily:    'var(--font-display)',
  fontWeight:     600,
  cursor:        'pointer',
  transition:    'all 0.15s',
  letterSpacing: '0.03em',
};

const refreshBtnStyle = {
  background:  'transparent',
  border:      'none',
  color:       'var(--muted)',
  fontSize:    '12px',
  cursor:      'pointer',
  fontFamily:  'var(--font-display)',
  fontWeight:   600,
  transition:  'color 0.15s',
};

const inboxStyle = {
  marginTop:  22,
  borderTop:  '1px solid var(--border)',
  paddingTop: 18,
};

const requestRowStyle = {
  display:       'flex',
  alignItems:    'flex-start',
  justifyContent: 'space-between',
  gap:            12,
  background:    'var(--surface2)',
  border:        '1px solid var(--border)',
  borderRadius:   10,
  padding:       '12px 14px',
};

const deleteBtnStyle = {
  background:  'transparent',
  border:      'none',
  color:       'var(--muted)',
  cursor:      'pointer',
  fontSize:    '13px',
  flexShrink:   0,
  padding:     '0 4px',
  lineHeight:   1,
  transition:  'color 0.15s',
};
