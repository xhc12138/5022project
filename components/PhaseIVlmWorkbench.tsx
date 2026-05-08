"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { useCallback, useEffect, useMemo, useState } from "react";

const API = "/api/plecto";
const DEMO_SUBJECT = "p101";
const DEMO_ACTIVITY = "Cook.Cut";

/* ---- types ---- */

type VlmFrameResult = {
  scene_id: string;
  room_id?: string;
  camera_id: string;
  camera_path: string;
  video_name: string;
  frame_index: number;
  sample_index: number;
  caption: string;
  caption_model: string;
  caption_usage: { prompt_tokens: number; completion_tokens: number; total_tokens: number };
  caption_duration_sec: number;
  preview_data_url: string | null;
  timestamp_unix_ms: number;
  subject_key?: string;
  activity_name?: string;
  session_id?: string;
  ambient_summary?: Record<string, unknown>;
};

type VlmSummary = {
  scene_overview?: string;
  risk_assessment?: { level?: string; confidence?: string; summary?: string } | string;
  recommended_actions?: string[];
  human_review_points?: string[];
  semantic_labels?: {
    state_label?: string;
    occupancy?: string;
    person_count?: number;
    posture_tags?: string[];
    activity_tags?: string[];
    object_tags?: string[];
    spatial_tags?: string[];
    risk_tags?: string[];
  };
  entities?: {
    id: string;
    label: string;
    entity_type: string;
    count?: number;
    attributes?: Record<string, unknown>;
  }[];
  relations?: {
    source_id: string;
    predicate: string;
    target_id: string;
    attributes?: Record<string, unknown>;
  }[];
  state_machine_hints?: string[];
  automation_candidates?: { name?: string; description?: string; confidence?: string }[];
  _model?: string;
  _caption_count?: number;
  _camera_count?: number;
  raw?: string;
  parse_error?: boolean;
  error?: string;
};

type TemporalSnapshot = {
  snapshot_id?: string;
  room_id?: string;
  subject_key?: string;
  activity_names?: string[];
  scene_id?: string;
  gateway_id?: string;
  snapshot_unix_ms?: number;
  pipeline?: string;
  state_label?: string;
  state_signature?: string;
  summary_text?: string;
  scene_overview?: string;
  semantic_labels?: {
    state_label?: string;
    occupancy?: string;
    person_count?: number;
    posture_tags?: string[];
    activity_tags?: string[];
    object_tags?: string[];
    spatial_tags?: string[];
    risk_tags?: string[];
  };
  risk_assessment?: { level?: string; confidence?: string; summary?: string };
  ambient_summary?: Record<string, unknown>;
  entities?: {
    id: string;
    label: string;
    entity_type: string;
    count?: number;
    attributes?: Record<string, unknown>;
  }[];
  relations?: {
    source_id: string;
    predicate: string;
    target_id: string;
    attributes?: Record<string, unknown>;
  }[];
  recommended_actions?: string[];
  human_review_points?: string[];
  state_machine_hints?: string[];
  automation_candidates?: { name?: string; description?: string; confidence?: string }[];
};

type SnapshotListResponse = {
  tenant_id?: string;
  site_id?: string;
  room_id?: string | null;
  subject_key?: string | null;
  activity_name?: string | null;
  snapshots?: TemporalSnapshot[];
};

type TemporalPatternRow = {
  motif?: string;
  count?: number;
  support?: number;
};

type TransitionRule = {
  from_signature?: string;
  from_state_label?: string;
  to_signature?: string;
  to_state_label?: string;
  count?: number;
  confidence?: number;
  support?: number;
};

type EvolutionRule = {
  from_state_label?: string;
  to_state_label?: string;
  count?: number;
  added_motifs?: string[];
  removed_motifs?: string[];
};

type RoutineBucket = {
  daypart?: string;
  state_signature?: string;
  state_label?: string;
  count?: number;
  support?: number;
};

type TemporalDashboard = {
  snapshot_count?: number;
  subject_keys?: string[];
  latest_snapshot?: TemporalSnapshot | null;
  frequent_states?: { state_signature?: string; state_label?: string; count?: number; support?: number }[];
  frequent_entity_motifs?: TemporalPatternRow[];
  frequent_relation_motifs?: TemporalPatternRow[];
  transition_rules?: TransitionRule[];
  evolution_rules?: EvolutionRule[];
  routine_buckets?: RoutineBucket[];
  automation_rules?: {
    subject_key?: string | null;
    daypart?: string;
    temperature_bucket?: string;
    state_label?: string;
    action_name?: string;
    count?: number;
    confidence?: number;
    support?: number;
    description?: string;
  }[];
  predicted_actions_for_latest?: {
    subject_key?: string | null;
    daypart?: string;
    temperature_bucket?: string;
    state_label?: string;
    action_name?: string;
    count?: number;
    confidence?: number;
    support?: number;
    description?: string;
  }[];
};

type VlmStatus = {
  configured?: boolean;
  status?: string;
  pipeline?: string;
  vlm_model?: string;
  summariser_model?: string;
  video_root?: string;
  video_file_count?: number;
  sample_interval_sec?: number;
  vlm_frames?: VlmFrameResult[];
  vlm_summary?: VlmSummary | null;
  catalog?: { scene_id: string; camera_id: string; camera_path: string; video_name: string }[];
  updated_at_unix_ms?: number;
  latest_summary_frame_count?: number;
  platform_push?: {
    enabled?: boolean;
    status?: string;
    request_duration_sec?: number;
    error?: string;
    response?: {
      snapshot_id?: string;
      state_signature?: string;
      state_label?: string;
      episodic_event_id?: string;
    };
  };
  error?: string;
  detail?: string;
};

/* ---- helpers ---- */

async function apiGet<T>(path: string): Promise<T> {
  const res = await fetch(`${API}${path}`, { cache: "no-store" });
  if (!res.ok) throw new Error(await res.text());
  return (await res.json()) as T;
}

function tsLabel(ts?: number): string {
  if (!ts) return "n/a";
  return new Date(ts).toLocaleString();
}

function riskSummary(risk?: VlmSummary["risk_assessment"] | TemporalSnapshot["risk_assessment"]): string {
  if (!risk) return "—";
  if (typeof risk === "string") return risk;
  const level = risk.level || "unknown";
  const confidence = risk.confidence || "medium";
  const summary = risk.summary || "No narrative summary.";
  return `${summary} (level=${level}, confidence=${confidence})`;
}

function shortPct(v?: number): string {
  if (typeof v !== "number" || Number.isNaN(v)) return "—";
  return `${(v * 100).toFixed(1)}%`;
}

function displayValue(value: unknown): string {
  if (value === null || value === undefined || value === "") return "—";
  return String(value);
}

function ExpandBlock({
  title,
  children,
  defaultOpen = false,
}: {
  title: string;
  children: ReactNode;
  defaultOpen?: boolean;
}) {
  return (
    <details
      open={defaultOpen}
      className="group rounded-2xl border border-gcp-hairline bg-white/85 shadow-sm"
    >
      <summary className="cursor-pointer list-none px-4 py-3 text-sm font-medium text-gcp-text">
        <span className="inline-flex items-center gap-2">
          <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-gcp-chip text-xs text-gcp-muted">
            {defaultOpen ? "−" : "+"}
          </span>
          {title}
        </span>
      </summary>
      <div className="border-t border-gcp-hairline px-4 py-4">{children}</div>
    </details>
  );
}

function CollapsiblePreviewCard({
  title,
  preview,
  children,
  defaultOpen = false,
}: {
  title: string;
  preview?: string;
  children: ReactNode;
  defaultOpen?: boolean;
}) {
  return (
    <details
      open={defaultOpen}
      className="group overflow-hidden rounded-2xl border border-gcp-hairline bg-gcp-chip"
    >
      <summary className="flex cursor-pointer list-none items-center gap-3 px-4 py-3">
        <span className="inline-flex h-5 w-5 flex-none items-center justify-center rounded-full bg-white text-xs text-gcp-muted">
          <span className="group-open:hidden">+</span>
          <span className="hidden group-open:inline">−</span>
        </span>
        <div className="min-w-0 flex-1 text-sm">
          <span className="font-medium text-gcp-text">{title}</span>
          <span className="mx-2 text-gcp-muted">·</span>
          <span className="block truncate text-gcp-muted sm:inline">{preview || "Click to expand."}</span>
        </div>
      </summary>
      <div className="border-t border-gcp-hairline bg-white/65 px-4 py-4">{children}</div>
    </details>
  );
}

function normalizeLabel(text?: string): string {
  return (text || "").toLowerCase().trim();
}

/* ---- component ---- */

export default function PhaseIVlmWorkbench() {
  const [status, setStatus] = useState<VlmStatus | null>(null);
  const [dashboard, setDashboard] = useState<TemporalDashboard | null>(null);
  const [snapshots, setSnapshots] = useState<TemporalSnapshot[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [selectedCamera, setSelectedCamera] = useState<string>("");
  const [selectedFrame, setSelectedFrame] = useState<string | null>(null);
  const [selectedEntityId, setSelectedEntityId] = useState<string>("");

  const refresh = useCallback(async () => {
    setRefreshing(true);
    setError(null);
    try {
      const s = await apiGet<VlmStatus>("/platform/phase1/vlm/status");
      const snapshotsPath = `/reasoning/temporal-graph/snapshots?subject_key=${encodeURIComponent(DEMO_SUBJECT)}&activity_name=${encodeURIComponent(DEMO_ACTIVITY)}&limit=200`;
      const snapResp = await apiGet<SnapshotListResponse>(snapshotsPath).catch(() => null);
      const snapRows = snapResp?.snapshots || [];
      const dashboardPath = `/reasoning/temporal-graph/dashboard?subject_key=${encodeURIComponent(DEMO_SUBJECT)}&activity_name=${encodeURIComponent(DEMO_ACTIVITY)}&limit=120&pattern_limit=8`;
      const d = await apiGet<TemporalDashboard>(dashboardPath).catch(() => null);
      setStatus(s);
      setDashboard(d);
      setSnapshots(snapRows);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
    const id = setInterval(() => void refresh(), 5000);
    return () => clearInterval(id);
  }, [refresh]);

  useEffect(() => {
    setSelectedEntityId("");
  }, [dashboard?.latest_snapshot?.snapshot_id]);

  const cameras = useMemo(() => {
    const set = new Set<string>();
    for (const f of status?.vlm_frames ?? []) {
      if (f.camera_id) set.add(f.camera_id);
    }
    return [...set].sort();
  }, [status]);

  const filteredFrames = useMemo(() => {
    let frames = status?.vlm_frames ?? [];
    if (selectedCamera) frames = frames.filter((f) => f.camera_id === selectedCamera);
    return frames;
  }, [status, selectedCamera]);

  const activeFrame = selectedFrame != null
    ? filteredFrames.find((f) => `${f.camera_id}:${f.sample_index}:${f.frame_index}` === selectedFrame) ?? filteredFrames[0]
    : filteredFrames[0];

  const cameraList = useMemo(() => {
    const list: { camera_id: string; count: number }[] = [];
    for (const cam of cameras) {
      list.push({ camera_id: cam, count: (status?.vlm_frames ?? []).filter((f) => f.camera_id === cam).length });
    }
    return list;
  }, [cameras, status]);

  const totalTokens = useMemo(() => {
    let prompt = 0, completion = 0, total = 0;
    for (const f of status?.vlm_frames ?? []) {
      prompt += f.caption_usage?.prompt_tokens ?? 0;
      completion += f.caption_usage?.completion_tokens ?? 0;
      total += f.caption_usage?.total_tokens ?? 0;
    }
    return { prompt, completion, total };
  }, [status]);

  const latestSnapshot = dashboard?.latest_snapshot || snapshots[snapshots.length - 1];
  const semanticLabels = latestSnapshot?.semantic_labels || status?.vlm_summary?.semantic_labels;
  const graphEntities = latestSnapshot?.entities || [];
  const personEntity = graphEntities.find((entity) => normalizeLabel(entity.entity_type) === "person");
  const zoneEntity =
    graphEntities.find((entity) => normalizeLabel(entity.entity_type) === "zone") ||
    graphEntities.find((entity) => normalizeLabel(entity.label).includes("counter area"));
  const objectEntities = graphEntities.filter((entity) => normalizeLabel(entity.entity_type) === "object");
  const preferredFocus =
    objectEntities.find((entity) => normalizeLabel(entity.label).includes("cutting board")) ||
    objectEntities.find((entity) => normalizeLabel(entity.label).includes("knife")) ||
    objectEntities[0] ||
    graphEntities[0];
  const focusedEntityId = selectedEntityId || preferredFocus?.id || "";
  const focusedEntity = graphEntities.find((entity) => entity.id === focusedEntityId) || preferredFocus;
  const focusedRelations = (latestSnapshot?.relations || []).filter(
    (rel) => rel.source_id === focusedEntityId || rel.target_id === focusedEntityId
  );
  const predictiveObjects = useMemo(() => {
    const focused = normalizeLabel(focusedEntity?.label);
    const desired = focused.includes("cutting board") || focused.includes("knife")
      ? ["stove", "pot", "sink", "dish rack"]
      : focused.includes("stove") || focused.includes("pot")
        ? ["sink", "dish rack", "trash can"]
        : ["knife", "cutting board", "stove", "pot"];
    const picked = desired
      .map((name) => objectEntities.find((entity) => normalizeLabel(entity.label).includes(name)))
      .filter(Boolean) as typeof objectEntities;
    const fallback = objectEntities.filter((entity) => entity.id !== focusedEntity?.id).slice(0, 4);
    return (picked.length ? picked : fallback).slice(0, 4);
  }, [objectEntities, focusedEntity]);
  const subjectKey = DEMO_SUBJECT;
  const activityName = DEMO_ACTIVITY;
  const sessionId = (status?.vlm_frames || []).map((f) => f.session_id).find(Boolean);
  const ambientSummary = (activeFrame?.ambient_summary || latestSnapshot?.ambient_summary || {}) as Record<string, unknown>;
  const snapshotJson = useMemo(() => JSON.stringify(latestSnapshot || {}, null, 2), [latestSnapshot]);

  return (
    <div className="min-h-screen bg-gcp-bg text-gcp-text">
      {/* Header */}
      <header className="sticky top-0 z-20 border-b border-gcp-hairline bg-gcp-surface">
        <div className="mx-auto flex h-14 max-w-[1600px] items-center gap-3 px-4">
          <div className="text-lg font-medium tracking-tight">PLECTO AI</div>
          <span className="text-gcp-muted">/</span>
          <span className="text-sm text-gcp-muted">Phase I VLM · Cook.Cut Showcase</span>
          <div className="ml-auto flex items-center gap-2">
            <select
              value={selectedCamera}
              onChange={(e) => { setSelectedCamera(e.target.value); setSelectedFrame(null); }}
              className="rounded border border-gcp-hairline bg-white px-3 py-1.5 text-sm text-gcp-text"
            >
              <option value="">All cameras</option>
              {cameraList.map((c) => (
                <option key={c.camera_id} value={c.camera_id}>{c.camera_id} ({c.count})</option>
              ))}
            </select>
            <Link href="/phase-i" className="rounded px-3 py-1.5 text-sm text-gcp-blue hover:bg-gcp-chip">
              YOLO Mode
            </Link>
            <button
              type="button"
              onClick={() => void refresh()}
              disabled={refreshing}
              className="rounded bg-gcp-blue px-4 py-1.5 text-sm font-medium text-white hover:bg-gcp-blueDark disabled:opacity-50"
            >
              {refreshing ? "Refreshing..." : "Refresh"}
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto flex max-w-[1600px] flex-col gap-6 px-4 py-6">
        {error ? (
          <div className="rounded-2xl border border-gcp-red/20 bg-red-50 px-4 py-3 text-sm text-gcp-red">{error}</div>
        ) : null}

        <section className="overflow-hidden rounded-[28px] border border-gcp-hairline bg-white shadow-sm">
          <div className="grid gap-6 bg-[linear-gradient(135deg,#f8fbff_0%,#eef5ff_45%,#ffffff_100%)] px-6 py-6 lg:grid-cols-[1.3fr_1fr]">
            <div className="space-y-4">
              <div className="inline-flex items-center gap-2 rounded-full bg-gcp-blue/10 px-3 py-1 text-xs font-medium uppercase tracking-[0.2em] text-gcp-blue">
                Interactive Demo
              </div>
              <div>
                <h1 className="text-3xl font-semibold tracking-tight text-gcp-text lg:text-4xl">
                  Indoor Scene Understanding to Proactive Home Automation
                </h1>
                <p className="mt-3 max-w-3xl text-sm leading-6 text-gcp-muted lg:text-base">
                  This page walks through the full pipeline: raw indoor image sequences, detailed VLM perception,
                  semantic compression, platform-side graph state construction, and the automation suggestions
                  inferred from learned temporal patterns.
                </p>
              </div>
              <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                <div className="rounded-2xl border border-gcp-hairline bg-white px-4 py-3">
                  <div className="text-[11px] uppercase tracking-wide text-gcp-muted">Subject</div>
                  <div className="mt-1 text-base font-semibold text-gcp-text">{subjectKey || "—"}</div>
                </div>
                <div className="rounded-2xl border border-gcp-hairline bg-white px-4 py-3">
                  <div className="text-[11px] uppercase tracking-wide text-gcp-muted">Activity</div>
                  <div className="mt-1 text-base font-semibold text-gcp-text">{activityName || "—"}</div>
                </div>
                <div className="rounded-2xl border border-gcp-hairline bg-white px-4 py-3">
                  <div className="text-[11px] uppercase tracking-wide text-gcp-muted">Frames In Current Run</div>
                  <div className="mt-1 text-base font-semibold text-gcp-text">{status?.vlm_frames?.length ?? 0}</div>
                </div>
                <div className="rounded-2xl border border-gcp-hairline bg-white px-4 py-3">
                  <div className="text-[11px] uppercase tracking-wide text-gcp-muted">Automation Suggestions</div>
                  <div className="mt-1 text-base font-semibold text-gcp-text">{dashboard?.predicted_actions_for_latest?.length ?? 0}</div>
                </div>
              </div>
            </div>

            <div className="rounded-[24px] border border-gcp-hairline bg-white/85 p-5">
              <div className="text-sm font-semibold text-gcp-text">What each stage contributes</div>
              <div className="mt-4 grid gap-3">
                {[
                  ["1", "Raw Indoor Scene Data", "Sequential images from the YouHome dataset are used as realistic room-event examples."],
                  ["2", "Detailed VLM Semantics", "Local Qwen3-VL produces dense, frame-level semantic descriptions for each image."],
                  ["3", "Compact Scene Semantics", "Multi-frame observations are compressed into machine-consumable scene state."],
                  ["4", "Platform Graph + Automation", "Temporal graph snapshots, behavior transitions, and proactive suggestions are derived downstream."],
                ].map(([step, title, desc]) => (
                  <div key={step} className="grid grid-cols-[32px_1fr] gap-3 rounded-2xl border border-gcp-hairline bg-gcp-chip px-3 py-3">
                    <div className="flex h-8 w-8 items-center justify-center rounded-full bg-gcp-blue text-sm font-semibold text-white">{step}</div>
                    <div>
                      <div className="text-sm font-medium text-gcp-text">{title}</div>
                      <div className="mt-1 text-xs leading-5 text-gcp-muted">{desc}</div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </section>

        <section className="space-y-6">
          <div className="grid items-start gap-6 xl:grid-cols-[1.08fr_0.92fr]">
            <div className="space-y-6">
              <div className="overflow-hidden rounded-[28px] border border-gcp-hairline bg-white shadow-sm">
                <div className="border-b border-gcp-hairline px-6 py-4">
                  <div className="text-[11px] uppercase tracking-wide text-gcp-muted">Step 1</div>
                  <h2 className="mt-1 text-2xl font-semibold tracking-tight text-gcp-text">Original Indoor Scene Data</h2>
                  <p className="mt-2 text-sm text-gcp-muted">
                    Continuous image frames are used directly from the YouHome session. No re-sampling is applied in image-sequence mode.
                  </p>
                </div>

                <div className="grid gap-6 p-6 lg:grid-cols-[1.1fr_0.9fr]">
                  <div className="overflow-hidden rounded-2xl border border-gcp-hairline bg-black">
                    <div className="aspect-video">
                      {activeFrame?.preview_data_url ? (
                        <img
                          src={activeFrame.preview_data_url}
                          alt={`Frame ${activeFrame.frame_index}`}
                          className="h-full w-full object-contain"
                        />
                      ) : (
                        <div className="flex h-full items-center justify-center px-6 text-center text-sm text-zinc-400">
                          {status?.vlm_frames?.length ? "Select a frame to inspect." : "No frames available yet."}
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="space-y-3">
                    <div className="rounded-2xl border border-gcp-hairline bg-gcp-chip px-4 py-3">
                      <div className="text-[11px] uppercase tracking-wide text-gcp-muted">Session Metadata</div>
                      <div className="mt-2 grid gap-2 text-sm text-gcp-text">
                        <div>Subject: <span className="font-medium">{subjectKey || "—"}</span></div>
                        <div>Activity: <span className="font-medium">{activityName || "—"}</span></div>
                        <div>Camera / Session: <span className="font-medium">{activeFrame?.camera_id || "—"} / {sessionId || activeFrame?.session_id || "—"}</span></div>
                        <div>Pipeline: <span className="font-medium">{status?.pipeline || "—"}</span></div>
                        <div>Last update: <span className="font-medium">{tsLabel(status?.updated_at_unix_ms)}</span></div>
                      </div>
                    </div>

                    <div className="rounded-2xl border border-gcp-hairline bg-gcp-chip px-4 py-3">
                      <div className="text-[11px] uppercase tracking-wide text-gcp-muted">Ambient Context</div>
                      <div className="mt-2 grid grid-cols-2 gap-2 text-xs text-gcp-text">
                        <div>Temp avg: {displayValue(ambientSummary.temperature_avg)}</div>
                        <div>Humidity avg: {displayValue(ambientSummary.humidity_avg)}</div>
                        <div>Lux avg: {displayValue(ambientSummary.lux_avg)}</div>
                        <div>Motion events: {displayValue(ambientSummary.motion_event_count)}</div>
                      </div>
                    </div>

                    <div className="rounded-2xl border border-gcp-hairline bg-gcp-chip px-4 py-3">
                      <div className="text-[11px] uppercase tracking-wide text-gcp-muted">Run Metrics</div>
                      <div className="mt-2 grid grid-cols-2 gap-2 text-xs text-gcp-text">
                        <div>Frames analyzed: {status?.vlm_frames?.length ?? 0}</div>
                        <div>Temporal snapshots: {dashboard?.snapshot_count ?? 0}</div>
                        <div>Total tokens: {totalTokens.total.toLocaleString()}</div>
                        <div>Platform ingest: {(status?.platform_push?.status || "idle").toUpperCase()}</div>
                      </div>
                    </div>
                  </div>
                </div>

                <div className="border-t border-gcp-hairline px-6 py-4">
                  <div className="text-[11px] uppercase tracking-wide text-gcp-muted">Frame Sequence</div>
                  <div className="mt-3 flex flex-wrap gap-2">
                    {filteredFrames.length === 0 && <span className="text-sm text-gcp-muted">No frames.</span>}
                    {filteredFrames.map((f) => (
                      <button
                        key={`${f.camera_id}:${f.sample_index}:${f.frame_index}`}
                        type="button"
                        onClick={() => setSelectedFrame(`${f.camera_id}:${f.sample_index}:${f.frame_index}`)}
                        className={`rounded-2xl border px-3 py-2 text-left text-xs transition-colors ${
                          activeFrame?.camera_id === f.camera_id &&
                          activeFrame?.sample_index === f.sample_index &&
                          activeFrame?.frame_index === f.frame_index
                            ? "border-gcp-blue bg-gcp-blue/10 text-gcp-blue"
                            : "border-gcp-hairline bg-white text-gcp-muted hover:border-gcp-blue/50"
                        }`}
                      >
                        <div className="font-medium">Frame {f.frame_index}</div>
                        <div className="mt-1 opacity-70">{f.camera_id} · {tsLabel(f.timestamp_unix_ms)}</div>
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <ExpandBlock title="Step 1A — Detailed VLM Output (click to expand)" defaultOpen={false}>
                <div className="space-y-4">
                  <div className="rounded-2xl border border-gcp-hairline bg-gcp-chip px-4 py-3 text-sm text-gcp-text">
                    <div className="text-[11px] uppercase tracking-wide text-gcp-muted">Active Frame Summary</div>
                    <div className="mt-2 whitespace-pre-wrap leading-7">{activeFrame?.caption || "No caption available."}</div>
                  </div>
                  <div className="grid gap-3 sm:grid-cols-3">
                    <div className="rounded-2xl border border-gcp-hairline bg-white px-4 py-3">
                      <div className="text-[11px] uppercase tracking-wide text-gcp-muted">Caption Model</div>
                      <div className="mt-1 text-sm font-medium text-gcp-text">{activeFrame?.caption_model || "—"}</div>
                    </div>
                    <div className="rounded-2xl border border-gcp-hairline bg-white px-4 py-3">
                      <div className="text-[11px] uppercase tracking-wide text-gcp-muted">Latency</div>
                      <div className="mt-1 text-sm font-medium text-gcp-text">{activeFrame?.caption_duration_sec ?? "—"}s</div>
                    </div>
                    <div className="rounded-2xl border border-gcp-hairline bg-white px-4 py-3">
                      <div className="text-[11px] uppercase tracking-wide text-gcp-muted">Tokens</div>
                      <div className="mt-1 text-sm font-medium text-gcp-text">{activeFrame?.caption_usage?.total_tokens ?? "—"}</div>
                    </div>
                  </div>
                </div>
              </ExpandBlock>
            </div>

            <div className="space-y-6">
              <div className="rounded-[28px] border border-gcp-hairline bg-white shadow-sm">
                <div className="border-b border-gcp-hairline px-6 py-4">
                  <div className="text-[11px] uppercase tracking-wide text-gcp-muted">Step 3</div>
                  <h2 className="mt-1 text-2xl font-semibold tracking-tight text-gcp-text">Platform Graph State</h2>
                  <p className="mt-2 text-sm text-gcp-muted">
                    The current graph view is derived from the platform&apos;s subject-aware temporal snapshot graph.
                    Because the VLM path is semantic-first and does not consume dataset labels, this view emphasizes entities,
                    relations, state signatures, and temporal continuity rather than metric geometry.
                  </p>
                </div>
                <div className="grid gap-4 p-6">
                  <div className="rounded-2xl border border-gcp-hairline bg-gcp-chip p-4">
                    <div className="text-[11px] uppercase tracking-wide text-gcp-muted">Current Snapshot</div>
                    <div className="mt-2 text-sm font-medium text-gcp-text">{latestSnapshot?.state_label || "—"}</div>
                    <div className="mt-1 text-xs text-gcp-muted">
                      snapshot_id: {status?.platform_push?.response?.snapshot_id || latestSnapshot?.snapshot_id || "—"}
                      {" · "}subject: {subjectKey || "—"}
                      {" · "}captured: {tsLabel(latestSnapshot?.snapshot_unix_ms)}
                    </div>
                  </div>

                  <div className="grid gap-3 sm:grid-cols-2">
                    <CollapsiblePreviewCard
                      title="Condensed Scene Semantics"
                      preview={latestSnapshot?.summary_text || status?.vlm_summary?.scene_overview || "No semantic summary."}
                    >
                      <div className="text-sm leading-7 text-gcp-text">
                        {latestSnapshot?.summary_text || status?.vlm_summary?.scene_overview || "—"}
                      </div>
                    </CollapsiblePreviewCard>
                    <CollapsiblePreviewCard
                      title="Risk Summary"
                      preview={riskSummary(latestSnapshot?.risk_assessment || status?.vlm_summary?.risk_assessment)}
                    >
                      <div className="text-sm leading-7 text-gcp-text">
                        {riskSummary(latestSnapshot?.risk_assessment || status?.vlm_summary?.risk_assessment)}
                      </div>
                    </CollapsiblePreviewCard>
                  </div>

                  <div className="grid gap-3 sm:grid-cols-3">
                    <div className="rounded-2xl border border-gcp-hairline bg-white p-4">
                      <div className="text-[11px] uppercase tracking-wide text-gcp-muted">State Label</div>
                      <div className="mt-1 text-sm font-medium text-gcp-text">{semanticLabels?.state_label || "—"}</div>
                    </div>
                    <div className="rounded-2xl border border-gcp-hairline bg-white p-4">
                      <div className="text-[11px] uppercase tracking-wide text-gcp-muted">Occupancy</div>
                      <div className="mt-1 text-sm font-medium text-gcp-text">{semanticLabels?.occupancy || "—"}</div>
                    </div>
                    <div className="rounded-2xl border border-gcp-hairline bg-white p-4">
                      <div className="text-[11px] uppercase tracking-wide text-gcp-muted">People Count</div>
                      <div className="mt-1 text-sm font-medium text-gcp-text">{semanticLabels?.person_count ?? "—"}</div>
                    </div>
                  </div>

                  <div className="rounded-2xl border border-gcp-hairline bg-white p-4">
                    <div className="text-[11px] uppercase tracking-wide text-gcp-muted">Demo Scene</div>
                    <div className="mt-2 inline-flex rounded-full border border-gcp-blue bg-gcp-blue/10 px-3 py-1.5 text-xs font-medium text-gcp-blue">
                      {DEMO_ACTIVITY}
                    </div>
                  </div>

                  <div className="grid gap-3 sm:grid-cols-2">
                    <div className="rounded-2xl border border-gcp-hairline bg-white p-4">
                      <div className="text-[11px] uppercase tracking-wide text-gcp-muted">Graph Nodes</div>
                      <div className="mt-1 text-2xl font-semibold text-gcp-text">{latestSnapshot?.entities?.length ?? 0}</div>
                    </div>
                    <div className="rounded-2xl border border-gcp-hairline bg-white p-4">
                      <div className="text-[11px] uppercase tracking-wide text-gcp-muted">Graph Relations</div>
                      <div className="mt-1 text-2xl font-semibold text-gcp-text">{latestSnapshot?.relations?.length ?? 0}</div>
                    </div>
                  </div>

                  <CollapsiblePreviewCard
                    title="Entity Cards"
                    preview={`${latestSnapshot?.entities?.length ?? 0} entities · current focus ${focusedEntity?.label || "none"}`}
                  >
                    <div className="grid gap-3 sm:grid-cols-2">
                      {(latestSnapshot?.entities || []).map((entity) => (
                        <button
                          type="button"
                          onClick={() => setSelectedEntityId(entity.id)}
                          key={entity.id}
                          className={`rounded-2xl border p-4 text-left ${
                            focusedEntityId === entity.id
                              ? "border-gcp-blue bg-gcp-blue/10"
                              : "border-gcp-hairline bg-gcp-chip"
                          }`}
                        >
                          <div className="text-sm font-medium text-gcp-text">
                            {entity.label} <span className="text-gcp-muted">({entity.entity_type})</span>
                          </div>
                          <div className="mt-2 text-xs text-gcp-muted">
                            count={entity.count ?? 1}
                            {entity.attributes?.["posture"] ? ` · posture=${String(entity.attributes["posture"])}` : ""}
                            {entity.attributes?.["zone"] ? ` · zone=${String(entity.attributes["zone"])}` : ""}
                          </div>
                        </button>
                      ))}
                    </div>
                  </CollapsiblePreviewCard>

                  <div className="grid gap-3 xl:grid-cols-[0.9fr_1.1fr]">
                    <div className="rounded-2xl border border-gcp-hairline bg-white p-4">
                      <div className="text-[11px] uppercase tracking-wide text-gcp-muted">Focused Node</div>
                      {focusedEntity ? (
                        <div className="mt-2 space-y-2 text-sm">
                          <div className="font-medium text-gcp-text">{focusedEntity.label}</div>
                          <div className="text-xs text-gcp-muted">id={focusedEntity.id}</div>
                          <div className="text-xs text-gcp-muted">type={focusedEntity.entity_type}</div>
                          <div className="text-xs break-all text-gcp-muted">attributes={JSON.stringify(focusedEntity.attributes || {})}</div>
                        </div>
                      ) : (
                        <div className="mt-2 text-sm text-gcp-muted">No node selected.</div>
                      )}
                    </div>

                    <div className="rounded-2xl border border-gcp-hairline bg-white p-4">
                      <div className="text-[11px] uppercase tracking-wide text-gcp-muted">Relation Flow</div>
                      <div className="mt-2 grid gap-2">
                        {focusedRelations.length ? focusedRelations.map((rel, idx) => (
                          <div key={`${rel.source_id}-${rel.predicate}-${rel.target_id}-${idx}`} className="rounded-2xl border border-gcp-hairline bg-gcp-chip px-4 py-3 text-sm text-gcp-text">
                            <span className="font-medium">{rel.source_id}</span>
                            <span className="mx-2 text-gcp-muted">→ {rel.predicate} →</span>
                            <span className="font-medium">{rel.target_id}</span>
                          </div>
                        )) : (
                          <div className="text-sm text-gcp-muted">No relations linked to the selected node.</div>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              <ExpandBlock title="Step 3A — Full Platform Snapshot JSON (click to expand)" defaultOpen={false}>
                <pre className="overflow-x-auto whitespace-pre-wrap rounded-2xl bg-[#f7f9fc] p-4 text-xs leading-6 text-gcp-text">
                  {snapshotJson}
                </pre>
              </ExpandBlock>
            </div>
          </div>

          <div className="mx-auto w-full max-w-[1180px] space-y-6">
            <div className="rounded-[28px] border border-gcp-hairline bg-white shadow-sm">
              <div className="border-b border-gcp-hairline px-6 py-4 text-center">
                <div className="text-[11px] uppercase tracking-wide text-gcp-muted">Step 4</div>
                <h2 className="mt-1 text-2xl font-semibold tracking-tight text-gcp-text">Predictive Interaction Graph</h2>
                <p className="mx-auto mt-2 max-w-4xl text-sm text-gcp-muted">
                  In the `Cook.Cut` scene, the platform reasons over the current person-zone-object graph and predicts which kitchen objects are likely to be used next once the resident enters the counter zone and interacts with the preparation tools.
                </p>
              </div>
              <div className="grid gap-4 p-6">
                <div className="rounded-2xl border border-gcp-hairline bg-gcp-chip p-4">
                  <div className="text-[11px] uppercase tracking-wide text-gcp-muted">Reasoning Summary</div>
                  <div className="mt-2 text-sm leading-7 text-gcp-text">
                    Once the <span className="font-medium">resident</span> occupies the <span className="font-medium">kitchen counter area</span> and engages with one preparation object, the system treats `Cook.Cut` as the active intent and predicts the other supporting objects likely to be used next.
                  </div>
                </div>

                <div className="grid gap-4 xl:grid-cols-[1.15fr_0.85fr]">
                  <div className="rounded-2xl border border-gcp-hairline bg-white p-4">
                    <div className="text-[11px] uppercase tracking-wide text-gcp-muted">Interactive Prediction Graph</div>
                    <div className="mt-4 grid gap-4 lg:grid-cols-[0.8fr_0.5fr_0.8fr]">
                      <div className="space-y-3">
                        <div className="rounded-2xl border border-gcp-hairline bg-gcp-chip px-4 py-3">
                          <div className="text-xs uppercase tracking-wide text-gcp-muted">Observed Context</div>
                          <div className="mt-2 text-sm font-medium text-gcp-text">{personEntity?.label || "resident"}</div>
                          <div className="text-xs text-gcp-muted">person node</div>
                        </div>
                        <div className="rounded-2xl border border-gcp-hairline bg-gcp-chip px-4 py-3">
                          <div className="text-sm font-medium text-gcp-text">{zoneEntity?.label || "kitchen counter area"}</div>
                          <div className="text-xs text-gcp-muted">zone node · person enters and occupies this zone</div>
                        </div>
                        <div className="rounded-2xl border border-gcp-blue bg-gcp-blue/10 px-4 py-3">
                          <div className="text-sm font-medium text-gcp-blue">{focusedEntity?.label || "cutting board"}</div>
                          <div className="text-xs text-gcp-muted">current interacted object</div>
                        </div>
                      </div>

                      <div className="flex items-center justify-center">
                        <div className="rounded-full border border-gcp-blue bg-gcp-blue px-6 py-6 text-center text-white shadow-sm">
                          <div className="text-[11px] uppercase tracking-[0.2em] opacity-80">Predicted Intent</div>
                          <div className="mt-2 text-base font-semibold">Cook.Cut</div>
                          <div className="mt-1 text-xs opacity-90">object network converges here</div>
                        </div>
                      </div>

                      <div className="space-y-3">
                        <div className="text-[11px] uppercase tracking-wide text-gcp-muted">Predicted Next Objects</div>
                        {predictiveObjects.map((entity) => (
                          <div key={entity.id} className="rounded-2xl border border-emerald-300 bg-emerald-50 px-4 py-3">
                            <div className="text-sm font-medium text-emerald-800">{entity.label}</div>
                            <div className="text-xs text-emerald-700">high-probability next object in this cook workflow</div>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>

                  <div className="rounded-2xl border border-gcp-hairline bg-white p-4">
                    <div className="text-[11px] uppercase tracking-wide text-gcp-muted">Why This Prediction Appears</div>
                    <div className="mt-3 space-y-3 text-sm">
                      <div className="rounded-2xl border border-gcp-hairline bg-gcp-chip px-4 py-3">
                        <div className="font-medium text-gcp-text">1. Person enters the kitchen counter zone</div>
                        <div className="mt-1 text-xs text-gcp-muted">
                          The graph already records an `occupying` relation from the resident to the counter zone.
                        </div>
                      </div>
                      <div className="rounded-2xl border border-gcp-hairline bg-gcp-chip px-4 py-3">
                        <div className="font-medium text-gcp-text">2. An initial preparation object is engaged</div>
                        <div className="mt-1 text-xs text-gcp-muted">
                          Here the highlighted object is <span className="font-medium">{focusedEntity?.label || "—"}</span>, which activates the `Cook.Cut` intent.
                        </div>
                      </div>
                      <div className="rounded-2xl border border-gcp-hairline bg-gcp-chip px-4 py-3">
                        <div className="font-medium text-gcp-text">3. Remaining kitchen objects become predictable</div>
                        <div className="mt-1 text-xs text-gcp-muted">
                          The surrounding object network suggests likely next targets such as stove, pot, sink, or dish rack.
                        </div>
                      </div>
                      <div className="rounded-2xl border border-gcp-hairline bg-white px-4 py-3">
                        <div className="text-[11px] uppercase tracking-wide text-gcp-muted">Platform automation hints</div>
                        <div className="mt-2 grid gap-2">
                          {(dashboard?.predicted_actions_for_latest || []).map((rule, idx) => (
                            <div key={`${rule.state_label}-${rule.action_name}-${idx}`} className="rounded-xl border border-gcp-hairline bg-gcp-chip px-3 py-3 text-xs">
                              <div className="font-medium text-gcp-text">{rule.action_name}</div>
                              <div className="mt-1 text-gcp-muted">
                                confidence={shortPct(rule.confidence)} · support={shortPct(rule.support)}
                              </div>
                              {rule.description ? <div className="mt-1 text-gcp-muted">{rule.description}</div> : null}
                            </div>
                          ))}
                        </div>
                      </div>
                    </div>
                  </div>
                </div>

                <div className="rounded-2xl border border-gcp-hairline bg-white p-4">
                  <div className="text-[11px] uppercase tracking-wide text-gcp-muted">Interactive Object Network</div>
                  <p className="mt-2 text-xs leading-6 text-gcp-muted">
                    Click an object card in Step 3. The current object becomes the interaction trigger, and the right-side prediction nodes update to show the most likely next objects in the `Cook.Cut` workflow.
                  </p>
                </div>
              </div>
            </div>

            <div className="rounded-2xl border border-dashed border-gcp-hairline bg-[#f8fafc] px-4 py-4 text-xs text-gcp-muted">
              <div className="font-semibold text-gcp-text">Reproduce This Demo</div>
              <code className="mt-2 block whitespace-pre-wrap leading-relaxed">
                {`bash /home/xhc/platform/scripts/serve_qwen3_vl_local.sh

python -m plecto_kinematics.phase1_vlm_edge_node \\
  --video-root /home/xhc/platform/real_data/Single_user_simple_event/data/p101/Cook.Cut/c4s0 \\
  --input-mode image-sequence \\
  --orchestrator-url http://127.0.0.1:19080 \\
  --room-id youhome_demo \\
  --max-sources 1 \\
  --max-samples-per-video 0 \\
  --summarise-after-videos 1 \\
  --status-file /home/xhc/platform/runtime/phase1_vlm_status.json \\
  --log-every-n-samples 3`}
              </code>
            </div>
          </div>
        </section>
      </main>
    </div>
  );
}
