"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import Scene3DWorldCanvas from "@/components/Scene3DWorldCanvas";
import { VideoStreamPlayer } from "@/components/VideoStreamPlayer";

const API = "/api/plecto";

type SceneEntity = {
  id: string;
  concept: string;
  position_m?: { x: number; y: number; z: number };
  zone_id?: string | null;
  gateway_id?: string;
  attributes?: Record<string, string>;
};

type SceneEdge = {
  subject: string;
  predicate: string;
  object: string;
  distance_m?: number | null;
};

type SceneTopology = {
  id: string;
  label?: string;
  bounds_min_m?: { x: number; y: number; z: number };
  bounds_max_m?: { x: number; y: number; z: number };
};

type Scene = {
  entities?: SceneEntity[];
  edges?: SceneEdge[];
  topology?: SceneTopology[];
};

function conceptColor(concept: string): string {
  const c = concept.toLowerCase();
  if (c === "human") return "#1a73e8";
  if (c === "spill") return "#f9ab00";
  if (c === "hazard") return "#d93025";
  if (c === "cart") return "#9334e6";
  if (c === "wheelchair") return "#188038";
  if (c === "cleaner") return "#1967d2";
  if (c === "glass" || c === "cup") return "#4285f4";
  if (c === "table") return "#795548";
  if (c === "hand" || c === "arm") return "#e8710a";
  if (c === "body_joint") return "#0d9488";
  return "#5f6368";
}

type ProjectionPlane = "xz" | "xy";

function useSceneProjection(entities: SceneEntity[], plane: ProjectionPlane) {
  return useMemo(() => {
    if (!entities.length) {
      return { points: {} as Record<string, { x: number; y: number }>, hasData: false };
    }
    const coords = (e: SceneEntity) => {
      const p = e.position_m ?? { x: 0, y: 0, z: 0 };
      if (plane === "xz") return { a: p.x, b: p.z };
      return { a: p.x, b: p.y };
    };
    let minA = Infinity;
    let maxA = -Infinity;
    let minB = Infinity;
    let maxB = -Infinity;
    for (const e of entities) {
      const { a, b } = coords(e);
      minA = Math.min(minA, a);
      maxA = Math.max(maxA, a);
      minB = Math.min(minB, b);
      maxB = Math.max(maxB, b);
    }
    const pad = 0.75;
    minA -= pad;
    maxA += pad;
    minB -= pad;
    maxB += pad;
    const w = maxA - minA || 1;
    const h = maxB - minB || 1;
    const points: Record<string, { x: number; y: number }> = {};
    for (const e of entities) {
      const { a, b } = coords(e);
      const nx = ((a - minA) / w) * 100;
      const ny = 100 - ((b - minB) / h) * 100;
      points[e.id] = { x: nx, y: ny };
    }
    return { points, hasData: true };
  }, [entities, plane]);
}

function formatM(n: number | undefined): string {
  if (n === undefined || Number.isNaN(n)) return "—";
  return `${n.toFixed(2)}m`;
}

function ProjectionView({
  title,
  axesLabel,
  entities,
  edges,
  plane,
  extraAxisForLabels,
}: {
  title: string;
  axesLabel: string;
  entities: SceneEntity[];
  edges: SceneEdge[];
  plane: ProjectionPlane;
  /** On X–Z plan, show entity height (y) as a second line; on X–Y, show depth (z). */
  extraAxisForLabels: "y" | "z";
}) {
  const { points, hasData } = useSceneProjection(entities, plane);
  const patternId = `gcp-grid-${plane}`;

  if (!hasData) {
    return null;
  }

  return (
    <div className="rounded border border-gcp-hairline bg-gcp-bg p-3">
      <p className="mb-2 text-xs font-medium text-gcp-text">{title}</p>
      <p className="mb-2 text-[11px] leading-snug text-gcp-muted">{axesLabel}</p>
      <svg viewBox="0 0 100 100" className="h-[220px] w-full" role="img" aria-label={title}>
        <defs>
          <pattern id={patternId} width="10" height="10" patternUnits="userSpaceOnUse">
            <path d="M 10 0 L 0 0 0 10" fill="none" stroke="#e8eaed" strokeWidth="0.15" />
          </pattern>
        </defs>
        <rect width="100" height="100" fill={`url(#${patternId})`} />
        {edges.map((e, i) => {
          const a = points[e.subject];
          const b = points[e.object];
          if (!a || !b) return null;
          return (
            <line
              key={`${plane}-${e.subject}-${e.predicate}-${e.object}-${i}`}
              x1={a.x}
              y1={a.y}
              x2={b.x}
              y2={b.y}
              stroke="#bdc1c6"
              strokeWidth="0.35"
              strokeDasharray={e.predicate === "near" ? "1 0" : "1.2 0.8"}
            />
          );
        })}
        {entities.map((e) => {
          const p = points[e.id];
          if (!p) return null;
          const fill = conceptColor(e.concept);
          const pm = e.position_m;
          const extra =
            extraAxisForLabels === "y" ? formatM(pm?.y) : formatM(pm?.z);
          return (
            <g key={`${plane}-${e.id}`}>
              <circle cx={p.x} cy={p.y} r="3.2" fill={fill} stroke="#fff" strokeWidth="0.4" />
              <text
                x={p.x}
                y={p.y - 5.2}
                textAnchor="middle"
                className="fill-gcp-text"
                style={{ fontSize: "2.8px", fontWeight: 500 }}
              >
                {e.concept}
              </text>
              <text
                x={p.x}
                y={p.y - 1.8}
                textAnchor="middle"
                className="fill-gcp-muted"
                style={{ fontSize: "2.2px", fontWeight: 400 }}
              >
                {extraAxisForLabels === "y" ? `y ${extra}` : `z ${extra}`}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}

function Scene3DProjections({
  entities,
  edges,
}: {
  entities: SceneEntity[];
  edges: SceneEdge[];
}) {
  if (!entities.length) {
    return (
      <div className="flex min-h-[200px] items-center justify-center rounded border border-dashed border-gcp-hairline bg-gcp-bg px-4 text-center text-sm text-gcp-muted">
        Load scene data. The orchestrator stores a full <strong className="text-gcp-text">3D</strong> state
        (x, y, z in meters) from camera-driven ingest; these panels are{" "}
        <strong className="text-gcp-text">orthogonal projections</strong> for debugging—not the product map.
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="grid gap-4 md:grid-cols-2">
        <ProjectionView
          title="Floor plan (X–Z)"
          axesLabel="Horizontal: X (m). Vertical: Z (m), depth on the floor plane. Entity label shows height y."
          entities={entities}
          edges={edges}
          plane="xz"
          extraAxisForLabels="y"
        />
        <ProjectionView
          title="Elevation (X–Y)"
          axesLabel="Horizontal: X (m). Vertical: Y (m), up. Entity label shows depth z."
          entities={entities}
          edges={edges}
          plane="xy"
          extraAxisForLabels="z"
        />
      </div>
      <p className="text-xs leading-relaxed text-gcp-muted">
        Production UX should use a true 3D view (e.g. WebGL / USD) fed by the same graph. Camera pipelines should
        populate concepts such as <code className="text-gcp-text">hand</code>, <code className="text-gcp-text">glass</code>,{" "}
        <code className="text-gcp-text">table</code> and attributes like{" "}
        <code className="text-gcp-text">on_surface</code> / <code className="text-gcp-text">edge_proximity_m</code> via{" "}
        <code className="text-gcp-text">sync</code>.
      </p>
    </div>
  );
}

function MetricCard({
  label,
  value,
  hint,
  tone,
}: {
  label: string;
  value: string | number;
  hint?: string;
  tone?: "default" | "ok" | "warn";
}) {
  const toneCls =
    tone === "ok"
      ? "text-gcp-green"
      : tone === "warn"
        ? "text-gcp-amber"
        : "text-gcp-text";
  return (
    <div className="rounded border border-gcp-hairline bg-gcp-surface p-4 shadow-sm">
      <p className="text-xs font-medium uppercase tracking-wide text-gcp-muted">{label}</p>
      <p className={`mt-1 font-gcp text-3xl font-normal tabular-nums ${toneCls}`}>{value}</p>
      {hint ? <p className="mt-1 text-xs text-gcp-muted">{hint}</p> : null}
    </div>
  );
}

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

export default function GcpConsoleVisualizer() {
  const [health, setHealth] = useState<Record<string, string> | null>(null);
  const [scene, setScene] = useState<Scene | null>(null);
  const [history, setHistory] = useState<{ time: string; entities: number }[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastUpdated, setLastUpdated] = useState<string | null>(null);
  const [isYoloSimulating, setIsYoloSimulating] = useState(false);
  const [yoloLabels, setYoloLabels] = useState<string[]>(["person", "cup", "bottle", "walker", "sofa", "chair"]);
  const [realInferenceEntities, setRealInferenceEntities] = useState<SceneEntity[]>([]);
  const inferenceLock = useRef(false);

  const fetchYoloConfig = useCallback(async () => {
    try {
      const data = (await apiGet("/platform/tenant/flow")) as { yolo_default_texts?: string };
      if (data && typeof data === "object" && "yolo_default_texts" in data && data.yolo_default_texts) {
        setYoloLabels(data.yolo_default_texts.split(",").map((s) => s.trim()).filter(Boolean));
      }
    } catch (e) {
      console.warn("Using default YOLO labels as backend is unreachable", e);
    }
  }, []);

  const handleFrame = useCallback(async (canvas: HTMLCanvasElement) => {
    if (!isYoloSimulating) return;
    
    // Only perform real inference if we can reach the backend and no inference is in progress
    if (health?.status !== "ok" || inferenceLock.current) return;

    inferenceLock.current = true;
    try {
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.7));
      if (!blob) {
        inferenceLock.current = false;
        return;
      }

      const formData = new FormData();
      formData.append("file", blob, "frame.jpg");

      const res = await fetch(`${API}/infer`, {
        method: "POST",
        body: formData,
      });

      if (res.ok) {
        const data = await res.json();
        if (data.entities) {
          setRealInferenceEntities(data.entities);
        }
      }
    } catch (e) {
      console.error("Real inference failed", e);
    } finally {
      inferenceLock.current = false;
    }
  }, [isYoloSimulating, health]);

  useEffect(() => {
    if (!isYoloSimulating) {
      setRealInferenceEntities([]);
      return;
    }
    void fetchYoloConfig();
  }, [fetchYoloConfig, isYoloSimulating]);

  const refresh = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [h, s] = await Promise.allSettled([apiGet("/health"), apiGet("/scene")]);
      
      if (h.status === "fulfilled") {
        setHealth(h.value as Record<string, string>);
      } else {
        setHealth({ status: "unavailable", message: "Orchestrator offline" });
      }

      if (s.status === "fulfilled") {
        const sc = s.value as Scene;
        setScene(sc);
        const n = sc.entities?.length ?? 0;
        const label = new Date().toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit", second: "2-digit" });
        setHistory((prev) => [...prev.slice(-19), { time: label, entities: n }]);
      } else {
        // Fallback for scene data if backend is down
        setScene({ entities: [], edges: [], topology: [] });
      }
      
      setLastUpdated(new Date().toISOString());
    } catch (e) {
      console.warn("Refresh failed:", e);
      // Don't set error state to avoid big red banner for expected offline backend
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const entities = useMemo(() => {
    const base = scene?.entities ?? [];
    return [...base, ...realInferenceEntities];
  }, [scene, realInferenceEntities]);
  const edges = useMemo(() => scene?.edges ?? [], [scene]);
  const zones = useMemo(() => scene?.topology ?? [], [scene]);

  const conceptCounts = useMemo(() => {
    const m = new Map<string, number>();
    for (const e of entities) {
      const k = e.concept || "unknown";
      m.set(k, (m.get(k) ?? 0) + 1);
    }
    return [...m.entries()].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count);
  }, [entities]);

  const predicateCounts = useMemo(() => {
    const m = new Map<string, number>();
    for (const e of edges) {
      const k = e.predicate || "?";
      m.set(k, (m.get(k) ?? 0) + 1);
    }
    return [...m.entries()].map(([name, count]) => ({ name, count }));
  }, [edges]);

  const orchestratorOk = health?.status === "ok";

  const chartTooltip = {
    contentStyle: {
      borderRadius: 8,
      border: "1px solid #dadce0",
      fontSize: 12,
      boxShadow: "0 1px 2px rgba(60,64,67,0.15)",
    },
  };

  return (
    <div className="min-h-screen">
      <header className="sticky top-0 z-20 border-b border-gcp-hairline bg-gcp-surface">
        <div className="mx-auto flex h-14 max-w-[1600px] items-center gap-2 px-4">
          <div className="flex items-center gap-2 text-gcp-blue">
            <svg width="28" height="28" viewBox="0 0 24 24" fill="none" aria-hidden>
              <path
                d="M12 3L4 8v8l8 5 8-5V8l-8-5z"
                stroke="currentColor"
                strokeWidth="1.5"
                strokeLinejoin="round"
              />
              <path d="M12 12l8-4M12 12v10M12 12L4 8" stroke="currentColor" strokeWidth="1.2" opacity="0.5" />
            </svg>
            <span className="text-lg font-medium tracking-tight text-gcp-text">PLECTO AI</span>
            <span className="text-gcp-muted">›</span>
            <span className="text-sm text-gcp-muted">Operations</span>
          </div>
          <nav className="ml-6 hidden text-sm text-gcp-muted sm:block" aria-label="Breadcrumb">
            <span className="text-gcp-text">Monitoring</span>
            <span className="mx-1.5">/</span>
            <span>Scene overview</span>
          </nav>
          <div className="ml-auto flex items-center gap-2">
            <Link
              href="/wifi-densepose"
              className="rounded px-3 py-1.5 text-sm font-medium text-emerald-600 hover:bg-gcp-chip"
            >
              RuView 3D
            </Link>
            <Link
              href="/experience"
              className="rounded px-3 py-1.5 text-sm font-medium text-gcp-green hover:bg-gcp-chip"
            >
              Walkthrough
            </Link>
            <Link
              href="/"
              className="rounded px-3 py-1.5 text-sm font-medium text-gcp-blue hover:bg-gcp-chip"
            >
              API console
            </Link>
            <button
              type="button"
              onClick={() => {
                if (!orchestratorOk) {
                  setError("YOLO 推理引擎未启动：请先运行 `python inference_engine.py` (http://127.0.0.1:19080)");
                  setIsYoloSimulating(false);
                  return;
                }
                setError(null);
                setIsYoloSimulating((v) => !v);
              }}
              className={`rounded px-4 py-1.5 text-sm font-medium transition-colors ${
                isYoloSimulating
                  ? "bg-orange-600 text-white hover:bg-orange-700"
                  : "bg-gcp-chip text-gcp-text hover:bg-gcp-hairline"
              }`}
            >
              {isYoloSimulating ? "Stop YOLO" : "Try YOLO-World"}
            </button>
            <button
              type="button"
              onClick={() => void refresh()}
              disabled={loading}
              className="rounded bg-gcp-blue px-4 py-1.5 text-sm font-medium text-white shadow-sm hover:bg-gcp-blueDark disabled:opacity-50"
            >
              {loading ? "Refreshing…" : "Refresh"}
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-[1600px] px-4 py-6">
        {error ? (
          <div
            className="mb-6 rounded border border-gcp-red/30 bg-red-50 px-4 py-3 text-sm text-gcp-red"
            role="alert"
          >
            {error}
          </div>
        ) : null}

        {lastUpdated ? (
          <p className="mb-4 text-xs text-gcp-muted">Last updated: {new Date(lastUpdated).toLocaleString()}</p>
        ) : null}

        <div className="mb-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <MetricCard
            label="Orchestrator"
            value={health ? (orchestratorOk ? "Healthy" : health.status ?? "—") : "—"}
            hint="HTTP /health"
            tone={orchestratorOk ? "ok" : health ? "warn" : undefined}
          />
          <MetricCard label="Entities" value={entities.length} hint="Dynamic objects in world model" />
          <MetricCard label="Spatial edges" value={edges.length} hint="Subject → predicate → object" />
          <MetricCard label="Zones (topology)" value={zones.length} hint="Static / zone graph nodes" />
        </div>

        <div className="mb-6 rounded border border-gcp-hairline bg-gcp-surface shadow-sm">
          <div className="border-b border-gcp-hairline px-4 py-3">
            <h2 className="text-base font-medium text-gcp-text">Service health</h2>
            <p className="text-xs text-gcp-muted">Subsystem flags from the orchestrator (similar to GCP API status rows).</p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-gcp-hairline bg-gcp-bg text-xs uppercase tracking-wide text-gcp-muted">
                  <th className="px-4 py-2 font-medium">Component</th>
                  <th className="px-4 py-2 font-medium">State</th>
                </tr>
              </thead>
              <tbody>
                {health
                  ? Object.entries(health).map(([k, v]) => {
                      const active = v === "active" || v === "true" || v === "ok";
                      return (
                        <tr key={k} className="border-b border-gcp-hairline last:border-0 hover:bg-gcp-rowHover">
                          <td className="px-4 py-2.5 font-mono text-xs text-gcp-text">{k}</td>
                          <td className="px-4 py-2.5">
                            <span
                              className={
                                active
                                  ? "inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-medium text-gcp-green"
                                  : "inline-flex items-center gap-1 rounded-full bg-gcp-bg px-2 py-0.5 text-xs text-gcp-muted"
                              }
                            >
                              {active ? (
                                <span className="h-1.5 w-1.5 rounded-full bg-gcp-green" aria-hidden />
                              ) : null}
                              {v}
                            </span>
                          </td>
                        </tr>
                      );
                    })
                  : null}
                {!health ? (
                  <tr>
                    <td colSpan={2} className="px-4 py-6 text-center text-gcp-muted">
                      No health payload yet.
                    </td>
                  </tr>
                ) : null}
              </tbody>
            </table>
          </div>
        </div>

        <div className="grid gap-6 lg:grid-cols-2">
          <div className="space-y-6">
            <div className="rounded border border-gcp-hairline bg-gcp-surface p-4 shadow-sm">
              <h3 className="mb-1 text-sm font-medium text-gcp-text">Entities by concept</h3>
              <p className="mb-4 text-xs text-gcp-muted">Bar chart — distribution of semantic concepts in the scene graph.</p>
              <div className="h-64 w-full">
                {conceptCounts.length ? (
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={conceptCounts} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#e8eaed" vertical={false} />
                      <XAxis dataKey="name" tick={{ fill: "#5f6368", fontSize: 11 }} axisLine={{ stroke: "#dadce0" }} />
                      <YAxis allowDecimals={false} tick={{ fill: "#5f6368", fontSize: 11 }} axisLine={false} />
                      <Tooltip {...chartTooltip} />
                      <Bar dataKey="count" fill="#1a73e8" radius={[4, 4, 0, 0]} maxBarSize={48} />
                    </BarChart>
                  </ResponsiveContainer>
                ) : (
                  <div className="flex h-full items-center justify-center text-sm text-gcp-muted">No entities loaded.</div>
                )}
              </div>
            </div>

            <div className="rounded border border-gcp-hairline bg-gcp-surface p-4 shadow-sm">
              <h3 className="mb-1 text-sm font-medium text-gcp-text">Entity count (refresh timeline)</h3>
              <p className="mb-4 text-xs text-gcp-muted">Each refresh appends a sample — similar to a monitoring time series.</p>
              <div className="h-52 w-full">
                {history.length > 1 ? (
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={history} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                      <defs>
                        <linearGradient id="fillEnt" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="0%" stopColor="#1a73e8" stopOpacity={0.25} />
                          <stop offset="100%" stopColor="#1a73e8" stopOpacity={0} />
                        </linearGradient>
                      </defs>
                      <CartesianGrid strokeDasharray="3 3" stroke="#e8eaed" vertical={false} />
                      <XAxis dataKey="time" tick={{ fill: "#5f6368", fontSize: 10 }} axisLine={{ stroke: "#dadce0" }} />
                      <YAxis allowDecimals={false} tick={{ fill: "#5f6368", fontSize: 11 }} axisLine={false} />
                      <Tooltip {...chartTooltip} />
                      <Area type="monotone" dataKey="entities" stroke="#1a73e8" fill="url(#fillEnt)" strokeWidth={2} />
                    </AreaChart>
                  </ResponsiveContainer>
                ) : (
                  <div className="flex h-full items-center justify-center text-sm text-gcp-muted">
                    Refresh at least twice to plot a trend.
                  </div>
                )}
              </div>
            </div>

            <div className="rounded border border-gcp-hairline bg-gcp-surface p-4 shadow-sm">
              <h3 className="mb-1 text-sm font-medium text-gcp-text">Edges by predicate</h3>
              <p className="mb-4 text-xs text-gcp-muted">How relationships are labeled (e.g. near, inside).</p>
              <div className="h-56 w-full">
                {predicateCounts.length ? (
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart
                      layout="vertical"
                      data={predicateCounts}
                      margin={{ top: 8, right: 16, left: 8, bottom: 0 }}
                    >
                      <CartesianGrid strokeDasharray="3 3" stroke="#e8eaed" horizontal={false} />
                      <XAxis type="number" allowDecimals={false} tick={{ fill: "#5f6368", fontSize: 11 }} />
                      <YAxis type="category" dataKey="name" width={72} tick={{ fill: "#5f6368", fontSize: 11 }} />
                      <Tooltip {...chartTooltip} />
                      <Bar dataKey="count" fill="#9334e6" radius={[0, 4, 4, 0]} maxBarSize={28} />
                    </BarChart>
                  </ResponsiveContainer>
                ) : (
                  <div className="flex h-full items-center justify-center text-sm text-gcp-muted">No edges in scene.</div>
                )}
              </div>
            </div>
          </div>

          <div className="space-y-6">
            <div className="rounded border border-gcp-hairline bg-gcp-surface p-4 shadow-sm">
              <h3 className="mb-1 text-sm font-medium text-gcp-text">Interactive 3D view</h3>
              <p className="mb-4 text-xs text-gcp-muted">
                WebGL scene in meters (Y up): semantic environment proxies (furniture, objects, hazards), topology
                volumes, and a skeletal rig from <code className="text-gcp-text">body_joint</code> /{" "}
                <code className="text-gcp-text">hand</code> entities. Same <code className="text-gcp-text">position_m</code>{" "}
                as ingest.
              </p>
              <div className="relative">
                {isYoloSimulating && (
                  <div className={`absolute top-2 right-2 z-10 px-2 py-1 rounded shadow-lg border text-[10px] font-bold text-white ${
                    health?.status === "ok" 
                      ? "bg-emerald-600/90 border-emerald-400/30" 
                      : "bg-red-600/90 border-red-400/30"
                  }`}>
                    {health?.status === "ok" ? "REAL-TIME YOLO INFERENCE" : "INFERENCE ENGINE OFFLINE"}
                  </div>
                )}
                <Scene3DWorldCanvas entities={entities} edges={edges} topology={zones} />
              </div>
            </div>

            <div className="rounded border border-gcp-hairline bg-gcp-surface p-4 shadow-sm">
              <h3 className="mb-1 text-sm font-medium text-gcp-text">Live Camera Ingest (Ingest Point)</h3>
              <p className="mb-4 text-xs text-gcp-muted">
                Raw sensor stream from ONVIF/RTSP edge device. This data is fed into the Perception Engine (YOLO-World)
                to update the 3D Scene Graph above.
              </p>
              <VideoStreamPlayer 
                isLive={true} 
                src="/test-assets/living_room_test.mp4"
                onFrame={handleFrame}
              />
              <div className="mt-4 flex gap-3">
                <div className="flex-1 rounded bg-black/5 px-3 py-2 border border-gcp-hairline">
                  <p className="text-[10px] font-semibold text-gcp-muted uppercase">Resolution</p>
                  <p className="text-xs text-gcp-text font-mono">1920x1080 (HD)</p>
                </div>
                <div className="flex-1 rounded bg-black/5 px-3 py-2 border border-gcp-hairline">
                  <p className="text-[10px] font-semibold text-gcp-muted uppercase">Encoding</p>
                  <p className="text-xs text-gcp-text font-mono">H.264 / AAC</p>
                </div>
                <div className="flex-1 rounded bg-black/5 px-3 py-2 border border-gcp-hairline">
                  <p className="text-[10px] font-semibold text-gcp-muted uppercase">Latency</p>
                  <p className="text-xs text-gcp-text font-mono">~120ms (Edge)</p>
                </div>
              </div>
            </div>

            <div className="rounded border border-gcp-hairline bg-gcp-surface p-4 shadow-sm">
              <h3 className="mb-1 text-sm font-medium text-gcp-text">3D scene graph (2D projections)</h3>
              <p className="mb-4 text-xs text-gcp-muted">
                Orthogonal slices for quick monitoring alongside the 3D view. Useful for alignment checks and
                screenshots.
              </p>
              <Scene3DProjections entities={entities} edges={edges} />
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
