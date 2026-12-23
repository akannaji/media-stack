import { useState, useEffect, useRef } from 'react';
import { apiFetch } from '../api.js';

export function LoginScreen({ onAuthenticated }) {
  const [status, setStatus] = useState('idle'); // idle | starting | polling | error
  const [error, setError] = useState('');
  const [authUrl, setAuthUrl] = useState('');
  const pollRef = useRef(null);

  useEffect(() => {
    return () => {
      if (pollRef.current) clearInterval(pollRef.current);
    };
  }, []);

  async function startLogin() {
    setError('');
    setStatus('starting');
    try {
      const { pinId, authUrl: url } = await apiFetch('/api/auth/plex/pin', {
        method: 'POST',
      });
      setAuthUrl(url);
      setStatus('polling');
      window.open(url, '_blank', 'noopener,noreferrer');

      let attempts = 0;
      pollRef.current = setInterval(async () => {
        attempts++;
        if (attempts > 150) {
          clearInterval(pollRef.current);
          setStatus('error');
          setError('Plex sign-in timed out. Try again.');
          return;
        }
        try {
          const res = await apiFetch(`/api/auth/plex/poll/${pinId}`);
          if (res.status === 'authenticated' && res.user) {
            clearInterval(pollRef.current);
            onAuthenticated(res.user);
          }
        } catch (err) {
          clearInterval(pollRef.current);
          setStatus('error');
          if (err.status === 403) {
            const who = err.data?.plexUsername ? ` (${err.data.plexUsername})` : '';
            setError(`That Plex account${who} is not on the allowlist. Ask the owner to add it.`);
          } else {
            setError(err.message || 'Sign-in failed.');
          }
        }
      }, 2000);
    } catch (err) {
      setStatus('error');
      setError(err.message || 'Could not reach Plex.');
    }
  }

  return (
    <div className="login-page">
      <div className="login-card">
        <img
          src="/icon-192.png"
          alt="Gemini Cinema and Meth Stash"
          className="login-mark-img"
        />
        <h1 className="login-title">Gemini Cinema</h1>
        <div className="login-subtitle-meth">and <span>METH</span> Stash</div>
        <p className="login-sub">
          Private movie &amp; TV requests. Sign in with an approved Plex account to continue.
        </p>

        <button
          className="btn btn-primary"
          style={{ width: '100%', height: 46 }}
          onClick={startLogin}
          disabled={status === 'starting' || status === 'polling'}
        >
          {status === 'starting'
            ? 'Contacting Plex...'
            : status === 'polling'
            ? 'Waiting for Plex...'
            : 'Sign in with Plex'}
        </button>

        {status === 'polling' && authUrl && (
          <p className="login-pending">
            Complete sign-in in the Plex tab.{' '}
            <a href={authUrl} target="_blank" rel="noreferrer" style={{ color: 'var(--gold)' }}>
              Open Plex again
            </a>
          </p>
        )}

        {error && <div className="login-error">{error}</div>}
      </div>
    </div>
  );
}
