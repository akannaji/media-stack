import { useState, useEffect } from 'react';
import { apiFetch, formatBytes } from '../api.js';

function urlBase64ToUint8Array(base64String) {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

export function MoreView({ user, authEnabled, vpn, storage, onToggleVpn, onLogout, showToast }) {
  const isAdmin = user?.role === 'admin';
  const [users, setUsers] = useState([]);
  const [newUser, setNewUser] = useState('');
  const [newRole, setNewRole] = useState('user');
  const [magnet, setMagnet] = useState('');
  const [addingMagnet, setAddingMagnet] = useState(false);

  const pushSupported =
    typeof window !== 'undefined' &&
    'serviceWorker' in navigator &&
    'PushManager' in window &&
    'Notification' in window;
  const [pushSubscribed, setPushSubscribed] = useState(false);
  const [pushBusy, setPushBusy] = useState(false);

  const nasHost = import.meta.env.VITE_NAS_HOST || '192.168.1.100';

  useEffect(() => {
    if (!pushSupported) return;
    navigator.serviceWorker.ready
      .then((reg) => reg.pushManager.getSubscription())
      .then((sub) => setPushSubscribed(!!sub))
      .catch(() => {});
  }, [pushSupported]);

  async function enablePush() {
    setPushBusy(true);
    try {
      const perm = await Notification.requestPermission();
      if (perm !== 'granted') {
        showToast('Notification permission denied', 'error');
        return;
      }
      const { publicKey } = await apiFetch('/api/push/public-key');
      const reg = await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(publicKey),
      });
      await apiFetch('/api/push/subscribe', {
        method: 'POST',
        body: JSON.stringify({ subscription: sub.toJSON() }),
      });
      setPushSubscribed(true);
      showToast('Notifications enabled', 'success');
    } catch (err) {
      showToast(err.message || 'Could not enable notifications', 'error');
    } finally {
      setPushBusy(false);
    }
  }

  async function disablePush() {
    setPushBusy(true);
    try {
      const reg = await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.getSubscription();
      if (sub) {
        await apiFetch('/api/push/unsubscribe', {
          method: 'POST',
          body: JSON.stringify({ endpoint: sub.endpoint }),
        });
        await sub.unsubscribe();
      }
      setPushSubscribed(false);
      showToast('Notifications turned off', 'info');
    } catch (err) {
      showToast(err.message || 'Could not disable notifications', 'error');
    } finally {
      setPushBusy(false);
    }
  }

  async function sendTestPush() {
    setPushBusy(true);
    try {
      const res = await apiFetch('/api/push/test', { method: 'POST' });
      if (res.sent > 0) showToast('Test notification sent', 'success');
      else showToast('No active subscriptions for this account', 'error');
    } catch (err) {
      showToast(err.message || 'Test failed', 'error');
    } finally {
      setPushBusy(false);
    }
  }

  useEffect(() => {
    if (!isAdmin) return;
    apiFetch('/api/auth/users')
      .then((rows) => setUsers(Array.isArray(rows) ? rows : []))
      .catch(() => {});
  }, [isAdmin]);

  async function addAllowUser(e) {
    e.preventDefault();
    const id = newUser.trim();
    if (!id) return;
    try {
      const row = await apiFetch('/api/auth/users', {
        method: 'POST',
        body: JSON.stringify({ identifier: id, role: newRole }),
      });
      setUsers((prev) => [...prev, row]);
      setNewUser('');
      showToast(`Added ${id}`, 'success');
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  async function removeAllowUser(id) {
    try {
      await apiFetch(`/api/auth/users/${id}`, { method: 'DELETE' });
      setUsers((prev) => prev.filter((u) => u.id !== id));
      showToast('Removed account', 'success');
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  async function handleMagnet(e) {
    e.preventDefault();
    const trimmed = magnet.trim();
    if (!trimmed.startsWith('magnet:')) {
      showToast('Paste a valid magnet: link', 'error');
      return;
    }
    setAddingMagnet(true);
    try {
      await apiFetch('/api/torrent/add', {
        method: 'POST',
        body: JSON.stringify({ magnet: trimmed }),
      });
      setMagnet('');
      showToast('Added magnet to qBittorrent', 'success');
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setAddingMagnet(false);
    }
  }

  const stackApps = [
    ['Radarr', 7878],
    ['Sonarr', 8989],
    ['Prowlarr', 9696],
    ['qBittorrent', 8080],
    ['SABnzbd', 8090],
    ['Audiobookshelf', 13378],
  ];

  return (
    <section>
      <div className="section-head">
        <h2 className="section-title">More</h2>
      </div>

      <div className="more-grid">
        <div className="panel">
          <h3 className="panel-title">VPN</h3>
          <p className="panel-sub">Downloads stay paused whenever the VPN is disconnected.</p>
          <div className="vpn-row">
            <div className="vpn-state">
              <span className={`vpn-dot ${vpn?.connected ? '' : 'off'}`} />
              <span>
                {vpn?.connected
                  ? `Secured${vpn.server ? ` · ${vpn.server}` : ''}`
                  : vpn?.connecting
                  ? 'Connecting...'
                  : 'Disconnected'}
              </span>
            </div>
            {isAdmin && (
              <button
                className={`btn btn-sm ${vpn?.connected ? 'btn-danger-ghost' : 'btn-primary'}`}
                onClick={onToggleVpn}
              >
                {vpn?.connected ? 'Disconnect' : 'Connect'}
              </button>
            )}
          </div>
        </div>

        <div className="panel">
          <h3 className="panel-title">Storage</h3>
          <p className="panel-sub">Free space on NAS media volume.</p>
          {storage ? (
            <>
              <div className="disk-bar">
                <div className="disk-fill" style={{ width: `${storage.usedPercent || 0}%` }} />
              </div>
              <div className="disk-labels">
                <span><strong>{formatBytes(storage.freeBytes)} free</strong></span>
                <span>
                  {formatBytes(storage.usedBytes)} used of {formatBytes(storage.totalBytes)}
                </span>
              </div>
            </>
          ) : (
            <div className="panel-sub" style={{ marginBottom: 0 }}>Storage info unavailable.</div>
          )}
        </div>

        {isAdmin && (
          <div className="panel">
            <h3 className="panel-title">Plex access allowlist</h3>
            <p className="panel-sub">Only these Plex accounts can sign in.</p>
            {users.length === 0 ? (
              <div className="panel-sub">No allowlist entries yet.</div>
            ) : (
              users.map((u) => {
                const isSelf = u.plex_id && user?.id && String(u.plex_id) === String(user.id);
                return (
                  <div key={u.id} className="allow-row">
                    <div>
                      <div className="allow-name">{u.display_name || u.identifier}</div>
                      <div className="allow-role">
                        {u.identifier} · {u.role === 'admin' ? 'Admin' : 'Member'}
                      </div>
                    </div>
                    {isSelf ? (
                      <span className="status-chip chip-plex">You</span>
                    ) : (
                      <button className="btn btn-secondary btn-sm" onClick={() => removeAllowUser(u.id)}>
                        Remove
                      </button>
                    )}
                  </div>
                );
              })
            )}
            <form className="inline-form" onSubmit={addAllowUser}>
              <input
                className="inline-input"
                type="text"
                placeholder="Plex username or email"
                value={newUser}
                onChange={(e) => setNewUser(e.target.value)}
              />
              <select
                className="inline-select"
                value={newRole}
                onChange={(e) => setNewRole(e.target.value)}
              >
                <option value="user">Member</option>
                <option value="admin">Admin</option>
              </select>
              <button className="btn btn-primary btn-sm" type="submit">
                Add
              </button>
            </form>
          </div>
        )}

        {isAdmin && (
          <div className="panel">
            <h3 className="panel-title">Magnet drop</h3>
            <p className="panel-sub">Send a magnet link straight to qBittorrent (VPN required).</p>
            <form className="inline-form" onSubmit={handleMagnet}>
              <input
                className="inline-input"
                type="text"
                placeholder="magnet:?xt=urn:btih:..."
                value={magnet}
                onChange={(e) => setMagnet(e.target.value)}
              />
              <button className="btn btn-primary btn-sm" type="submit" disabled={addingMagnet}>
                {addingMagnet ? 'Adding...' : 'Send'}
              </button>
            </form>
          </div>
        )}

        <div className="panel">
          <h3 className="panel-title">Apps on NAS</h3>
          <p className="panel-sub">Quick links for home network use.</p>
          <div className="stack-links">
            {stackApps.map(([name, port]) => (
              <a
                key={name}
                className="stack-link"
                href={`http://${nasHost}:${port}`}
                target="_blank"
                rel="noreferrer"
              >
                {name} <span>{port}</span>
              </a>
            ))}
          </div>
        </div>

        <div className="panel">
          <h3 className="panel-title">Notifications</h3>
          <p className="panel-sub">Get alerts for requests, Ready on Plex, and new notes.</p>
          {!pushSupported ? (
            <div className="panel-sub" style={{ marginBottom: 0 }}>
              Not supported in this browser (on iPhone, install to Home Screen first).
            </div>
          ) : (
            <div className="vpn-row">
              <div className="vpn-state">
                <span className={`vpn-dot ${pushSubscribed ? '' : 'off'}`} />
                <span>{pushSubscribed ? 'Enabled on this device' : 'Off on this device'}</span>
              </div>
              <div style={{ display: 'flex', gap: 8 }}>
                {pushSubscribed ? (
                  <>
                    <button className="btn btn-secondary btn-sm" disabled={pushBusy} onClick={sendTestPush}>
                      Test
                    </button>
                    <button className="btn btn-danger-ghost btn-sm" disabled={pushBusy} onClick={disablePush}>
                      Turn off
                    </button>
                  </>
                ) : (
                  <button className="btn btn-primary btn-sm" disabled={pushBusy} onClick={enablePush}>
                    {pushBusy ? 'Enabling...' : 'Enable'}
                  </button>
                )}
              </div>
            </div>
          )}
        </div>

        <div className="panel">
          <h3 className="panel-title">Account</h3>
          <p className="panel-sub">
            Signed in as <strong>{user?.displayName || user?.username || 'Local'}</strong>
            {user?.role ? ` (${user.role})` : ''}.
          </p>
          {authEnabled && (
            <button className="btn btn-secondary btn-sm" onClick={onLogout}>
              Sign out
            </button>
          )}
        </div>
      </div>
    </section>
  );
}
