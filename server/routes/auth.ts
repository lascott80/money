import { Hono } from 'hono';
import { db } from '../db.js';
import {
  clearSession,
  createSession,
  getUserFromRequest,
  hashPassword,
  requireAdmin,
  requireAuth,
  verifyPassword,
  type AppEnv,
  type AuthUser,
} from '../auth.js';

export const authRoutes = new Hono<AppEnv>();

authRoutes.get('/auth/status', (c) => {
  const countRow = db.prepare('SELECT COUNT(*) as count FROM users').get() as { count: number };
  const user = getUserFromRequest(c);
  return c.json({
    hasUsers: countRow.count > 0,
    user,
  });
});

authRoutes.post('/auth/setup', async (c) => {
  const countRow = db.prepare('SELECT COUNT(*) as count FROM users').get() as { count: number };
  if (countRow.count > 0) {
    return c.json({ error: 'Setup already completed. Please sign in.' }, 403);
  }

  const body = await c.req.json<{ username?: string; display_name?: string; password?: string }>();
  const username = body.username?.trim();
  const displayName = body.display_name?.trim() || username;
  const password = body.password || '';

  if (!username || username.length < 2) {
    return c.json({ error: 'Username must be at least 2 characters' }, 400);
  }
  if (password.length < 6) {
    return c.json({ error: 'Password must be at least 6 characters' }, 400);
  }

  const passwordHash = hashPassword(password);
  const res = db
    .prepare('INSERT INTO users (username, display_name, password_hash, role) VALUES (?, ?, ?, ?)')
    .run(username, displayName, passwordHash, 'admin');

  const userId = Number(res.lastInsertRowid);
  createSession(c, userId);

  return c.json(
    {
      user: {
        id: userId,
        username,
        display_name: displayName,
        role: 'admin',
      },
    },
    201
  );
});

authRoutes.post('/auth/login', async (c) => {
  const body = await c.req.json<{ username?: string; password?: string }>();
  const username = body.username?.trim() || '';
  const password = body.password || '';

  const row = db
    .prepare('SELECT id, username, display_name, password_hash, role FROM users WHERE username = ?')
    .get(username) as (AuthUser & { password_hash: string }) | undefined;

  if (!row || !verifyPassword(password, row.password_hash)) {
    return c.json({ error: 'Invalid username or password' }, 401);
  }

  createSession(c, row.id);
  return c.json({
    user: {
      id: row.id,
      username: row.username,
      display_name: row.display_name,
      role: row.role,
    },
  });
});

authRoutes.post('/auth/logout', (c) => {
  clearSession(c);
  return c.json({ ok: true });
});

authRoutes.post('/auth/change-password', requireAuth, async (c) => {
  const user = c.get('user') as AuthUser;
  const body = await c.req.json<{ current_password?: string; new_password?: string }>();

  const row = db.prepare('SELECT password_hash FROM users WHERE id = ?').get(user.id) as
    | { password_hash: string }
    | undefined;
  if (!row || !verifyPassword(body.current_password || '', row.password_hash)) {
    return c.json({ error: 'Current password is incorrect' }, 400);
  }
  if (!body.new_password || body.new_password.length < 6) {
    return c.json({ error: 'New password must be at least 6 characters' }, 400);
  }

  db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hashPassword(body.new_password), user.id);
  return c.json({ ok: true });
});

// Household user management
authRoutes.get('/users', requireAuth, (c) => {
  const users = db
    .prepare('SELECT id, username, display_name, role, created_at FROM users ORDER BY id ASC')
    .all();
  return c.json({ users });
});

authRoutes.post('/users', requireAuth, requireAdmin, async (c) => {
  const body = await c.req.json<{
    username?: string;
    display_name?: string;
    password?: string;
    role?: 'admin' | 'member';
  }>();

  const username = body.username?.trim();
  const displayName = body.display_name?.trim() || username;
  const password = body.password || '';
  const role = body.role === 'admin' ? 'admin' : 'member';

  if (!username || username.length < 2) {
    return c.json({ error: 'Username must be at least 2 characters' }, 400);
  }
  if (password.length < 6) {
    return c.json({ error: 'Password must be at least 6 characters' }, 400);
  }

  try {
    const res = db
      .prepare('INSERT INTO users (username, display_name, password_hash, role) VALUES (?, ?, ?, ?)')
      .run(username, displayName, hashPassword(password), role);

    const created = db
      .prepare('SELECT id, username, display_name, role, created_at FROM users WHERE id = ?')
      .get(res.lastInsertRowid);
    return c.json({ user: created }, 201);
  } catch (err: unknown) {
    if (err instanceof Error && err.message.includes('UNIQUE')) {
      return c.json({ error: 'Username already exists' }, 409);
    }
    throw err;
  }
});

authRoutes.patch('/users/:id', requireAuth, requireAdmin, async (c) => {
  const id = Number(c.req.param('id'));
  const currentUser = c.get('user') as AuthUser;
  const body = await c.req.json<{
    display_name?: string;
    role?: 'admin' | 'member';
    password?: string;
  }>();

  const existing = db.prepare('SELECT id, role FROM users WHERE id = ?').get(id) as
    | { id: number; role: string }
    | undefined;
  if (!existing) {
    return c.json({ error: 'User not found' }, 404);
  }

  if (id === currentUser.id && body.role && body.role !== 'admin') {
    return c.json({ error: 'You cannot demote yourself from admin' }, 400);
  }

  if (body.display_name?.trim()) {
    db.prepare('UPDATE users SET display_name = ? WHERE id = ?').run(body.display_name.trim(), id);
  }
  if (body.role === 'admin' || body.role === 'member') {
    db.prepare('UPDATE users SET role = ? WHERE id = ?').run(body.role, id);
  }
  if (body.password) {
    if (body.password.length < 6) {
      return c.json({ error: 'Password must be at least 6 characters' }, 400);
    }
    db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hashPassword(body.password), id);
  }

  const updated = db
    .prepare('SELECT id, username, display_name, role, created_at FROM users WHERE id = ?')
    .get(id);
  return c.json({ user: updated });
});

authRoutes.delete('/users/:id', requireAuth, requireAdmin, (c) => {
  const id = Number(c.req.param('id'));
  const currentUser = c.get('user') as AuthUser;
  if (id === currentUser.id) {
    return c.json({ error: 'You cannot delete your own account' }, 400);
  }
  db.prepare('DELETE FROM users WHERE id = ?').run(id);
  return c.json({ ok: true });
});
