import { Router } from 'express';
import crypto from 'crypto';
import { getDb } from '../db.js';
import {
  isAuthEnabled,
  getActiveSession,
  findAllowedUser,
  createSession,
  setSessionCookie,
  clearSessionCookie,
  parseCookies,
  SESSION_COOKIE_NAME,
  requireAuth,
  requireAdmin,
  invalidateAuthCache,
} from '../middleware/auth.js';
import { createRateLimiter } from '../middleware/rateLimit.js';

export const authRouter = Router();

const pinLimiter  = createRateLimiter({ windowMs: 60_000, max: 10, name: 'plex-pin' });
const pollLimiter = createRateLimiter({ windowMs: 60_000, max: 60, name: 'plex-poll' });

const PLEX_PRODUCT = 'Gemini Cinema';
const CLIENT_ID = process.env.PLEX_CLIENT_IDENTIFIER || crypto.createHash('sha256').update('gemini-cinema-mediabox').digest('hex').slice(0, 32);

function plexHeaders(extra = {}) {
  return {
    Accept: 'application/json',
    'X-Plex-Product': PLEX_PRODUCT,
    'X-Plex-Client-Identifier': CLIENT_ID,
    'X-Plex-Device-Name': 'Gemini Cinema Web',
    'X-Plex-Platform': 'Web',
    ...extra,
  };
}

// GET /api/auth/me — current session state
authRouter.get('/me', (req, res) => {
  if (!isAuthEnabled()) {
    return res.json({
      authEnabled: false,
      authenticated: true,
      user: {
        id: 'local-dev',
        username: 'local',
        displayName: 'Local',
        role: 'admin',
      },
    });
  }

  const active = getActiveSession(req);
  if (!active || active.revoked) {
    if (active?.revoked) clearSessionCookie(res);
    return res.json({ authEnabled: true, authenticated: false, user: null });
  }

  res.json({ authEnabled: true, authenticated: true, user: active.user });
});

// POST /api/auth/plex/pin — start Plex OAuth PIN flow
authRouter.post('/plex/pin', pinLimiter, async (req, res) => {
  try {
    const resp = await fetch('https://plex.tv/api/v2/pins?strong=true', {
      method: 'POST',
      headers: plexHeaders(),
      signal: AbortSignal.timeout(8000),
    });
    if (!resp.ok) {
      const text = await resp.text();
      return res.status(502).json({ error: 'PLEX_PIN_FAILED', message: `Plex returned ${resp.status}: ${text.slice(0, 120)}` });
    }
    const pin = await resp.json();
    const authUrl =
      `https://app.plex.tv/auth#?clientID=${encodeURIComponent(CLIENT_ID)}` +
      `&code=${encodeURIComponent(pin.code)}` +
      `&context%5Bdevice%5D%5Bproduct%5D=${encodeURIComponent(PLEX_PRODUCT)}`;

    res.json({ pinId: pin.id, code: pin.code, authUrl });
  } catch (err) {
    res.status(500).json({ error: 'PLEX_PIN_ERROR', message: err.message });
  }
});

// GET /api/auth/plex/poll/:pinId — poll PIN and create session if allowlisted
authRouter.get('/plex/poll/:pinId', pollLimiter, async (req, res) => {
  const { pinId } = req.params;
  try {
    const pinResp = await fetch(`https://plex.tv/api/v2/pins/${encodeURIComponent(pinId)}`, {
      headers: plexHeaders(),
      signal: AbortSignal.timeout(8000),
    });
    if (!pinResp.ok) {
      return res.status(502).json({ error: 'PLEX_POLL_FAILED', message: `Plex returned ${pinResp.status}` });
    }
    const pinData = await pinResp.json();
    if (!pinData.authToken) {
      return res.json({ status: 'pending' });
    }

    const userResp = await fetch('https://plex.tv/api/v2/user', {
      headers: plexHeaders({ 'X-Plex-Token': pinData.authToken }),
      signal: AbortSignal.timeout(8000),
    });
    if (!userResp.ok) {
      return res.status(502).json({ error: 'PLEX_USER_FAILED', message: `Plex returned ${userResp.status}` });
    }
    const plexUser = await userResp.json();
    const allowed = findAllowedUser(plexUser);

    if (!allowed) {
      return res.status(403).json({
        status: 'forbidden',
        error: 'NOT_ALLOWED',
        message: 'This Plex account is not on the Gemini Cinema allowlist.',
        plexUsername: plexUser.username || plexUser.email || null,
      });
    }

    // Backfill Plex profile metadata into allowlist entry
    const db = getDb();
    db.prepare(`
      UPDATE allowed_users
      SET plex_id = ?, username = ?, email = ?, display_name = COALESCE(display_name, ?), avatar = ?
      WHERE id = ?
    `).run(
      String(plexUser.id),
      plexUser.username || null,
      plexUser.email || null,
      plexUser.title || plexUser.username || null,
      plexUser.thumb || null,
      allowed.id
    );

    const { token, user } = createSession(plexUser, allowed.role);
    invalidateAuthCache();
    setSessionCookie(res, token);
    res.json({ status: 'authenticated', user });
  } catch (err) {
    res.status(500).json({ error: 'PLEX_POLL_ERROR', message: err.message });
  }
});

// POST /api/auth/logout
authRouter.post('/logout', (req, res) => {
  const cookies = parseCookies(req);
  const token = cookies[SESSION_COOKIE_NAME];
  if (token) {
    getDb().prepare('DELETE FROM sessions WHERE token = ?').run(token);
    invalidateAuthCache(token);
  }
  clearSessionCookie(res);
  res.json({ ok: true });
});

// ── Admin Allowlist Management ────────────────────────────────────────────────

// GET /api/auth/users
authRouter.get('/users', requireAuth, requireAdmin, (req, res) => {
  const rows = getDb().prepare(`
    SELECT id, identifier, plex_id, username, email, display_name, avatar, role, active, added_by, added_at
    FROM allowed_users
    ORDER BY role DESC, id ASC
  `).all();
  res.json(rows);
});

// POST /api/auth/users
authRouter.post('/users', requireAuth, requireAdmin, (req, res) => {
  const identifier = (req.body?.identifier || '').trim();
  const role = req.body?.role === 'admin' ? 'admin' : 'user';
  const displayName = (req.body?.displayName || '').trim() || null;

  if (!identifier) {
    return res.status(400).json({ error: 'IDENTIFIER_REQUIRED', message: 'Plex username, email, or ID required.' });
  }

  try {
    const info = getDb().prepare(`
      INSERT INTO allowed_users (identifier, display_name, role, active, added_by)
      VALUES (?, ?, ?, 1, ?)
    `).run(identifier, displayName, role, req.user.username || req.user.displayName || 'admin');

    const row = getDb().prepare('SELECT * FROM allowed_users WHERE id = ?').get(info.lastInsertRowid);
    invalidateAuthCache();
    res.status(201).json(row);
  } catch (err) {
    if (String(err.message).includes('UNIQUE')) {
      return res.status(409).json({ error: 'DUPLICATE_USER', message: 'That Plex account is already on the list.' });
    }
    res.status(500).json({ error: 'USER_CREATE_FAILED', message: err.message });
  }
});

// PATCH /api/auth/users/:id
authRouter.patch('/users/:id', requireAuth, requireAdmin, (req, res) => {
  const id = Number(req.params.id);
  const db = getDb();
  const existing = db.prepare('SELECT * FROM allowed_users WHERE id = ?').get(id);
  if (!existing) return res.status(404).json({ error: 'NOT_FOUND' });

  const role = req.body?.role === 'admin' ? 'admin' : req.body?.role === 'user' ? 'user' : existing.role;
  const active = typeof req.body?.active === 'boolean' ? (req.body.active ? 1 : 0) : existing.active;
  const displayName = req.body?.displayName !== undefined ? (String(req.body.displayName).trim() || null) : existing.display_name;

  db.prepare(`
    UPDATE allowed_users SET role = ?, active = ?, display_name = ? WHERE id = ?
  `).run(role, active, displayName, id);

  // Immediately revoke active sessions and push subscriptions if user was disabled
  if (!active && existing.plex_id) {
    db.prepare('DELETE FROM sessions WHERE plex_id = ?').run(existing.plex_id);
    db.prepare('DELETE FROM push_subscriptions WHERE user_id = ?').run(String(existing.plex_id));
  }
  invalidateAuthCache();

  res.json(db.prepare('SELECT * FROM allowed_users WHERE id = ?').get(id));
});

// DELETE /api/auth/users/:id
authRouter.delete('/users/:id', requireAuth, requireAdmin, (req, res) => {
  const id = Number(req.params.id);
  const db = getDb();
  const existing = db.prepare('SELECT * FROM allowed_users WHERE id = ?').get(id);
  if (!existing) return res.status(404).json({ error: 'NOT_FOUND' });

  // Prevent locking yourself out
  if (existing.plex_id && req.user.id && String(existing.plex_id) === String(req.user.id)) {
    return res.status(400).json({ error: 'CANNOT_DELETE_SELF', message: 'You cannot remove your own account.' });
  }

  db.prepare('DELETE FROM allowed_users WHERE id = ?').run(id);
  if (existing.plex_id) {
    db.prepare('DELETE FROM sessions WHERE plex_id = ?').run(existing.plex_id);
    db.prepare('DELETE FROM push_subscriptions WHERE user_id = ?').run(String(existing.plex_id));
  }
  invalidateAuthCache();
  res.json({ ok: true });
});
