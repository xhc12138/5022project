/**
 * Port of RuView observatory `demo-data.js` → `_elderlyCare(t)` (same timeline, noise bank, vitals).
 * Produces a SensingUpdate-shaped object plus a PLECTO `/perception/body` frame so the platform world model updates.
 *
 * Source: RuView/ui/observatory/js/demo-data.js (scenario index 9 → noise base 10_000).
 */

const ELDERLY_CARE_SCENARIO = "elderly_care" as const;
/** SCENARIOS.indexOf('elderly_care') === 9 → (9+1)*1000 */
const ELDERLY_NOISE_BASE = 10_000;

function mulberry32(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), s | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function makeCorrelatedNoise(seed: number, smoothing = 0.95, amplitude = 1) {
  const rng = mulberry32(seed);
  let state = 0;
  let lastT = -1;
  return (t: number) => {
    const steps = Math.max(1, Math.round((t - lastT) * 60));
    for (let i = 0; i < Math.min(steps, 120); i++) {
      state = smoothing * state + (1 - smoothing) * (rng() * 2 - 1);
    }
    lastT = t;
    return state * amplitude;
  };
}

function harmonicNoise(t: number, seed: number, octaves = 3): number {
  let v = 0;
  let amp = 1;
  let freq = 1;
  for (let i = 0; i < octaves; i++) {
    v += amp * Math.sin(t * freq + seed * (i + 1) * 1.618);
    amp *= 0.5;
    freq *= 2.17;
  }
  return v;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const u = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return u * u * (3 - 2 * u);
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function gaussian(d: number, sigma: number): number {
  return Math.exp(-(d * d) / (2 * sigma * sigma));
}

function elderlyNoiseBank() {
  const b = ELDERLY_NOISE_BASE;
  return {
    rssi: makeCorrelatedNoise(b + 1, 0.97, 1.5),
    breath: makeCorrelatedNoise(b + 2, 0.92, 0.3),
    hr: makeCorrelatedNoise(b + 3, 0.94, 1.0),
    motion: makeCorrelatedNoise(b + 4, 0.9, 0.5),
    field: makeCorrelatedNoise(b + 5, 0.96, 0.2),
    pos1: makeCorrelatedNoise(b + 6, 0.98, 0.15),
    pos2: makeCorrelatedNoise(b + 7, 0.98, 0.15),
    env: makeCorrelatedNoise(b + 8, 0.99, 1.0),
    spike: makeCorrelatedNoise(b + 9, 0.8, 1.0),
  };
}

const noiseSingleton = elderlyNoiseBank();

function presenceField(cx: number, cz: number, radius: number, t: number): number[] {
  const vals: number[] = [];
  for (let iz = 0; iz < 20; iz++) {
    for (let ix = 0; ix < 20; ix++) {
      const dx = ix - cx;
      const dz = iz - cz;
      const d = Math.sqrt(dx * dx + dz * dz);
      const noise = harmonicNoise(t * 0.5 + ix * 0.4 + iz * 0.3, ix + iz * 20, 2) * 0.015;
      const v = gaussian(d, radius) * 0.7 + noise;
      vals.push(clamp(v, 0, 1));
    }
  }
  return vals;
}

export type ElderlyCareKinematics = {
  t: number;
  px: number;
  pz: number;
  facing: number;
  pose: string;
  motion_score: number;
  walkPhase: boolean;
  slowingDown: boolean;
  reachingChair: boolean;
  sittingTransition: boolean;
  seated: boolean;
  resting: boolean;
  stepPhaseR: number;
  stepPhaseL: number;
  stepAsymmetry: number;
  stepFreq: number;
  rootY: number;
  hrBase: number;
  breathRate: number;
  hrBreathRatio: number;
};

export type RuViewElderlyCareSensingUpdate = {
  type: "sensing_update";
  timestamp: number;
  source: string;
  scenario: typeof ELDERLY_CARE_SCENARIO;
  nodes: Array<{
    node_id: number;
    rssi_dbm: number;
    position: [number, number, number];
    amplitude: number[];
    subcarrier_count: number;
  }>;
  features: Record<string, number>;
  classification: Record<string, string | number | boolean>;
  signal_field: { grid_size: [number, number, number]; values: number[] };
  vital_signs: Record<string, number | string>;
  persons: Array<{
    id: string;
    position: [number, number, number];
    motion_score: number;
    pose: string;
    facing: number;
  }>;
  estimated_persons: number;
  edge_modules: Record<string, Record<string, string | number | boolean | null>>;
};

function computeKinematics(tRaw: number, n = noiseSingleton): ElderlyCareKinematics {
  const t = tRaw;
  const walkPhase = t < 12;
  const slowingDown = t >= 12 && t < 14;
  const reachingChair = t >= 14 && t < 16;
  const sittingTransition = t >= 16 && t < 18;
  const resting = t >= 18 && t < 24;
  const seated = t >= 18;

  const walkSpeed = walkPhase
    ? 0.6 - smoothstep(8, 12, t) * 0.2
    : slowingDown
      ? 0.3 * (1 - smoothstep(12, 14, t))
      : 0;

  const stepFreq = walkPhase ? 1.4 + harmonicNoise(t, 1.1, 2) * 0.05 : 0;
  const stepPhaseR = Math.sin(2 * Math.PI * stepFreq * t);
  const stepPhaseL = Math.sin(2 * Math.PI * stepFreq * t + Math.PI + 0.15);
  const stepAsymmetry = Math.abs(stepPhaseR) - Math.abs(stepPhaseL);

  let px: number;
  let pz: number;
  let facing: number;
  let ms: number;
  let pose: string;

  if (walkPhase) {
    const wp = t * walkSpeed;
    px = Math.sin(wp * 0.25) * 2;
    pz = Math.cos(wp * 0.15) * 1.2;
    facing = Math.atan2(Math.cos(wp * 0.25) * 0.25 * walkSpeed, -Math.sin(wp * 0.15) * 0.15 * walkSpeed);
    ms = 60 + stepAsymmetry * 10;
    pose = "walking";
  } else if (slowingDown) {
    const sp = smoothstep(12, 14, t);
    px = lerp(Math.sin(12 * 0.6 * 0.25) * 2, 1, sp);
    pz = lerp(Math.cos(12 * 0.6 * 0.15) * 1.2, -1.5, sp);
    facing = Math.atan2(1 - px, -1.5 - pz);
    ms = 30 * (1 - sp);
    pose = "walking";
  } else if (reachingChair) {
    const rp = smoothstep(14, 16, t);
    px = 1 + Math.sin(t * 2) * 0.05 * (1 - rp);
    pz = -1.5;
    facing = Math.PI * 0.25;
    ms = 20 * (1 - rp);
    pose = "reaching";
  } else if (sittingTransition) {
    const sp = smoothstep(16, 18, t);
    px = 1;
    pz = -1.5;
    facing = Math.PI * 0.25;
    ms = 15 * (1 - sp);
    pose = sp > 0.5 ? "sitting" : "reaching";
  } else {
    px = 1 + n.pos1(t) * 0.02;
    pz = -1.5 + n.pos2(t) * 0.02;
    facing = Math.PI * 0.25 + harmonicNoise(t, 5.5, 2) * 0.1;
    ms = 5 + Math.abs(n.motion(t)) * 3;
    pose = "sitting";
  }

  let hrBase: number;
  if (walkPhase) hrBase = 82 + walkSpeed * 5;
  else if (slowingDown || reachingChair) hrBase = 78 - smoothstep(12, 16, t) * 5;
  else if (resting) hrBase = 73 - smoothstep(18, 24, t) * 5;
  else hrBase = 68;
  hrBase += n.hr(t) * 1.5;

  let breathRate: number;
  if (walkPhase) breathRate = 18 + walkSpeed * 3;
  else if (seated) breathRate = 14 - smoothstep(18, 24, t) * 2;
  else breathRate = 16;
  breathRate += n.breath(t) * 0.5;

  const hrBreathRatio = hrBase / breathRate;

  let rootY = 0.92;
  if (sittingTransition) {
    const sp = smoothstep(16, 18, t);
    rootY = lerp(0.9, 0.52, sp);
  } else if (seated) {
    rootY = 0.52;
  }

  return {
    t,
    px,
    pz,
    facing,
    pose,
    motion_score: ms,
    walkPhase,
    slowingDown,
    reachingChair,
    sittingTransition,
    seated,
    resting,
    stepPhaseR,
    stepPhaseL,
    stepAsymmetry,
    stepFreq,
    rootY,
    hrBase,
    breathRate,
    hrBreathRatio,
  };
}

/**
 * Same math as RuView `DemoDataGenerator._elderlyCare(t)` (single scenario, no auto-cycle).
 */
export function ruViewElderlyCareSensingUpdate(tSec: number): RuViewElderlyCareSensingUpdate {
  const n = noiseSingleton;
  const k = computeKinematics(tSec, n);

  const amplitude: number[] = [];
  for (let i = 0; i < 64; i++) {
    amplitude.push(
      0.3 +
        (k.walkPhase ? 0.15 : 0.06) * Math.sin(tSec * 0.8 + i * 0.12) +
        k.stepAsymmetry * 0.02 +
        harmonicNoise(tSec, i * 0.11, 2) * 0.008,
    );
  }

  const meanRssi = -41 + Math.sin(tSec * 0.5) * 2 + n.rssi(tSec) * 0.5;

  return {
    type: "sensing_update",
    timestamp: Date.now() / 1000,
    source: "demo",
    scenario: ELDERLY_CARE_SCENARIO,
    nodes: [
      {
        node_id: 1,
        rssi_dbm: meanRssi,
        position: [2, 0, 1.5],
        amplitude,
        subcarrier_count: 64,
      },
    ],
    features: {
      mean_rssi: meanRssi,
      variance: k.walkPhase ? 2.2 + k.stepAsymmetry * 0.5 : 0.8,
      std: k.walkPhase ? 1.48 : 0.89,
      motion_band_power: k.walkPhase
        ? 0.15 + Math.abs(k.stepPhaseR) * 0.05
        : k.motion_score > 10
          ? 0.05
          : 0.02,
      breathing_band_power: 0.1 + Math.abs(n.breath(tSec)) * 0.02,
      dominant_freq_hz: k.walkPhase ? k.stepFreq * 0.5 : 0.23,
      spectral_power: 0.22,
    },
    classification: {
      motion_level: k.walkPhase ? "active" : k.motion_score > 15 ? "active" : "present_still",
      presence: true,
      confidence: 0.88,
    },
    signal_field: {
      grid_size: [20, 1, 20],
      values: presenceField(10 + k.px * 2, 10 + k.pz * 2, 2.5, tSec),
    },
    vital_signs: {
      breathing_rate_bpm: k.breathRate,
      heart_rate_bpm: k.hrBase,
      breathing_confidence: 0.82,
      heart_rate_confidence: 0.78,
      hr_breath_ratio: k.hrBreathRatio.toFixed(2),
    },
    persons: [
      {
        id: "p0",
        position: [k.px, 0, k.pz],
        motion_score: k.motion_score,
        pose: k.pose,
        facing: k.facing,
      },
    ],
    estimated_persons: 1,
    edge_modules: {
      gait_analysis: {
        step_frequency: k.walkPhase ? Number(k.stepFreq.toFixed(2)) : 0,
        stride_length_m: k.walkPhase ? Number((0.48 + harmonicNoise(tSec, 7.7, 2) * 0.02).toFixed(3)) : 0,
        symmetry: k.walkPhase ? Number((0.82 + k.stepAsymmetry * 0.1).toFixed(3)) : null,
        asymmetry_side: k.walkPhase ? "right_longer" : null,
        fall_risk: k.walkPhase ? "low" : "none",
      },
      vital_trend: {
        status: "normal",
        hr_trend: k.resting ? "recovering" : k.walkPhase ? "elevated" : "stable",
        recovery_phase: k.resting,
        bp_proxy: k.hrBreathRatio > 5.5 ? "elevated" : "normal",
      },
      pattern_sequence: {
        activity: k.walkPhase
          ? "walking"
          : k.reachingChair || k.sittingTransition
            ? "transitioning"
            : "resting",
        transition: k.reachingChair
          ? "reaching_chair"
          : k.sittingTransition
            ? "sitting_down"
            : k.slowingDown
              ? "slowing"
              : null,
        routine_deviation: false,
      },
    },
  };
}

type Vec3 = { x: number; y: number; z: number };

/** RuView chair group in observatory: (1, 0, -1.5). */
export const RUVIEW_ELDERLY_CARE_CHAIR_M = { x: 1, y: 0.25, z: -1.5 } as const;

export const RUVIEW_ELDERLY_CARE_GATEWAY_ID = "ruview_elderly_care";

/**
 * Builds a body frame matching `plecto_core/perception/body_ingest.body_frame_to_observations`.
 */
export function ruViewElderlyCareToPlectoBody(
  personTrackingId: string,
  k: ElderlyCareKinematics,
  observedAtUnixMs = Date.now(),
): {
  person_tracking_id: string;
  observed_at_unix_ms: number;
  root_position_m: Vec3;
  joints: { name: string; position_m: Vec3 }[];
  hands: { side: string; wrist_m: Vec3; landmarks: { name: string; m: Vec3 }[] }[];
} {
  const { px, pz, facing, rootY, walkPhase, seated, reachingChair, sittingTransition, pose, stepPhaseR, stepPhaseL } =
    k;
  const fx = Math.sin(facing);
  const fz = Math.cos(facing);
  const rx = fz;
  const rz = -fx;

  const pelvis: Vec3 = { x: px, y: rootY, z: pz };
  const neck: Vec3 = { x: px, y: rootY + 0.42, z: pz };
  const shoulderY = rootY + 0.34;

  const left_shoulder: Vec3 = {
    x: px - rx * 0.22,
    y: shoulderY,
    z: pz - rz * 0.22,
  };
  const right_shoulder: Vec3 = {
    x: px + rx * 0.2,
    y: shoulderY - 0.02,
    z: pz + rz * 0.2,
  };

  const armReach =
    reachingChair || (sittingTransition && pose === "reaching") ? 0.62 : walkPhase ? 0.22 : seated ? 0.12 : 0.2;
  const swingR = walkPhase ? 0.28 * stepPhaseR : 0;
  const swingL = walkPhase ? 0.28 * stepPhaseL : 0;

  const left_elbow: Vec3 = {
    x: left_shoulder.x - fx * 0.18 + swingL * rx * 0.4,
    y: left_shoulder.y - 0.22,
    z: left_shoulder.z - fz * 0.18 + swingL * rz * 0.4,
  };
  const left_wrist: Vec3 = {
    x: left_elbow.x - fx * armReach * 0.45 + swingL * rx * 0.15,
    y: left_elbow.y - 0.08,
    z: left_elbow.z - fz * armReach * 0.45 + swingL * rz * 0.15,
  };

  const right_elbow: Vec3 = {
    x: right_shoulder.x + fx * (armReach * 0.55 + 0.05) + swingR * rx * 0.35,
    y: right_shoulder.y - 0.12,
    z: right_shoulder.z + fz * (armReach * 0.55 + 0.05) + swingR * rz * 0.35,
  };
  const right_wrist: Vec3 = {
    x: right_elbow.x + fx * armReach * 0.5,
    y: right_elbow.y - 0.06,
    z: right_elbow.z + fz * armReach * 0.5,
  };

  let left_hip: Vec3;
  let right_hip: Vec3;
  let left_knee: Vec3;
  let right_knee: Vec3;
  let left_ankle: Vec3;
  let right_ankle: Vec3;

  if (seated && !walkPhase) {
    const seatKneeZ = pz + fz * 0.38;
    left_hip = { x: px - rx * 0.12, y: rootY - 0.08, z: pz - rz * 0.12 };
    right_hip = { x: px + rx * 0.12, y: rootY - 0.08, z: pz + rz * 0.12 };
    left_knee = { x: px - rx * 0.1 + fx * 0.28, y: 0.44, z: seatKneeZ - rz * 0.08 };
    right_knee = { x: px + rx * 0.1 + fx * 0.28, y: 0.44, z: seatKneeZ + rz * 0.08 };
    left_ankle = { x: left_knee.x + fx * 0.08, y: 0.07, z: left_knee.z + fz * 0.06 };
    right_ankle = { x: right_knee.x + fx * 0.08, y: 0.07, z: right_knee.z + fz * 0.06 };
  } else {
    const legR = walkPhase ? 0.07 * stepPhaseR : 0;
    const legL = walkPhase ? 0.07 * stepPhaseL : 0;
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
            m: {
              x: right_wrist.x + fx * 0.08,
              y: right_wrist.y + 0.04,
              z: right_wrist.z + fz * 0.08,
            },
          },
        ],
      },
    ],
  };
}

/**
 * One-shot: sensing + kinematics + PLECTO body (for a fixed simulation time `tSec`).
 */
export function ruViewElderlyCareFullFrame(tSec: number, personId = "elderly_p0") {
  const sensing = ruViewElderlyCareSensingUpdate(tSec);
  const k = computeKinematics(tSec);
  const frame = ruViewElderlyCareToPlectoBody(personId, k);
  return { sensing, kinematics: k, plectoBody: frame };
}
