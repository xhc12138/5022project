# PLECTO AI — Demo web app

Next.js **15** (App Router) dashboard that talks to the **Platform** orchestrator and gateway through **server-side proxies** (no browser CORS issues).

## What you can do

- **Status** — orchestrator `/health` (LTM, Neo4j, LangGraph, Langfuse, Gemini).
- **Simulate edge** — `POST /sync/entities` via gateway proxy (sample human + spill).
- **Scene graph** — load `/scene` and inspect JSON + counts.
- **Spatial query** — `/spatial/query` with subject / predicate / object.
- **Dispatch** — `/spatial/action/dispatch` (rule-based + optional RAG).
- **Memory** — `/memory/status`, ingest, semantic query (needs Postgres on orchestrator).
- **Agent** — `/agent/run` (needs `GOOGLE_API_KEY` on orchestrator).

## Run locally

1. Start the stack in `../Platform/`:

   ```bash
   cd ../Platform && docker compose up --build
   ```

2. Install and run the UI:

   ```bash
   cd Application
   npm install
   npm run dev
   ```

3. Open [http://localhost:3000](http://localhost:3000).

**Graphical console** (cloud-style dashboard with charts and a scene map): [http://localhost:3000/visualize](http://localhost:3000/visualize).

## Environment variables

Set these for the **Next.js process** (e.g. `.env.local`):

| Variable | Default | Purpose |
|----------|---------|---------|
| `PLECTO_ORCHESTRATOR_URL` | `http://127.0.0.1:19080` | Upstream FastAPI |
| `PLECTO_GATEWAY_URL` | `http://127.0.0.1:19081` | Edge gateway HTTP |

In **Docker Compose** (same machine as Platform), use hostnames `http://orchestrator:19080` and `http://gateway:19081` (see `../Platform/docker-compose.yml` optional `demo` profile).

## API routes (this app)

| Route | Proxies to |
|-------|------------|
| `/api/plecto/*` | `{PLECTO_ORCHESTRATOR_URL}/*` |
| `/api/gateway/*` | `{PLECTO_GATEWAY_URL}/*` |

## Production build

```bash
npm run build
npm start
```

If you see **`Cannot find module './NNN.js'`** (or similar chunk errors), remove stale output and rebuild: `rm -rf .next && npm run build`. After dependency upgrades, rebuild the Docker image with **`docker compose build --no-cache`** for `demo-web`.

## Stack

- Next.js 15, React 19, TypeScript, Tailwind CSS 3
- Fonts: Syne (display), DM Sans (body)
- **/visualize**: Recharts + **Three.js** / **@react-three/fiber** / **@react-three/drei** (interactive 3D scene graph)
