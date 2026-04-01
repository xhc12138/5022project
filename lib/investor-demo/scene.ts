export type Vec3 = { x: number; y: number; z: number };

export type SceneEntity = {
  id: string;
  concept: string;
  position_m: Vec3;
  zone_id?: string | null;
  gateway_id?: string;
  attributes?: Record<string, string>;
};

export type SceneGraph = {
  topology?: unknown[];
  entities?: SceneEntity[];
  edges?: Array<{
    subject: string;
    predicate: string;
    object: string;
    distance_m?: number | null;
  }>;
  temporal?: Record<string, { stationary_since_unix_ms?: number | null; last_observed_unix_ms?: number | null }>;
};

const STANDING_MIN_Y_M = 0.85;

export function dist3(a: Vec3, b: Vec3): number {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  const dz = a.z - b.z;
  return Math.sqrt(dx * dx + dy * dy + dz * dz);
}

export function findHumanRoot(entities: SceneEntity[] | undefined, personKey: string): SceneEntity | null {
  if (!entities?.length) return null;
  const pid = personKey.trim();
  for (const e of entities) {
    if (e.concept !== "human") continue;
    const tid = e.attributes?.track_id ?? "";
    const role = e.attributes?.role ?? "";
    if (tid === pid && role === "body_root") return e;
  }
  for (const e of entities) {
    if (e.concept !== "human") continue;
    if ((e.attributes?.track_id ?? "") === pid) return e;
  }
  return null;
}

export function findWalker(entities: SceneEntity[] | undefined): SceneEntity | null {
  if (!entities?.length) return null;
  for (const e of entities) {
    if (e.concept !== "object") continue;
    const blob = `${e.attributes?.label ?? ""} ${e.attributes?.asset_id ?? ""} ${e.id}`.toLowerCase();
    if (blob.includes("walker")) return e;
  }
  return null;
}

export function jointsForPerson(entities: SceneEntity[] | undefined, personKey: string): Vec3[] {
  if (!entities?.length) return [];
  const pid = personKey.trim();
  const out: Vec3[] = [];
  for (const e of entities) {
    if (e.concept !== "body_joint") continue;
    if ((e.attributes?.track_id ?? "") !== pid) continue;
    out.push(e.position_m);
  }
  return out;
}

export function avgBodyY(root: Vec3 | null, joints: Vec3[]): number {
  if (joints.length) {
    const ys = joints.map((j) => j.y);
    return ys.reduce((s, y) => s + y, 0) / ys.length;
  }
  return root?.y ?? 0;
}

export function inferPoseLabel(root: Vec3 | null, joints: Vec3[]): "seated_or_low" | "standing" | "unknown" {
  const y = avgBodyY(root, joints);
  if (!root && joints.length === 0) return "unknown";
  if (y >= STANDING_MIN_Y_M) return "standing";
  return "seated_or_low";
}

export type DemoSpatialPayload = {
  timestamp: string;
  room_id: string;
  fsm_mode: string;
  entities: {
    human: {
      id: string;
      pose_state: string;
      ltm_baseline_variance: number;
      coordinates_3d: [number, number, number];
    };
    objects: Array<{
      id: string;
      coordinates_3d: [number, number, number];
      distance_to_human: number;
      status: "in_envelope" | "out_of_envelope";
    }>;
  };
  anomaly_head: {
    triggered: boolean;
    score: number;
    rationale: string;
    action_dispatched: string;
  };
};

export function buildDemoSpatialPayload(
  scene: SceneGraph | null,
  opts: {
    roomId: string;
    personKey: string;
    fsmMode: string;
    ltmVariance?: number;
  },
): DemoSpatialPayload | null {
  if (!scene?.entities) return null;
  const human = findHumanRoot(scene.entities, opts.personKey);
  const walker = findWalker(scene.entities);
  const joints = jointsForPerson(scene.entities, opts.personKey);
  const rootPos = human?.position_m ?? null;
  const pose = inferPoseLabel(rootPos, joints);
  const coords: [number, number, number] = rootPos
    ? [rootPos.x, rootPos.y, rootPos.z]
    : [0, 0, 0];

  let distance = 0;
  let status: "in_envelope" | "out_of_envelope" = "in_envelope";
  if (rootPos && walker) {
    distance = Math.round(dist3(rootPos, walker.position_m) * 10) / 10;
    status = distance <= 1.0 ? "in_envelope" : "out_of_envelope";
  }

  const mobilityBlocked = pose === "standing" && status === "out_of_envelope";
  const score = mobilityBlocked ? 0.88 + Math.min(distance / 20, 0.08) : 0.08;

  return {
    timestamp: new Date().toISOString(),
    room_id: opts.roomId,
    fsm_mode: opts.fsmMode,
    entities: {
      human: {
        id: opts.personKey,
        pose_state:
          pose === "standing"
            ? "transition_to_stand"
            : pose === "seated_or_low"
              ? "rest_or_seated"
              : "unknown",
        ltm_baseline_variance: opts.ltmVariance ?? 0.15,
        coordinates_3d: coords,
      },
      objects: walker
        ? [
            {
              id: "obj_walker_01",
              coordinates_3d: [walker.position_m.x, walker.position_m.y, walker.position_m.z],
              distance_to_human: distance,
              status,
            },
          ]
        : [],
    },
    anomaly_head: {
      triggered: mobilityBlocked,
      score: Math.min(0.98, score),
      rationale: mobilityBlocked
        ? "Legal transition [STAND] blocked by missing [MOBILITY_AID] within 1.0m"
        : "Within baseline envelope for morning mobility",
      action_dispatched: mobilityBlocked ? "TASK_NURSE_ASSIST" : "NONE",
    },
  };
}
