import { useState, useEffect, useCallback, useRef } from 'react';
import { apiFetch, setUnauthorizedHandler, getInitials } from './api.js';
import { LoginScreen } from './components/LoginScreen.jsx';
import { SearchBar } from './components/SearchBar.jsx';
import { DiscoverView } from './components/DiscoverView.jsx';
import { QueueView } from './components/QueueView.jsx';
import { NotesView } from './components/NotesView.jsx';
import { MoreView } from './components/MoreView.jsx';
import { DetailSheet } from './components/DetailSheet.jsx';
import { RouletteModal } from './components/RouletteModal.jsx';
import { SplashScreen } from './components/SplashScreen.jsx';

const SWR_KEY = 'gc_swr_v1';
const TAB_ORDER = ['discover', 'queue', 'notes', 'more'];

function readSwrCache() {
  try {
    const raw = sessionStorage.getItem(SWR_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function writeSwrCache(payload) {
  try {
    sessionStorage.setItem(SWR_KEY, JSON.stringify(payload));
  } catch {}
}

export default function App() {
  const initialSwr = readSwrCache();

  const [authChecked, setAuthChecked] = useState(false);
  const [authEnabled, setAuthEnabled] = useState(true);
  const [user, setUser] = useState(null);

  const [view, setView] = useState('discover');
  const [swipeDir, setSwipeDir] = useState(null);
  const touchRef = useRef(null);
  const [discover, setDiscover] = useState(() => initialSwr?.discover || []);
  const [loadingDiscover, setLoadingDiscover] = useState(() => !(initialSwr?.discover?.length));
  const [library, setLibrary] = useState(() => initialSwr?.library || { movies: {}, series: {} });
  const [active, setActive] = useState([]);
  const [history, setHistory] = useState(() => initialSwr?.history || []);
  const [notes, setNotes] = useState([]);
  const [notesLoaded, setNotesLoaded] = useState(false);
  const [issues, setIssues] = useState([]);
  const [forYou, setForYou] = useState({ seeds: [], items: [] });
  const [rouletteOpen, setRouletteOpen] = useState(false);
  const [vpn, setVpn] = useState({ connected: false, server: null });
  const [storage, setStorage] = useState(null);
  const [storageLoaded, setStorageLoaded] = useState(false);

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

  const loadLibrary = useCallback(async () => {
    try {
      const data = await apiFetch('/api/library/status');
      const next = { movies: data?.movies || {}, series: data?.series || {} };
      setLibrary(next);
      return next;
    } catch {
      return null;
    }
  }, []);

  const loadHistory = useCallback(async () => {
    try {
      const data = await apiFetch('/api/history');
      if (Array.isArray(data)) setHistory(data);
    } catch {}
  }, []);

  const loadNotes = useCallback(async () => {
    try {
      const data = await apiFetch('/api/requests');
      setNotes(Array.isArray(data) ? data : []);
      setNotesLoaded(true);
    } catch {}
  }, []);

  const loadIssues = useCallback(async () => {
    try {
      const data = await apiFetch('/api/issues');
      setIssues(Array.isArray(data) ? data : []);
    } catch {}
  }, []);

  const loadForYou = useCallback(async () => {
    try {
      const data = await apiFetch('/api/plex/for-you');
      if (data?.items) setForYou(data);
    } catch {}
  }, []);

  const loadStorage = useCallback(async () => {
    try {
      const data = await apiFetch('/api/system/storage');
      if (data) setStorage(data);
      setStorageLoaded(true);
    } catch {}
  }, []);

  const handleWebhooks = useCallback(
    async (events) => {
      if (!Array.isArray(events) || events.length === 0) return;
      const ev = events[0];
      const label =
        ev.eventType === 'Grab'
          ? `Downloading ${ev.title}`
          : `${ev.title} is ready on Plex`;
      showToast(label, ev.eventType === 'Grab' ? 'info' : 'success');
      await apiFetch(`/api/webhook/${ev.id}`, { method: 'DELETE' }).catch(() => {});
      loadHistory();
      loadLibrary();
    },
    [showToast, loadHistory, loadLibrary]
  );

  // Single batched boot fetch (replaces 7 parallel calls)
  const loadBootstrap = useCallback(async () => {
    try {
      const data = await apiFetch('/api/bootstrap');
      const nextDiscover = Array.isArray(data?.discover) ? data.discover : [];
      const nextLib = {
        movies: data?.library?.movies || {},
        series: data?.library?.series || {},
      };
      const nextHistory = Array.isArray(data?.history) ? data.history : [];

      setDiscover(nextDiscover);
      setLibrary(nextLib);
      setActive(Array.isArray(data?.active) ? data.active : []);
      setHistory(nextHistory);
      if (data?.vpn) setVpn(data.vpn);
      writeSwrCache({ discover: nextDiscover, library: nextLib, history: nextHistory });
      if (data?.webhooks?.length) handleWebhooks(data.webhooks);
    } catch {
      // Fallback: keep SWR cache if present
    } finally {
      setLoadingDiscover(false);
    }
  }, [handleWebhooks]);

  // Single batched poll (replaces 3 separate calls) — paused when tab is hidden
  const runPoll = useCallback(async () => {
    try {
      const data = await apiFetch('/api/poll');
      if (Array.isArray(data?.active)) setActive(data.active);
      if (data?.vpn) setVpn(data.vpn);
      if (data?.webhooks?.length) handleWebhooks(data.webhooks);
    } catch {}
  }, [handleWebhooks]);

  useEffect(() => {
    if (!user) return;
    loadBootstrap();
    loadForYou();

    let interval = null;
    const startPolling = () => {
      if (interval) return;
      interval = setInterval(() => {
        if (document.visibilityState === 'visible') runPoll();
      }, 12000);
    };
    const stopPolling = () => {
      if (interval) {
        clearInterval(interval);
        interval = null;
      }
    };
    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        runPoll();
        startPolling();
      } else {
        stopPolling();
      }
    };

    if (document.visibilityState === 'visible') startPolling();
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      stopPolling();
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [user, loadBootstrap, runPoll]);

  // Lazy-load Notes, Issues & Storage only when those tabs are visited
  useEffect(() => {
    if (!user) return;
    if (view === 'notes' && !notesLoaded) {
      loadNotes();
      if (user.role === 'admin') loadIssues();
    }
    if (view === 'more' && !storageLoaded) loadStorage();
  }, [user, view, notesLoaded, storageLoaded, loadNotes, loadIssues, loadStorage]);

  const getItemMeta = useCallback(
    (item) => {
      if (!item) return { status: 'none', requestedBy: null };
      const tmdbId = item.sourceId || item.tmdb_id;
      const histRow = tmdbId
        ? history.find((h) => Number(h.tmdb_id) === Number(tmdbId) && h.type === item.type)
        : null;

      let status = 'none';
      let libEntry = null;
      if (item.type === 'movie' && tmdbId && library.movies[tmdbId]) {
        libEntry = library.movies[tmdbId];
        status = libEntry.status;
      } else if (item.type === 'tv' && tmdbId && library.series[`tmdb:${tmdbId}`]) {
        libEntry = library.series[`tmdb:${tmdbId}`];
        status = libEntry.status;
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
        episodesHave: libEntry?.episodesHave ?? null,
        episodesTotal: libEntry?.episodesTotal ?? null,
        seasonsHave: libEntry?.seasonsHave ?? null,
        seasonsTotal: libEntry?.seasonsTotal ?? null,
      };
    },
    [library, history]
  );

  const getItemStatus = useCallback((item) => getItemMeta(item).status, [getItemMeta]);

  // Optimistic request update with rollback on error
  async function handleRequest(item, opts = false) {
    const { monitorCollection = false, seasons, monitorFuture } =
      typeof opts === 'boolean' ? { monitorCollection: opts } : (opts || {});
    const tmdbId = item.sourceId || item.tmdb_id;
    const prevLibrary = library;
    const prevHistory = history;
    const optimisticId = -Date.now();
    const who = user?.displayName || user?.username || null;

    setLibrary((prev) => {
      if (item.type === 'movie' && tmdbId) {
        return { ...prev, movies: { ...prev.movies, [tmdbId]: { status: 'requested', hasFile: false } } };
      }
      if (item.type === 'tv' && tmdbId) {
        return { ...prev, series: { ...prev.series, [`tmdb:${tmdbId}`]: { status: 'requested', hasFile: false } } };
      }
      return prev;
    });

    setHistory((prev) => [
      {
        id: optimisticId,
        title: item.title,
        type: item.type,
        tmdb_id: tmdbId || null,
        status: 'queued',
        added_at: new Date().toISOString(),
        requested_by_name: who,
        metadata: { poster: item.poster, year: item.year, overview: item.overview },
      },
      ...prev,
    ]);

    try {
      await apiFetch('/api/download', {
        method: 'POST',
        body: JSON.stringify({
          item,
          monitorCollection,
          ...(Array.isArray(seasons) ? { seasons } : {}),
          ...(monitorFuture !== undefined ? { monitorFuture } : {}),
        }),
      });
      const seasonNote =
        item.type === 'tv' && Array.isArray(seasons) && seasons.length > 0
          ? ` (${seasons.length <= 2 ? seasons.map((n) => `S${n}`).join(', ') : `${seasons.length} seasons`})`
          : '';
      showToast(`Requested ${item.title}${seasonNote}`, 'success');
      // Reconcile quietly in background
      loadHistory();
      loadLibrary();
      runPoll();
    } catch (err) {
      // Roll back optimistic state
      setLibrary(prevLibrary);
      setHistory(prevHistory);
      if (err.data?.error === 'VPN_REQUIRED') {
        showToast('Connect VPN first before requesting', 'error');
      } else {
        showToast(err.message || 'Request failed', 'error');
      }
      throw err;
    }
  }

  // Optimistic note submission with rollback
  async function handleAddNote(message) {
    const tempId = -Date.now();
    const optimistic = {
      id: tempId,
      message,
      created_by_name: user?.displayName || user?.username || null,
      added_at: new Date().toISOString(),
    };
    setNotes((prev) => [optimistic, ...prev]);

    try {
      const res = await apiFetch('/api/requests', {
        method: 'POST',
        body: JSON.stringify({ message }),
      });
      setNotes((prev) => prev.map((n) => (n.id === tempId ? { ...n, id: res.id || tempId } : n)));
      showToast('Note sent', 'success');
    } catch (err) {
      setNotes((prev) => prev.filter((n) => n.id !== tempId));
      showToast(err.message || 'Failed to send note', 'error');
    }
  }

  async function handleDeleteNote(id) {
    const prevNotes = notes;
    setNotes((prev) => prev.filter((n) => n.id !== id));
    try {
      await apiFetch(`/api/requests/${id}`, { method: 'DELETE' });
      showToast('Note deleted', 'success');
    } catch (err) {
      setNotes(prevNotes);
      showToast(err.message || 'Delete failed', 'error');
    }
  }

  async function handleReportIssue(payload) {
    try {
      const row = await apiFetch('/api/issues', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      if (user?.role === 'admin') setIssues((prev) => [row, ...prev]);
      showToast('Issue reported', 'success');
    } catch (err) {
      showToast(err.message || 'Could not report issue', 'error');
      throw err;
    }
  }

  async function handleResolveIssue(id, resolved) {
    const prev = issues;
    setIssues((list) =>
      list.map((i) => (i.id === id ? { ...i, status: resolved ? 'resolved' : 'open' } : i))
    );
    try {
      const updated = await apiFetch(`/api/issues/${id}/resolve`, {
        method: 'PATCH',
        body: JSON.stringify({ resolved }),
      });
      setIssues((list) => list.map((i) => (i.id === id ? updated : i)));
      showToast(resolved ? 'Issue resolved' : 'Issue reopened', 'success');
    } catch (err) {
      setIssues(prev);
      showToast(err.message || 'Update failed', 'error');
    }
  }

  async function handleDeleteIssue(id) {
    const prev = issues;
    setIssues((list) => list.filter((i) => i.id !== id));
    try {
      await apiFetch(`/api/issues/${id}`, { method: 'DELETE' });
      showToast('Issue deleted', 'success');
    } catch (err) {
      setIssues(prev);
      showToast(err.message || 'Delete failed', 'error');
    }
  }

  async function handleToggleVpn() {
    const wasConnected = !!vpn?.connected;
    const endpoint = wasConnected ? '/api/vpn/disconnect' : '/api/vpn/connect';
    setVpn((prev) => ({
      ...prev,
      connected: false,
      connecting: !wasConnected,
    }));
    try {
      await apiFetch(endpoint, { method: 'POST' });
      showToast(wasConnected ? 'VPN disconnecting...' : 'VPN connecting...', 'info');
      setTimeout(runPoll, 2500);
    } catch (err) {
      setVpn((prev) => ({ ...prev, connected: wasConnected, connecting: false }));
      showToast(err.message || 'VPN toggle failed', 'error');
    }
  }

  async function handleLogout() {
    try {
      await apiFetch('/api/auth/logout', { method: 'POST' });
    } catch {}
    try { sessionStorage.removeItem(SWR_KEY); } catch {}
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

  function handleTouchStart(e) {
    if (selectedItem || rouletteOpen || e.touches.length !== 1) {
      touchRef.current = null;
      return;
    }
    const t = e.touches[0];
    // Preserve iOS/Android edge back-swipe gesture
    if (t.clientX < 24 || t.clientX > window.innerWidth - 24) {
      touchRef.current = null;
      return;
    }
    if (e.target.closest?.('.poster-rail, input, textarea, select, [data-no-swipe]')) {
      touchRef.current = null;
      return;
    }
    touchRef.current = { x: t.clientX, y: t.clientY, time: Date.now() };
  }

  function handleTouchEnd(e) {
    const start = touchRef.current;
    touchRef.current = null;
    if (!start || e.changedTouches.length !== 1) return;
    if (Date.now() - start.time > 600) return;
    const t = e.changedTouches[0];
    const dx = t.clientX - start.x;
    const dy = t.clientY - start.y;
    if (Math.abs(dx) < 60 || Math.abs(dx) < Math.abs(dy) * 1.4) return;

    const idx = TAB_ORDER.indexOf(view);
    if (idx === -1) return;
    const nextIdx = dx < 0 ? idx + 1 : idx - 1;
    if (nextIdx < 0 || nextIdx >= TAB_ORDER.length) return;

    setSwipeDir(dx < 0 ? 'left' : 'right');
    setView(TAB_ORDER[nextIdx]);
    window.scrollTo({ top: 0, behavior: 'auto' });
  }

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

      <main
        onTouchStart={handleTouchStart}
        onTouchEnd={handleTouchEnd}
        className={swipeDir ? `swipe-in-${swipeDir}` : undefined}
        key={view}
        onAnimationEnd={() => { if (swipeDir) setSwipeDir(null); }}
      >
        {view === 'discover' && (
          <>
            <SearchBar getItemStatus={getItemStatus} onSelectItem={setSelectedItem} />
            <DiscoverView
              items={discover}
              loading={loadingDiscover}
              forYou={forYou}
              getItemStatus={getItemStatus}
              onSelectItem={setSelectedItem}
              onQuickRequest={(item) => {
                if (item.type === 'tv') setSelectedItem(item);
                else handleRequest(item, false).catch(() => {});
              }}
              onOpenRoulette={() => setRouletteOpen(true)}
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
            issues={issues}
            isAdmin={user.role === 'admin'}
            onAddNote={handleAddNote}
            onDeleteNote={handleDeleteNote}
            onResolveIssue={handleResolveIssue}
            onDeleteIssue={handleDeleteIssue}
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
          onReportIssue={handleReportIssue}
          onGoQueue={() => setView('queue')}
        />
      )}

      {rouletteOpen && <RouletteModal onClose={() => setRouletteOpen(false)} />}

      {toast && <div className={`toast ${toast.kind}`}>{toast.message}</div>}
    </div>
  );
}
