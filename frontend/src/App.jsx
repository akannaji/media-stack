import { useState, useEffect, useCallback, useRef } from 'react';
import { apiFetch, setUnauthorizedHandler, getInitials } from './api.js';
import { LoginScreen } from './components/LoginScreen.jsx';
import { SearchBar } from './components/SearchBar.jsx';
import { DiscoverView } from './components/DiscoverView.jsx';
import { QueueView } from './components/QueueView.jsx';
import { NotesView } from './components/NotesView.jsx';
import { MoreView } from './components/MoreView.jsx';
import { DetailSheet } from './components/DetailSheet.jsx';
import { SplashScreen } from './components/SplashScreen.jsx';

export default function App() {
  const [authChecked, setAuthChecked] = useState(false);
  const [authEnabled, setAuthEnabled] = useState(true);
  const [user, setUser] = useState(null);

  const [view, setView] = useState('discover');
  const [discover, setDiscover] = useState([]);
  const [loadingDiscover, setLoadingDiscover] = useState(true);
  const [library, setLibrary] = useState({ movies: {}, series: {} });
  const [active, setActive] = useState([]);
  const [history, setHistory] = useState([]);
  const [notes, setNotes] = useState([]);
  const [vpn, setVpn] = useState({ connected: false, server: null });
  const [storage, setStorage] = useState(null);

  const [selectedItem, setSelectedItem] = useState(null);
  const [avatarBroken, setAvatarBroken] = useState(false);
  const [showSplash, setShowSplash] = useState(() => {
    try {
      return !sessionStorage.getItem('gc_splash_shown');
    } catch {
      return true;
    }
  });
  const [toast, setToast] = useState(null);
  const toastTimer = useRef(null);

  const showToast = useCallback((message, kind = 'info') => {
    setToast({ message, kind });
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null), 3500);
  }, []);

  useEffect(() => {
    setUnauthorizedHandler(() => {
      setUser(null);
    });
    apiFetch('/api/auth/me')
      .then((res) => {
        setAuthEnabled(!!res.authEnabled);
        setUser(res.authenticated ? res.user : null);
      })
      .catch(() => {
        setUser(null);
      })
      .finally(() => setAuthChecked(true));
  }, []);

  const loadDiscover = useCallback(async () => {
    setLoadingDiscover(true);
    try {
      const data = await apiFetch('/api/discover');
      setDiscover(Array.isArray(data) ? data : []);
    } catch {
      setDiscover([]);
    } finally {
      setLoadingDiscover(false);
    }
  }, []);

  const loadLibrary = useCallback(async () => {
    try {
      const data = await apiFetch('/api/library/status');
      setLibrary({ movies: data?.movies || {}, series: data?.series || {} });
    } catch {}
  }, []);

  const loadStatus = useCallback(async () => {
    try {
      const data = await apiFetch('/api/status');
      setActive(Array.isArray(data?.active) ? data.active : []);
    } catch {}
  }, []);

  const loadHistory = useCallback(async () => {
    try {
      const data = await apiFetch('/api/history');
      setHistory(Array.isArray(data) ? data : []);
    } catch {}
  }, []);

  const loadNotes = useCallback(async () => {
    try {
      const data = await apiFetch('/api/requests');
      setNotes(Array.isArray(data) ? data : []);
    } catch {}
  }, []);

  const loadVpn = useCallback(async () => {
    try {
      const data = await apiFetch('/api/vpn');
      if (data) setVpn(data);
    } catch {}
  }, []);

  const loadStorage = useCallback(async () => {
    try {
      const data = await apiFetch('/api/system/storage');
      if (data) setStorage(data);
    } catch {}
  }, []);

  const pollWebhooks = useCallback(async () => {
    try {
      const events = await apiFetch('/api/webhook');
      if (Array.isArray(events) && events.length > 0) {
        const ev = events[0];
        const label =
          ev.eventType === 'Grab'
            ? `Downloading ${ev.title}`
            : `${ev.title} is ready on Plex`;
        showToast(label, ev.eventType === 'Grab' ? 'info' : 'success');
        await apiFetch(`/api/webhook/${ev.id}`, { method: 'DELETE' }).catch(() => {});
        loadHistory();
        loadLibrary();
      }
    } catch {}
  }, [showToast, loadHistory, loadLibrary]);

  useEffect(() => {
    if (!user) return;
    loadDiscover();
    loadLibrary();
    loadStatus();
    loadHistory();
    loadNotes();
    loadVpn();
    loadStorage();

    const interval = setInterval(() => {
      loadStatus();
      loadVpn();
      pollWebhooks();
    }, 10000);
    return () => clearInterval(interval);
  }, [user, loadDiscover, loadLibrary, loadStatus, loadHistory, loadNotes, loadVpn, loadStorage, pollWebhooks]);

  const getItemMeta = useCallback(
    (item) => {
      if (!item) return { status: 'none', requestedBy: null };
      const tmdbId = item.sourceId || item.tmdb_id;
      const histRow = tmdbId
        ? history.find((h) => Number(h.tmdb_id) === Number(tmdbId) && h.type === item.type)
        : null;

      let status = 'none';
      if (item.type === 'movie' && tmdbId && library.movies[tmdbId]) {
        status = library.movies[tmdbId].status;
      } else if (item.type === 'tv' && tmdbId && library.series[`tmdb:${tmdbId}`]) {
        status = library.series[`tmdb:${tmdbId}`].status;
      } else if (histRow) {
        if (histRow.status === 'done') status = 'plex';
        else if (histRow.status === 'downloading') status = 'downloading';
        else status = 'requested';
      } else if (item.dbStatus === 'done') {
        status = 'plex';
      } else if (item.dbStatus === 'downloading') {
        status = 'downloading';
      } else if (item.dbStatus === 'queued') {
        status = 'requested';
      }

      return {
        status,
        requestedBy: item.requestedBy || histRow?.requested_by_name || null,
      };
    },
    [library, history]
  );

  const getItemStatus = useCallback((item) => getItemMeta(item).status, [getItemMeta]);

  async function handleRequest(item, monitorCollection = false) {
    try {
      await apiFetch('/api/download', {
        method: 'POST',
        body: JSON.stringify({ item, monitorCollection }),
      });
      showToast(`Requested ${item.title}`, 'success');
      await Promise.all([loadHistory(), loadLibrary(), loadStatus()]);
    } catch (err) {
      if (err.data?.error === 'VPN_REQUIRED') {
        showToast('Connect VPN first before requesting', 'error');
      } else {
        showToast(err.message || 'Request failed', 'error');
      }
      throw err;
    }
  }

  async function handleAddNote(message) {
    try {
      await apiFetch('/api/requests', {
        method: 'POST',
        body: JSON.stringify({ message }),
      });
      showToast('Note sent', 'success');
      loadNotes();
    } catch (err) {
      showToast(err.message || 'Failed to send note', 'error');
    }
  }

  async function handleDeleteNote(id) {
    try {
      await apiFetch(`/api/requests/${id}`, { method: 'DELETE' });
      setNotes((prev) => prev.filter((n) => n.id !== id));
      showToast('Note deleted', 'success');
    } catch (err) {
      showToast(err.message || 'Delete failed', 'error');
    }
  }

  async function handleToggleVpn() {
    const endpoint = vpn?.connected ? '/api/vpn/disconnect' : '/api/vpn/connect';
    try {
      await apiFetch(endpoint, { method: 'POST' });
      showToast(vpn?.connected ? 'VPN disconnecting...' : 'VPN connecting...', 'info');
      setTimeout(loadVpn, 2500);
    } catch (err) {
      showToast(err.message || 'VPN toggle failed', 'error');
    }
  }

  async function handleLogout() {
    try {
      await apiFetch('/api/auth/logout', { method: 'POST' });
    } catch {}
    setUser(null);
  }

  function dismissSplash() {
    try { sessionStorage.setItem('gc_splash_shown', '1'); } catch {}
    setShowSplash(false);
  }

  if (!authChecked) {
    return (
      <>
        {showSplash && <SplashScreen onDone={dismissSplash} />}
        <div className="login-page" />
      </>
    );
  }

  if (!user) {
    return (
      <>
        {showSplash && <SplashScreen onDone={dismissSplash} />}
        <LoginScreen onAuthenticated={(u) => setUser(u)} />
      </>
    );
  }

  const navItems = [
    ['discover', 'Discover'],
    ['queue', 'Queue'],
    ['notes', 'Notes'],
    ['more', 'More'],
  ];

  const selectedMeta = getItemMeta(selectedItem);

  return (
    <div className="shell">
      {showSplash && <SplashScreen onDone={dismissSplash} />}
      <header className="topbar">
        <div className="topbar-inner">
          <button className="brand" onClick={() => setView('discover')}>
            <img src="/icon-192.png" alt="" className="brand-mark-img" />
            <span className="brand-name brand-name-mobile">GC Stash</span>
            <span className="brand-name brand-name-desktop">
              Gemini Cinema &amp; <span className="brand-meth">Meth</span> Stash
            </span>
          </button>

          <nav className="desktop-nav" aria-label="Main">
            {navItems.map(([key, label]) => (
              <button
                key={key}
                className={view === key ? 'active' : ''}
                onClick={() => setView(key)}
              >
                {label}
              </button>
            ))}
          </nav>

          <div className="topbar-spacer" />

          <div className="topbar-right">
            <button
              className="vpn-dot-btn"
              title={vpn?.connected ? `VPN: Secured${vpn.server ? ` · ${vpn.server}` : ''}` : 'VPN: Disconnected'}
              aria-label="VPN status"
              onClick={() => setView('more')}
            >
              <span className={`vpn-dot ${vpn?.connected ? '' : 'off'}`} />
            </button>

            <button
              className="avatar"
              title={user.displayName || user.username || 'Account'}
              onClick={() => setView('more')}
            >
              {user.avatar && !avatarBroken ? (
                <img src={user.avatar} alt="" onError={() => setAvatarBroken(true)} />
              ) : (
                getInitials(user.displayName || user.username)
              )}
            </button>
          </div>
        </div>
      </header>

      <main>
        {view === 'discover' && (
          <>
            <SearchBar getItemStatus={getItemStatus} onSelectItem={setSelectedItem} />
            <DiscoverView
              items={discover}
              loading={loadingDiscover}
              getItemStatus={getItemStatus}
              onSelectItem={setSelectedItem}
              onQuickRequest={(item) => handleRequest(item, false).catch(() => {})}
            />
          </>
        )}

        {view === 'queue' && (
          <QueueView
            active={active}
            history={history}
            getItemStatus={getItemStatus}
            onSelectHistoryItem={setSelectedItem}
          />
        )}

        {view === 'notes' && (
          <NotesView
            notes={notes}
            isAdmin={user.role === 'admin'}
            onAddNote={handleAddNote}
            onDeleteNote={handleDeleteNote}
          />
        )}

        {view === 'more' && (
          <MoreView
            user={user}
            authEnabled={authEnabled}
            vpn={vpn}
            storage={storage}
            onToggleVpn={handleToggleVpn}
            onLogout={handleLogout}
            showToast={showToast}
          />
        )}
      </main>

      <nav className="bottom-nav" aria-label="Bottom navigation">
        <button className={view === 'discover' ? 'active' : ''} onClick={() => setView('discover')}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <rect x="3" y="3" width="7" height="7" rx="1.5" />
            <rect x="14" y="3" width="7" height="7" rx="1.5" />
            <rect x="3" y="14" width="7" height="7" rx="1.5" />
            <rect x="14" y="14" width="7" height="7" rx="1.5" />
          </svg>
          Discover
        </button>
        <button className={view === 'queue' ? 'active' : ''} onClick={() => setView('queue')}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <path d="M12 3v12m0 0-4-4m4 4 4-4" />
            <path d="M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2" />
          </svg>
          Queue
        </button>
        <button className={view === 'notes' ? 'active' : ''} onClick={() => setView('notes')}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
          </svg>
          Notes
        </button>
        <button className={view === 'more' ? 'active' : ''} onClick={() => setView('more')}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <circle cx="5" cy="12" r="1.7" />
            <circle cx="12" cy="12" r="1.7" />
            <circle cx="19" cy="12" r="1.7" />
          </svg>
          More
        </button>
      </nav>

      {selectedItem && (
        <DetailSheet
          item={selectedItem}
          status={selectedMeta.status}
          meta={selectedMeta}
          onClose={() => setSelectedItem(null)}
          onRequest={handleRequest}
          onGoQueue={() => setView('queue')}
        />
      )}

      {toast && <div className={`toast ${toast.kind}`}>{toast.message}</div>}
    </div>
  );
}
