import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Hono, type Context } from 'hono';
import { serve } from '@hono/node-server';
import { serveStatic } from '@hono/node-server/serve-static';
import { initDb } from './db.js';
import { authRoutes } from './routes/auth.js';
import { accountRoutes } from './routes/accounts.js';
import { budgetRoutes } from './routes/budget.js';
import { transactionRoutes } from './routes/transactions.js';
import { payeeRoutes } from './routes/payees.js';
import { scheduledRoutes } from './routes/scheduled.js';
import { reportRoutes } from './routes/reports.js';
import { exportRoutes } from './routes/export.js';
import { logoRoutes } from './routes/logos.js';

initDb();

const app = new Hono();

app.get('/api/health', (c) => c.json({ ok: true, app: 'Money' }));

app.route('/api', authRoutes);
app.route('/api', accountRoutes);
app.route('/api', budgetRoutes);
app.route('/api', transactionRoutes);
app.route('/api', payeeRoutes);
app.route('/api', scheduledRoutes);
app.route('/api', reportRoutes);
app.route('/api', exportRoutes);
app.route('/api', logoRoutes);

// Serve built Vite SPA in production
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const distDir = path.resolve(__dirname, '../dist');

if (fs.existsSync(distDir)) {
  const serveIndexHtml = (c: Context) => {
    const html = fs.readFileSync(path.join(distDir, 'index.html'), 'utf-8');
    return c.html(html, 200, {
      'Cache-Control': 'no-cache, no-store, must-revalidate',
      Pragma: 'no-cache',
      Expires: '0',
    });
  };

  app.get('/', serveIndexHtml);
  app.get('/index.html', serveIndexHtml);
  app.use('/assets/*', async (c, next) => {
    await next();
    c.res.headers.set('Cache-Control', 'public, max-age=31536000, immutable');
  });
  app.use('*', serveStatic({ root: './dist' }));
  app.get('*', (c) => {
    if (c.req.path.startsWith('/api/')) {
      return c.json({ error: 'Not found' }, 404);
    }
    return serveIndexHtml(c);
  });
}

const port = Number(process.env.PORT || 3000);
console.log(`Money server listening on http://0.0.0.0:${port}`);

serve({
  fetch: app.fetch,
  port,
  hostname: '0.0.0.0',
});
