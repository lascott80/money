# Money

Self-hosted household budgeting and personal finance app (React 19 + Vite + Tailwind CSS v4 + Konsta UI + Hono + SQLite via `better-sqlite3`).

## Local Development

```bash
npm install
npm run dev        # Vite client (:5173) + Hono API (:3000)
npm run typecheck  # Type-check client and server
npm run build      # Build dist/ and dist-server/
```

## Deployment (`jedi`)

- **Host**: `jedi` (via SSH)
- **Directory**: `/srv/docker/money`
- **Container**: `money` (built from `Dockerfile` via `compose.yaml`, attached to external `caddy_default` network)
- **Persistent Data**: `/srv/docker/money/data/money.db` (mounted to `/data` inside the container — **never overwrite or delete `data/`**)

### Deploy Command

```bash
rsync -av \
  --exclude 'node_modules' \
  --exclude 'dist' \
  --exclude 'dist-server' \
  --exclude 'data' \
  --exclude '.git' \
  /home/lascott/dev/money/ jedi:/srv/docker/money/ \
&& ssh jedi 'cd /srv/docker/money && docker compose up -d --build'
```

### Verify Deployment

```bash
ssh jedi 'docker ps --filter name=^/money$ && docker exec money curl -fsS http://localhost:3000/api/health'
```
