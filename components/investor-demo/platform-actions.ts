import type { Vec3 } from "@/lib/investor-demo/scene";

export const DEMO_PERSON_KEY = "sarah_302";
export const DEMO_ROOM_ID = "302";
export const DEMO_GATEWAY_ID = "investor_demo";

const ORCH = "/api/plecto";
const GW = "/api/gateway";

async function orchGet(path: string): Promise<unknown> {
  const r = await fetch(`${ORCH}${path}`, { cache: "no-store" });
  const text = await r.text();
  if (!r.ok) throw new Error(text || r.statusText);
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

async function orchPost(path: string, body?: object): Promise<unknown> {
  const r = await fetch(`${ORCH}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : "{}",
  });
  const text = await r.text();
  if (!r.ok) throw new Error(text || r.statusText);
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

async function gwPost(path: string, body: object): Promise<unknown> {
  const r = await fetch(`${GW}${path}`, {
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

/** Root position for Sarah near bed (meters). */
export const SARAH_ROOT_NEAR_BED: Vec3 = { x: 1.2, y: 0.48, z: -0.8 };

export function buildStandingFrame(root: Vec3) {
  const { x, y, z } = root;
  return {
    person_tracking_id: DEMO_PERSON_KEY,
    observed_at_unix_ms: Date.now(),
    root_position_m: { x, y, z },
    joints: [
      { name: "pelvis", position_m: { x, y: y + 0.06, z } },
      { name: "spine", position_m: { x, y: y + 0.45, z } },
      { name: "neck", position_m: { x, y: y + 1.12, z } },
      { name: "head", position_m: { x, y: y + 1.38, z } },
      { name: "l_shoulder", position_m: { x: x - 0.22, y: y + 1.02, z } },
      { name: "r_shoulder", position_m: { x: x + 0.22, y: y + 1.02, z } },
      { name: "l_knee", position_m: { x: x - 0.12, y: y + 0.02, z: z + 0.08 } },
      { name: "r_knee", position_m: { x: x + 0.12, y: y + 0.02, z: z + 0.08 } },
    ],
  };
}

export function buildSeatedFrame(root: Vec3) {
  const { x, y, z } = root;
  return {
    person_tracking_id: DEMO_PERSON_KEY,
    observed_at_unix_ms: Date.now(),
    root_position_m: { x, y: y - 0.08, z },
    joints: [
      { name: "pelvis", position_m: { x, y: y + 0.02, z } },
      { name: "spine", position_m: { x, y: y + 0.28, z } },
      { name: "neck", position_m: { x, y: y + 0.52, z } },
      { name: "head", position_m: { x, y: y + 0.62, z } },
    ],
  };
}

export async function fetchScene() {
  return orchGet("/scene") as Promise<import("@/lib/investor-demo/scene").SceneGraph>;
}

export async function fetchSafetyDebug() {
  return orchGet("/platform/safety/debug") as Promise<{
    baseline?: { people?: Record<string, unknown> };
    fsm?: { people?: Record<string, { state?: string; candidate_streak?: number; last_reason?: string }> };
  }>;
}

export async function fetchClosedLoopStatus() {
  return orchGet("/platform/closed-loop") as Promise<{
    history?: unknown[];
    default_goal?: string;
  }>;
}

export async function runClosedLoopTick() {
  return orchPost("/platform/closed-loop/tick", {});
}

export async function postSafetyFeedback(kind: "false_alarm" | "true_alarm", activityKey?: string) {
  return orchPost("/platform/safety/feedback", {
    person_key: DEMO_PERSON_KEY,
    kind,
    activity_key: activityKey ?? null,
  });
}

export async function syncRoomFurnitureAndWalker(walkerPosition: Vec3) {
  return gwPost("/sync/entities", {
    gateway_id: DEMO_GATEWAY_ID,
    entities: [
      {
        local_entity_id: "room302_bed",
        concept: "furniture",
        x: 0.2,
        y: 0.25,
        z: -0.6,
        attributes: { label: "bed", room_id: DEMO_ROOM_ID },
      },
      {
        local_entity_id: "room302_toilet",
        concept: "furniture",
        x: 3.8,
        y: 0.35,
        z: 1.2,
        attributes: { label: "toilet", room_id: DEMO_ROOM_ID },
      },
      {
        local_entity_id: "walker_01",
        concept: "object",
        x: walkerPosition.x,
        y: walkerPosition.y,
        z: walkerPosition.z,
        attributes: { label: "walker", asset_id: "obj_walker_01", room_id: DEMO_ROOM_ID },
      },
    ],
  });
}

export async function pushBodyFrame(frame: object) {
  return orchPost("/perception/body", {
    gateway_id: DEMO_GATEWAY_ID,
    frame,
    motion_latent: false,
  });
}

export const WALKER_NEAR: Vec3 = { x: 1.35, y: 0, z: -0.75 };
export const WALKER_FAR: Vec3 = { x: 3.3, y: 0, z: -0.5 };
