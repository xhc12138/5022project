"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";

const Scene3DWorldCanvas = dynamic(() => import("@/components/Scene3DWorldCanvas"), { ssr: false });

type Vec3 = { x: number; y: number; z: number };

type SceneEntity = {
  id: string;
  concept: string;
  position_m: Vec3;
  zone_id?: string | null;
  gateway_id?: string | null;
  attributes?: Record<string, string>;
};

type SceneEdge = {
  subject: string;
  object: string;
  predicate: string;
  distance_m?: number;
};

type SceneTopology = {
  id: string;
  usd_prim_path?: string;
  label: string;
  bounds_min_m?: Vec3;
  bounds_max_m?: Vec3;
};

type ScenePayload = {
  entities: SceneEntity[];
  edges: SceneEdge[];
  topology: SceneTopology[];
};

type Phase1Status = {
  configured?: boolean;
  status?: string;
  status_file?: string;
  detail?: string;
  start_command_hint?: string;
  video_root?: string;
  current_camera_id?: string;
  current_video_path?: string;
  current_video_name?: string;
  current_frame_index?: number;
  processed_frames_current_video?: number;
  detector_model?: string;
  pose_model?: string;
  room_id?: string;
  gateway_id?: string;
  last_body_count?: number;
  last_object_count?: number;
  last_summary_text?: string;
  preview_data_url?: string | null;
  raw_preview_data_url?: string | null;
  updated_at_unix_ms?: number;
  video_file_count?: number;
  sample_interval_sec?: number;
  scene_id?: string;
  current_camera_path?: string;
  views?: Phase1View[];
  catalog?: Phase1CatalogEntry[];
};

type Phase1View = {
  scene_id: string;
  room_id: string;
  camera_id: string;
  camera_path: string;
  video_name?: string;
  video_path?: string;
  current_frame_index?: number;
  processed_samples_current_video?: number;
  last_body_count?: number;
  last_object_count?: number;
  last_summary_text?: string;
  preview_data_url?: string | null;
  raw_preview_data_url?: string | null;
  updated_at_unix_ms?: number;
};

type Phase1CatalogEntry = {
  scene_id: string;
  room_id: string;
  camera_id: string;
  camera_path: string;
  video_name: string;
  video_stem: string;
  video_path: string;
  relative_path: string;
};

type Phase1SemanticResponse = {
  operator_summary: string;
  external_llm?: {
    enabled?: boolean;
    model?: string;
    detail?: string;
  };
  rule_summary?: {
    human_count?: number;
    close_contact_pairs?: Array<unknown>;
    abnormal_posture_candidates?: Array<unknown>;
    recommended_actions?: string[];
    rule_summary_text?: string;
  };
};

type SafetyPersonState = {
  state?: string;
  candidate_streak?: number;
  last_reason?: string;
};

type SafetyDebugResponse = {
  baseline?: { people?: Record<string, unknown> };
  fsm?: { people?: Record<string, SafetyPersonState> };
};

type ClosedLoopDispatchItem = {
  command?: string;
  priority?: string;
  reason?: string;
  source?: string;
};

type ClosedLoopTickRecord = {
  ts_unix_ms?: number;
  duration_ms?: number;
  error?: string;
  stages?: Record<string, unknown>;
};

type ClosedLoopStatusResponse = {
  enabled?: boolean;
  interval_sec?: number;
  default_goal?: string;
  history?: ClosedLoopTickRecord[];
};

const API = "/api/plecto";

async function apiGet<T>(path: string): Promise<T> {
  const res = await fetch(`${API}${path}`, { cache: "no-store" });
  if (!res.ok) {
    throw new Error(await res.text());
  }
  return (await res.json()) as T;
}

async function apiPost<T>(path: string, body: unknown): Promise<T> {
  const res = await fetch(`${API}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    throw new Error(await res.text());
  }
  return (await res.json()) as T;
}

function tsLabel(ts?: number): string {
  if (!ts) return "n/a";
  return new Date(ts).toLocaleString();
}

function kvRows(status: Phase1Status): Array<{ label: string; value: string }> {
  return [
    { label: "Node status", value: status.status || "unknown" },
    { label: "Video root", value: status.video_root || "not configured" },
    { label: "Scene", value: status.scene_id || status.room_id || "n/a" },
    { label: "Camera", value: status.current_camera_id || "n/a" },
    { label: "Video", value: status.current_video_name || "n/a" },
    { label: "Frame", value: String(status.current_frame_index ?? 0) },
    { label: "Sample sec", value: String(status.sample_interval_sec ?? "n/a") },
    { label: "Bodies", value: String(status.last_body_count ?? 0) },
    { label: "Objects", value: String(status.last_object_count ?? 0) },
    { label: "Detector", value: status.detector_model || "n/a" },
    { label: "Pose", value: status.pose_model || "n/a" },
    { label: "Updated", value: tsLabel(status.updated_at_unix_ms) },
  ];
}

function extractClosedLoopDispatches(stages: Record<string, unknown> | undefined): ClosedLoopDispatchItem[] {
  const dispatch = stages?.dispatch as Record<string, unknown> | undefined;
  if (!dispatch || !Array.isArray(dispatch.items)) return [];
  const items = [...(dispatch.items as ClosedLoopDispatchItem[])];
  const parallel = dispatch.parallel_pack_dispatches as ClosedLoopDispatchItem[] | undefined;
  if (Array.isArray(parallel) && parallel.length) items.push(...parallel);
  return items;
}

function terminalLinesFromTick(tick: ClosedLoopTickRecord | null): string[] {
  if (!tick || typeof tick !== "object") return [];
  const lines: string[] = [];
  lines.push(`> TICK @ ${tick.ts_unix_ms ?? "?"}`);
  if (tick.duration_ms != null) lines.push(`> DURATION_MS=${tick.duration_ms}`);
  if (tick.error) lines.push(`> ERROR: ${tick.error}`);
  const stages = tick.stages;
  if (!stages || typeof stages !== "object") return lines;
  const ingest = stages.ingest as Record<string, unknown> | undefined;
  if (ingest) {
    lines.push(`> INGEST entities=${ingest.entity_count ?? "?"} edges=${ingest.edge_count ?? "?"}`);
  }
  const intent = stages.intent as Record<string, unknown> | undefined;
  if (intent?.goal) {
    lines.push(`> GOAL: ${String(intent.goal).slice(0, 120)}`);
  }
  const llm = stages.llm as Record<string, unknown> | undefined;
  if (llm) {
    lines.push(`> LLM ok=${String(llm.ok ?? "?")} source=${String(llm.provider ?? llm.model ?? "unknown")}`);
  }
  const items = extractClosedLoopDispatches(stages);
  lines.push(`> DISPATCH count=${items.length}`);
  for (const item of items.slice(0, 3)) {
    lines.push(`>   ${item.command ?? "NO_OP"} | ${item.priority ?? "-"} | ${item.reason ?? "-"}`);
  }
  return lines.slice(0, 16);
}

export default function PhaseIWorkbench() {
  const [health, setHealth] = useState<Record<string, string> | null>(null);
  const [scene, setScene] = useState<ScenePayload | null>(null);
  const [phase1, setPhase1] = useState<Phase1Status | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [semanticLoading, setSemanticLoading] = useState(false);
  const [semanticError, setSemanticError] = useState<string | null>(null);
  const [semanticResult, setSemanticResult] = useState<Phase1SemanticResponse | null>(null);
  const [safetyDebug, setSafetyDebug] = useState<SafetyDebugResponse | null>(null);
  const [closedLoopStatus, setClosedLoopStatus] = useState<ClosedLoopStatusResponse | null>(null);
  const [fullInferenceLoading, setFullInferenceLoading] = useState(false);
  const [fullInferenceError, setFullInferenceError] = useState<string | null>(null);
  const [lastClosedLoopTick, setLastClosedLoopTick] = useState<ClosedLoopTickRecord | null>(null);
  const [selectedSceneId, setSelectedSceneId] = useState<string>("");
  const [selectedCameraId, setSelectedCameraId] = useState<string>("");
  const [showEdges, setShowEdges] = useState(false);

  const refreshInferenceBoard = useCallback(async () => {
    const [safety, loop] = await Promise.all([
      apiGet<SafetyDebugResponse>("/platform/safety/debug"),
      apiGet<ClosedLoopStatusResponse>("/platform/closed-loop"),
    ]);
    setSafetyDebug(safety);
    setClosedLoopStatus(loop);
    setLastClosedLoopTick((loop.history || [])[0] || null);
  }, []);

  const refresh = useCallback(async () => {
    setRefreshing(true);
    setError(null);
    try {
      const [h, s, p] = await Promise.all([
        apiGet<Record<string, string>>("/health"),
        apiGet<ScenePayload>("/scene"),
        apiGet<Phase1Status>("/platform/phase1/status"),
      ]);
      setHealth(h);
      setScene(s);
      setPhase1(p);
      await refreshInferenceBoard();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setRefreshing(false);
    }
  }, [refreshInferenceBoard]);

  useEffect(() => {
    void refresh();
    const id = window.setInterval(() => {
      void refresh();
    }, 3000);
    return () => window.clearInterval(id);
  }, [refresh]);

  const layout = useMemo(() => {
    const scenesMap = new Map<string, { roomId: string; cameras: Map<string, { cameraPath: string }> }>();
    for (const row of phase1?.catalog ?? []) {
      if (!scenesMap.has(row.scene_id)) {
        scenesMap.set(row.scene_id, { roomId: row.room_id, cameras: new Map() });
      }
      scenesMap.get(row.scene_id)?.cameras.set(row.camera_id, { cameraPath: row.camera_path });
    }
    for (const row of phase1?.views ?? []) {
      if (!scenesMap.has(row.scene_id)) {
        scenesMap.set(row.scene_id, { roomId: row.room_id, cameras: new Map() });
      }
      scenesMap.get(row.scene_id)?.cameras.set(row.camera_id, { cameraPath: row.camera_path });
    }
    return [...scenesMap.entries()]
      .map(([sceneId, value]) => ({
        sceneId,
        roomId: value.roomId,
        cameras: [...value.cameras.entries()]
          .map(([cameraId, camera]) => ({ cameraId, cameraPath: camera.cameraPath }))
          .sort((a, b) => a.cameraPath.localeCompare(b.cameraPath)),
      }))
      .sort((a, b) => a.sceneId.localeCompare(b.sceneId));
  }, [phase1]);

  const fetchSemanticReasoning = useCallback(async () => {
    if (!selectedSceneId) return;
    const out = await apiPost<Phase1SemanticResponse>("/platform/phase1/semantic-reason", {
      scene_id: selectedSceneId,
      camera_id: selectedCameraId || null,
      use_external_llm: true,
    });
    setSemanticResult(out);
    return out;
  }, [selectedCameraId, selectedSceneId]);

  const runSemanticReasoning = useCallback(async () => {
    setSemanticLoading(true);
    setSemanticError(null);
    try {
      await fetchSemanticReasoning();
    } catch (err) {
      setSemanticError(err instanceof Error ? err.message : String(err));
    } finally {
      setSemanticLoading(false);
    }
  }, [fetchSemanticReasoning]);

  const runFullInference = useCallback(async () => {
    if (!selectedSceneId) return;
    setFullInferenceLoading(true);
    setFullInferenceError(null);
    setSemanticError(null);
    try {
      const semantic = await fetchSemanticReasoning();
      const tick = await apiPost<ClosedLoopTickRecord>("/platform/closed-loop/tick", {});
      setLastClosedLoopTick(tick);
      await refreshInferenceBoard();
      setSemanticResult(semantic || null);
    } catch (err) {
      setFullInferenceError(err instanceof Error ? err.message : String(err));
    } finally {
      setFullInferenceLoading(false);
    }
  }, [fetchSemanticReasoning, refreshInferenceBoard, selectedSceneId]);

  useEffect(() => {
    if (!layout.length) return;
    if (!selectedSceneId || !layout.some((row) => row.sceneId === selectedSceneId)) {
      const preferredScene = phase1?.scene_id || layout[0].sceneId;
      setSelectedSceneId(preferredScene);
      const preferredRow = layout.find((row) => row.sceneId === preferredScene) || layout[0];
      setSelectedCameraId(preferredRow.cameras[0]?.cameraId || "");
      return;
    }
    const currentScene = layout.find((row) => row.sceneId === selectedSceneId);
    if (!currentScene) return;
    if (!selectedCameraId || !currentScene.cameras.some((row) => row.cameraId === selectedCameraId)) {
      const preferredCamera =
        phase1?.current_camera_id && currentScene.cameras.some((row) => row.cameraId === phase1.current_camera_id)
          ? phase1.current_camera_id
          : currentScene.cameras[0]?.cameraId || "";
      setSelectedCameraId(preferredCamera);
    }
  }, [layout, phase1, selectedCameraId, selectedSceneId]);

  useEffect(() => {
    setSemanticError(null);
    setFullInferenceError(null);
    setSemanticResult(null);
  }, [selectedSceneId, selectedCameraId]);

  const selectedScene = useMemo(
    () => layout.find((row) => row.sceneId === selectedSceneId) || null,
    [layout, selectedSceneId],
  );
  const activeView = useMemo(() => {
    return (
      (phase1?.views || []).find(
        (row) => row.scene_id === selectedSceneId && (!selectedCameraId || row.camera_id === selectedCameraId),
      ) || null
    );
  }, [phase1, selectedCameraId, selectedSceneId]);

  const entities = useMemo(() => {
    const rows = scene?.entities ?? [];
    if (!selectedSceneId && !selectedCameraId) return rows;
    return rows.filter((entity) => {
      const attrs = entity.attributes || {};
      const sceneOk = !selectedSceneId || attrs.scene_id === selectedSceneId || attrs.room_id === selectedSceneId;
      const cameraOk =
        !selectedCameraId || attrs.camera_id === selectedCameraId || (attrs.track_id || "").startsWith(`${selectedCameraId}:`);
      return sceneOk && cameraOk;
    });
  }, [scene, selectedCameraId, selectedSceneId]);

  const entityIds = useMemo(() => new Set(entities.map((entity) => entity.id)), [entities]);
  const edges = useMemo(() => {
    const rows = scene?.edges ?? [];
    return rows.filter((edge) => entityIds.has(edge.subject) && entityIds.has(edge.object));
  }, [entityIds, scene]);

  const topology = useMemo(() => {
    const rows = scene?.topology ?? [];
    if (!selectedSceneId && !selectedCameraId) return rows;
    return rows.filter((zone) => {
      const path = zone.usd_prim_path || "";
      const sceneOk = !selectedSceneId || path.includes(`/World/Room/${selectedSceneId}/`);
      const cameraOk = !selectedCameraId || zone.id.startsWith(`${selectedCameraId}:`) || path.includes(`/${selectedCameraId}:`);
      return sceneOk && cameraOk;
    });
  }, [scene, selectedCameraId, selectedSceneId]);

  const rowItems = useMemo(() => {
    const merged: Phase1Status = {
      ...(phase1 || {}),
      scene_id: activeView?.scene_id || phase1?.scene_id,
      room_id: activeView?.room_id || phase1?.room_id,
      current_camera_id: activeView?.camera_id || phase1?.current_camera_id,
      current_camera_path: activeView?.camera_path || phase1?.current_camera_path,
      current_video_name: activeView?.video_name || phase1?.current_video_name,
      current_video_path: activeView?.video_path || phase1?.current_video_path,
      current_frame_index: activeView?.current_frame_index ?? phase1?.current_frame_index,
      processed_frames_current_video:
        activeView?.processed_samples_current_video ?? phase1?.processed_frames_current_video,
      last_body_count: activeView?.last_body_count ?? phase1?.last_body_count,
      last_object_count: activeView?.last_object_count ?? phase1?.last_object_count,
      last_summary_text: activeView?.last_summary_text ?? phase1?.last_summary_text,
      preview_data_url: activeView?.preview_data_url ?? phase1?.preview_data_url,
      updated_at_unix_ms: activeView?.updated_at_unix_ms ?? phase1?.updated_at_unix_ms,
    };
    return kvRows(merged);
  }, [activeView, phase1]);

  const activeRawPreview = activeView?.raw_preview_data_url || phase1?.raw_preview_data_url;
  const closedLoopHead = (closedLoopStatus?.history || [])[0] || null;
  const closedLoopDispatches = extractClosedLoopDispatches(
    (closedLoopHead?.stages as Record<string, unknown> | undefined) || undefined,
  );
  const closedLoopLines = terminalLinesFromTick(lastClosedLoopTick || closedLoopHead);
  const fsmPeople = Object.entries(safetyDebug?.fsm?.people || {});
  const llmStage = (closedLoopHead?.stages?.llm as Record<string, unknown> | undefined) || undefined;

  return (
    <div className="min-h-screen bg-gcp-bg text-gcp-text">
      <header className="sticky top-0 z-20 border-b border-gcp-hairline bg-gcp-surface">
        <div className="mx-auto flex h-14 max-w-[1600px] items-center gap-3 px-4">
          <div className="text-lg font-medium tracking-tight">PLECTO AI</div>
          <span className="text-gcp-muted">/</span>
          <span className="text-sm text-gcp-muted">Phase I Local Edge Node · scene/camera mode</span>
          <div className="ml-auto flex items-center gap-2">
            <select
              value={selectedSceneId}
              onChange={(e) => {
                const nextSceneId = e.target.value;
                setSelectedSceneId(nextSceneId);
                const nextScene = layout.find((row) => row.sceneId === nextSceneId);
                setSelectedCameraId(nextScene?.cameras[0]?.cameraId || "");
              }}
              className="rounded border border-gcp-hairline bg-white px-3 py-1.5 text-sm text-gcp-text"
            >
              {layout.length ? null : <option value="">No scene</option>}
              {layout.map((row) => (
                <option key={row.sceneId} value={row.sceneId}>
                  {row.sceneId}
                </option>
              ))}
            </select>
            <select
              value={selectedCameraId}
              onChange={(e) => setSelectedCameraId(e.target.value)}
              className="rounded border border-gcp-hairline bg-white px-3 py-1.5 text-sm text-gcp-text"
            >
              {selectedScene?.cameras.length ? null : <option value="">No camera</option>}
              {(selectedScene?.cameras || []).map((row) => (
                <option key={row.cameraId} value={row.cameraId}>
                  {row.cameraPath}
                </option>
              ))}
            </select>
            <Link href="/visualize" className="rounded px-3 py-1.5 text-sm text-gcp-blue hover:bg-gcp-chip">
              Operations
            </Link>
            <Link href="/phase-i-vlm" className="rounded px-3 py-1.5 text-sm text-gcp-emerald hover:bg-gcp-chip">
              VLM Mode
            </Link>
            <Link href="/" className="rounded px-3 py-1.5 text-sm text-gcp-blue hover:bg-gcp-chip">
              API Console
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
          <div className="rounded border border-gcp-red/20 bg-red-50 px-4 py-3 text-sm text-gcp-red">{error}</div>
        ) : null}

        <section className="grid gap-4 lg:grid-cols-[1.2fr_1fr]">
          <div className="grid gap-4">
            <div className="overflow-hidden rounded border border-gcp-hairline bg-gcp-surface shadow-sm">
              <div className="border-b border-gcp-hairline px-4 py-3">
                <h1 className="text-lg font-semibold">Original Frame Preview</h1>
                <p className="text-sm text-gcp-muted">
                  Raw camera frame from the selected scene and camera. Use this view to explain what the camera actually saw
                  before PLECTO lifted the content into a 3D scene graph.
                </p>
              </div>
              <div className="aspect-video bg-black">
                {activeRawPreview ? (
                  <img src={activeRawPreview} alt="Current raw Phase I frame preview" className="h-full w-full object-contain" />
                ) : (
                  <div className="flex h-full items-center justify-center px-6 text-center text-sm text-zinc-400">
                    No raw sampled frame is available for the selected path yet.
                  </div>
                )}
              </div>
            </div>
            <div className="overflow-hidden rounded border border-gcp-hairline bg-gcp-surface shadow-sm">
              <div className="border-b border-gcp-hairline px-4 py-3">
                <h1 className="text-lg font-semibold">YOLO + Pose Overlay</h1>
                <p className="text-sm text-gcp-muted">
                  Backend processing now renders the pose overlay on top of the sampled frame, while backend processing runs at
                  a configurable time interval instead of every frame.
                </p>
              </div>
              <div className="aspect-video bg-black">
                {(activeView?.preview_data_url || phase1?.preview_data_url) ? (
                  <img
                    src={activeView?.preview_data_url || phase1?.preview_data_url || ""}
                    alt="Current Phase I processed frame preview"
                    className="h-full w-full object-contain"
                  />
                ) : (
                  <div className="flex h-full items-center justify-center px-6 text-center text-sm text-zinc-400">
                    No sampled frame is available for the selected path yet. Run the edge node again after adjusting the source
                    layout or sampling interval.
                  </div>
                )}
              </div>
              <div className="border-t border-gcp-hairline px-4 py-3 text-xs text-gcp-muted">
                {activeView?.video_path || phase1?.current_video_path || "No active video path yet"}
              </div>
            </div>
          </div>

          <div className="rounded border border-gcp-hairline bg-gcp-surface p-4 shadow-sm">
            <h2 className="text-lg font-semibold">Edge Node Status</h2>
            <p className="mt-1 text-sm text-gcp-muted">
              This panel reflects the simulated user-side process that replays ordered camera videos and posts structured
              detections into the PLECTO platform.
            </p>
            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              {rowItems.map((item) => (
                <div key={item.label} className="rounded border border-gcp-hairline bg-gcp-chip px-3 py-2">
                  <div className="text-[11px] uppercase tracking-wide text-gcp-muted">{item.label}</div>
                  <div className="mt-1 break-all text-sm font-medium text-gcp-text">{item.value}</div>
                </div>
              ))}
            </div>
            <div className="mt-4 rounded border border-gcp-hairline bg-white px-3 py-3">
              <div className="text-[11px] uppercase tracking-wide text-gcp-muted">Last summary</div>
              <div className="mt-1 text-sm text-gcp-text">
                {activeView?.last_summary_text || phase1?.last_summary_text || phase1?.detail || "No status written yet."}
              </div>
            </div>
            <div className="mt-4 rounded border border-gcp-hairline bg-white px-3 py-3">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <div className="text-[11px] uppercase tracking-wide text-gcp-muted">Semantic reasoning</div>
                  <div className="mt-1 text-sm text-gcp-muted">
                    Combine deterministic Phase I summary with the external LLM for operator-facing explanation.
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void runSemanticReasoning()}
                    disabled={!selectedSceneId || semanticLoading || fullInferenceLoading}
                    className="rounded bg-gcp-blue px-3 py-1.5 text-sm font-medium text-white hover:bg-gcp-blueDark disabled:opacity-50"
                  >
                    {semanticLoading ? "Reasoning..." : "Semantic Only"}
                  </button>
                  <button
                    type="button"
                    onClick={() => void runFullInference()}
                    disabled={!selectedSceneId || fullInferenceLoading || semanticLoading}
                    className="rounded border border-gcp-blue px-3 py-1.5 text-sm font-medium text-gcp-blue hover:bg-gcp-chip disabled:opacity-50"
                  >
                    {fullInferenceLoading ? "Running..." : "Run Full Chain"}
                  </button>
                </div>
              </div>
              {semanticError ? <div className="mt-3 text-sm text-gcp-red">{semanticError}</div> : null}
              {fullInferenceError ? <div className="mt-3 text-sm text-gcp-red">{fullInferenceError}</div> : null}
              <div className="mt-3 text-sm text-gcp-text">
                {semanticResult?.operator_summary || "Run one semantic reasoning pass to inspect the current scene."}
              </div>
              <div className="mt-3 grid gap-2 sm:grid-cols-3">
                <div className="rounded border border-gcp-hairline bg-gcp-chip px-3 py-2">
                  <div className="text-[11px] uppercase tracking-wide text-gcp-muted">Humans</div>
                  <div className="mt-1 text-sm font-medium text-gcp-text">
                    {semanticResult?.rule_summary?.human_count ?? "-"}
                  </div>
                </div>
                <div className="rounded border border-gcp-hairline bg-gcp-chip px-3 py-2">
                  <div className="text-[11px] uppercase tracking-wide text-gcp-muted">Close pairs</div>
                  <div className="mt-1 text-sm font-medium text-gcp-text">
                    {semanticResult?.rule_summary?.close_contact_pairs?.length ?? "-"}
                  </div>
                </div>
                <div className="rounded border border-gcp-hairline bg-gcp-chip px-3 py-2">
                  <div className="text-[11px] uppercase tracking-wide text-gcp-muted">Low posture</div>
                  <div className="mt-1 text-sm font-medium text-gcp-text">
                    {semanticResult?.rule_summary?.abnormal_posture_candidates?.length ?? "-"}
                  </div>
                </div>
              </div>
              <div className="mt-3 text-xs text-gcp-muted">
                LLM: {semanticResult?.external_llm?.model || semanticResult?.external_llm?.detail || "not run yet"}
              </div>
              {semanticResult?.rule_summary?.recommended_actions?.length ? (
                <div className="mt-3 rounded border border-gcp-hairline bg-gcp-chip px-3 py-3">
                  <div className="text-[11px] uppercase tracking-wide text-gcp-muted">Recommended actions</div>
                  <div className="mt-2 grid gap-2 text-sm text-gcp-text">
                    {semanticResult.rule_summary.recommended_actions.slice(0, 4).map((row) => (
                      <div key={row}>{row}</div>
                    ))}
                  </div>
                </div>
              ) : null}
            </div>
            <div className="mt-4 rounded border border-dashed border-gcp-hairline bg-[#f8fafc] px-3 py-3 text-xs text-gcp-muted">
              <div className="font-semibold text-gcp-text">Start command hint</div>
              <code className="mt-2 block whitespace-pre-wrap">
                {phase1?.start_command_hint ||
                  "python -m plecto_kinematics.phase1_edge_node --video-root /path/to/videos --path-mode scene-camera --room-id phase1-room --sample-interval-sec 15"}
              </code>
            </div>
          </div>
        </section>

        <section className="grid gap-4 lg:grid-cols-[1.3fr_0.9fr]">
          <div className="rounded border border-gcp-hairline bg-gcp-surface p-4 shadow-sm">
            <div className="mb-3">
              <h2 className="text-lg font-semibold">World Model View</h2>
              <p className="text-sm text-gcp-muted">
                This view is filtered by the selected scene and camera so that the 3D model stays readable even when the
                source folder contains multiple spaces and viewpoints.
              </p>
            </div>
            <div className="mb-3 flex items-center gap-3 text-sm text-gcp-muted">
              <label className="inline-flex items-center gap-2">
                <input type="checkbox" checked={showEdges} onChange={(e) => setShowEdges(e.target.checked)} />
                Show relation edges
              </label>
            </div>
            <Scene3DWorldCanvas entities={entities} edges={showEdges ? edges : []} topology={topology} />
          </div>

          <div className="rounded border border-gcp-hairline bg-gcp-surface p-4 shadow-sm">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="text-lg font-semibold">Platform State</h2>
                <p className="mt-1 text-sm text-gcp-muted">
                  Customer-facing inference board for the selected camera path.
                </p>
              </div>
              <button
                type="button"
                onClick={() => void refreshInferenceBoard()}
                className="rounded border border-gcp-hairline px-3 py-1.5 text-sm text-gcp-text hover:bg-gcp-chip"
              >
                Refresh Board
              </button>
            </div>
            <div className="mt-4 grid gap-3">
              <div className="rounded border border-gcp-hairline bg-gcp-chip px-3 py-2">
                <div className="text-[11px] uppercase tracking-wide text-gcp-muted">Orchestrator</div>
                <div className="mt-1 text-sm font-medium text-gcp-text">{health?.status || "unknown"}</div>
              </div>
              <div className="rounded border border-gcp-hairline bg-gcp-chip px-3 py-2">
                <div className="text-[11px] uppercase tracking-wide text-gcp-muted">Entity count</div>
                <div className="mt-1 text-sm font-medium text-gcp-text">{entities.length}</div>
              </div>
              <div className="rounded border border-gcp-hairline bg-gcp-chip px-3 py-2">
                <div className="text-[11px] uppercase tracking-wide text-gcp-muted">Spatial edges</div>
                <div className="mt-1 text-sm font-medium text-gcp-text">{edges.length}</div>
              </div>
              <div className="rounded border border-gcp-hairline bg-gcp-chip px-3 py-2">
                <div className="text-[11px] uppercase tracking-wide text-gcp-muted">Topology zones</div>
                <div className="mt-1 text-sm font-medium text-gcp-text">{topology.length}</div>
              </div>
              <div className="rounded border border-gcp-hairline bg-gcp-chip px-3 py-2">
                <div className="text-[11px] uppercase tracking-wide text-gcp-muted">Selected path</div>
                <div className="mt-1 text-sm font-medium text-gcp-text">
                  {(selectedSceneId || "no-scene") + " / " + (selectedScene?.cameras.find((row) => row.cameraId === selectedCameraId)?.cameraPath || "no-camera")}
                </div>
              </div>
              <div className="rounded border border-gcp-hairline bg-gcp-chip px-3 py-2">
                <div className="text-[11px] uppercase tracking-wide text-gcp-muted">Closed-loop worker</div>
                <div className="mt-1 text-sm font-medium text-gcp-text">
                  {health?.closed_loop_worker || (closedLoopStatus?.enabled ? "on" : "off")}
                </div>
              </div>
              <div className="rounded border border-gcp-hairline bg-gcp-chip px-3 py-2">
                <div className="text-[11px] uppercase tracking-wide text-gcp-muted">Last dispatches</div>
                <div className="mt-1 text-sm font-medium text-gcp-text">{closedLoopDispatches.length}</div>
              </div>
              <div className="rounded border border-gcp-hairline bg-gcp-chip px-3 py-2">
                <div className="text-[11px] uppercase tracking-wide text-gcp-muted">Closed-loop LLM</div>
                <div className="mt-1 text-sm font-medium text-gcp-text">
                  {llmStage ? `${String(llmStage.ok ?? "?")} / ${String(llmStage.provider ?? llmStage.model ?? "configured")}` : "not run yet"}
                </div>
              </div>
              <div className="rounded border border-gcp-hairline bg-gcp-chip px-3 py-2">
                <div className="text-[11px] uppercase tracking-wide text-gcp-muted">Last tick</div>
                <div className="mt-1 text-sm font-medium text-gcp-text">
                  {closedLoopHead?.ts_unix_ms ? tsLabel(closedLoopHead.ts_unix_ms) : "not run yet"}
                </div>
              </div>
            </div>

            <div className="mt-4 rounded border border-gcp-hairline bg-white px-3 py-3">
              <div className="font-semibold text-gcp-text">Full-chain operator brief</div>
              <p className="mt-2 text-sm text-gcp-text">
                {semanticResult?.operator_summary ||
                  "Run Full Chain to generate the combined deterministic summary, external LLM explanation, and closed-loop action trace."}
              </p>
            </div>

            <div className="mt-4 rounded border border-gcp-hairline bg-white px-3 py-3">
              <div className="font-semibold text-gcp-text">Safety FSM</div>
              <div className="mt-3 grid gap-2">
                {fsmPeople.length ? (
                  fsmPeople.map(([personId, row]) => (
                    <div key={personId} className="rounded border border-gcp-hairline bg-gcp-chip px-3 py-2">
                      <div className="text-xs font-medium text-gcp-text">{personId}</div>
                      <div className="mt-1 text-sm text-gcp-text">
                        {row.state || "unknown"}{row.candidate_streak ? ` · streak ${row.candidate_streak}` : ""}
                      </div>
                      <div className="mt-1 text-xs text-gcp-muted">{row.last_reason || "No FSM reason yet."}</div>
                    </div>
                  ))
                ) : (
                  <div className="text-sm text-gcp-muted">No FSM state has been published yet.</div>
                )}
              </div>
            </div>

            <div className="mt-4 rounded border border-gcp-hairline bg-white px-3 py-3">
              <div className="font-semibold text-gcp-text">Dispatch & trace</div>
              <div className="mt-3 grid gap-2">
                {closedLoopDispatches.length ? (
                  closedLoopDispatches.slice(0, 4).map((row, idx) => (
                    <div key={`${row.command || "dispatch"}-${idx}`} className="rounded border border-gcp-hairline bg-gcp-chip px-3 py-2">
                      <div className="text-xs font-medium text-gcp-text">
                        {row.command || "NO_OP"}{row.priority ? ` · ${row.priority}` : ""}
                      </div>
                      <div className="mt-1 text-xs text-gcp-muted">{row.reason || "No dispatch reason supplied."}</div>
                    </div>
                  ))
                ) : (
                  <div className="text-sm text-gcp-muted">No dispatch has been emitted yet.</div>
                )}
              </div>
              <div className="mt-3 rounded bg-[#0b1220] px-3 py-3 font-mono text-xs leading-5 text-[#d7e3ff]">
                {closedLoopLines.length ? (
                  closedLoopLines.map((line) => <div key={line}>{line}</div>)
                ) : (
                  <div>&gt; Run Full Chain to see the live orchestration trace.</div>
                )}
              </div>
            </div>

            <div className="mt-4 rounded border border-dashed border-gcp-hairline bg-[#f8fafc] px-3 py-3 text-sm text-gcp-muted">
              <div className="font-semibold text-gcp-text">Recommended next step</div>
              <p className="mt-2">
                For the customer demo, select a camera, inspect the raw frame and overlay, then click <strong>Run Full Chain</strong>
                to show deterministic reasoning, external LLM explanation, safety FSM, and the dispatch trace in one flow.
              </p>
            </div>
          </div>
        </section>
      </main>
    </div>
  );
}
