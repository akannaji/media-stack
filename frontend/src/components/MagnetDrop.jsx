import React, { useState } from 'react';

export function MagnetDrop() {
  const [magnet,  setMagnet]  = useState('');
  const [loading, setLoading] = useState(false);
  const [status,  setStatus]  = useState(null);

  async function handleSubmit(e) {
    e.preventDefault();
    if (!magnet.trim()) return;
    setLoading(true);
    setStatus(null);
    try {
      const res  = await fetch('/api/torrent/add', {
        method:  'POST',
        headers: { 'Content-Type': 'application/json' },
        body:    JSON.stringify({ magnet: magnet.trim() }),
      });
      const data = await res.json();
      if (res.ok) {
        setStatus('success');
        setMagnet('');
      } else {
        setStatus(data.message || 'Failed to add torrent.');
      }
    } catch {
      setStatus('Could not reach the server.');
    } finally {
      setLoading(false);
      setTimeout(() => setStatus(null), 4000);
    }
  }

  const isValid = magnet.trim().startsWith('magnet:');

  return (
    <section style={sectionStyle}>
      <h2 style={headingStyle}>Drop a Magnet</h2>
      <p style={subtitleStyle}>Paste a magnet link to send directly to qBittorrent.</p>

      <form onSubmit={handleSubmit} style={formStyle}>
        <input
          value={magnet}
          onChange={e => setMagnet(e.target.value)}
          placeholder="magnet:?xt=urn:btih:..."
          style={{
            ...inputStyle,
            borderColor: magnet && !isValid ? '#FF4D6A' : 'var(--border)',
          }}
          spellCheck={false}
        />
        <button
          type="submit"
          disabled={loading || !isValid}
          style={{
            ...btnStyle,
            opacity: (!isValid || loading) ? 0.35 : 1,
            cursor:  (!isValid || loading) ? 'not-allowed' : 'pointer',
          }}
        >
          {loading ? 'Sending…' : 'Add Torrent'}
        </button>
      </form>

      {status === 'success' && (
        <p style={{ ...feedbackStyle, color: '#00FF94' }}>✓ Added to qBittorrent.</p>
      )}
      {status && status !== 'success' && (
        <p style={{ ...feedbackStyle, color: '#FF4D6A' }}>{status}</p>
      )}
    </section>
  );
}

const sectionStyle = {
  background:   'var(--surface)',
  border:       '1px solid var(--border)',
  borderRadius:  16,
  padding:      '24px',
};

const headingStyle = {
  fontFamily:  'var(--font-display)',
  fontWeight:   800,
  fontSize:    '17px',
  lineHeight:   1.4,
  margin:      '0 0 4px',
  color:       'var(--text)',
};

const subtitleStyle = {
  color:        'var(--muted)',
  fontSize:     '13px',
  marginBottom: 16,
};

const formStyle = {
  display:   'flex',
  gap:        10,
  alignItems: 'center',
};

const inputStyle = {
  flex:           1,
  background:     'var(--surface2)',
  border:         '1px solid var(--border)',
  borderRadius:    10,
  padding:        '10px 14px',
  color:          'var(--text)',
  fontSize:       '13px',
  fontFamily:     'var(--font-body)',
  outline:        'none',
  transition:     'border-color 0.2s',
  minWidth:        0,
};

const btnStyle = {
  background:    'linear-gradient(135deg, var(--violet) 0%, #9b7dff 100%)',
  border:        'none',
  borderRadius:   10,
  padding:       '10px 20px',
  fontFamily:    'var(--font-display)',
  fontWeight:     700,
  fontSize:      '13px',
  letterSpacing: '0.03em',
  color:         '#fff',
  transition:    'all 0.2s',
  flexShrink:     0,
  boxShadow:     '0 0 16px rgba(123,97,255,0.3)',
};

const feedbackStyle = {
  marginTop:  10,
  fontSize:   '13px',
  fontWeight:  600,
  fontFamily: 'var(--font-display)',
};
