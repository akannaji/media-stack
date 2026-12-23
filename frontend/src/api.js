let onUnauthorized = null;

export function setUnauthorizedHandler(fn) {
  onUnauthorized = fn;
}

export async function apiFetch(path, options = {}) {
  const headers = {
    ...(options.body ? { 'Content-Type': 'application/json' } : {}),
    ...(options.headers || {}),
  };

  const resp = await fetch(path, {
    credentials: 'include',
    ...options,
    headers,
  });

  if (resp.status === 401 && onUnauthorized && !path.startsWith('/api/auth/')) {
    onUnauthorized();
  }

  let data = null;
  const text = await resp.text();
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = { raw: text };
    }
  }

  if (!resp.ok) {
    const err = new Error(data?.message || data?.error || `Request failed (${resp.status})`);
    err.status = resp.status;
    err.data = data;
    throw err;
  }

  return data;
}

export function upgradePoster(url, size = 'w500') {
  if (!url) return null;
  return url.replace('/t/p/w200/', `/t/p/${size}/`);
}

export function posterSrcSet(url) {
  if (!url || !url.includes('/t/p/')) return undefined;
  return `${upgradePoster(url, 'w342')} 342w, ${upgradePoster(url, 'w500')} 500w`;
}

export function upgradeBackdrop(url, size = 'w1280') {
  if (!url) return null;
  return url.replace('/t/p/w500/', `/t/p/${size}/`);
}

export function backdropSrcSet(url) {
  if (!url || !url.includes('/t/p/')) return undefined;
  return `${upgradeBackdrop(url, 'w780')} 780w, ${upgradeBackdrop(url, 'w1280')} 1280w`;
}

export function formatBytes(bytes) {
  if (!bytes || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let idx = 0;
  let val = bytes;
  while (val >= 1024 && idx < units.length - 1) {
    val /= 1024;
    idx++;
  }
  return `${val >= 100 ? val.toFixed(0) : val.toFixed(1)} ${units[idx]}`;
}

export function formatDateShort(iso) {
  if (!iso) return '';
  const d = new Date(iso.replace(' ', 'T') + (iso.endsWith('Z') ? '' : 'Z'));
  if (Number.isNaN(d.getTime())) return iso.slice(0, 10);
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

export function getInitials(name) {
  if (!name) return 'GC';
  const parts = name.trim().split(/[\s._-]+/).filter(Boolean);
  if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
  return name.slice(0, 2).toUpperCase();
}
