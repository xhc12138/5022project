"use client";

import { Canvas } from "@react-three/fiber";
import { Grid, Html, Line, OrbitControls } from "@react-three/drei";
import { Suspense, useMemo } from "react";
import * as THREE from "three";

export type SceneEntity3D = {
  id: string;
  concept: string;
  position_m?: { x: number; y: number; z: number };
  zone_id?: string | null;
  attributes?: Record<string, string>;
};

export type SceneEdge3D = {
  subject: string;
  object: string;
  predicate: string;
};

export type SceneTopologyZone3D = {
  id: string;
  label?: string;
  bounds_min_m?: { x: number; y: number; z: number };
  bounds_max_m?: { x: number; y: number; z: number };
};

const BONE_EDGES: [string, string][] = [
  ["pelvis", "neck"],
  ["neck", "left_shoulder"],
  ["left_shoulder", "left_elbow"],
  ["left_elbow", "left_wrist"],
  ["neck", "right_shoulder"],
  ["right_shoulder", "right_elbow"],
  ["right_elbow", "right_wrist"],
  ["pelvis", "left_hip"],
  ["left_hip", "left_knee"],
  ["left_knee", "left_ankle"],
  ["pelvis", "right_hip"],
  ["right_hip", "right_knee"],
  ["right_knee", "right_ankle"],
];

function jointNameFromEntity(e: SceneEntity3D): string | null {
  const j = e.attributes?.joint?.trim().toLowerCase();
  if (j) return j;
  const m = e.id.match(/:joint:([^:]+)$/i) ?? e.id.match(/joint[:_]([a-z0-9_]+)/i);
  return m ? m[1].toLowerCase() : null;
}

function conceptToMaterialColor(concept: string): string {
  const c = concept.toLowerCase();
  if (c === "human" || c === "person") return "#1a73e8";
  if (c === "spill") return "#f9ab00";
  if (c === "hazard") return "#d93025";
  if (c === "cart" || c === "walker") return "#9334e6";
  if (c === "wheelchair") return "#188038";
  if (c === "cleaner") return "#1967d2";
  if (c === "furniture") return "#6d4c41";
  if (c === "object") return "#4285f4";
  if (c === "glass" || c === "cup" || c === "bottle") return "#5c8cff";
  if (c === "table" || c === "desk") return "#795548";
  if (c === "hand" || c === "arm") return "#e8710a";
  if (c === "body_joint") return "#0d9488";
  return "#5f6368";
}

function jointSphereColor(jointName: string): string {
  const j = jointName.toLowerCase();
  if (j.includes("left")) return "#26c6da";
  if (j.includes("right")) return "#ec407a";
  if (j === "neck" || j === "head") return "#7e57c2";
  return "#1565c0";
}

function attrKind(e: SceneEntity3D): string {
  return (e.attributes?.kind ?? "").toLowerCase();
}

function humanHasSkeleton(e: SceneEntity3D, entities: SceneEntity3D[]): boolean {
  if (e.concept.toLowerCase() !== "human") return false;
  const tid = e.attributes?.track_id;
  if (tid) {
    return entities.some(
      (o) =>
        (o.concept.toLowerCase() === "body_joint" || o.concept.toLowerCase() === "hand") &&
        o.attributes?.track_id === tid,
    );
  }
  return entities.some((o) => o.concept.toLowerCase() === "body_joint" || o.concept.toLowerCase() === "hand");
}

function useSceneBounds(entities: SceneEntity3D[], topology: SceneTopologyZone3D[]) {
  return useMemo(() => {
    const box = new THREE.Box3();
    let any = false;
    for (const e of entities) {
      const p = e.position_m ?? { x: 0, y: 0, z: 0 };
      box.expandByPoint(new THREE.Vector3(p.x, p.y, p.z));
      any = true;
    }
    for (const z of topology) {
      if (z.bounds_min_m && z.bounds_max_m) {
        box.expandByPoint(new THREE.Vector3(z.bounds_min_m.x, z.bounds_min_m.y, z.bounds_min_m.z));
        box.expandByPoint(new THREE.Vector3(z.bounds_max_m.x, z.bounds_max_m.y, z.bounds_max_m.z));
        any = true;
      }
    }
    if (!any) {
      return {
        center: new THREE.Vector3(0, 0.5, 0),
        extent: 2,
        nodeRadius: 0.14,
      };
    }
    const center = new THREE.Vector3();
    box.getCenter(center);
    const size = new THREE.Vector3();
    box.getSize(size);
    const maxAxis = Math.max(size.x, size.y, size.z, 0.25);
    const nodeRadius = THREE.MathUtils.clamp(maxAxis * 0.06, 0.08, 0.28);
    return { center, extent: Math.max(maxAxis, 1), nodeRadius };
  }, [entities, topology]);
}

function usePositionMap(entities: SceneEntity3D[]) {
  return useMemo(() => {
    const m = new Map<string, THREE.Vector3>();
    for (const e of entities) {
      const p = e.position_m ?? { x: 0, y: 0, z: 0 };
      m.set(e.id, new THREE.Vector3(p.x, p.y, p.z));
    }
    return m;
  }, [entities]);
}

function zoneEntityAabb(
  zoneId: string,
  entities: SceneEntity3D[],
): { min: THREE.Vector3; max: THREE.Vector3 } | null {
  const pad = 0.35;
  const box = new THREE.Box3();
  let n = 0;
  for (const e of entities) {
    if (e.zone_id !== zoneId) continue;
    const p = e.position_m ?? { x: 0, y: 0, z: 0 };
    box.expandByPoint(new THREE.Vector3(p.x, p.y, p.z));
    n++;
  }
  if (n === 0) return null;
  box.expandByScalar(pad);
  const min = box.min.clone();
  const max = box.max.clone();
  if (min.y < 0) min.y = 0;
  return { min, max };
}

function BoneLimb({
  from,
  to,
  radius = 0.024,
  color,
  emissiveGlow = false,
}: {
  from: THREE.Vector3;
  to: THREE.Vector3;
  radius?: number;
  color: string;
  emissiveGlow?: boolean;
}) {
  const { position, quaternion, height } = useMemo(() => {
    const mid = new THREE.Vector3().addVectors(from, to).multiplyScalar(0.5);
    const dir = new THREE.Vector3().subVectors(to, from);
    const h = dir.length();
    const q = new THREE.Quaternion();
    if (h < 1e-5) {
      return { position: mid, quaternion: q, height: 0.02 };
    }
    const n = dir.clone().normalize();
    q.setFromUnitVectors(new THREE.Vector3(0, 1, 0), n);
    return { position: mid, quaternion: q, height: Math.max(h, 0.02) };
  // eslint-disable-next-line react-hooks/exhaustive-deps -- Vector3 refs unstable; scalar coords are the real deps.
  }, [from.x, from.y, from.z, to.x, to.y, to.z]);

  return (
    <mesh position={position} quaternion={quaternion} castShadow>
      <cylinderGeometry args={[radius, radius, height, 10]} />
      <meshStandardMaterial
        color={color}
        metalness={emissiveGlow ? 0.25 : 0.12}
        roughness={emissiveGlow ? 0.4 : 0.5}
        emissive={emissiveGlow ? color : "#000000"}
        emissiveIntensity={emissiveGlow ? 0.4 : 0}
      />
    </mesh>
  );
}

export type SceneVisualTheme = "gcp" | "ruview";

function scoreSkeletonCompleteness(jm: Map<string, THREE.Vector3>): number {
  let n = 0;
  for (const [a, b] of BONE_EDGES) {
    if (jm.get(a) && jm.get(b)) n++;
  }
  return n;
}

function PoseSkeleton({
  entities,
  theme = "gcp",
  poseTrackId,
}: {
  entities: SceneEntity3D[];
  theme?: SceneVisualTheme;
  /** When set, only this `track_id` is drawn. When omitted: `ruview` draws all tracks; `gcp` picks the most complete skeleton if several exist. */
  poseTrackId?: string | null;
}) {
  const byTrack = useMemo(() => {
    const full = new Map<string, Map<string, THREE.Vector3>>();
    for (const e of entities) {
      const c = e.concept.toLowerCase();
      if (c !== "body_joint" && c !== "hand") continue;
      const tid = e.attributes?.track_id ?? "default";
      let jm = full.get(tid);
      if (!jm) {
        jm = new Map();
        full.set(tid, jm);
      }
      const p = e.position_m ?? { x: 0, y: 0, z: 0 };
      const jn = jointNameFromEntity(e) ?? (c === "hand" ? "wrist" : null);
      if (!jn) continue;
      jm.set(jn, new THREE.Vector3(p.x, p.y, p.z));
    }

    if (poseTrackId != null && poseTrackId !== "") {
      const jm = full.get(poseTrackId);
      return jm && jm.size ? new Map([[poseTrackId, jm]]) : new Map();
    }
    if (full.size <= 1) return full;

    // RuView / WiFi DensePose lab: scenarios include multiple people (crowd, two_walking, …).
    // Otherwise "most complete wins" hides every body but one when each track has a full joint set.
    if (theme === "ruview") return full;

    let bestTid: string | null = null;
    let bestScore = -1;
    for (const [tid, jm] of full) {
      const s = scoreSkeletonCompleteness(jm);
      if (s > bestScore) {
        bestScore = s;
        bestTid = tid;
      }
    }
    if (bestTid != null && bestScore >= 3) {
      return new Map([[bestTid, full.get(bestTid)!]]);
    }
    return full;
  }, [entities, poseTrackId, theme]);

  const boneColor = theme === "ruview" ? "#39ff64" : "#0d47a1";
  const limbRadius = theme === "ruview" ? 0.028 : 0.026;
  const jointR = theme === "ruview" ? 0.048 : 0.042;

  const limbs: { a: THREE.Vector3; b: THREE.Vector3; color: string }[] = [];
  const joints: { pos: THREE.Vector3; name: string }[] = [];

  for (const [, jm] of byTrack) {
    for (const [a, b] of BONE_EDGES) {
      const va = jm.get(a);
      const vb = jm.get(b);
      if (va && vb) {
        limbs.push({
          a: va,
          b: vb,
          color: boneColor,
        });
      }
    }
    for (const [name, pos] of jm) {
      joints.push({ pos, name });
    }
  }

  const jointColor = (name: string) =>
    theme === "ruview" ? "#ff2222" : jointSphereColor(name);

  let lightAt: THREE.Vector3 | null = null;
  if (joints.length) {
    const v = new THREE.Vector3();
    for (const j of joints) v.add(j.pos);
    v.multiplyScalar(1 / joints.length);
    lightAt = v;
  }

  return (
    <group>
      {theme === "ruview" && lightAt ? (
        <pointLight position={[lightAt.x, lightAt.y + 0.3, lightAt.z]} intensity={1.2} color="#66ff99" distance={4} decay={2} />
      ) : null}
      {limbs.map((L, i) => (
        <BoneLimb
          key={`limb-${i}`}
          from={L.a}
          to={L.b}
          color={L.color}
          radius={limbRadius}
          emissiveGlow={theme === "ruview"}
        />
      ))}
      {joints.map((j, i) => (
        <mesh key={`jt-${i}`} position={j.pos} castShadow>
          <sphereGeometry args={[jointR, theme === "ruview" ? 12 : 14, theme === "ruview" ? 12 : 14]} />
          <meshStandardMaterial
            color={jointColor(j.name)}
            metalness={theme === "ruview" ? 0.35 : 0.2}
            roughness={theme === "ruview" ? 0.35 : 0.45}
            emissive={jointColor(j.name)}
            emissiveIntensity={theme === "ruview" ? 0.45 : 0.08}
          />
        </mesh>
      ))}
    </group>
  );
}

/** Proxies for RuView `scenario-props.js` — same anchors as observatory 3D. */
function RuViewObservatoryPropMesh({
  pos,
  rvp,
  rv,
}: {
  pos: [number, number, number];
  rvp: string;
  rv: boolean;
}) {
  const k = rvp.toLowerCase();
  const fabric = rv ? "#152028" : "#4e342e";
  const trim = rv ? "#00cc88" : "#6d4c41";
  const top = rv ? "#141820" : "#37474f";
  const leg = rv ? "#1e222c" : "#455a64";

  if (k === "chair") {
    return (
      <group position={pos}>
        <mesh position={[0, 0.22, 0]} castShadow receiveShadow>
          <boxGeometry args={[0.52, 0.1, 0.48]} />
          <meshStandardMaterial
            color={fabric}
            emissive={rv ? trim : "#000000"}
            emissiveIntensity={rv ? 0.12 : 0}
            metalness={0.12}
            roughness={0.78}
          />
        </mesh>
        <mesh position={[0, 0.52, -0.22]} castShadow>
          <boxGeometry args={[0.48, 0.52, 0.07]} />
          <meshStandardMaterial
            color={rv ? "#0f1820" : "#5d4037"}
            emissive={rv ? "#004433" : "#000000"}
            emissiveIntensity={rv ? 0.08 : 0}
            roughness={0.82}
          />
        </mesh>
        {[
          [-0.2, 0.05, 0.18],
          [0.2, 0.05, 0.18],
          [-0.2, 0.05, -0.18],
          [0.2, 0.05, -0.18],
        ].map((off, i) => (
          <mesh key={i} position={[off[0], off[1], off[2]]} castShadow>
            <cylinderGeometry args={[0.035, 0.04, 0.1, 8]} />
            <meshStandardMaterial color={rv ? "#1a222c" : "#3e2723"} metalness={0.25} roughness={0.65} />
          </mesh>
        ))}
        <mesh position={[0.65, 0.3, 0]} castShadow>
          <boxGeometry args={[0.35, 0.03, 0.35]} />
          <meshStandardMaterial color="#3a3530" metalness={0.25} roughness={0.55} />
        </mesh>
      </group>
    );
  }

  if (k === "bed") {
    const col = conceptToMaterialColor("furniture");
    return (
      <group position={pos}>
        <mesh position={[0, 0.22, 0]} castShadow receiveShadow>
          <boxGeometry args={[2.0, 0.44, 1.05]} />
          <meshStandardMaterial color={col} metalness={0.08} roughness={0.72} />
        </mesh>
        <mesh position={[0, 0.52, -0.38]} castShadow>
          <boxGeometry args={[2.0, 0.55, 0.12]} />
          <meshStandardMaterial color="#5d4037" roughness={0.8} />
        </mesh>
      </group>
    );
  }

  if (k === "door") {
    return (
      <group position={pos}>
        <mesh position={[-0.45, 1.1, 0]} castShadow>
          <boxGeometry args={[0.08, 2.2, 0.15]} />
          <meshStandardMaterial color="#5a4830" roughness={0.55} />
        </mesh>
        <mesh position={[0.45, 1.1, 0]} castShadow>
          <boxGeometry args={[0.08, 2.2, 0.15]} />
          <meshStandardMaterial color="#5a4830" roughness={0.55} />
        </mesh>
        <mesh position={[0, 2.2, 0]} castShadow>
          <boxGeometry args={[0.98, 0.08, 0.15]} />
          <meshStandardMaterial color="#5a4830" roughness={0.55} />
        </mesh>
        <mesh position={[0.2, 1.05, -0.2]} rotation={[0, -0.7, 0]} castShadow>
          <boxGeometry args={[0.85, 2.1, 0.04]} />
          <meshStandardMaterial color="#6a5640" roughness={0.5} />
        </mesh>
      </group>
    );
  }

  if (k === "exercisemat") {
    const matCol = rv ? "#2a8a50" : "#408858";
    return (
      <group position={pos}>
        <mesh position={[0, 0.01, 0]} receiveShadow>
          <boxGeometry args={[1.8, 0.02, 0.8]} />
          <meshStandardMaterial color={matCol} emissive={rv ? "#0c4020" : "#0c2010"} emissiveIntensity={rv ? 0.2 : 0.1} roughness={0.75} />
        </mesh>
        <mesh position={[1.1, 0.09, 0.25]} castShadow>
          <cylinderGeometry args={[0.035, 0.035, 0.16, 10]} />
          <meshStandardMaterial color="#4878a8" metalness={0.5} roughness={0.25} />
        </mesh>
      </group>
    );
  }

  if (k === "rubblewall") {
    return (
      <group position={pos}>
        <mesh castShadow receiveShadow>
          <boxGeometry args={[0.45, 2.2, 3.0]} />
          <meshStandardMaterial color="#706860" roughness={0.78} emissive="#181610" emissiveIntensity={rv ? 0.15 : 0} />
        </mesh>
        {[0, 1, 2].map((i) => (
          <mesh key={i} position={[0.35 + i * 0.12, 0.2 + i * 0.15, -0.4 + i * 0.5]} castShadow rotation={[0.1, i * 0.4, 0.05]}>
            <boxGeometry args={[0.2, 0.12, 0.18]} />
            <meshStandardMaterial color="#686058" roughness={0.8} />
          </mesh>
        ))}
      </group>
    );
  }

  if (k === "screen") {
    return (
      <group position={pos}>
        <mesh position={[0, 1.5, 0.04]} castShadow>
          <boxGeometry args={[1.8, 1.1, 0.06]} />
          <meshStandardMaterial color={rv ? "#303038" : "#484850"} metalness={0.65} roughness={0.25} />
        </mesh>
        <mesh position={[0, 1.5, 0.08]} castShadow>
          <boxGeometry args={[1.6, 0.9, 0.02]} />
          <meshStandardMaterial color="#1a3868" emissive="#3080d0" emissiveIntensity={rv ? 1.15 : 0.65} roughness={0.08} />
        </mesh>
        <mesh position={[0, 0.55, 0]} castShadow>
          <boxGeometry args={[1.2, 0.35, 0.35]} />
          <meshStandardMaterial color="#383848" roughness={0.5} metalness={0.45} />
        </mesh>
      </group>
    );
  }

  if (k === "desk" || k === "desk2") {
    return (
      <group position={pos}>
        <mesh position={[0, 0.38, 0]} castShadow>
          <boxGeometry args={[k === "desk" ? 1.2 : 1.0, 0.045, 0.6]} />
          <meshStandardMaterial color={top} metalness={0.35} roughness={0.55} />
        </mesh>
        <mesh position={[0, 0.62, k === "desk" ? -0.15 : 0.15]} castShadow>
          <boxGeometry args={[0.5, 0.32, 0.025]} />
          <meshStandardMaterial color="#050a14" emissive="#2266ff" emissiveIntensity={rv ? 1.35 : 0.55} metalness={0.2} roughness={0.35} />
        </mesh>
        <mesh position={[0, 0.2, 0.32]} castShadow>
          <boxGeometry args={[0.36, 0.42, 0.36]} />
          <meshStandardMaterial color={leg} roughness={0.72} metalness={0.15} />
        </mesh>
        <mesh position={[k === "desk2" ? 1.2 : 0, 0.12, k === "desk2" ? 0 : 0]} castShadow>
          <cylinderGeometry args={[0.1, 0.12, 0.28, 8]} />
          <meshStandardMaterial color="#585048" roughness={0.65} />
        </mesh>
        {k === "desk2" ? (
          <mesh position={[1.2, 0.42, 0]} castShadow>
            <sphereGeometry args={[0.1, 8, 6]} />
            <meshStandardMaterial color={rv ? "#1a6028" : "#2a7838"} emissive={rv ? "#00ff4422" : "#000000"} roughness={0.7} />
          </mesh>
        ) : null}
      </group>
    );
  }

  if (k === "camera1" || k === "camera2") {
    return (
      <group position={pos}>
        <mesh castShadow>
          <boxGeometry args={[0.16, 0.12, 0.22]} />
          <meshStandardMaterial color="#888890" metalness={0.75} roughness={0.28} />
        </mesh>
        <mesh position={[0, 0, 0.13]} rotation={[Math.PI / 2, 0, 0]} castShadow>
          <cylinderGeometry args={[0.04, 0.04, 0.08, 8]} />
          <meshStandardMaterial color="#707078" metalness={0.85} roughness={0.22} />
        </mesh>
        <mesh position={[0, 0, 1.35]} rotation={[Math.PI / 2, 0, 0]}>
          <coneGeometry args={[0.55, 1.1, 12, 1, true]} />
          <meshStandardMaterial
            color="#ff3040"
            transparent
            opacity={0.14}
            emissive="#ff2020"
            emissiveIntensity={0.35}
            depthWrite={false}
            side={THREE.DoubleSide}
          />
        </mesh>
      </group>
    );
  }

  return null;
}

function EnvironmentPrimitive({
  e,
  nodeRadius,
  theme = "gcp",
}: {
  e: SceneEntity3D;
  nodeRadius: number;
  theme?: SceneVisualTheme;
}) {
  const p = e.position_m ?? { x: 0, y: 0, z: 0 };
  const c = e.concept.toLowerCase();
  const kind = attrKind(e);
  const col = conceptToMaterialColor(e.concept);
  const pos: [number, number, number] = [p.x, p.y, p.z];
  const rv = theme === "ruview";

  if (e.attributes?.source === "ruview_observatory") {
    const rp = (e.attributes?.ruview_prop ?? "").trim();
    if (rp) return <RuViewObservatoryPropMesh pos={pos} rvp={rp} rv={rv} />;
  }

  if (c === "furniture" && kind === "plant") {
    return (
      <group position={pos}>
        <mesh position={[0, 0.25, 0]} castShadow>
          <cylinderGeometry args={[0.14, 0.12, 0.5, 10]} />
          <meshStandardMaterial
            color={rv ? "#0d2818" : "#2e7d32"}
            emissive={rv ? "#00ff44" : "#1b5e20"}
            emissiveIntensity={rv ? 0.15 : 0}
            roughness={0.8}
          />
        </mesh>
        <mesh position={[0, 0.55, 0]} castShadow>
          <sphereGeometry args={[0.28, 10, 10]} />
          <meshStandardMaterial
            color={rv ? "#062210" : "#388e3c"}
            emissive={rv ? "#22ff66" : "#000000"}
            emissiveIntensity={rv ? 0.2 : 0}
            roughness={0.75}
          />
        </mesh>
      </group>
    );
  }

  if (c === "furniture" && kind === "desk") {
    const top = rv ? "#141820" : "#37474f";
    const leg = rv ? "#1e222c" : "#455a64";
    return (
      <group position={pos}>
        <mesh position={[0, 0.38, 0]} castShadow>
          <boxGeometry args={[1.15, 0.045, 0.65]} />
          <meshStandardMaterial color={top} metalness={0.35} roughness={0.55} />
        </mesh>
        <mesh position={[0, 0.62, -0.22]} castShadow>
          <boxGeometry args={[0.5, 0.32, 0.025]} />
          <meshStandardMaterial
            color="#050a14"
            emissive="#2266ff"
            emissiveIntensity={rv ? 1.4 : 0.55}
            metalness={0.2}
            roughness={0.35}
          />
        </mesh>
        <mesh position={[0, 0.2, 0.38]} castShadow>
          <boxGeometry args={[0.36, 0.42, 0.36]} />
          <meshStandardMaterial color={leg} roughness={0.72} metalness={0.15} />
        </mesh>
      </group>
    );
  }

  if (c === "furniture" && kind === "bed") {
    return (
      <group position={pos}>
        <mesh position={[0, 0.22, 0]} castShadow receiveShadow>
          <boxGeometry args={[2.0, 0.44, 1.05]} />
          <meshStandardMaterial color={col} metalness={0.08} roughness={0.72} />
        </mesh>
        <mesh position={[0, 0.52, -0.38]} castShadow>
          <boxGeometry args={[2.0, 0.55, 0.12]} />
          <meshStandardMaterial color="#5d4037" roughness={0.8} />
        </mesh>
      </group>
    );
  }

  if (c === "furniture" && kind === "chair") {
    const fabric = rv ? "#152028" : "#4e342e";
    const trim = rv ? "#00cc88" : "#6d4c41";
    return (
      <group position={pos}>
        <mesh position={[0, 0.22, 0]} castShadow receiveShadow>
          <boxGeometry args={[0.52, 0.1, 0.48]} />
          <meshStandardMaterial
            color={fabric}
            emissive={rv ? trim : "#000000"}
            emissiveIntensity={rv ? 0.12 : 0}
            metalness={0.12}
            roughness={0.78}
          />
        </mesh>
        <mesh position={[0, 0.52, -0.22]} castShadow>
          <boxGeometry args={[0.48, 0.52, 0.07]} />
          <meshStandardMaterial
            color={rv ? "#0f1820" : "#5d4037"}
            emissive={rv ? "#004433" : "#000000"}
            emissiveIntensity={rv ? 0.08 : 0}
            roughness={0.82}
          />
        </mesh>
        {[
          [-0.2, 0.05, 0.18],
          [0.2, 0.05, 0.18],
          [-0.2, 0.05, -0.18],
          [0.2, 0.05, -0.18],
        ].map((off, i) => (
          <mesh key={i} position={[off[0], off[1], off[2]]} castShadow>
            <cylinderGeometry args={[0.035, 0.04, 0.1, 8]} />
            <meshStandardMaterial color={rv ? "#1a222c" : "#3e2723"} metalness={0.25} roughness={0.65} />
          </mesh>
        ))}
      </group>
    );
  }

  if (c === "furniture") {
    return (
      <mesh position={pos} castShadow receiveShadow>
        <boxGeometry args={[0.95, 0.85, 0.65]} />
        <meshStandardMaterial color={col} metalness={0.1} roughness={0.68} />
      </mesh>
    );
  }

  if (c === "glass" || c === "cup") {
    return (
      <mesh position={[p.x, p.y, p.z]} castShadow>
        <cylinderGeometry args={[0.045, 0.055, 0.11, 16]} />
        <meshStandardMaterial color={conceptToMaterialColor(e.concept)} metalness={0.35} roughness={0.35} transparent opacity={0.92} />
      </mesh>
    );
  }

  if (c === "object" && (kind === "cup" || kind === "glass")) {
    return (
      <mesh position={[p.x, p.y, p.z]} castShadow>
        <cylinderGeometry args={[0.045, 0.055, 0.11, 16]} />
        <meshStandardMaterial color={col} metalness={0.35} roughness={0.35} transparent opacity={0.92} />
      </mesh>
    );
  }

  if (c === "object") {
    return (
      <mesh position={pos} castShadow>
        <boxGeometry args={[0.14, 0.16, 0.14]} />
        <meshStandardMaterial color={col} metalness={0.15} roughness={0.55} />
      </mesh>
    );
  }

  if (c === "cart" && kind === "walker") {
    return (
      <group position={pos}>
        <mesh position={[0, 0.48, 0]} castShadow>
          <boxGeometry args={[0.52, 0.06, 0.38]} />
          <meshStandardMaterial color="#7e57c2" metalness={0.25} roughness={0.45} />
        </mesh>
        {[[-0.2, 0.22, -0.12], [0.2, 0.22, -0.12], [-0.2, 0.22, 0.12], [0.2, 0.22, 0.12]].map((off, i) => (
          <mesh key={i} position={[off[0], off[1], off[2]]} castShadow>
            <cylinderGeometry args={[0.06, 0.06, 0.44, 10]} />
            <meshStandardMaterial color="#4a4a4a" metalness={0.4} roughness={0.5} />
          </mesh>
        ))}
      </group>
    );
  }

  if (c === "cart") {
    return (
      <mesh position={pos} castShadow>
        <boxGeometry args={[0.55, 0.45, 0.85]} />
        <meshStandardMaterial color={col} metalness={0.2} roughness={0.55} />
      </mesh>
    );
  }

  if (c === "wheelchair") {
    return (
      <group position={pos}>
        <mesh position={[0, 0.35, 0]} castShadow>
          <boxGeometry args={[0.55, 0.45, 0.62]} />
          <meshStandardMaterial color={col} roughness={0.65} />
        </mesh>
        <mesh position={[0.28, 0.18, 0]} rotation={[0, 0, Math.PI / 2]} castShadow>
          <cylinderGeometry args={[0.18, 0.18, 0.06, 16]} />
          <meshStandardMaterial color="#333" metalness={0.3} roughness={0.6} />
        </mesh>
        <mesh position={[-0.28, 0.18, 0]} rotation={[0, 0, Math.PI / 2]} castShadow>
          <cylinderGeometry args={[0.18, 0.18, 0.06, 16]} />
          <meshStandardMaterial color="#333" metalness={0.3} roughness={0.6} />
        </mesh>
      </group>
    );
  }

  if (c === "table") {
    return (
      <group position={pos}>
        <mesh position={[0, 0.72, 0]} castShadow receiveShadow>
          <boxGeometry args={[1.25, 0.04, 0.75]} />
          <meshStandardMaterial color={col} roughness={0.55} />
        </mesh>
        {[[-0.5, 0.36, -0.28], [0.5, 0.36, -0.28], [-0.5, 0.36, 0.28], [0.5, 0.36, 0.28]].map((off, i) => (
          <mesh key={i} position={[off[0], off[1], off[2]]} castShadow>
            <cylinderGeometry args={[0.035, 0.035, 0.72, 8]} />
            <meshStandardMaterial color="#4e342e" roughness={0.7} />
          </mesh>
        ))}
      </group>
    );
  }

  if (c === "spill" || c === "hazard") {
    return (
      <mesh position={[p.x, 0.015, p.z]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <circleGeometry args={[0.28, 32]} />
        <meshStandardMaterial
          color={col}
          transparent
          opacity={0.75}
          roughness={0.35}
          metalness={0.05}
        />
      </mesh>
    );
  }

  if (c === "human") {
    return (
      <group position={pos}>
        <mesh position={[0, 0.55, 0]} castShadow>
          <capsuleGeometry args={[0.2, 0.55, 6, 10]} />
          <meshStandardMaterial color={col} metalness={0.12} roughness={0.55} />
        </mesh>
        <mesh position={[0, 1.02, 0]} castShadow>
          <sphereGeometry args={[0.14, 16, 16]} />
          <meshStandardMaterial color="#ffcc80" roughness={0.65} />
        </mesh>
      </group>
    );
  }

  if (c === "cleaner") {
    return (
      <mesh position={pos} castShadow>
        <boxGeometry args={[0.4, 1.65, 0.35]} />
        <meshStandardMaterial color={col} roughness={0.6} />
      </mesh>
    );
  }

  const r = nodeRadius;
   const isYolo = e.attributes?.source === "yolo_world_sim";
  const labelClass = isYolo
    ? "whitespace-nowrap rounded border border-orange-500/50 bg-orange-950/90 px-1.5 py-0.5 text-[10px] font-bold text-orange-100 shadow-[0_0_12px_rgba(249,171,0,0.4)]"
    : rv
      ? "whitespace-nowrap rounded border border-cyan-500/40 bg-black/85 px-1.5 py-0.5 text-[10px] font-medium text-cyan-100 shadow-[0_0_12px_rgba(34,255,100,0.25)]"
      : "whitespace-nowrap rounded border border-gcp-hairline bg-white/95 px-1.5 py-0.5 text-[10px] font-medium text-gcp-text shadow-sm";

  return (
    <group position={pos}>
      <mesh castShadow>
        <sphereGeometry args={[r, 22, 22]} />
        <meshStandardMaterial
          color={col}
          metalness={isYolo ? 0.4 : 0.18}
          roughness={isYolo ? 0.3 : 0.62}
          emissive={isYolo ? col : "#000000"}
          emissiveIntensity={isYolo ? 0.5 : 0}
        />
      </mesh>
      <Html
        position={[0, r + 0.06, 0]}
        center
        distanceFactor={6}
        zIndexRange={[100, 0]}
        style={{ pointerEvents: "none" }}
      >
        <div className={labelClass}>
          {isYolo ? "YOLO: " : ""}
          {e.concept}
          <span
            className={
              isYolo
                ? "ml-1 font-normal text-orange-200/70"
                : rv
                  ? "ml-1 font-normal text-cyan-300/80"
                  : "ml-1 font-normal text-gcp-muted"
            }
          >
            ({p.x.toFixed(1)},{p.y.toFixed(1)},{p.z.toFixed(1)})
          </span>
          {isYolo && e.attributes?.confidence && (
            <span className="ml-1 opacity-80 text-[9px]">[{e.attributes.confidence}]</span>
          )}
        </div>
      </Html>
    </group>
  );
}

function TopologyZoneVolume({
  zone,
  entities,
  theme = "gcp",
}: {
  zone: SceneTopologyZone3D;
  entities: SceneEntity3D[];
  theme?: SceneVisualTheme;
}) {
  const geom = useMemo(() => {
    let min: THREE.Vector3;
    let max: THREE.Vector3;
    if (zone.bounds_min_m && zone.bounds_max_m) {
      min = new THREE.Vector3(zone.bounds_min_m.x, zone.bounds_min_m.y, zone.bounds_min_m.z);
      max = new THREE.Vector3(zone.bounds_max_m.x, zone.bounds_max_m.y, zone.bounds_max_m.z);
    } else {
      const bb = zoneEntityAabb(zone.id, entities);
      if (!bb) return null;
      min = bb.min;
      max = bb.max;
    }
    const size = new THREE.Vector3().subVectors(max, min);
    if (size.x < 0.05 || size.y < 0.05 || size.z < 0.05) return null;
    const center = new THREE.Vector3().addVectors(min, max).multiplyScalar(0.5);
    return { center, size, max };
  }, [zone, entities]);

  const wireGeo = useMemo(() => {
    if (!geom) return null;
    return new THREE.EdgesGeometry(new THREE.BoxGeometry(geom.size.x, geom.size.y, geom.size.z));
  }, [geom]);

  if (!geom || !wireGeo) return null;

  const label = zone.label || zone.id;
  const rv = theme === "ruview";

  return (
    <group>
      <mesh position={geom.center}>
        <boxGeometry args={[geom.size.x, geom.size.y, geom.size.z]} />
        <meshStandardMaterial
          color={rv ? "#00ffaa" : "#1a73e8"}
          transparent
          opacity={rv ? 0.015 : 0.06}
          depthWrite={false}
          side={THREE.DoubleSide}
        />
      </mesh>
      <group position={geom.center}>
        <lineSegments geometry={wireGeo}>
          <lineBasicMaterial color={rv ? "#44ffaa" : "#1a73e8"} transparent opacity={rv ? 0.28 : 0.4} />
        </lineSegments>
      </group>
      <Html position={[geom.center.x, geom.max.y + 0.15, geom.center.z]} center distanceFactor={5}>
        <div
          className={
            rv
              ? "whitespace-nowrap rounded border border-emerald-400/50 bg-black/80 px-2 py-0.5 text-[10px] font-semibold text-emerald-300 shadow-[0_0_10px_rgba(0,255,170,0.35)]"
              : "whitespace-nowrap rounded border border-gcp-blue/40 bg-white/95 px-2 py-0.5 text-[10px] font-semibold text-gcp-blue shadow-sm"
          }
        >
          Zone · {label}
        </div>
      </Html>
    </group>
  );
}

function SceneContent({
  entities,
  edges,
  topology,
  visualTheme = "gcp",
  poseTrackId,
  showSpatialEdges,
}: {
  entities: SceneEntity3D[];
  edges: SceneEdge3D[];
  topology: SceneTopologyZone3D[];
  visualTheme?: SceneVisualTheme;
  poseTrackId?: string | null;
  /** When omitted, WiFi DensePose theme hides blue spatial edge lines for a cleaner view. */
  showSpatialEdges?: boolean;
}) {
  const { center, extent, nodeRadius } = useSceneBounds(entities, topology);
  const positions = usePositionMap(entities);
  const rv = visualTheme === "ruview";
  const drawSpatialEdges = showSpatialEdges ?? !rv;

  const envEntities = useMemo(() => {
    return entities.filter((e) => {
      const c = e.concept.toLowerCase();
      if (c === "body_joint" || c === "hand") return false;
      if (humanHasSkeleton(e, entities)) return false;
      return true;
    });
  }, [entities]);

  return (
    <>
      <color attach="background" args={[rv ? "#030308" : "#e8eef4"]} />
      <ambientLight intensity={rv ? 0.12 : 0.55} />
      <directionalLight position={[10, 18, 8]} intensity={rv ? 0.35 : 0.9} color={rv ? "#aac8ff" : "#ffffff"} />
      <directionalLight position={[-6, 4, -4]} intensity={rv ? 0.08 : 0.25} color="#6688cc" />

      <Grid
        infiniteGrid
        cellSize={extent > 3 ? 0.5 : 0.25}
        cellThickness={rv ? 1.1 : 0.6}
        cellColor={rv ? "#22ff6644" : "#c9ced6"}
        sectionSize={1}
        sectionThickness={rv ? 1.4 : 1.1}
        sectionColor={rv ? "#00ff8833" : "#aeb4bf"}
        fadeDistance={extent * 5}
        fadeStrength={1}
        position={[center.x, 0, center.z]}
      />

      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[center.x, -0.002, center.z]} receiveShadow>
        <planeGeometry args={[extent * 24, extent * 24]} />
        <meshStandardMaterial
          color={rv ? "#06060a" : "#f1f3f4"}
          roughness={rv ? 0.98 : 0.92}
          metalness={rv ? 0.05 : 0}
          emissive={rv ? "#001a0d" : "#000000"}
          emissiveIntensity={rv ? 0.35 : 0}
        />
      </mesh>

      {topology.map((z) => (
        <TopologyZoneVolume key={z.id} zone={z} entities={entities} theme={visualTheme} />
      ))}

      <PoseSkeleton entities={entities} theme={visualTheme} poseTrackId={poseTrackId} />

      {drawSpatialEdges
        ? edges.map((edge, i) => {
            const a = positions.get(edge.subject);
            const b = positions.get(edge.object);
            if (!a || !b) return null;
            return (
              <Line
                key={`${edge.subject}-${edge.predicate}-${edge.object}-${i}`}
                points={[a, b]}
                color={
                  rv
                    ? edge.predicate === "near"
                      ? "#66aaff"
                      : "#00ff88"
                    : edge.predicate === "near"
                      ? "#8ab4f8"
                      : "#9aa0a6"
                }
                lineWidth={rv ? 2 : 1.5}
                dashed={edge.predicate !== "near"}
                dashSize={0.15}
                gapSize={0.1}
              />
            );
          })
        : null}

      {envEntities.map((e) => (
        <EnvironmentPrimitive key={e.id} e={e} nodeRadius={nodeRadius} theme={visualTheme} />
      ))}
      <OrbitControls
        makeDefault
        target={[center.x, center.y, center.z]}
        minDistance={0.15}
        maxDistance={Math.max(extent * 6, 4)}
        enableDamping
        dampingFactor={0.08}
      />
    </>
  );
}

export default function Scene3DWorldCanvas({
  entities,
  edges,
  topology,
  compact = false,
  visualTheme = "gcp",
  poseTrackId,
  showSpatialEdges,
}: {
  entities: SceneEntity3D[];
  edges: SceneEdge3D[];
  /** Room zones: optional AABB from API or inferred from entities in zone. */
  topology?: SceneTopologyZone3D[];
  compact?: boolean;
  /** `ruview`: neon grid + DensePose-style skeleton (green bones / red joints). */
  visualTheme?: SceneVisualTheme;
  /** Prefer this body `track_id` when multiple people/sessions are in the scene. */
  poseTrackId?: string | null;
  /** Draw spatial graph edges as lines. Default: on for GCP theme, off for WiFi DensePose (avoids blue “web”). */
  showSpatialEdges?: boolean;
}) {
  const topo = topology ?? [];
  const { center, extent } = useSceneBounds(entities, topo);
  const camDistance = extent * 1.85;
  const camPos: [number, number, number] = [
    center.x + camDistance * 0.65,
    center.y + camDistance * 0.42,
    center.z + camDistance * 0.65,
  ];
  const rv = visualTheme === "ruview";

  if (!entities.length && !topo.length) {
    return (
      <div
        className={`flex w-full items-center justify-center rounded border border-dashed text-center text-sm ${
          rv
            ? "border-cyan-500/30 bg-[#050508] text-cyan-200/70 min-h-[160px]"
            : "border-gcp-hairline bg-[#e8eef4] text-gcp-muted min-h-[160px]"
        } ${compact ? "h-full min-h-[160px]" : "h-[420px]"}`}
      >
        Load scene data to explore the 3D world model (environment meshes, zones, human pose). Drag to orbit,
        scroll to zoom.
      </div>
    );
  }

  return (
    <div
      className={`flex w-full flex-col overflow-hidden rounded border ${
        rv
          ? "border-cyan-500/25 bg-[#050508] shadow-[0_0_40px_rgba(0,255,120,0.08)]"
          : "border-gcp-hairline bg-[#e8eef4]"
      } ${compact ? "h-full min-h-[240px]" : "h-[480px]"}`}
    >
      <div className="min-h-0 flex-1">
        <Canvas
          className="h-full w-full"
          shadows
          camera={{ position: camPos, fov: 48, near: 0.05, far: extent * 80 }}
          gl={{ antialias: true, alpha: false, powerPreference: "high-performance" }}
          dpr={[1, 2]}
        >
          <Suspense fallback={null}>
            <SceneContent
              entities={entities}
              edges={edges}
              topology={topo}
              visualTheme={visualTheme}
              poseTrackId={poseTrackId}
              showSpatialEdges={showSpatialEdges}
            />
          </Suspense>
        </Canvas>
      </div>
      <p
        className={`shrink-0 border-t px-3 py-1.5 text-[11px] leading-snug ${
          rv
            ? "border-white/10 bg-black/60 text-cyan-100/80"
            : "border-gcp-hairline bg-gcp-surface text-gcp-muted"
        }`}
      >
        {rv ? (
          <>
            <strong className="text-emerald-300">WiFi DensePose</strong> view: metric skeleton from the scene graph —{" "}
            <strong className="text-emerald-300">green</strong> bones, <strong className="text-red-300">red</strong>{" "}
            joints. RuView observatory props (chair, bed, TV, desks, …) show while streaming a matching scenario. No zone
            shells. Spatial edge lines are off. Orbit to inspect.
          </>
        ) : (
          <>
            <strong className="text-gcp-text">Environment</strong>: concept + <code className="text-gcp-text">kind</code>{" "}
            → simple 3D proxies. <strong className="text-gcp-text">Pose</strong>: cylinders + joints from{" "}
            <code className="text-gcp-text">body_joint</code>/<code className="text-gcp-text">hand</code>.{" "}
            <strong className="text-gcp-text">Zones</strong>: topology AABB or fit to entities sharing{" "}
            <code className="text-gcp-text">zone_id</code>. Y is up (m).
          </>
        )}
      </p>
    </div>
  );
}
