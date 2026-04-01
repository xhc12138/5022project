/**
 * Map a RuView observatory `persons[]` entry into a PLECTO `/perception/body` frame.
 * Heuristic skeleton — good enough for multi-scenario demos (fall, crowd, gesture, …).
 */

import type { SceneEntity3D } from "@/components/Scene3DWorldCanvas";

export type Vec3 = { x: number; y: number; z: number };

export type RuViewPersonInput = {
  id: string;
  position: [number, number, number];
  pose: string;
  facing: number;
  motion_score?: number;
  fallProgress?: number;
  gestureIntensity?: number;
};

export type PlectoBodyFrame = {
  person_tracking_id: string;
  observed_at_unix_ms: number;
  root_position_m: Vec3;
  joints: { name: string; position_m: Vec3 }[];
  hands: { side: string; wrist_m: Vec3; landmarks: { name: string; m: Vec3 }[] }[];
};

function facingBasis(facing: number) {
  const fx = Math.sin(facing);
  const fz = Math.cos(facing);
  return { fx, fz, rx: fz, rz: -fx };
}

export function ruviewPersonToPlectoBody(
  personTrackingId: string,
  p: RuViewPersonInput,
  animT: number,
  observedAtUnixMs = Date.now(),
): PlectoBodyFrame {
  const [px0, , pz0] = p.position;
  const pose = (p.pose || "standing").toLowerCase();
  const ms = p.motion_score ?? 25;
  const { fx, fz, rx, rz } = facingBasis(Number(p.facing) || 0);
  const walkLike = pose === "walking" || pose === "gesturing" || ms > 80;
  const step = walkLike ? Math.sin(animT * 2.8 + personTrackingId.length * 0.7) * Math.min(1, ms / 120) : 0;

  let rootY = 0.92;
  let prone = false;

  if (pose === "sitting") rootY = 0.52;
  else if (pose === "fallen" || pose === "lying" || pose === "sleeping") {
    rootY = 0.26;
    prone = true;
  } else if (pose === "falling") {
    const fp = typeof p.fallProgress === "number" ? p.fallProgress : 0.5;
    rootY = lerp(0.92, 0.32, Math.min(1, fp));
    prone = fp > 0.55;
  }

  const px = px0;
  const pz = pz0;

  if (prone) {
    const pelvis: Vec3 = { x: px, y: rootY, z: pz };
    const neck: Vec3 = { x: px + fx * 0.42, y: rootY + 0.08, z: pz + fz * 0.42 };
    const shoulderY = rootY + 0.06;
    const left_shoulder: Vec3 = { x: px - rx * 0.18, y: shoulderY, z: pz - rz * 0.18 };
    const right_shoulder: Vec3 = { x: px + rx * 0.18, y: shoulderY, z: pz + rz * 0.18 };
    const left_elbow: Vec3 = { x: left_shoulder.x + fx * 0.22, y: shoulderY - 0.04, z: left_shoulder.z + fz * 0.22 };
    const right_elbow: Vec3 = { x: right_shoulder.x + fx * 0.22, y: shoulderY - 0.04, z: right_shoulder.z + fz * 0.22 };
    const left_wrist: Vec3 = { x: left_elbow.x + fx * 0.18, y: shoulderY - 0.02, z: left_elbow.z + fz * 0.18 };
    const right_wrist: Vec3 = { x: right_elbow.x + fx * 0.2, y: shoulderY - 0.02, z: right_elbow.z + fz * 0.2 };
    const hipY = rootY - 0.06;
    const left_hip: Vec3 = { x: px - rx * 0.12, y: hipY, z: pz - rz * 0.12 };
    const right_hip: Vec3 = { x: px + rx * 0.12, y: hipY, z: pz + rz * 0.12 };
    const left_knee: Vec3 = { x: left_hip.x - fx * 0.35, y: hipY, z: left_hip.z - fz * 0.35 };
    const right_knee: Vec3 = { x: right_hip.x - fx * 0.35, y: hipY, z: right_hip.z - fz * 0.35 };
    const left_ankle: Vec3 = { x: left_knee.x - fx * 0.28, y: hipY, z: left_knee.z - fz * 0.28 };
    const right_ankle: Vec3 = { x: right_knee.x - fx * 0.28, y: hipY, z: right_knee.z - fz * 0.28 };

    const joints = [
      { name: "pelvis", position_m: pelvis },
      { name: "neck", position_m: neck },
      { name: "left_shoulder", position_m: left_shoulder },
      { name: "left_elbow", position_m: left_elbow },
      { name: "left_wrist", position_m: left_wrist },
      { name: "right_shoulder", position_m: right_shoulder },
      { name: "right_elbow", position_m: right_elbow },
      { name: "right_wrist", position_m: right_wrist },
      { name: "left_hip", position_m: left_hip },
      { name: "left_knee", position_m: left_knee },
      { name: "left_ankle", position_m: left_ankle },
      { name: "right_hip", position_m: right_hip },
      { name: "right_knee", position_m: right_knee },
      { name: "right_ankle", position_m: right_ankle },
    ];
    return {
      person_tracking_id: personTrackingId,
      observed_at_unix_ms: observedAtUnixMs,
      root_position_m: { x: px, y: rootY + 0.04, z: pz },
      joints,
      hands: [
        {
          side: "right",
          wrist_m: right_wrist,
          landmarks: [{ name: "index_tip", m: { x: right_wrist.x + fx * 0.06, y: right_wrist.y, z: right_wrist.z + fz * 0.06 } }],
        },
      ],
    };
  }

  const shoulderY = rootY + 0.34;
  const pelvis: Vec3 = { x: px, y: rootY, z: pz };
  const neck: Vec3 = { x: px, y: rootY + 0.42, z: pz };

  const gestInt = typeof p.gestureIntensity === "number" ? p.gestureIntensity : 0;
  const wave = pose === "gesturing" ? Math.sin(animT * 14) * 0.35 * (gestInt || 0.6) : 0;

  const left_shoulder: Vec3 = { x: px - rx * 0.22, y: shoulderY, z: pz - rz * 0.22 };
  const right_shoulder: Vec3 = { x: px + rx * 0.2, y: shoulderY - 0.02, z: pz + rz * 0.2 };

  const armLift = pose === "gesturing" ? 0.55 + gestInt * 0.25 : 0.12;
  const left_elbow: Vec3 = {
    x: left_shoulder.x - fx * 0.15 + wave * rx,
    y: left_shoulder.y - 0.1 + armLift * 0.4,
    z: left_shoulder.z - fz * 0.15 + wave * rz,
  };
  const left_wrist: Vec3 = {
    x: left_elbow.x - fx * 0.2 + wave * rx * 1.2,
    y: left_elbow.y + armLift * 0.25,
    z: left_elbow.z - fz * 0.2 + wave * rz * 1.2,
  };
  const right_elbow: Vec3 = {
    x: right_shoulder.x + fx * 0.2 - wave * rx,
    y: right_shoulder.y - 0.08 + armLift * 0.45,
    z: right_shoulder.z + fz * 0.2 - wave * rz,
  };
  const right_wrist: Vec3 = {
    x: right_elbow.x + fx * 0.22,
    y: right_elbow.y + armLift * 0.22,
    z: right_elbow.z + fz * 0.22,
  };

  const seated = pose === "sitting";
  let left_hip: Vec3;
  let right_hip: Vec3;
  let left_knee: Vec3;
  let right_knee: Vec3;
  let left_ankle: Vec3;
  let right_ankle: Vec3;

  if (seated) {
    const seatKneeZ = pz + fz * 0.38;
    left_hip = { x: px - rx * 0.12, y: rootY - 0.08, z: pz - rz * 0.12 };
    right_hip = { x: px + rx * 0.12, y: rootY - 0.08, z: pz + rz * 0.12 };
    left_knee = { x: px - rx * 0.1 + fx * 0.28, y: 0.44, z: seatKneeZ - rz * 0.08 };
    right_knee = { x: px + rx * 0.1 + fx * 0.28, y: 0.44, z: seatKneeZ + rz * 0.08 };
    left_ankle = { x: left_knee.x + fx * 0.08, y: 0.07, z: left_knee.z + fz * 0.06 };
    right_ankle = { x: right_knee.x + fx * 0.08, y: 0.07, z: right_knee.z + fz * 0.06 };
  } else {
    const legR = walkLike ? 0.08 * step : 0;
    const legL = walkLike ? 0.08 * -step : 0;
    left_hip = { x: px - rx * 0.12, y: rootY - 0.14, z: pz - rz * 0.12 };
    right_hip = { x: px + rx * 0.12, y: rootY - 0.14, z: pz + rz * 0.12 };
    left_knee = {
      x: left_hip.x - fx * 0.02 + legL * rx,
      y: rootY - 0.5,
      z: left_hip.z - fz * 0.02 + legL * rz,
    };
    right_knee = {
      x: right_hip.x - fx * 0.02 + legR * rx,
      y: rootY - 0.5,
      z: right_hip.z - fz * 0.02 + legR * rz,
    };
    left_ankle = { x: left_knee.x + fx * 0.04, y: 0.06, z: left_knee.z + fz * 0.06 };
    right_ankle = { x: right_knee.x + fx * 0.04, y: 0.06, z: right_knee.z + fz * 0.06 };
  }

  const joints = [
    { name: "pelvis", position_m: pelvis },
    { name: "neck", position_m: neck },
    { name: "left_shoulder", position_m: left_shoulder },
    { name: "left_elbow", position_m: left_elbow },
    { name: "left_wrist", position_m: left_wrist },
    { name: "right_shoulder", position_m: right_shoulder },
    { name: "right_elbow", position_m: right_elbow },
    { name: "right_wrist", position_m: right_wrist },
    { name: "left_hip", position_m: left_hip },
    { name: "left_knee", position_m: left_knee },
    { name: "left_ankle", position_m: left_ankle },
    { name: "right_hip", position_m: right_hip },
    { name: "right_knee", position_m: right_knee },
    { name: "right_ankle", position_m: right_ankle },
  ];

  return {
    person_tracking_id: personTrackingId,
    observed_at_unix_ms: observedAtUnixMs,
    root_position_m: { x: px, y: rootY + 0.06, z: pz },
    joints,
    hands: [
      {
        side: "right",
        wrist_m: right_wrist,
        landmarks: [
          {
            name: "index_tip",
            m: { x: right_wrist.x + fx * 0.08, y: right_wrist.y + 0.04, z: right_wrist.z + fz * 0.08 },
          },
        ],
      },
    ],
  };
}

function lerp(a: number, b: number, t: number) {
  return a + (b - a) * t;
}

/** Client-only 3D entities for smooth preview (decoupled from orchestrator /scene refresh rate). */
export function plectoBodyFramesToPreviewEntities(frames: PlectoBodyFrame[], gatewayId: string): SceneEntity3D[] {
  const out: SceneEntity3D[] = [];
  for (const f of frames) {
    const tid = f.person_tracking_id;
    out.push({
      id: `preview:${gatewayId}:${tid}:human`,
      concept: "human",
      position_m: f.root_position_m,
      zone_id: "zone_living_room",
      attributes: { track_id: tid, source: "stream_preview" },
    });
    for (const j of f.joints) {
      out.push({
        id: `preview:${gatewayId}:${tid}:joint:${j.name}`,
        concept: "body_joint",
        position_m: j.position_m,
        zone_id: "zone_living_room",
        attributes: { track_id: tid, joint: j.name, source: "stream_preview" },
      });
    }
    for (const h of f.hands) {
      for (const lm of h.landmarks) {
        out.push({
          id: `preview:${gatewayId}:${tid}:hand:${lm.name}`,
          concept: "hand",
          position_m: lm.m,
          zone_id: "zone_living_room",
          attributes: { track_id: tid, joint: lm.name, source: "stream_preview" },
        });
      }
    }
  }
  return out;
}

export function ruviewSensingPersonsToBodyFrames(
  persons: unknown[],
  scenarioId: string,
  animT: number,
  now = Date.now(),
): PlectoBodyFrame[] {
  const out: PlectoBodyFrame[] = [];
  for (const raw of persons) {
    if (!raw || typeof raw !== "object") continue;
    const o = raw as Record<string, unknown>;
    const id = String(o.id ?? "p0");
    const pos = o.position;
    if (!Array.isArray(pos) || pos.length < 3) continue;
    const p: RuViewPersonInput = {
      id,
      position: [Number(pos[0]), Number(pos[1]), Number(pos[2])],
      pose: String(o.pose ?? "standing"),
      facing: Number(o.facing ?? 0),
      motion_score: typeof o.motion_score === "number" ? o.motion_score : undefined,
      fallProgress: typeof o.fallProgress === "number" ? o.fallProgress : undefined,
      gestureIntensity: typeof o.gestureIntensity === "number" ? o.gestureIntensity : undefined,
    };
    const tid = `${scenarioId}_${id}`;
    out.push(ruviewPersonToPlectoBody(tid, p, animT, now));
  }
  return out;
}
