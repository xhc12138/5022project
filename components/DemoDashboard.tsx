"use client";

import Link from "next/link";
import { useCallback, useState } from "react";

const API = "/api/plecto";
const GW = "/api/gateway";

async function apiGet(path: string): Promise<unknown> {
  const r = await fetch(`${API}${path}`, { cache: "no-store" });
  const text = await r.text();
  if (!r.ok) throw new Error(text || r.statusText);
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

async function apiPost(path: string, body: object): Promise<unknown> {
  const r = await fetch(`${API}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const text = await r.text();
  if (!r.ok) throw new Error(text || r.statusText);
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

function JsonBlock({ data }: { data: unknown }) {
  return (
    <pre className="text-xs leading-relaxed text-mist/90 bg-elevated border border-white/5 rounded-lg p-4 overflow-x-auto max-h-[min(420px,50vh)]">
      {JSON.stringify(data, null, 2)}
    </pre>
  );
}

function Section({
  title,
  subtitle,
  children,
}: {
  title: string;
  subtitle?: string;
  children: React.ReactNode;
}) {
  return (
    <section className="rounded-2xl border border-white/[0.07] bg-surface/80 backdrop-blur-sm p-6 shadow-[0_0_0_1px_rgba(255,255,255,0.03)_inset]">
      <div className="mb-4">
        <h2 className="font-display text-lg font-semibold tracking-tight text-white">{title}</h2>
        {subtitle ? <p className="text-sm text-mist mt-1">{subtitle}</p> : null}
      </div>
      {children}
    </section>
  );
}

export default function DemoDashboard() {
  const [health, setHealth] = useState<Record<string, string> | null>(null);
  const [scene, setScene] = useState<unknown>(null);
  const [spatialResult, setSpatialResult] = useState<unknown>(null);
  const [dispatchResult, setDispatchResult] = useState<unknown>(null);
  const [memoryStatus, setMemoryStatus] = useState<unknown>(null);
  const [memoryQueryResult, setMemoryQueryResult] = useState<unknown>(null);
  const [agentResult, setAgentResult] = useState<unknown>(null);
  const [ingestAck, setIngestAck] = useState<unknown>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const [sqSubject, setSqSubject] = useState("human");
  const [sqPredicate, setSqPredicate] = useState("near");
  const [sqObject, setSqObject] = useState("spill");
  const [dispatchIntent, setDispatchIntent] = useState("remediation");
  const [memContent, setMemContent] = useState(
    "If a spill is within 2m of a person, dispatch cleaning immediately."
  );
  const [memQuery, setMemQuery] = useState("spill safety");
  const [agentGoal, setAgentGoal] = useState("Ensure floor safety in the observed space.");

  const run = useCallback(async (label: string, fn: () => Promise<void>) => {
    setBusy(label);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  }, []);

  return (
    <div className="max-w-6xl mx-auto px-4 py-10 md:py-14">
      <header className="mb-12 md:mb-16">
        <p className="text-accent text-sm font-medium tracking-widest uppercase mb-3">PLECTO AI</p>
        <h1 className="font-display text-4xl md:text-5xl font-bold text-white tracking-tight leading-tight">
          Operations
          <span className="text-accent"> console</span>
        </h1>
        <p className="mt-4 text-mist max-w-2xl text-base leading-relaxed">
          This demo reads the orchestrator through Next.js API routes (no CORS). Run{" "}
          <code className="text-accent/90 bg-elevated px-1.5 py-0.5 rounded text-sm">docker compose up</code> in{" "}
          <code className="text-white/80">Platform/</code>, then{" "}
          <code className="text-accent/90 bg-elevated px-1.5 py-0.5 rounded text-sm">npm run dev</code> here.
        </p>
        <p className="mt-5 flex flex-wrap items-center gap-3">
          <Link
            href="/wifi-densepose"
            className="inline-flex items-center gap-2 rounded-lg border border-emerald-500/35 bg-emerald-500/10 px-4 py-2.5 text-sm font-medium text-emerald-200 hover:bg-emerald-500/15 transition-colors"
          >
            WiFi DensePose lab
            <span className="text-emerald-400/80" aria-hidden>
              →
            </span>
          </Link>
          <Link
            href="/experience"
            className="inline-flex items-center gap-2 rounded-lg border border-accent/35 bg-accent/10 px-4 py-2.5 text-sm font-medium text-accent hover:bg-accent/15 transition-colors"
          >
            Investor walkthrough
            <span className="text-accent/70" aria-hidden>
              →
            </span>
          </Link>
          <Link
            href="/investor-demo"
            className="inline-flex items-center gap-2 rounded-lg border border-cyan-500/35 bg-cyan-500/10 px-4 py-2.5 text-sm font-medium text-cyan-100 hover:bg-cyan-500/15 transition-colors"
          >
            Spatial twin demo (Room 302)
            <span className="text-cyan-300/80" aria-hidden>
              →
            </span>
          </Link>
          <Link
            href="/visualize"
            className="inline-flex items-center gap-2 rounded-lg border border-white/15 bg-white/[0.04] px-4 py-2.5 text-sm font-medium text-white hover:bg-white/[0.08] transition-colors"
          >
            Open graphical console
            <span className="text-mist" aria-hidden>
              →
            </span>
          </Link>
          <Link
            href="/pose-pipeline"
            className="inline-flex items-center gap-2 rounded-lg border border-teal-500/25 bg-teal-500/10 px-4 py-2.5 text-sm font-medium text-teal-200 hover:bg-teal-500/15 transition-colors"
          >
            Pose two-track lab
            <span className="text-teal-400/80" aria-hidden>
              →
            </span>
          </Link>
          <Link
            href="/platform-flows"
            className="inline-flex items-center gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-4 py-2.5 text-sm font-medium text-amber-100 hover:bg-amber-500/15 transition-colors"
          >
            Flows &amp; webhooks
            <span className="text-amber-300/80" aria-hidden>
              →
            </span>
          </Link>
          <span className="text-sm text-mist/80">3D pose + motion-latent buffer / LTM search.</span>
        </p>
      </header>

      {error ? (
        <div className="mb-8 rounded-xl border border-danger/40 bg-danger/10 px-4 py-3 text-sm text-danger">
          {error}
        </div>
      ) : null}

      <div className="grid gap-8">
        <Section
          title="Platform status"
          subtitle="Orchestrator /health — LTM, Neo4j, LangGraph, Langfuse, Gemini flags."
        >
          <div className="flex flex-wrap gap-3">
            <button
              type="button"
              disabled={!!busy}
              onClick={() =>
                run("health", async () => setHealth((await apiGet("/health")) as Record<string, string>))
              }
              className="rounded-lg bg-accent text-void px-4 py-2.5 text-sm font-semibold hover:bg-accent/90 disabled:opacity-50 transition-colors"
            >
              {busy === "health" ? "Loading…" : "Refresh status"}
            </button>
          </div>
          {health ? (
            <div className="mt-4 flex flex-wrap gap-2">
              {Object.entries(health).map(([k, v]) => (
                <span
                  key={k}
                  className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-elevated px-3 py-1 text-xs text-mist"
                >
                  <span className="text-white/50">{k}</span>
                  <span className="text-accent font-medium">{v}</span>
                </span>
              ))}
            </div>
          ) : (
            <p className="mt-4 text-sm text-mist/70">No data yet — refresh status.</p>
          )}
        </Section>

        <Section
          title="Simulate edge gateway"
          subtitle="POST /sync/entities on the gateway (proxied) — pushes a human + spill for demos."
        >
          <button
            type="button"
            disabled={!!busy}
            onClick={() =>
              run("gw", async () => {
                const body = {
                  gateway_id: "demo_nextjs",
                  entities: [
                    {
                      local_entity_id: "demo_human",
                      concept: "human",
                      x: 1.0,
                      y: 0,
                      z: 0,
                      zone_id: "zone_living_room",
                    },
                    {
                      local_entity_id: "demo_spill",
                      concept: "spill",
                      x: 2.5,
                      y: 0,
                      z: 0,
                      zone_id: "zone_living_room",
                    },
                  ],
                };
                const r = await fetch(`${GW}/sync/entities`, {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify(body),
                });
                const text = await r.text();
                if (!r.ok) throw new Error(text);
                setIngestAck(JSON.parse(text));
              })
            }
            className="rounded-lg bg-warn/15 text-warn border border-warn/30 px-4 py-2.5 text-sm font-semibold hover:bg-warn/20 disabled:opacity-50"
          >
            {busy === "gw" ? "Sending…" : "Push sample entities"}
          </button>
          {ingestAck ? (
            <p className="mt-3 text-xs text-mist">
              Gateway ack: <span className="text-accent">{JSON.stringify(ingestAck)}</span> — then load scene.
            </p>
          ) : null}
        </Section>

        <Section
          title="Live scene graph"
          subtitle="GET /scene — entities, spatial edges, topology zones."
        >
          <button
            type="button"
            disabled={!!busy}
            onClick={() => run("scene", async () => setScene(await apiGet("/scene")))}
            className="rounded-lg border border-accent/40 text-accent px-4 py-2.5 text-sm font-semibold hover:bg-accent/10 disabled:opacity-50"
          >
            {busy === "scene" ? "Loading…" : "Load scene"}
          </button>
          {scene ? (
            <div className="mt-4 space-y-4">
              <SceneSummary scene={scene as Record<string, unknown>} />
              <JsonBlock data={scene} />
            </div>
          ) : null}
        </Section>

        <Section title="Spatial query" subtitle="GET /spatial/query">
          <div className="flex flex-wrap gap-3 items-end">
            <label className="flex flex-col gap-1 text-xs text-mist">
              subject
              <input
                value={sqSubject}
                onChange={(e) => setSqSubject(e.target.value)}
                className="rounded-lg bg-elevated border border-white/10 px-3 py-2 text-sm text-white w-32"
              />
            </label>
            <label className="flex flex-col gap-1 text-xs text-mist">
              predicate
              <input
                value={sqPredicate}
                onChange={(e) => setSqPredicate(e.target.value)}
                className="rounded-lg bg-elevated border border-white/10 px-3 py-2 text-sm text-white w-28"
              />
            </label>
            <label className="flex flex-col gap-1 text-xs text-mist">
              object
              <input
                value={sqObject}
                onChange={(e) => setSqObject(e.target.value)}
                className="rounded-lg bg-elevated border border-white/10 px-3 py-2 text-sm text-white w-28"
              />
            </label>
            <button
              type="button"
              disabled={!!busy}
              onClick={() =>
                run("spatial", async () => {
                  const q = new URLSearchParams({
                    subject: sqSubject,
                    predicate: sqPredicate,
                    object: sqObject,
                  });
                  setSpatialResult(await apiGet(`/spatial/query?${q}`));
                })
              }
              className="rounded-lg bg-white/10 text-white px-4 py-2.5 text-sm font-semibold hover:bg-white/15 disabled:opacity-50"
            >
              Run query
            </button>
          </div>
          {spatialResult ? <div className="mt-4"><JsonBlock data={spatialResult} /></div> : null}
        </Section>

        <Section title="Rule dispatch" subtitle="POST /spatial/action/dispatch">
          <div className="flex flex-wrap gap-3 items-end">
            <label className="flex flex-col gap-1 text-xs text-mist">
              intent
              <input
                value={dispatchIntent}
                onChange={(e) => setDispatchIntent(e.target.value)}
                className="rounded-lg bg-elevated border border-white/10 px-3 py-2 text-sm text-white w-44"
              />
            </label>
            <button
              type="button"
              disabled={!!busy}
              onClick={() =>
                run("dispatch", async () => {
                  const q = new URLSearchParams({ intent: dispatchIntent, priority: "high" });
                  const r = await fetch(`${API}/spatial/action/dispatch?${q}`, { method: "POST" });
                  const text = await r.text();
                  if (!r.ok) throw new Error(text);
                  setDispatchResult(JSON.parse(text));
                })
              }
              className="rounded-lg bg-white/10 text-white px-4 py-2.5 text-sm font-semibold hover:bg-white/15 disabled:opacity-50"
            >
              Dispatch
            </button>
          </div>
          {dispatchResult ? <div className="mt-4"><JsonBlock data={dispatchResult} /></div> : null}
        </Section>

        <Section title="Long-term memory" subtitle="pgvector-backed /memory/* (requires DATABASE_URL on orchestrator).">
          <div className="flex flex-wrap gap-3 mb-4">
            <button
              type="button"
              disabled={!!busy}
              onClick={() => run("memstat", async () => setMemoryStatus(await apiGet("/memory/status")))}
              className="rounded-lg border border-white/15 text-mist px-4 py-2 text-sm hover:bg-white/5"
            >
              Memory status
            </button>
          </div>
          {memoryStatus ? <JsonBlock data={memoryStatus} /> : null}

          <p className="text-xs text-mist/60 mt-6 mb-2">Ingest chunk</p>
          <textarea
            value={memContent}
            onChange={(e) => setMemContent(e.target.value)}
            rows={3}
            className="w-full rounded-lg bg-elevated border border-white/10 px-3 py-2 text-sm text-white mb-2"
          />
          <button
            type="button"
            disabled={!!busy}
            onClick={() =>
              run("memingest", async () => {
                await apiPost("/memory/ingest", { content: memContent, metadata: { kind: "policy" } });
                setMemoryStatus(await apiGet("/memory/status"));
              })
            }
            className="rounded-lg bg-white/10 text-white px-4 py-2 text-sm"
          >
            Ingest
          </button>

          <p className="text-xs text-mist/60 mt-6 mb-2">Semantic query</p>
          <div className="flex gap-2 flex-wrap">
            <input
              value={memQuery}
              onChange={(e) => setMemQuery(e.target.value)}
              className="flex-1 min-w-[200px] rounded-lg bg-elevated border border-white/10 px-3 py-2 text-sm text-white"
            />
            <button
              type="button"
              disabled={!!busy}
              onClick={() =>
                run("memq", async () =>
                  setMemoryQueryResult(await apiPost("/memory/query", { query: memQuery, top_k: 6 }))
                )
              }
              className="rounded-lg bg-white/10 text-white px-4 py-2 text-sm"
            >
              Search
            </button>
          </div>
          {memoryQueryResult ? <div className="mt-4"><JsonBlock data={memoryQueryResult} /></div> : null}
        </Section>

        <Section
          title="LangGraph + Gemini"
          subtitle="POST /agent/run — requires GOOGLE_API_KEY on the orchestrator."
        >
          <textarea
            value={agentGoal}
            onChange={(e) => setAgentGoal(e.target.value)}
            rows={2}
            className="w-full rounded-lg bg-elevated border border-white/10 px-3 py-2 text-sm text-white mb-3"
          />
          <button
            type="button"
            disabled={!!busy}
            onClick={() =>
              run("agent", async () =>
                setAgentResult(await apiPost("/agent/run", { goal: agentGoal, thread_id: "demo-ui" }))
              )
            }
            className="rounded-lg bg-accent/20 text-accent border border-accent/30 px-4 py-2.5 text-sm font-semibold hover:bg-accent/25 disabled:opacity-50"
          >
            Run agent
          </button>
          {agentResult ? <div className="mt-4"><JsonBlock data={agentResult} /></div> : null}
        </Section>
      </div>

      <footer className="mt-16 pt-8 border-t border-white/5 text-center text-xs text-mist/50">
        Orchestrator: <code className="text-mist/70">PLECTO_ORCHESTRATOR_URL</code> (default{" "}
        <code className="text-mist/70">127.0.0.1:19080</code>) · Gateway:{" "}
        <code className="text-mist/70">PLECTO_GATEWAY_URL</code> (<code className="text-mist/70">127.0.0.1:19081</code>)
      </footer>
    </div>
  );
}

function SceneSummary({ scene }: { scene: Record<string, unknown> }) {
  const entities = (scene.entities as unknown[])?.length ?? 0;
  const edges = (scene.edges as unknown[])?.length ?? 0;
  const topo = (scene.topology as unknown[])?.length ?? 0;
  return (
    <div className="grid grid-cols-3 gap-3">
      {[
        { label: "Entities", n: entities },
        { label: "Edges", n: edges },
        { label: "Zones", n: topo },
      ].map((x) => (
        <div key={x.label} className="rounded-xl bg-elevated border border-white/5 p-4 text-center">
          <div className="font-display text-2xl font-bold text-accent">{x.n}</div>
          <div className="text-xs text-mist uppercase tracking-wider mt-1">{x.label}</div>
        </div>
      ))}
    </div>
  );
}
