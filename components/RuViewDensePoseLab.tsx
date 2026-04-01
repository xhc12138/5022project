"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { ruviewPayloadToJointEntities } from "@/lib/ruviewSensingParse";
import { RUVIEW_ELDERLY_CARE_CHAIR_M } from "@/lib/ruviewObservatoryElderlyCare";
import {
  generateRuViewObservatoryFrame,
  ruviewScenarioLoopSeconds,
  RUVIEW_OBSERVATORY_SCENARIOS,
} from "@/lib/ruviewObservatoryGenerator";
import { ruviewObservatoryPropEntitiesForScenario } from "@/lib/ruviewObservatoryScenarioProps";
import {
  plectoBodyFramesToPreviewEntities,
  ruviewSensingPersonsToBodyFrames,
} from "@/lib/ruviewPersonToPlectoBody";
import {
  buildPlatformNarrative,
  scenarioRoomSeedOrDefault,
  type NarrativeLive,
} from "@/lib/wifiDenseposePlatformNarrative";
import type { SceneEdge3D, SceneEntity3D, SceneTopologyZone3D } from "@/components/Scene3DWorldCanvas";

const Scene3DWorldCanvas = dynamic(() => import("@/components/Scene3DWorldCanvas"), { ssr: false });

const PLECTO = "/api/plecto";
const RUVIEW = "/api/ruview";
const GW = "/api/gateway";

/** Single gateway for all RuView observatory scenario streams → PLECTO. */
const WIFI_DENSEPOSE_GATEWAY_ID = "wifi_densepose_lab";

/** Orchestrator posts: throttled; 3D skeleton uses client preview at display refresh rate. */
const STREAM_ORCHESTRATOR_INTERVAL_MS = 300;
/** Scene graph refresh every N orchestrator ticks (still needed for non-pose entities). */
const STREAM_SCENE_REFRESH_EVERY = 6;
const STREAM_PATTERN_EVERY = 15;
/** Push React state for local skeleton at most this often (~48 fps; sim still advances every animation frame). */
const STREAM_PREVIEW_STATE_MS = 1000 / 48;
/** HUD vitals update interval while streaming (ms). */
const STREAM_HUD_MS = 90;
const STREAM_CLOSED_LOOP_KICK_MS = 2800;
/** While streaming, re-query LTM + room_environment index for the narrative panel (ms). */
const NARRATIVE_RECALL_INTERVAL_MS = 12000;

type ClosedLoopDispatchItem = {
  command?: string;
  priority?: string;
  reason?: string;
  source?: string;
};

function extractClosedLoopDispatches(
  stages: Record<string, unknown> | undefined,
): { items: ClosedLoopDispatchItem[]; pipelineSource?: string } {
  const d = stages?.dispatch as Record<string, unknown> | undefined;
  if (!d || !Array.isArray(d.items)) return { items: [] };
  const items = [...(d.items as ClosedLoopDispatchItem[])];
  const parallel = d.parallel_pack_dispatches as ClosedLoopDispatchItem[] | undefined;
  if (Array.isArray(parallel) && parallel.length) items.push(...parallel);
  return {
    items,
    pipelineSource: typeof d.source === "string" ? d.source : undefined,
  };
}

/** Chair mesh comes from PLECTO after `syncElderlyChairToGateway` — no duplicate client prop. */

/** 3D viewport: grid + skeleton only (no zone shells, furniture, or other scene props). */
const EMPTY_TOPOLOGY: SceneTopologyZone3D[] = [];

function isPoseOnlyEntity(e: SceneEntity3D): boolean {
  const c = e.concept.toLowerCase();
  return c === "body_joint" || c === "hand" || c === "human";
}

function isWifiDensePoseCanvasEntity(e: SceneEntity3D): boolean {
  if (isPoseOnlyEntity(e)) return true;
  const src = e.attributes?.source;
  return src === "ruview_observatory" || src === "stream_preview";
}

type ObservatoryLive = {
  hr: number;
  br: number;
  confPct: number;
  rssi: number;
  variance: number;
  motionLevel: string;
  persons: number;
  pose: string;
  motionScore: number;
  activity: string;
  transition: string | null;
  simT: number;
  rssiSpark: number[];
  rawForDetails: Record<string, unknown>;
  edgeModuleKeys: string[];
  /** Single-person scenarios: camera follow track id `${scenario}_${personId}`. */
  primaryTrackId: string | null;
};

function buildObservatoryLiveFromSensing(
  sensing: Record<string, unknown>,
  selectedScenario: string,
  t: number,
  sparkBuf: { current: number[] },
): ObservatoryLive {
  const vs = (sensing.vital_signs as Record<string, unknown>) ?? {};
  const persons = Array.isArray(sensing.persons) ? sensing.persons : [];
  const p0 =
    persons[0] && typeof persons[0] === "object" ? (persons[0] as Record<string, unknown>) : undefined;
  const em = (sensing.edge_modules as Record<string, unknown>) ?? {};
  const ps = em.pattern_sequence as Record<string, unknown> | undefined;
  const feat = (sensing.features as Record<string, unknown>) ?? {};
  const cls = (sensing.classification as Record<string, unknown>) ?? {};
  const hrConf = Number(vs.heart_rate_confidence) || 0;
  const brConf = Number(vs.breathing_confidence) || 0;
  const rssi = Number(feat.mean_rssi) || -45;
  sparkBuf.current = [...sparkBuf.current.slice(-39), rssi];
  const edgeModuleKeys = Object.keys(em);
  const primaryTrackId =
    persons.length === 1 && p0 ? `${selectedScenario}_${String(p0.id ?? "p0")}` : null;
  return {
    hr: Number(vs.heart_rate_bpm) || 0,
    br: Number(vs.breathing_rate_bpm) || 0,
    confPct: Math.round(((hrConf + brConf) / 2) * 100),
    rssi,
    variance: Number(feat.variance) || 0,
    motionLevel: String(cls.motion_level ?? "absent"),
    persons: Number(sensing.estimated_persons) || persons.length,
    pose: p0 ? String(p0.pose ?? "—") : "—",
    motionScore: p0 && typeof p0.motion_score === "number" ? p0.motion_score : 0,
    activity: String(ps?.activity ?? "—"),
    transition: ps?.transition != null ? String(ps.transition) : null,
    simT: t,
    rssiSpark: [...sparkBuf.current],
    edgeModuleKeys,
    primaryTrackId,
    rawForDetails: {
      scenario: sensing.scenario,
      persons: sensing.persons,
      vital_signs: sensing.vital_signs,
      edge_modules: sensing.edge_modules,
    },
  };
}

function normalizeScene(raw: unknown): {
  entities: SceneEntity3D[];
  edges: SceneEdge3D[];
  topology: SceneTopologyZone3D[];
} {
  if (!raw || typeof raw !== "object") return { entities: [], edges: [], topology: [] };
  const o = raw as Record<string, unknown>;
  return {
    entities: (Array.isArray(o.entities) ? o.entities : []) as SceneEntity3D[],
    edges: (Array.isArray(o.edges) ? o.edges : []) as SceneEdge3D[],
    topology: (Array.isArray(o.topology) ? o.topology : []) as SceneTopologyZone3D[],
  };
}

async function apiGetPlecto(path: string): Promise<unknown> {
  const r = await fetch(`${PLECTO}${path}`, { cache: "no-store" });
  const text = await r.text();
  if (!r.ok) throw new Error(text || r.statusText);
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

async function apiPostPlecto(path: string, body: object): Promise<unknown> {
  const r = await fetch(`${PLECTO}${path}`, {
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

function pitchBodyFrame(personId: string) {
  const root = { x: 2.15, y: 1.02, z: 2.0 };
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

function presenceUi(motionLevel: string): { label: string; className: string } {
  const m = motionLevel.toLowerCase();
  if (m === "active") {
    return {
      label: "ACTIVE",
      className:
        "border border-[rgba(255,176,32,0.3)] bg-[rgba(255,176,32,0.1)] text-[#ffb020] shadow-[0_0_20px_rgba(255,176,32,0.1)]",
    };
  }
  if (m.includes("still") || m.includes("present")) {
    return {
      label: "PRESENT",
      className:
        "border border-[rgba(0,216,120,0.3)] bg-[rgba(0,216,120,0.1)] text-[#00d878] shadow-[0_0_20px_rgba(0,216,120,0.1)]",
    };
  }
  return {
    label: "ABSENT",
    className: "border border-white/[0.05] bg-white/[0.03] text-[rgba(232,236,224,0.4)]",
  };
}

function RssiSparkline({ values }: { values: number[] }) {
  const w = 200;
  const h = 48;
  if (values.length < 2) {
    return <div className="h-12 w-full rounded-md bg-black/30" style={{ minHeight: 48 }} />;
  }
  const min = Math.min(...values);
  const max = Math.max(...values);
  const range = max - min || 1;
  const pts = values
    .map((v, i) => {
      const x = (i / (values.length - 1)) * w;
      const y = h - ((v - min) / range) * (h - 4) - 2;
      return `${x},${y}`;
    })
    .join(" ");
  return (
    <svg width="100%" height={48} viewBox={`0 0 ${w} ${h}`} className="rounded-md bg-black/30" preserveAspectRatio="none">
      <polyline fill="none" stroke="#2090ff" strokeWidth="1.5" points={pts} vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

const EDGE_BADGE_COLORS = ["#00d878", "#ff4060", "#ffb020", "#2090ff", "#ff3040", "#7e57c2"];

function ruviewScenarioMenuLabel(id: string): string {
  return id.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

/** Spill / skeleton-demo entities share the room with observatory streams and sit on top of avatars. */
function hideRuviewStreamSceneClutter(e: SceneEntity3D): boolean {
  const c = e.concept.toLowerCase();
  if (c === "spill" || c === "hazard") return true;
  const gw = (e as SceneEntity3D & { gateway_id?: string }).gateway_id;
  if (gw === "ruview_lab_ui") return true;
  return false;
}

/**
 * Gateway-synced elderly-care chair is at the same (x,z) as the seated avatar in demo-data (~1, -1.5).
 * The proxy mesh (seat + back) clips through the skeleton; hide it while streaming. Also drops a stale
 * chair when switching to non-elderly scenarios.
 */
function hideWifiDenseposeChairProxy(e: SceneEntity3D, gatewayId: string): boolean {
  if (e.concept.toLowerCase() !== "furniture") return false;
  if ((e.attributes?.kind ?? "").toLowerCase() !== "chair") return false;
  const gw = (e as SceneEntity3D & { gateway_id?: string }).gateway_id;
  return gw === gatewayId;
}

type ClosedLoopStageRec = { ok?: boolean; skipped?: boolean; reason?: string; error?: string };

function closedLoopStageVisual(
  stages: Record<string, ClosedLoopStageRec> | undefined,
  key: string,
): "ok" | "skip" | "bad" | "idle" {
  const s = stages?.[key];
  if (!s) return "idle";
  if (s.error) return "bad";
  if (s.skipped || s.reason === "ltm_disabled" || s.reason === "spatial_agent_disabled") return "skip";
  if (s.ok === false) return "bad";
  if (s.ok) return "ok";
  return "idle";
}

export default function RuViewDensePoseLab() {
  const [sceneRaw, setSceneRaw] = useState<unknown>(null);
  const [ruviewOverlay, setRuviewOverlay] = useState<SceneEntity3D[]>([]);
  const [wsEnabled, setWsEnabled] = useState(false);
  const [wsUrl, setWsUrl] = useState("ws://127.0.0.1:3001/ws/sensing");
  const [wsStatus, setWsStatus] = useState<"off" | "connecting" | "open" | "error">("off");
  const [ruviewHttpStatus, setRuviewHttpStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [selectedScenario, setSelectedScenario] = useState<string>("elderly_care");
  const [streamDemoToPlecto, setStreamDemoToPlecto] = useState(false);
  const [observatoryLive, setObservatoryLive] = useState<ObservatoryLive | null>(null);
  const [sceneOk, setSceneOk] = useState(false);
  const scenarioSimTRef = useRef(0);
  const sparkRef = useRef<number[]>([]);
  const streamHttpInFlightRef = useRef(false);
  const streamClosedLoopKickRef = useRef(false);
  const [closedLoopStatus, setClosedLoopStatus] = useState<Record<string, unknown> | null>(null);
  const [closedLoopPollErr, setClosedLoopPollErr] = useState<string | null>(null);
  /** Stops demo-driven GET polling and the post-stream auto-tick; server background worker is unchanged. */
  const [closedLoopDemoPaused, setClosedLoopDemoPaused] = useState(false);
  const [streamPreviewEntities, setStreamPreviewEntities] = useState<SceneEntity3D[]>([]);
  const [memoryHitsPreview, setMemoryHitsPreview] = useState<
    { id?: string; score?: number; content?: string }[] | null
  >(null);
  const [roomHitsPreview, setRoomHitsPreview] = useState<{ room_id?: string; summary_text?: string; score?: number }[] | null>(
    null,
  );
  const [narrativeRecallErr, setNarrativeRecallErr] = useState<string | null>(null);
  const [narrativeRecallBusy, setNarrativeRecallBusy] = useState(false);
  const [roomSeedBusy, setRoomSeedBusy] = useState(false);

  const { entities: plectoEnt } = useMemo(() => normalizeScene(sceneRaw), [sceneRaw]);

  const displayEntities = useMemo(() => {
    let base = plectoEnt;
    if (ruviewOverlay.length > 0) {
      base = plectoEnt.filter((e) => {
        const c = e.concept.toLowerCase();
        return c !== "body_joint" && c !== "hand" && c !== "human";
      });
    }
    if (streamDemoToPlecto) {
      base = base.filter((e) => !hideRuviewStreamSceneClutter(e));
      base = base.filter((e) => !hideWifiDenseposeChairProxy(e, WIFI_DENSEPOSE_GATEWAY_ID));
      const prefix = `${selectedScenario}_`;
      base = base.filter((e) => {
        const c = e.concept.toLowerCase();
        if (c !== "body_joint" && c !== "hand" && c !== "human") return true;
        return (e.attributes?.track_id ?? "").startsWith(prefix);
      });
      if (streamPreviewEntities.length > 0) {
        base = base.filter((e) => {
          const c = e.concept.toLowerCase();
          if (c !== "body_joint" && c !== "hand" && c !== "human") return true;
          const tid = e.attributes?.track_id ?? "";
          if (tid.startsWith(prefix)) return false;
          return true;
        });
      }
    }
    const ruAnim =
      streamDemoToPlecto ? ruviewObservatoryPropEntitiesForScenario(selectedScenario) : [];
    return [...base, ...streamPreviewEntities, ...ruviewOverlay, ...ruAnim];
  }, [
    plectoEnt,
    ruviewOverlay,
    streamDemoToPlecto,
    selectedScenario,
    streamPreviewEntities,
  ]);

  const densePoseCanvasEntities = useMemo(
    () => displayEntities.filter(isWifiDensePoseCanvasEntity),
    [displayEntities],
  );

  const refreshPlecto = useCallback(async () => {
    try {
      const raw = await apiGetPlecto("/scene");
      setSceneRaw(raw);
      setSceneOk(true);
    } catch {
      setSceneOk(false);
    }
  }, []);

  const liveNarrativeSignals = useMemo((): NarrativeLive | null => {
    if (!observatoryLive) return null;
    return {
      pose: observatoryLive.pose,
      activity: observatoryLive.activity,
      transition: observatoryLive.transition,
      motionLevel: observatoryLive.motionLevel,
      persons: observatoryLive.persons,
      edgeModuleKeys: observatoryLive.edgeModuleKeys,
    };
  }, [observatoryLive]);

  const platformNarrative = useMemo(
    () => buildPlatformNarrative(selectedScenario, liveNarrativeSignals),
    [selectedScenario, liveNarrativeSignals],
  );

  const refreshNarrativeRecall = useCallback(async () => {
    setNarrativeRecallBusy(true);
    setNarrativeRecallErr(null);
    const qMem = platformNarrative.memoryQuery;
    const qRoom = platformNarrative.roomSearchQuery;
    try {
      const [memRes, roomRes] = await Promise.allSettled([
        apiPostPlecto("/memory/query", { query: qMem, top_k: 5 }),
        apiPostPlecto("/perception/room/search", { query: qRoom, top_k: 4 }),
      ]);
      if (memRes.status === "fulfilled" && typeof memRes.value === "object" && memRes.value && "hits" in memRes.value) {
        setMemoryHitsPreview((memRes.value as { hits: unknown[] }).hits as { id?: string; score?: number; content?: string }[]);
      } else {
        setMemoryHitsPreview(null);
        if (memRes.status === "rejected") {
          const msg = memRes.reason instanceof Error ? memRes.reason.message : String(memRes.reason);
          if (!msg.includes("503") && !msg.includes("LTM")) setNarrativeRecallErr(msg);
        }
      }
      if (roomRes.status === "fulfilled" && typeof roomRes.value === "object" && roomRes.value && "hits" in roomRes.value) {
        setRoomHitsPreview(
          (roomRes.value as { hits: unknown[] }).hits as { room_id?: string; summary_text?: string; score?: number }[],
        );
      } else {
        setRoomHitsPreview(null);
      }
      if (memRes.status === "rejected" && roomRes.status === "rejected") {
        const m = memRes.reason instanceof Error ? memRes.reason.message : String(memRes.reason);
        setNarrativeRecallErr(m.includes("503") || m.includes("LTM") ? "LTM / room store off (set DATABASE_URL on orchestrator)." : m);
      }
    } catch (e) {
      setNarrativeRecallErr(e instanceof Error ? e.message : String(e));
    } finally {
      setNarrativeRecallBusy(false);
    }
  }, [platformNarrative.memoryQuery, platformNarrative.roomSearchQuery]);

  const seedDemoRoomEnvironment = useCallback(async () => {
    setRoomSeedBusy(true);
    setError(null);
    try {
      const seed = scenarioRoomSeedOrDefault(selectedScenario);
      await apiPostPlecto("/perception/room", {
        room_id: platformNarrative.zoneId,
        payload: seed.payload,
        summary_text: seed.summary_text,
        journal_memory: true,
        sync_world_topology: false,
        sync_world_objects: false,
        gateway_id: WIFI_DENSEPOSE_GATEWAY_ID,
      });
      await refreshNarrativeRecall();
      await refreshPlecto();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setRoomSeedBusy(false);
    }
  }, [selectedScenario, platformNarrative.zoneId, refreshNarrativeRecall, refreshPlecto]);

  useEffect(() => {
    if (!streamDemoToPlecto) return;
    void refreshNarrativeRecall();
    const id = window.setInterval(() => void refreshNarrativeRecall(), NARRATIVE_RECALL_INTERVAL_MS);
    return () => window.clearInterval(id);
  }, [streamDemoToPlecto, refreshNarrativeRecall]);

  const refreshClosedLoopStatus = useCallback(async () => {
    try {
      const raw = await apiGetPlecto("/platform/closed-loop");
      setClosedLoopStatus(raw as Record<string, unknown>);
      setClosedLoopPollErr(null);
    } catch (e) {
      setClosedLoopPollErr(e instanceof Error ? e.message : String(e));
    }
  }, []);

  useEffect(() => {
    void refreshPlecto();
  }, [refreshPlecto]);

  useEffect(() => {
    void refreshClosedLoopStatus();
    if (closedLoopDemoPaused) return;
    const id = window.setInterval(() => void refreshClosedLoopStatus(), 3000);
    return () => window.clearInterval(id);
  }, [refreshClosedLoopStatus, closedLoopDemoPaused]);

  /** One closed-loop tick after stream starts so the audience sees a dispatch without waiting for the server worker. */
  useEffect(() => {
    if (!streamDemoToPlecto) {
      streamClosedLoopKickRef.current = false;
      return;
    }
    if (closedLoopDemoPaused) {
      streamClosedLoopKickRef.current = false;
      return;
    }
    if (streamClosedLoopKickRef.current) return;
    streamClosedLoopKickRef.current = true;
    const tid = window.setTimeout(() => {
      void (async () => {
        try {
          await apiPostPlecto("/platform/closed-loop/tick", {});
          await refreshClosedLoopStatus();
        } catch {
          streamClosedLoopKickRef.current = false;
        }
      })();
    }, STREAM_CLOSED_LOOP_KICK_MS);
    return () => window.clearTimeout(tid);
  }, [streamDemoToPlecto, closedLoopDemoPaused, refreshClosedLoopStatus]);

  useEffect(() => {
    if (!wsEnabled || !wsUrl.trim()) {
      setWsStatus("off");
      return;
    }
    setWsStatus("connecting");
    let closed = false;
    const ws = new WebSocket(wsUrl.trim());
    ws.onopen = () => {
      if (!closed) setWsStatus("open");
    };
    ws.onerror = () => {
      if (!closed) setWsStatus("error");
    };
    ws.onclose = () => {
      if (!closed) setWsStatus((s) => (s === "open" ? "off" : s));
    };
    ws.onmessage = (ev) => {
      try {
        const data = JSON.parse(ev.data as string);
        const joints = ruviewPayloadToJointEntities(data, "ruview_ws");
        if (joints.length) setRuviewOverlay(joints);
      } catch {
        try {
          const joints = ruviewPayloadToJointEntities(
            { raw: ev.data } as unknown,
            "ruview_ws",
          );
          if (joints.length) setRuviewOverlay(joints);
        } catch {
          /* ignore */
        }
      }
    };
    return () => {
      closed = true;
      ws.close();
    };
  }, [wsEnabled, wsUrl]);

  useEffect(() => {
    if (!streamDemoToPlecto) {
      setObservatoryLive(null);
      setStreamPreviewEntities([]);
      sparkRef.current = [];
      return;
    }
    setWsEnabled(false);
    setRuviewOverlay([]);
    scenarioSimTRef.current = 0;
    sparkRef.current = [];
    let ticks = 0;
    let patternEvery = 0;
    let raf = 0;
    let lastFrame = performance.now();
    let lastPreviewMs = 0;
    let lastHudMs = 0;

    const stepVisual = (now: number) => {
      const dt = Math.min(0.042, Math.max(0, (now - lastFrame) / 1000));
      lastFrame = now;
      scenarioSimTRef.current += dt;
      const loopSec = ruviewScenarioLoopSeconds(selectedScenario);
      const t = scenarioSimTRef.current % loopSec;
      let sensing: Record<string, unknown>;
      try {
        sensing = generateRuViewObservatoryFrame(selectedScenario, t) as Record<string, unknown>;
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e));
        setStreamDemoToPlecto(false);
        return;
      }
      const persons = Array.isArray(sensing.persons) ? sensing.persons : [];
      const frames = ruviewSensingPersonsToBodyFrames(persons, selectedScenario, t);
      if (now - lastPreviewMs >= STREAM_PREVIEW_STATE_MS) {
        lastPreviewMs = now;
        setStreamPreviewEntities(
          frames.length ? plectoBodyFramesToPreviewEntities(frames, WIFI_DENSEPOSE_GATEWAY_ID) : [],
        );
      }
      if (now - lastHudMs >= STREAM_HUD_MS) {
        lastHudMs = now;
        setObservatoryLive(buildObservatoryLiveFromSensing(sensing, selectedScenario, t, sparkRef));
      }
      raf = requestAnimationFrame(stepVisual);
    };
    raf = requestAnimationFrame(stepVisual);

    const id = window.setInterval(() => {
      const loopSec = ruviewScenarioLoopSeconds(selectedScenario);
      const t = scenarioSimTRef.current % loopSec;
      let sensing: Record<string, unknown>;
      try {
        sensing = generateRuViewObservatoryFrame(selectedScenario, t) as Record<string, unknown>;
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e));
        setStreamDemoToPlecto(false);
        return;
      }
      const persons = Array.isArray(sensing.persons) ? sensing.persons : [];
      const p0 =
        persons[0] && typeof persons[0] === "object" ? (persons[0] as Record<string, unknown>) : undefined;
      const em = (sensing.edge_modules as Record<string, unknown>) ?? {};
      const edgeModuleKeys = Object.keys(em);

      void (async () => {
        if (streamHttpInFlightRef.current) return;
        streamHttpInFlightRef.current = true;
        try {
          const frames = ruviewSensingPersonsToBodyFrames(persons, selectedScenario, t);
          if (frames.length > 0) {
            await Promise.all(
              frames.map((frame) =>
                apiPostPlecto("/perception/body", {
                  gateway_id: WIFI_DENSEPOSE_GATEWAY_ID,
                  frame,
                  motion_latent: false,
                }),
              ),
            );
          }
          ticks += 1;
          if (ticks % STREAM_SCENE_REFRESH_EVERY === 0) await refreshPlecto();
          patternEvery += 1;
          if (patternEvery >= STREAM_PATTERN_EVERY) {
            patternEvery = 0;
            const modSummary = edgeModuleKeys.slice(0, 5).join(", ") || "ambient";
            const line = `RuView observatory: scenario=${String(sensing.scenario ?? selectedScenario)} persons=${persons.length} modules=[${modSummary}] pose=${p0 ? String(p0.pose ?? "") : "none"}`;
            const primaryPerson = frames[0]?.person_tracking_id ?? `${selectedScenario}_scene`;
            try {
              await apiPostPlecto("/perception/pattern", {
                text: line,
                room_id: "zone_living_room",
                person_id: primaryPerson,
                metadata: { source: "ruview_observatory_demo", scenario: sensing.scenario ?? selectedScenario },
              });
            } catch {
              /* LTM optional */
            }
          }
        } catch (e) {
          setError(e instanceof Error ? e.message : String(e));
          setStreamDemoToPlecto(false);
        } finally {
          streamHttpInFlightRef.current = false;
        }
      })();
    }, STREAM_ORCHESTRATOR_INTERVAL_MS);

    return () => {
      cancelAnimationFrame(raf);
      window.clearInterval(id);
      setObservatoryLive(null);
      setStreamPreviewEntities([]);
      sparkRef.current = [];
    };
  }, [streamDemoToPlecto, selectedScenario, refreshPlecto]);

  const syncElderlyChairToGateway = useCallback(async () => {
    const r = await fetch(`${GW}/sync/entities`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        gateway_id: WIFI_DENSEPOSE_GATEWAY_ID,
        entities: [
          {
            local_entity_id: "ruview_chair_elderly",
            concept: "furniture",
            x: RUVIEW_ELDERLY_CARE_CHAIR_M.x,
            y: RUVIEW_ELDERLY_CARE_CHAIR_M.y,
            z: RUVIEW_ELDERLY_CARE_CHAIR_M.z,
            zone_id: "zone_living_room",
            attributes: { kind: "chair", scenario: "elderly_care" },
          },
        ],
      }),
    });
    if (!r.ok) {
      const text = await r.text();
      throw new Error(text || r.statusText);
    }
  }, []);

  const probeRuviewHttp = useCallback(async () => {
    setRuviewHttpStatus(null);
    const paths = ["api/v1/sensing", "api/v1/vital-signs", "health"];
    for (const p of paths) {
      try {
        const r = await fetch(`${RUVIEW}/${p}`, { cache: "no-store" });
        if (r.ok) {
          setRuviewHttpStatus(`OK · /${p}`);
          return;
        }
      } catch {
        /* next */
      }
    }
    setRuviewHttpStatus("Unreachable (start Docker: ruvnet/wifi-densepose, set RUVIEW_HTTP_URL if needed)");
  }, []);

  const runClosedLoopTickNow = useCallback(async () => {
    setBusy(true);
    setError(null);
    try {
      await apiPostPlecto("/platform/closed-loop/tick", {});
      await refreshClosedLoopStatus();
      await refreshPlecto();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }, [refreshClosedLoopStatus, refreshPlecto]);

  const runDemo = useCallback(async () => {
    setBusy(true);
    setError(null);
    try {
      await fetch(`${GW}/sync/entities`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          gateway_id: "ruview_lab_ui",
          entities: [
            {
              local_entity_id: "lab_spill",
              concept: "spill",
              x: 2.6,
              y: 0,
              z: 1.9,
              zone_id: "zone_living_room",
              attributes: { label: "wet floor" },
            },
          ],
        }),
      });
      await apiPostPlecto("/perception/body", {
        gateway_id: "ruview_lab_ui",
        frame: pitchBodyFrame("densepose_demo"),
        motion_latent: false,
      });
      setRuviewOverlay([]);
      await refreshPlecto();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }, [refreshPlecto]);

  const live = observatoryLive;
  const presence = live ? presenceUi(live.motionLevel) : presenceUi("absent");
  const hrBarPct = live && live.hr > 0 ? Math.min(100, (live.hr / 120) * 100) : 0;
  const brBarPct = live && live.br > 0 ? Math.min(100, (live.br / 30) * 100) : 0;
  const confBarPct = live ? Math.min(100, live.confPct) : 0;

  const clHistory = Array.isArray(closedLoopStatus?.history)
    ? (closedLoopStatus?.history as Record<string, unknown>[])
    : [];
  const lastCl = clHistory[0] as
    | {
        stages?: Record<string, ClosedLoopStageRec & { goal?: string; source?: string; items?: unknown[] }>;
        duration_ms?: number;
        ts_unix_ms?: number;
        error?: string;
      }
    | undefined; // top-level error from failed background tick
  const clStages = lastCl?.stages as Record<string, ClosedLoopStageRec & { goal?: string; source?: string; items?: unknown[] }> | undefined;
  const clDispatchBundle = extractClosedLoopDispatches(clStages as unknown as Record<string, unknown> | undefined);
  const primaryDispatch = clDispatchBundle.items[0];
  const dispatchIsRealAction =
    primaryDispatch?.command && String(primaryDispatch.command).toUpperCase() !== "NO_OP";
  const clPipeline: { key: string; label: string }[] = [
    { key: "ingest", label: "Ingest" },
    { key: "embed", label: "Embed" },
    { key: "intent", label: "Intent" },
    { key: "llm", label: "LLM" },
    { key: "dispatch", label: "Dispatch" },
  ];

  return (
    <div className="relative min-h-screen pb-28">
      {/* Top HUD — WiFi DensePose lab */}
      <header className="pointer-events-none relative z-10 flex flex-col gap-6 px-5 pt-6 md:flex-row md:items-start md:justify-between md:px-7">
        <div className="pointer-events-auto">
          <div
            className="text-[clamp(1.5rem,4vw,2rem)] font-bold tracking-tight text-[#e8ece0]"
            style={{ textShadow: "0 0 30px rgba(0, 216, 120, 0.3)" }}
          >
            <span className="text-[#00d878]">WiFi</span> DensePose
          </div>
          <p className="rv-mono mt-1 max-w-xl text-[11px] font-medium uppercase tracking-[0.2em] text-[rgba(232,236,224,0.55)]">
            Room memory · human–environment model · closed loop (not pose-only)
          </p>
        </div>

        <div className="pointer-events-auto flex flex-wrap items-center justify-end gap-3">
          <div className="flex items-center gap-2 rounded-full border border-[rgba(0,210,120,0.25)] bg-[rgba(0,216,120,0.1)] px-3 py-1.5">
            <span
              className={`h-1.5 w-1.5 rounded-full bg-[#00d878] shadow-[0_0_6px_#00d878] ${sceneOk ? "rv-pulse-dot" : ""}`}
            />
            <span className="rv-mono text-[11px] font-medium uppercase tracking-wider text-[#00d878]">
              PLECTO {sceneOk ? "LINKED" : "OFFLINE"}
            </span>
          </div>

          <div className="flex items-center gap-2 rounded-full border border-[rgba(255,176,32,0.25)] bg-[rgba(255,176,32,0.1)] px-3 py-1.5">
            {streamDemoToPlecto ? (
              <span className="rv-pulse-dot text-[10px] text-[#00d878]">▶</span>
            ) : null}
            <span className="rv-mono max-w-[140px] truncate text-[11px] font-medium tracking-wide text-[#ffb020]">
              {streamDemoToPlecto ? ruviewScenarioMenuLabel(selectedScenario) : "IDLE"}
            </span>
          </div>

          <div className="flex items-center gap-2 rounded-full border border-white/10 bg-white/[0.06] px-3 py-1.5">
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                wsStatus === "open"
                  ? "rv-pulse-dot bg-[#00d878] shadow-[0_0_6px_#00d878]"
                  : wsStatus === "error"
                    ? "bg-[#ff3040]"
                    : "bg-[#ffb020]"
              }`}
            />
            <span className="rv-mono text-[11px] uppercase tracking-wider text-[rgba(232,236,224,0.55)]">
              WS {wsStatus}
            </span>
          </div>

          <Link
            href="/experience"
            className="rounded-full border border-white/10 px-4 py-2 text-xs text-[rgba(232,236,224,0.85)] transition-colors hover:border-[rgba(0,210,120,0.35)] hover:text-[#e8ece0]"
          >
            Walkthrough
          </Link>
          <Link
            href="/"
            className="rounded-full border border-[rgba(0,210,120,0.3)] px-4 py-2 text-xs text-[#00d878] transition-colors hover:bg-[rgba(0,216,120,0.08)]"
          >
            API console
          </Link>
        </div>
      </header>

      {error ? (
        <div className="mx-5 mb-4 rounded-xl border border-[rgba(255,48,64,0.4)] bg-[rgba(255,48,64,0.12)] px-4 py-3 text-sm text-[#ffb4bc] md:mx-7">
          {error}
        </div>
      ) : null}

      <div className="mx-auto flex max-w-[1600px] flex-col gap-5 px-5 pb-8 md:flex-row md:items-start md:gap-6 md:px-7">
        {/* Left: Vital Signs — data-panel */}
        <aside className="w-full shrink-0 md:sticky md:top-6 md:w-[220px]">
          <div className="rounded-xl border border-[rgba(0,210,120,0.2)] bg-[rgba(8,16,28,0.85)] p-4 shadow-lg backdrop-blur-md">
            <div className="rv-mono mb-3.5 border-b border-white/[0.06] pb-2 text-[10px] font-semibold uppercase tracking-[0.2em] text-[rgba(232,236,224,0.4)]">
              Vital Signs
            </div>

            <div className="mb-4 flex gap-3">
              <div className="w-6 pt-0.5 text-center text-xl leading-none text-[#ff4060]">♡</div>
              <div className="min-w-0 flex-1">
                <div className="text-[10px] font-medium uppercase tracking-wide text-[rgba(232,236,224,0.4)]">
                  Heart rate
                </div>
                <div className="rv-mono mt-0.5 text-[26px] font-semibold leading-tight text-[#e8ece0]">
                  {live && live.hr > 0 ? live.hr : "—"}{" "}
                  <span className="text-xs font-normal text-[rgba(232,236,224,0.55)]">BPM</span>
                </div>
                <div className="mt-1.5 h-0.5 overflow-hidden rounded-sm bg-white/[0.06]">
                  <div
                    className="rv-vital-bar-fill h-full rounded-sm bg-[#ff4060]"
                    style={{ width: `${hrBarPct}%` }}
                  />
                </div>
              </div>
            </div>

            <div className="mb-4 flex gap-3">
              <div className="w-6 pt-0.5 text-center text-xl leading-none text-[#00d878]">☼</div>
              <div className="min-w-0 flex-1">
                <div className="text-[10px] font-medium uppercase tracking-wide text-[rgba(232,236,224,0.4)]">
                  Respiration
                </div>
                <div className="rv-mono mt-0.5 text-[26px] font-semibold leading-tight text-[#e8ece0]">
                  {live && live.br > 0 ? live.br : "—"}{" "}
                  <span className="text-xs font-normal text-[rgba(232,236,224,0.55)]">RPM</span>
                </div>
                <div className="mt-1.5 h-0.5 overflow-hidden rounded-sm bg-white/[0.06]">
                  <div
                    className="rv-vital-bar-fill h-full rounded-sm bg-[#00d878]"
                    style={{ width: `${brBarPct}%` }}
                  />
                </div>
              </div>
            </div>

            <div className="flex gap-3">
              <div className="w-6 pt-0.5 text-center text-xl leading-none text-[#ffb020]">⚖</div>
              <div className="min-w-0 flex-1">
                <div className="text-[10px] font-medium uppercase tracking-wide text-[rgba(232,236,224,0.4)]">
                  Confidence
                </div>
                <div className="rv-mono mt-0.5 text-[26px] font-semibold leading-tight text-[#e8ece0]">
                  {live && live.confPct > 0 ? live.confPct : "—"}
                  <span className="text-xs font-normal text-[rgba(232,236,224,0.55)]">%</span>
                </div>
                <div className="mt-1.5 h-0.5 overflow-hidden rounded-sm bg-white/[0.06]">
                  <div
                    className="rv-vital-bar-fill h-full rounded-sm bg-[#ffb020]"
                    style={{ width: `${confBarPct}%` }}
                  />
                </div>
              </div>
            </div>
          </div>
        </aside>

        <div className="min-w-0 flex-1 space-y-5">
          {/* Right column top: WiFi Signal + Presence */}
          <div className="grid gap-5 lg:grid-cols-2">
            <div className="rounded-xl border border-[rgba(0,210,120,0.2)] bg-[rgba(8,16,28,0.85)] p-4 backdrop-blur-md">
              <div className="rv-mono mb-3 border-b border-white/[0.06] pb-2 text-[10px] font-semibold uppercase tracking-[0.2em] text-[rgba(232,236,224,0.4)]">
                WiFi Signal
              </div>
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] tracking-wide text-[rgba(232,236,224,0.4)]">RSSI</span>
                  <span className="rv-mono text-[13px] font-semibold text-[#2090ff]">
                    {live ? `${live.rssi.toFixed(1)} dBm` : "—"}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-[11px] tracking-wide text-[rgba(232,236,224,0.4)]">Variance</span>
                  <span className="rv-mono text-[13px] font-semibold text-[#2090ff]">
                    {live ? live.variance.toFixed(2) : "—"}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-[11px] tracking-wide text-[rgba(232,236,224,0.4)]">Motion</span>
                  <span className="rv-mono text-[13px] font-semibold text-[#2090ff]">
                    {live ? live.motionScore.toFixed(0) : "—"}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-[11px] tracking-wide text-[rgba(232,236,224,0.4)]">Persons</span>
                  <span className="rv-mono text-[13px] font-semibold text-[#2090ff]">{live ? live.persons : "—"}</span>
                </div>
              </div>
              <div className="mt-2">
                <RssiSparkline values={live?.rssiSpark ?? []} />
              </div>

              <div className="rv-mono mb-2 mt-4 border-b border-white/[0.06] pb-2 text-[10px] font-semibold uppercase tracking-[0.2em] text-[rgba(232,236,224,0.4)]">
                Presence
              </div>
              <div
                className={`rv-mono rounded-lg py-2 text-center text-sm font-semibold uppercase tracking-[0.15em] transition-all duration-500 ${presence.className}`}
              >
                {presence.label}
              </div>
              {live ? (
                <p className="rv-mono mt-2 text-center text-[10px] text-[rgba(232,236,224,0.45)]">
                  pose {live.pose} · t={live.simT.toFixed(1)}s
                </p>
              ) : null}
            </div>

            {/* Bridge controls */}
            <div className="rounded-xl border border-[rgba(0,210,120,0.2)] bg-[rgba(8,16,28,0.85)] p-4 backdrop-blur-md">
              <div className="rv-mono mb-3 border-b border-white/[0.06] pb-2 text-[10px] font-semibold uppercase tracking-[0.2em] text-[rgba(232,236,224,0.4)]">
                PLECTO bridge
              </div>
              <p className="mb-2 text-[11px] leading-relaxed text-[rgba(232,236,224,0.55)]">
                Optional bridge: HTTP proxy to your sensing stack (<span className="rv-mono text-[#2090ff]">RUVIEW_HTTP_URL</span>
                ). Pick any RuView observatory scenario (elder care, fall, crowd, gesture, …) — same generator as the
                reference CSI demos — and stream synthesized bodies into PLECTO.
              </p>
              <p className="mb-3 text-[10px] leading-relaxed text-[rgba(232,236,224,0.42)]">
                <strong className="text-[rgba(232,236,224,0.55)]">What runs where:</strong> the 3D skeleton is driven by a
                smooth local preview (~{Math.round(1000 / STREAM_PREVIEW_STATE_MS)} fps state updates, physics time stepped
                each frame) while orchestrator sync stays light (~{Math.round(1000 / STREAM_ORCHESTRATOR_INTERVAL_MS)} Hz
                parallel body posts, guarded queue). Optional chair sync for elderly care,{" "}
                <span className="rv-mono text-[rgba(232,236,224,0.5)]">POST /perception/body</span>, periodic{" "}
                <span className="rv-mono text-[rgba(232,236,224,0.5)]">GET /scene</span>, and{" "}
                <span className="rv-mono text-[rgba(232,236,224,0.5)]">/perception/pattern</span>. WebSocket overlay uses live
                payloads when enabled.
              </p>
              <label className="mb-3 block text-[11px] text-[rgba(232,236,224,0.55)]">
                <span className="mb-1 block font-medium text-[rgba(232,236,224,0.45)]">Scenario</span>
                <select
                  value={selectedScenario}
                  onChange={(e) => setSelectedScenario(e.target.value)}
                  className="rv-mono w-full rounded-lg border border-white/10 bg-black/40 px-3 py-2 text-[11px] text-[#3eff8a] focus:border-[rgba(0,210,120,0.4)] focus:outline-none"
                >
                  {RUVIEW_OBSERVATORY_SCENARIOS.map((sid) => (
                    <option key={sid} value={sid}>
                      {ruviewScenarioMenuLabel(sid)}
                    </option>
                  ))}
                </select>
              </label>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => void probeRuviewHttp()}
                  className="rounded-full bg-[rgba(0,216,120,0.85)] px-3 py-2 text-[11px] font-semibold text-[#080c14] transition hover:bg-[#3eff8a]"
                >
                  Probe sensing HTTP
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void runDemo()}
                  className="rounded-full border border-[rgba(0,210,120,0.35)] px-3 py-2 text-[11px] font-semibold text-[#00d878] transition hover:bg-[rgba(0,216,120,0.08)] disabled:opacity-50"
                >
                  {busy ? "…" : "Skeleton demo"}
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    if (streamDemoToPlecto) {
                      setStreamDemoToPlecto(false);
                      return;
                    }
                    setBusy(true);
                    setError(null);
                    void (async () => {
                      try {
                        if (selectedScenario === "elderly_care") {
                          await syncElderlyChairToGateway();
                        }
                        setStreamDemoToPlecto(true);
                        await refreshPlecto();
                      } catch (e) {
                        setError(e instanceof Error ? e.message : String(e));
                      } finally {
                        setBusy(false);
                      }
                    })();
                  }}
                  className={`rounded-full px-3 py-2 text-[11px] font-semibold transition disabled:opacity-50 ${
                    streamDemoToPlecto
                      ? "border border-[rgba(255,48,64,0.45)] bg-[rgba(255,48,64,0.12)] text-[#ff6b7a] hover:bg-[rgba(255,48,64,0.18)]"
                      : "border border-[rgba(255,176,32,0.35)] bg-[rgba(255,176,32,0.12)] text-[#ffb020] hover:bg-[rgba(255,176,32,0.18)]"
                  }`}
                >
                  {streamDemoToPlecto ? "Stop → PLECTO" : "Stream scenario → PLECTO"}
                </button>
                <button
                  type="button"
                  onClick={() => void refreshPlecto()}
                  className="rounded-full border border-white/10 px-3 py-2 text-[11px] text-[rgba(232,236,224,0.75)] hover:bg-white/[0.04]"
                >
                  Refresh scene
                </button>
              </div>
              {ruviewHttpStatus ? (
                <p className="rv-mono mt-2 text-[11px] text-[#2090ff]">{ruviewHttpStatus}</p>
              ) : null}

              <label className="mt-4 flex cursor-pointer items-center gap-2 text-[11px] text-[rgba(232,236,224,0.55)]">
                <input
                  type="checkbox"
                  checked={wsEnabled}
                  onChange={(e) => {
                    setWsEnabled(e.target.checked);
                    if (!e.target.checked) setRuviewOverlay([]);
                  }}
                  className="rounded border-[rgba(0,210,120,0.35)] bg-[#080c14] text-[#00d878] focus:ring-[#00d878]"
                />
                WebSocket → 3D overlay
              </label>
              <input
                value={wsUrl}
                onChange={(e) => setWsUrl(e.target.value)}
                className="rv-mono mt-2 w-full rounded-lg border border-white/10 bg-black/40 px-3 py-2 text-[11px] text-[#3eff8a] placeholder:text-[rgba(232,236,224,0.25)]"
              />

              {live ? (
                <details className="mt-4 rounded-lg border border-white/[0.06] bg-black/30 p-2">
                  <summary className="rv-mono cursor-pointer text-[10px] uppercase tracking-wider text-[rgba(232,236,224,0.45)]">
                    Raw sensing snippet
                  </summary>
                  <pre className="rv-mono mt-2 max-h-32 overflow-auto text-[9px] leading-relaxed text-[#3eff8a]/90">
                    {JSON.stringify(live.rawForDetails, null, 0)}
                  </pre>
                </details>
              ) : null}
            </div>
          </div>

          {/* Platform value: LTM + room setup + interaction prediction (ties scenario to orchestrator story) */}
          <div className="rounded-xl border border-[rgba(32,144,255,0.28)] bg-[rgba(6,12,24,0.92)] p-4 shadow-[0_0_28px_rgba(32,144,255,0.08)] backdrop-blur-md">
            <div className="rv-mono mb-2 border-b border-white/[0.06] pb-2 text-[10px] font-semibold uppercase tracking-[0.2em] text-[rgba(232,236,224,0.4)]">
              Why PLECTO — room memory × interactions
            </div>
            <p className="mb-3 text-[12px] font-medium leading-snug text-[#e8ece0]">{platformNarrative.headline}</p>
            <p className="mb-3 text-[10px] leading-relaxed text-[rgba(232,236,224,0.48)]">
              Pose is one signal. The product persists{" "}
              <span className="rv-mono text-[#7ecbff]/90">room_environment</span> +{" "}
              <span className="rv-mono text-[#7ecbff]/90">memory_chunk</span> (layouts, routines, patterns), runs a{" "}
              <span className="rv-mono text-[#7ecbff]/90">closed-loop</span> state machine (packs + optional LLM), and
              predicts <em>how people use this space</em> — not only where joints are this frame.
            </p>
            <div className="grid gap-3 text-[11px] leading-relaxed text-[rgba(232,236,224,0.62)] md:grid-cols-3">
              <div className="rounded-lg border border-white/[0.06] bg-black/30 p-3">
                <div className="rv-mono text-[9px] uppercase tracking-wider text-[#2090ff]/90">Persisted room model</div>
                <ul className="mt-2 list-inside list-disc space-y-1 text-[10px] text-[rgba(232,236,224,0.55)]">
                  {platformNarrative.environmentLines.map((line, i) => (
                    <li key={i}>{line}</li>
                  ))}
                </ul>
              </div>
              <div className="rounded-lg border border-white/[0.06] bg-black/30 p-3">
                <div className="rv-mono text-[9px] uppercase tracking-wider text-[#7dffc8]/90">Live graph coupling</div>
                <p className="mt-2 text-[10px] text-[rgba(232,236,224,0.58)]">{platformNarrative.observation}</p>
                <p className="rv-mono mt-2 border-t border-white/[0.06] pt-2 text-[9px] text-[rgba(232,236,224,0.4)]">
                  Bodies + furniture + zones → NEAR / topology edges on each ingest.
                </p>
              </div>
              <div className="rounded-lg border border-white/[0.06] bg-black/30 p-3">
                <div className="rv-mono text-[9px] uppercase tracking-wider text-[#ffb020]/90">Prediction & policy</div>
                <ul className="mt-2 list-inside list-disc space-y-1 text-[10px] text-[rgba(232,236,224,0.55)]">
                  {platformNarrative.affordanceLines.map((line, i) => (
                    <li key={i}>{line}</li>
                  ))}
                </ul>
                <p className="mt-2 text-[10px] font-medium text-[#e8ece0]/90">{platformNarrative.prediction}</p>
              </div>
            </div>
            <p className="rv-mono mt-3 rounded-md border border-white/[0.05] bg-black/25 px-2 py-1.5 text-[9px] leading-snug text-[rgba(232,236,224,0.45)]">
              {platformNarrative.closedLoopBridge}
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              <button
                type="button"
                disabled={narrativeRecallBusy}
                onClick={() => void refreshNarrativeRecall()}
                className="rounded-full border border-[rgba(32,144,255,0.4)] bg-[rgba(32,144,255,0.12)] px-3 py-1.5 text-[10px] font-semibold text-[#7ecbff] hover:bg-[rgba(32,144,255,0.18)] disabled:opacity-50"
              >
                {narrativeRecallBusy ? "Querying…" : "Refresh LTM + room search"}
              </button>
              <button
                type="button"
                disabled={roomSeedBusy}
                onClick={() => void seedDemoRoomEnvironment()}
                className="rounded-full border border-[rgba(0,210,120,0.35)] px-3 py-1.5 text-[10px] font-semibold text-[#00d878] hover:bg-[rgba(0,216,120,0.08)] disabled:opacity-50"
              >
                {roomSeedBusy ? "Seeding…" : "Seed demo room (LTM)"}
              </button>
            </div>
            {narrativeRecallErr ? (
              <p className="rv-mono mt-2 text-[10px] text-[#ff9aa8]">{narrativeRecallErr}</p>
            ) : null}
            <div className="mt-3 grid gap-2 md:grid-cols-2">
              <div className="rounded-lg border border-white/[0.06] bg-black/20 p-2">
                <div className="rv-mono text-[9px] uppercase text-[rgba(232,236,224,0.38)]">Semantic chunks (memory/query)</div>
                {memoryHitsPreview && memoryHitsPreview.length ? (
                  <ul className="mt-1 max-h-28 space-y-1 overflow-y-auto text-[9px] text-[#7ecbff]/85">
                    {memoryHitsPreview.slice(0, 4).map((h, i) => (
                      <li key={h.id ?? i} className="border-b border-white/[0.04] pb-1">
                        <span className="text-[rgba(232,236,224,0.35)]">{h.score != null ? h.score.toFixed(3) : "—"} · </span>
                        {(h.content ?? "").slice(0, 140)}
                        {(h.content ?? "").length > 140 ? "…" : ""}
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="rv-mono mt-1 text-[9px] text-[rgba(232,236,224,0.35)]">
                    No hits yet — enable Postgres/LTM, stream, or seed room / ingest policy text.
                  </p>
                )}
              </div>
              <div className="rounded-lg border border-white/[0.06] bg-black/20 p-2">
                <div className="rv-mono text-[9px] uppercase text-[rgba(232,236,224,0.38)]">Room summaries (room/search)</div>
                {roomHitsPreview && roomHitsPreview.length ? (
                  <ul className="mt-1 max-h-28 space-y-1 overflow-y-auto text-[9px] text-[#7dffc8]/85">
                    {roomHitsPreview.slice(0, 4).map((h, i) => (
                      <li key={h.room_id ?? i} className="border-b border-white/[0.04] pb-1">
                        <span className="font-semibold text-[#e8ece0]/80">{h.room_id ?? "—"}</span>{" "}
                        <span className="text-[rgba(232,236,224,0.35)]">
                          {h.score != null ? `(${h.score.toFixed(3)})` : ""}
                        </span>
                        <br />
                        {(h.summary_text ?? "").slice(0, 120)}
                        {(h.summary_text ?? "").length > 120 ? "…" : ""}
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="rv-mono mt-1 text-[9px] text-[rgba(232,236,224,0.35)]">
                    No room rows — click “Seed demo room” or POST /perception/room from your pipeline.
                  </p>
                )}
              </div>
            </div>
          </div>

          {/* Orchestrator closed loop: ingest → embed → intent → LLM → dispatch */}
          <div className="rounded-xl border border-[rgba(0,210,120,0.22)] bg-[rgba(6,10,18,0.92)] p-4 shadow-[0_0_32px_rgba(0,216,120,0.06)] backdrop-blur-md">
            <div className="rv-mono mb-2 flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.06] pb-2 text-[10px] font-semibold uppercase tracking-[0.2em] text-[rgba(232,236,224,0.4)]">
              <span>Platform closed loop</span>
              <span className="font-normal normal-case tracking-normal text-[rgba(232,236,224,0.45)]">
                Orchestrator ·{" "}
                {closedLoopDemoPaused ? (
                  <span className="text-[#ff9aa8]">demo paused</span>
                ) : closedLoopStatus?.background_enabled ? (
                  <span className="text-[#00d878]">background every {String(closedLoopStatus.interval_sec ?? "—")}s</span>
                ) : (
                  <span className="text-[#ffb020]">background off</span>
                )}
                {Array.isArray(closedLoopStatus?.active_packs) &&
                (closedLoopStatus?.active_packs as string[]).length ? (
                  <span className="rv-mono text-[rgba(232,236,224,0.38)]">
                    {" "}
                    · packs {(closedLoopStatus?.active_packs as string[]).join(", ")}
                  </span>
                ) : null}
              </span>
            </div>
            <label className="mb-3 flex cursor-pointer items-center gap-2 text-[11px] text-[rgba(232,236,224,0.55)]">
              <input
                type="checkbox"
                checked={closedLoopDemoPaused}
                onChange={(e) => setClosedLoopDemoPaused(e.target.checked)}
                className="rounded border-[rgba(255,106,120,0.45)] bg-[#080c14] text-[#ff6b7a] focus:ring-[#ff6b7a]"
              />
              Pause closed loop in this demo (stops status polling and the stream auto-tick; manual tick still runs)
            </label>
            <p className="mb-3 text-[11px] leading-relaxed text-[rgba(232,236,224,0.52)]">
              This is the <strong className="font-medium text-[rgba(232,236,224,0.65)]">temporal policy loop</strong> on top
              of the room + interaction story above: each tick snapshots the scene graph, writes an LTM digest (Postgres),
              runs configured <span className="rv-mono text-[rgba(232,236,224,0.45)]">packs</span> (e.g. safety baseline +
              FSM), derives intent, optionally calls <span className="rv-mono text-[#2090ff]">Gemini</span>, then emits
              dispatch JSON. Stream starts trigger a tick after ~3s. Background worker:{" "}
              <span className="rv-mono text-[rgba(232,236,224,0.45)]">PLECTO_CLOSED_LOOP_ENABLE=1</span>.
            </p>
            <p className="rv-mono mb-2 text-[9px] text-[rgba(232,236,224,0.35)]">
              Conceptual pipeline: spatial snapshot → LTM embed + retrieve → pattern journals (/perception/pattern) → pack
              stages → intent → LLM or rules → dispatch.
            </p>
            <div
              className={`rv-mono mb-3 rounded-lg border px-3 py-2.5 ${
                !lastCl
                  ? "border-white/10 bg-black/35 text-[rgba(232,236,224,0.45)]"
                  : dispatchIsRealAction
                    ? "border-[rgba(255,80,96,0.45)] bg-[rgba(255,48,64,0.1)]"
                    : "border-[rgba(0,210,120,0.35)] bg-[rgba(0,216,120,0.08)]"
              }`}
            >
              <div className="text-[9px] font-semibold uppercase tracking-[0.2em] text-[rgba(232,236,224,0.5)]">
                Platform outcome · dispatch
              </div>
              {!lastCl ? (
                <p className="mt-1 text-[12px] leading-snug">No run yet — click “Run closed-loop tick now” or start streaming.</p>
              ) : (
                <>
                  <p className="mt-1 text-[15px] font-bold leading-tight tracking-tight text-[#e8ece0]">
                    {primaryDispatch?.command ?? "—"}
                    {primaryDispatch?.priority ? (
                      <span className="ml-2 text-[11px] font-semibold uppercase text-[#ffb020]">
                        · {primaryDispatch.priority}
                      </span>
                    ) : null}
                  </p>
                  <p className="mt-1 text-[11px] leading-relaxed text-[rgba(232,236,224,0.65)]">
                    {dispatchIsRealAction
                      ? "The orchestrator produced an actionable dispatch (demo: not wired to robots)."
                      : "Evaluated scene — no remediation dispatch (NO_OP is a valid platform decision)."}
                  </p>
                  {primaryDispatch?.reason ? (
                    <p className="mt-1 border-t border-white/[0.06] pt-1.5 text-[10px] leading-snug text-[#2090ff]/90">
                      {String(primaryDispatch.reason).slice(0, 320)}
                      {String(primaryDispatch.reason).length > 320 ? "…" : ""}
                    </p>
                  ) : null}
                  <p className="mt-1.5 text-[9px] uppercase tracking-wider text-[rgba(232,236,224,0.38)]">
                    {clDispatchBundle.items.length} dispatch line(s) · source{" "}
                    {String(
                      clDispatchBundle.pipelineSource ??
                        (lastCl.stages as { dispatch?: { source?: string } } | undefined)?.dispatch?.source ??
                        "—",
                    )}
                  </p>
                </>
              )}
            </div>
            {closedLoopPollErr ? (
              <p className="rv-mono mb-2 text-[11px] text-[#ff6b7a]">{closedLoopPollErr}</p>
            ) : null}
            <div className="mb-3 flex flex-wrap items-center gap-1.5 sm:gap-0">
              {clPipeline.map((step, i) => {
                const vis = closedLoopStageVisual(clStages, step.key);
                const bg =
                  vis === "ok"
                    ? "border-[rgba(0,216,120,0.45)] bg-[rgba(0,216,120,0.12)] text-[#7dffc8]"
                    : vis === "skip"
                      ? "border-[rgba(255,176,32,0.35)] bg-[rgba(255,176,32,0.08)] text-[#ffd18a]"
                      : vis === "bad"
                        ? "border-[rgba(255,72,96,0.45)] bg-[rgba(255,48,64,0.1)] text-[#ff9aa8]"
                        : "border-white/10 bg-black/30 text-[rgba(232,236,224,0.35)]";
                return (
                  <div key={step.key} className="flex items-center">
                    <span className={`rv-mono rounded-md border px-2 py-1 text-[10px] font-bold tracking-wider ${bg}`}>
                      {step.label}
                    </span>
                    {i < clPipeline.length - 1 ? (
                      <span className="hidden px-0.5 text-[rgba(232,236,224,0.2)] sm:inline">→</span>
                    ) : null}
                  </div>
                );
              })}
            </div>
            <div className="grid gap-2 text-[11px] text-[rgba(232,236,224,0.55)] md:grid-cols-2">
              <div className="rounded-lg border border-white/[0.06] bg-black/25 px-3 py-2">
                <div className="rv-mono text-[9px] uppercase tracking-wider text-[rgba(232,236,224,0.38)]">
                  Last tick
                </div>
                {lastCl?.error ? (
                  <p className="rv-mono mt-1 text-[#ff6b7a]">{String(lastCl.error)}</p>
                ) : lastCl ? (
                  <p className="rv-mono mt-1 text-[#3eff8a]/90">
                    {new Date(lastCl.ts_unix_ms ?? 0).toLocaleTimeString()} · {lastCl.duration_ms ?? "—"} ms · LTM{" "}
                    {closedLoopStatus?.ltm_active ? "on" : "off"} · agent{" "}
                    {closedLoopStatus?.spatial_agent_active ? "on" : "off"}
                  </p>
                ) : (
                  <p className="rv-mono mt-1 text-[rgba(232,236,224,0.4)]">No runs yet — trigger below or enable worker.</p>
                )}
              </div>
              <div className="rounded-lg border border-white/[0.06] bg-black/25 px-3 py-2">
                <div className="rv-mono text-[9px] uppercase tracking-wider text-[rgba(232,236,224,0.38)]">
                  Intent goal · dispatch
                </div>
                <p className="rv-mono mt-1 max-h-16 overflow-y-auto text-[10px] leading-snug text-[rgba(232,236,224,0.65)]">
                  {clStages?.intent?.goal
                    ? String(clStages.intent.goal).slice(0, 420)
                    : "—"}
                </p>
                {clDispatchBundle.items.length ? (
                  <ul className="rv-mono mt-1 list-inside list-disc text-[10px] text-[#2090ff]">
                    {clDispatchBundle.items.slice(0, 6).map((d, idx) => (
                      <li key={idx}>
                        <span className="font-semibold text-[#7dffc8]">{d.command ?? "?"}</span>
                        {d.priority ? ` · ${d.priority}` : ""}
                        {d.source ? <span className="text-[rgba(232,236,224,0.45)]"> ({d.source})</span> : ""}
                      </li>
                    ))}
                  </ul>
                ) : lastCl ? (
                  <p className="rv-mono mt-1 text-[10px] text-[rgba(232,236,224,0.4)]">No dispatch items in payload.</p>
                ) : null}
              </div>
            </div>
            <div className="mt-3 flex flex-wrap gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => void runClosedLoopTickNow()}
                className="rounded-full border border-[rgba(0,210,120,0.4)] bg-[rgba(0,216,120,0.12)] px-3 py-2 text-[11px] font-semibold text-[#00d878] transition hover:bg-[rgba(0,216,120,0.2)] disabled:opacity-50"
              >
                Run closed-loop tick now
              </button>
              <button
                type="button"
                onClick={() => void refreshClosedLoopStatus()}
                className="rounded-full border border-white/10 px-3 py-2 text-[11px] text-[rgba(232,236,224,0.75)] hover:bg-white/[0.04]"
              >
                Refresh status
              </button>
            </div>
          </div>

          {/* Edge modules bar */}
          {streamDemoToPlecto && live ? (
            <div className="flex flex-wrap justify-center gap-2">
              {live.edgeModuleKeys.length ? (
                live.edgeModuleKeys.slice(0, 8).map((k, i) => {
                  const c = EDGE_BADGE_COLORS[i % EDGE_BADGE_COLORS.length];
                  const label = k.replace(/_/g, " ").toUpperCase();
                  return (
                    <span
                      key={k}
                      className="rv-mono rounded-md border border-white/[0.08] px-2.5 py-1 text-[10px] font-bold tracking-widest"
                      style={{ color: c, borderColor: `${c}44` }}
                    >
                      {label}
                    </span>
                  );
                })
              ) : (
                <span className="rv-mono rounded-md border border-white/[0.08] px-2.5 py-1 text-[10px] font-bold tracking-widest text-[rgba(232,236,224,0.45)]">
                  AMBIENT
                </span>
              )}
            </div>
          ) : null}

          {/* 3D viewport */}
          <section>
            <div className="rv-mono mb-2 text-[10px] font-semibold uppercase tracking-[0.2em] text-[rgba(232,236,224,0.4)]">
              Scene reconstruction
            </div>
            <div className="h-[min(58vh,560px)] min-h-[320px] overflow-hidden rounded-xl border border-[rgba(0,210,120,0.2)] bg-black/50 shadow-[0_0_40px_rgba(0,216,120,0.06)]">
              <Scene3DWorldCanvas
                entities={densePoseCanvasEntities}
                edges={[]}
                topology={EMPTY_TOPOLOGY}
                visualTheme="ruview"
                compact
                poseTrackId={streamDemoToPlecto && live?.primaryTrackId ? live.primaryTrackId : null}
              />
            </div>
          </section>
        </div>
      </div>

      {/* Capabilities bar */}
      <div className="fixed bottom-5 left-1/2 z-20 flex -translate-x-1/2 items-center rounded-full border border-[rgba(0,210,120,0.2)] bg-[rgba(8,16,28,0.9)] px-5 py-2 shadow-lg backdrop-blur-md">
        <div className="flex items-center gap-2 px-3 text-xs font-medium text-[rgba(232,236,224,0.55)]">
          <span className="text-base text-[#00d878]">◉</span>
          <span>Human pose</span>
        </div>
        <div className="h-5 w-px bg-white/10" />
        <div className="flex items-center gap-2 px-3 text-xs font-medium text-[rgba(232,236,224,0.55)]">
          <span className="text-base text-[#ff4060]">♥</span>
          <span>Vital monitoring</span>
        </div>
        <div className="h-5 w-px bg-white/10" />
        <div className="flex items-center gap-2 px-3 text-xs font-medium text-[rgba(232,236,224,0.55)]">
          <span className="text-base text-[#ffb020]">☁</span>
          <span>PLECTO backend</span>
        </div>
      </div>

    </div>
  );
}
