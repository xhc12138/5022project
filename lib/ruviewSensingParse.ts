/**
 * Map RuView / WiFi DensePose style payloads into PLECTO-style body_joint entities
 * for the 3D canvas. Handles several possible JSON shapes from REST or WebSocket.
 */

import type { SceneEntity3D } from "@/components/Scene3DWorldCanvas";

/** COCO 17 indices we map into the skeleton names used by Scene3DWorldCanvas bones. */
const COCO_INDEX_TO_JOINT: Record<number, string> = {
  5: "left_shoulder",
  6: "right_shoulder",
  7: "left_elbow",
  8: "right_elbow",
  9: "left_wrist",
  10: "right_wrist",
  11: "left_hip",
  12: "right_hip",
  13: "left_knee",
  14: "right_knee",
  15: "left_ankle",
  16: "right_ankle",
};

function mid(a: { x: number; y: number; z: number }, b: { x: number; y: number; z: number }) {
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, z: (a.z + b.z) / 2 };
}

function vecFrom(o: unknown): { x: number; y: number; z: number } | null {
  if (!o || typeof o !== "object") return null;
  const d = o as Record<string, unknown>;
  const x = Number(d.x ?? d.X ?? 0);
  const y = Number(d.y ?? d.Y ?? 0);
  const z = Number(d.z ?? d.Z ?? d.depth ?? 0);
  if (Number.isNaN(x) || Number.isNaN(y) || Number.isNaN(z)) return null;
  return { x, y, z };
}

/** Scale normalized 0–1 coordinates into meters around origin. */
function denorm(v: { x: number; y: number; z: number }, scale = 4): { x: number; y: number; z: number } {
  const f = (n: number) => (n >= 0 && n <= 1.01 ? n * scale : n);
  return { x: f(v.x), y: f(v.y), z: f(v.z) };
}

/**
 * Extract keypoint array: [{x,y,z?}] or [{position_m:{x,y,z}}]
 */
function extractKeypointArray(raw: unknown): { x: number; y: number; z: number }[] | null {
  if (!Array.isArray(raw)) return null;
  const out: { x: number; y: number; z: number }[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const o = item as Record<string, unknown>;
    const p = vecFrom(o) ?? vecFrom(o.position_m) ?? vecFrom(o.m);
    if (p) out.push(p);
  }
  return out.length ? out : null;
}

export function ruviewPayloadToJointEntities(
  data: unknown,
  trackId = "ruview_live",
): SceneEntity3D[] {
  if (!data || typeof data !== "object") return [];
  const root = data as Record<string, unknown>;

  let kpts: { x: number; y: number; z: number }[] | null = null;

  const persons = root.persons;
  if (Array.isArray(persons) && persons[0] && typeof persons[0] === "object") {
    const p0 = persons[0] as Record<string, unknown>;
    kpts = extractKeypointArray(p0.keypoints);
  }
  if (!kpts && root.keypoints) kpts = extractKeypointArray(root.keypoints);
  if (!kpts && root.pose && typeof root.pose === "object") {
    const pose = root.pose as Record<string, unknown>;
    kpts = extractKeypointArray(pose.keypoints);
  }
  if (!kpts && root.joints && typeof root.joints === "object") {
    const joints = root.joints as Record<string, unknown>;
    const ents: SceneEntity3D[] = [];
    for (const [name, val] of Object.entries(joints)) {
      const p = vecFrom(val);
      if (!p) continue;
      const q = denorm(p);
      ents.push({
        id: `ruview:${trackId}:joint:${name}`,
        concept: "body_joint",
        position_m: q,
        attributes: { joint: name.toLowerCase(), track_id: trackId, source: "ruview" },
      });
    }
    return ents;
  }

  if (!kpts || kpts.length < 12) return [];

  const scaled = kpts.map((p) => denorm(p));
  const ents: SceneEntity3D[] = [];

  for (const [idxStr, jointName] of Object.entries(COCO_INDEX_TO_JOINT)) {
    const idx = Number(idxStr);
    if (scaled[idx]) {
      ents.push({
        id: `ruview:${trackId}:joint:${jointName}`,
        concept: "body_joint",
        position_m: scaled[idx],
        attributes: { joint: jointName, track_id: trackId, source: "ruview" },
      });
    }
  }

  const lh = scaled[11];
  const rh = scaled[12];
  if (lh && rh) {
    const pv = mid(lh, rh);
    ents.push({
      id: `ruview:${trackId}:joint:pelvis`,
      concept: "body_joint",
      position_m: pv,
      attributes: { joint: "pelvis", track_id: trackId, source: "ruview" },
    });
  }

  const ls = scaled[5];
  const rs = scaled[6];
  if (ls && rs) {
    const nk = mid(ls, rs);
    nk.y += 0.12;
    ents.push({
      id: `ruview:${trackId}:joint:neck`,
      concept: "body_joint",
      position_m: nk,
      attributes: { joint: "neck", track_id: trackId, source: "ruview" },
    });
  }

  return ents;
}
