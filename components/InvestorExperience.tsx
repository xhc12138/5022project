"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useCallback, useMemo, useState } from "react";

import type { SceneEdge3D, SceneEntity3D, SceneTopologyZone3D } from "@/components/Scene3DWorldCanvas";

const Scene3DWorldCanvas = dynamic(() => import("@/components/Scene3DWorldCanvas"), { ssr: false });

const API = "/api/plecto";
const GW = "/api/gateway";

const STEPS = [
  {
    id: "perceive",
    title: "1 · Sense",
    headline: "What the cameras see",
    copy:
      "In deployment, camera or RF-derived streams enter your edge stack. **Video or CSI is only the input**: everything downstream is structured data the platform can reason over.",
  },
  {
    id: "twin",
    title: "2 · World model",
    headline: "Metric room & objects",
    copy:
      "Perception and room understanding lift pixels into a **3D scene graph**: furniture, hazards, mobility aids, and zones. Each entity has a position in meters so distance and “near / far” are computed consistently.",
  },
  {
    id: "pose",
    title: "3 · Body",
    headline: "Privacy-preserving pose",
    copy:
      "The platform stores **skeletal geometry** (and optionally hands) in the same world frame—aligned with beds, walkers, and spills. That supports fall-risk and reachability reasoning without retaining raw identity video in this path.",
  },
  {
    id: "reason",
    title: "4 · Interaction",
    headline: "How we interpret the scene",
    copy:
      "Spatial queries and policy memory answer questions like “is a person near a hazard?” Combined with dispatch, that becomes **actionable context** for staff, robots, or workflows—what investors care about is the closed loop.",
  },
] as const;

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

function pitchEnvironmentPayload() {
  return {
    gateway_id: "pitch_demo_ui",
    entities: [
      {
        local_entity_id: "env_bed",
        concept: "furniture",
        x: 1.0,
        y: 0.35,
        z: 1.0,
        zone_id: "zone_living_room",
        attributes: { kind: "bed", label: "Resident bed" },
      },
      {
        local_entity_id: "env_walker",
        concept: "cart",
        x: 2.85,
        y: 0,
        z: 1.4,
        zone_id: "zone_living_room",
        attributes: { kind: "walker", label: "Walker" },
      },
      {
        local_entity_id: "env_cup",
        concept: "object",
        x: 1.15,
        y: 0.82,
        z: 2.05,
        zone_id: "zone_living_room",
        attributes: { kind: "cup", label: "Water cup" },
      },
      {
        local_entity_id: "env_spill",
        concept: "spill",
        x: 2.15,
        y: 0,
        z: 1.25,
        zone_id: "zone_living_room",
        attributes: { label: "Floor spill" },
      },
    ],
  };
}

function pitchBodyFrame(personId: string) {
  const root = { x: 1.95, y: 1.02, z: 1.45 };
  const joints = [
    { name: "pelvis", position_m: { x: root.x, y: root.y - 0.05, z: root.z } },
    { name: "neck", position_m: { x: root.x, y: root.y + 0.38, z: root.z } },
    { name: "left_shoulder", position_m: { x: root.x - 0.22, y: root.y + 0.32, z: root.z } },
    { name: "left_elbow", position_m: { x: root.x - 0.38, y: root.y + 0.08, z: root.z } },
    { name: "left_wrist", position_m: { x: root.x - 0.42, y: root.y - 0.12, z: root.z + 0.05 } },
    { name: "right_shoulder", position_m: { x: root.x + 0.2, y: root.y + 0.3, z: root.z } },
    { name: "right_elbow", position_m: { x: root.x + 0.48, y: root.y + 0.12, z: root.z + 0.08 } },
    { name: "right_wrist", position_m: { x: root.x + 0.62, y: root.y + 0.02, z: root.z + 0.12 } },
    { name: "left_hip", position_m: { x: root.x - 0.12, y: root.y - 0.18, z: root.z } },
    { name: "left_knee", position_m: { x: root.x - 0.1, y: root.y - 0.52, z: root.z + 0.02 } },
    { name: "left_ankle", position_m: { x: root.x - 0.08, y: root.y - 0.96, z: root.z } },
    { name: "right_hip", position_m: { x: root.x + 0.12, y: root.y - 0.18, z: root.z } },
    { name: "right_knee", position_m: { x: root.x + 0.1, y: root.y - 0.5, z: root.z } },
    { name: "right_ankle", position_m: { x: root.x + 0.1, y: root.y - 0.96, z: root.z } },
  ];
  return {
    person_tracking_id: personId,
    observed_at_unix_ms: Date.now(),
    root_position_m: root,
    joints,
    hands: [
      {
        side: "right",
        wrist_m: joints.find((j) => j.name === "right_wrist")?.position_m,
        landmarks: [{ name: "index_tip", m: { x: root.x + 0.68, y: root.y + 0.06, z: root.z + 0.14 } }],
      },
    ],
  };
}

function normalizeScene(raw: unknown): {
  entities: SceneEntity3D[];
  edges: SceneEdge3D[];
  topology: SceneTopologyZone3D[];
} {
  if (!raw || typeof raw !== "object") return { entities: [], edges: [], topology: [] };
  const o = raw as Record<string, unknown>;
  const entities = (Array.isArray(o.entities) ? o.entities : []) as SceneEntity3D[];
  const edges = (Array.isArray(o.edges) ? o.edges : []) as SceneEdge3D[];
  const topology = (Array.isArray(o.topology) ? o.topology : []) as SceneTopologyZone3D[];
  return { entities, edges, topology };
}

function plainLanguageSpatial(data: unknown): string[] {
  if (!data || typeof data !== "object") return ["No analysis result yet."];
  const o = data as Record<string, unknown>;
  const rel = o.relationships;
  const count = typeof o.match_count === "number" ? o.match_count : 0;
  const lines: string[] = [];
  if (count === 0) {
    lines.push(
      "The platform did not find a matching relationship for this query. Try running the full demo first so the scene contains a person, spill, and computed spatial edges.",
    );
    return lines;
  }
  lines.push(`Found **${count}** relationship${count === 1 ? "" : "s"} that match the query.`);
  if (Array.isArray(rel)) {
    for (const item of rel.slice(0, 4)) {
      if (!item || typeof item !== "object") continue;
      const r = item as Record<string, unknown>;
      const sub = r.subject as Record<string, string> | undefined;
      const obj = r.object as Record<string, string> | undefined;
      const dist = r.distance_m;
      const pred = r.predicate;
      if (sub?.concept && obj?.concept) {
        const d =
          typeof dist === "number" && !Number.isNaN(dist)
            ? `about ${dist.toFixed(2)} meters apart`
            : "close enough to satisfy the “near” rule";
        lines.push(
          `A **${sub.concept}** is **${pred ?? "related to"}** a **${obj.concept}** (${d})—this is the kind of fact the system can feed alerts or automations.`,
        );
      }
    }
  }
  return lines;
}

function RichLine({ text }: { text: string }) {
  const parts = text.split(/(\*\*[^*]+\*\*)/g);
  return (
    <>
      {parts.map((p, i) => {
        if (p.startsWith("**") && p.endsWith("**")) {
          return (
            <strong key={i} className="text-white">
              {p.slice(2, -2)}
            </strong>
          );
        }
        return <span key={i}>{p}</span>;
      })}
    </>
  );
}

function PlainList({ items }: { items: string[] }) {
  return (
    <ul className="mt-3 space-y-2 text-sm text-mist leading-relaxed">
      {items.map((t, i) => (
        <li key={i} className="flex gap-2">
          <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-accent" aria-hidden />
          <span>
            <RichLine text={t} />
          </span>
        </li>
      ))}
    </ul>
  );
}

export default function InvestorExperience() {
  const [activeStep, setActiveStep] = useState<string>(STEPS[0].id);
  const [sceneRaw, setSceneRaw] = useState<unknown>(null);
  const [spatialResult, setSpatialResult] = useState<unknown>(null);
  const [memorySnippet, setMemorySnippet] = useState<unknown>(null);
  const [dispatchPreview, setDispatchPreview] = useState<unknown>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const { entities, edges, topology } = useMemo(() => normalizeScene(sceneRaw), [sceneRaw]);

  const topologyForCanvas = useMemo(
    () =>
      topology.filter((z) => {
        const id = (z.id || "").toLowerCase();
        const lb = (z.label || "").toLowerCase();
        return !id.includes("aisle") && !lb.includes("aisle");
      }),
    [topology],
  );

  const run = useCallback(
    async (label: string, fn: () => Promise<void>) => {
      setBusy(label);
      setError(null);
      try {
        await fn();
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e));
      } finally {
        setBusy(null);
      }
    },
    [],
  );

  const refreshScene = useCallback(async () => {
    const s = await apiGet("/scene");
    setSceneRaw(s);
  }, []);

  const runFullDemo = useCallback(() => {
    run("demo", async () => {
      const gwBody = pitchEnvironmentPayload();
      const gr = await fetch(`${GW}/sync/entities`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(gwBody),
      });
      const gt = await gr.text();
      if (!gr.ok) throw new Error(gt);

      await apiPost("/perception/body", {
        gateway_id: "pitch_demo_ui",
        frame: pitchBodyFrame("pitch_resident"),
        motion_latent: false,
      });

      await refreshScene();

      const sq = new URLSearchParams({ subject: "human", predicate: "near", object: "spill" });
      const sp = await apiGet(`/spatial/query?${sq}`);
      setSpatialResult(sp);

      try {
        const mem = await apiPost("/memory/query", {
          query: "resident safety fall risk spill walker",
          top_k: 4,
        });
        setMemorySnippet(mem);
      } catch {
        setMemorySnippet({
          note: "Long-term memory is optional. When enabled on the orchestrator, semantic recall appears here.",
        });
      }

      const dr = await fetch(
        `${API}/spatial/action/dispatch?${new URLSearchParams({ intent: "caregiver_alert", priority: "high" })}`,
        { method: "POST" },
      );
      const dt = await dr.text();
      if (dr.ok) {
        setDispatchPreview(JSON.parse(dt));
      } else {
        setDispatchPreview({ note: "Dispatch was not available in this run." });
      }

      setActiveStep("reason");
    });
  }, [refreshScene, run]);

  const scrollTo = (id: string) => {
    setActiveStep(id);
    document.getElementById(`step-${id}`)?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  return (
    <div className="min-h-screen bg-void text-mist">
      <div className="mx-auto flex max-w-[1200px] flex-col gap-8 px-4 py-10 lg:flex-row lg:py-14">
        <aside className="lg:w-56 lg:shrink-0">
          <p className="text-accent text-xs font-semibold uppercase tracking-widest">PLECTO AI</p>
          <h1 className="font-display mt-2 text-2xl font-bold text-white leading-tight">Platform walkthrough</h1>
          <p className="mt-2 text-xs leading-relaxed text-mist/85">
            A linear story for non-technical audiences: from pixels to decisions.
          </p>
          <nav className="mt-6 flex flex-row flex-wrap gap-2 lg:flex-col lg:gap-1" aria-label="Walkthrough steps">
            {STEPS.map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => scrollTo(s.id)}
                className={`rounded-lg px-3 py-2 text-left text-xs font-medium transition-colors ${
                  activeStep === s.id
                    ? "bg-accent/15 text-accent ring-1 ring-accent/40"
                    : "bg-white/[0.04] text-mist hover:bg-white/[0.08] hover:text-white"
                }`}
              >
                {s.title}
              </button>
            ))}
          </nav>
          <div className="mt-8 space-y-2 border-t border-white/10 pt-6 text-xs">
            <Link href="/" className="block text-accent hover:text-accent/80">
              ← Operations console
            </Link>
            <Link href="/visualize" className="block text-mist hover:text-white">
              Graphical console
            </Link>
            <Link href="/pose-pipeline" className="block text-mist hover:text-white">
              Pose engineering lab
            </Link>
            <Link href="/wifi-densepose" className="block text-emerald-400/90 hover:text-emerald-300">
              WiFi DensePose (3D)
            </Link>
          </div>
        </aside>

        <div className="min-w-0 flex-1 space-y-10">
          <div className="rounded-2xl border border-accent/25 bg-accent/5 p-5 md:p-6">
            <p className="text-sm font-medium text-white">For your pitch</p>
            <p className="mt-2 max-w-3xl text-sm leading-relaxed text-mist">
              Click <strong className="text-accent">Run full demo</strong> once the stack is up. That loads a credible
              care-room layout, ingests a metric body frame, then runs spatial reasoning and a sample dispatch. The 3D
              twin below updates live from your orchestrator.
            </p>
            <div className="mt-4 flex flex-wrap gap-3">
              <button
                type="button"
                disabled={!!busy}
                onClick={() => runFullDemo()}
                className="rounded-lg bg-accent px-5 py-2.5 text-sm font-semibold text-void hover:bg-accent/90 disabled:opacity-50"
              >
                {busy === "demo" ? "Running…" : "Run full demo"}
              </button>
              <button
                type="button"
                disabled={!!busy}
                onClick={() => run("scene", refreshScene)}
                className="rounded-lg border border-white/15 px-4 py-2.5 text-sm font-medium text-white hover:bg-white/5 disabled:opacity-50"
              >
                Refresh 3D only
              </button>
            </div>
          </div>

          {error ? (
            <div className="rounded-xl border border-danger/40 bg-danger/10 px-4 py-3 text-sm text-danger">{error}</div>
          ) : null}

          <section id="step-perceive" className="scroll-mt-24">
            <h2 className="font-display text-lg font-semibold text-white">{STEPS[0].headline}</h2>
            <p className="mt-2 max-w-3xl text-sm leading-relaxed">{STEPS[0].copy}</p>
            <div className="mt-4 rounded-xl border border-white/10 bg-white/[0.03] px-5 py-8 text-center text-sm text-mist/80">
              Live video or RF sensing is connected per deployment. This walkthrough focuses on what the platform does
              after perception — structured scene data, not raw streams.
            </div>
          </section>

          <section id="step-twin" className="scroll-mt-24">
            <h2 className="font-display text-lg font-semibold text-white">{STEPS[1].headline}</h2>
            <p className="mt-2 max-w-3xl text-sm leading-relaxed">{STEPS[1].copy}</p>
            <div className="mt-4 h-[min(55vh,520px)] min-h-[320px] overflow-hidden rounded-xl border border-white/10 bg-[#e8eef4]">
              {entities.length || topologyForCanvas.length ? (
                <Scene3DWorldCanvas entities={entities} edges={edges} topology={topologyForCanvas} compact />
              ) : (
                <div className="flex h-full min-h-[280px] items-center justify-center px-6 text-center text-sm text-gcp-muted">
                  Run the demo or refresh to see the digital twin: zones, furniture, hazards, and spatial edges.
                </div>
              )}
            </div>
            <p className="mt-2 text-xs text-mist/70">
              Entities: {entities.length} · Edges: {edges.length} · Zones: {topologyForCanvas.length}
            </p>
          </section>

          <section id="step-pose" className="scroll-mt-24">
            <h2 className="font-display text-lg font-semibold text-white">{STEPS[2].headline}</h2>
            <p className="mt-2 max-w-3xl text-sm leading-relaxed">{STEPS[2].copy}</p>
            <PlainList
              items={[
                "After **Run full demo**, the figure shows **bones** and **joints** in the same metric frame as production perception.",
                "The **bed**, **walker**, and **cup** are simple stand-ins from the scene graph so the story is *context*, not a stick figure in empty space.",
              ]}
            />
          </section>

          <section id="step-reason" className="scroll-mt-24">
            <h2 className="font-display text-lg font-semibold text-white">{STEPS[3].headline}</h2>
            <p className="mt-2 max-w-3xl text-sm leading-relaxed">{STEPS[3].copy}</p>

            <div className="mt-6 grid gap-6 lg:grid-cols-2">
              <div className="rounded-xl border border-white/10 bg-surface/80 p-4">
                <h3 className="text-xs font-semibold uppercase tracking-wide text-accent">Spatial understanding</h3>
                <PlainList items={plainLanguageSpatial(spatialResult)} />
                {!spatialResult ? (
                  <p className="mt-3 text-xs text-mist/50">Run the full demo to populate this step.</p>
                ) : null}
              </div>
              <div className="rounded-xl border border-white/10 bg-surface/80 p-4">
                <h3 className="text-xs font-semibold uppercase tracking-wide text-accent">Memory & dispatch</h3>
                <p className="mt-2 text-xs text-mist/80">
                  Semantic memory (when enabled) retrieves policy snippets; dispatch suggests actions for downstream
                  systems.
                </p>
                {memorySnippet && typeof memorySnippet === "object" && "note" in (memorySnippet as object) ? (
                  <p className="mt-3 text-xs text-mist/70">
                    {(memorySnippet as { note?: string }).note}
                  </p>
                ) : memorySnippet ? (
                  <p className="mt-3 text-xs text-mist/70">Memory query completed.</p>
                ) : null}
                {dispatchPreview && typeof dispatchPreview === "object" && "note" in (dispatchPreview as object) ? (
                  <p className="mt-3 text-xs text-mist/70">
                    {(dispatchPreview as { note?: string }).note}
                  </p>
                ) : dispatchPreview ? (
                  <p className="mt-3 text-xs text-accent/90">Dispatch sample recorded.</p>
                ) : null}
              </div>
            </div>
          </section>

          <footer className="border-t border-white/10 pt-8 text-center text-xs text-mist/50">
            PLECTO platform walkthrough
          </footer>
        </div>
      </div>
    </div>
  );
}
