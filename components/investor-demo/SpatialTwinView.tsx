"use client";

import { Canvas } from "@react-three/fiber";
import { Html, Line, OrbitControls } from "@react-three/drei";
import type { Vec3 } from "@/lib/investor-demo/scene";

function WireRoom() {
  return (
    <mesh>
      <boxGeometry args={[5.2, 2.6, 4.8]} />
      <meshBasicMaterial color="#3d5a80" wireframe transparent opacity={0.45} />
    </mesh>
  );
}

function GlowingFurniture({
  position,
  size,
  color,
}: {
  position: [number, number, number];
  size: [number, number, number];
  color: string;
}) {
  return (
    <mesh position={position}>
      <boxGeometry args={size} />
      <meshStandardMaterial
        color={color}
        emissive={color}
        emissiveIntensity={0.35}
        transparent
        opacity={0.45}
        metalness={0.2}
        roughness={0.6}
      />
    </mesh>
  );
}

function JointSphere({ pos, color }: { pos: Vec3; color: string }) {
  return (
    <mesh position={[pos.x, pos.y, pos.z]}>
      <sphereGeometry args={[0.045, 16, 16]} />
      <meshStandardMaterial color={color} emissive={color} emissiveIntensity={0.9} />
    </mesh>
  );
}

function SkeletonRig({ joints, color }: { joints: Vec3[]; color: string }) {
  const pairs: [Vec3, Vec3][] = [];
  if (joints.length >= 2) {
    for (let i = 0; i < joints.length - 1; i++) pairs.push([joints[i], joints[i + 1]]);
  }
  return (
    <group>
      {joints.map((j, i) => (
        <JointSphere key={i} pos={j} color={color} />
      ))}
      {pairs.map((p, i) => (
        <Line
          key={`e-${i}`}
          points={[
            [p[0].x, p[0].y, p[0].z],
            [p[1].x, p[1].y, p[1].z],
          ]}
          color={color}
          lineWidth={1.5}
          dashed={false}
        />
      ))}
    </group>
  );
}

function WalkerBox({ pos, label }: { pos: Vec3; label: string }) {
  return (
    <group position={[pos.x, pos.y, pos.z]}>
      <mesh>
        <boxGeometry args={[0.35, 0.85, 0.32]} />
        <meshStandardMaterial
          color="#f5a623"
          emissive="#f5a623"
          emissiveIntensity={0.25}
          metalness={0.4}
          roughness={0.35}
        />
      </mesh>
      <Html position={[0, 0.75, 0]} center style={{ pointerEvents: "none" }}>
        <div className="whitespace-nowrap rounded bg-black/80 px-2 py-0.5 font-mono text-[10px] text-amber-200 ring-1 ring-amber-500/40">
          {label}
        </div>
      </Html>
    </group>
  );
}

function LaserLink({
  from,
  to,
  risk,
  label,
}: {
  from: Vec3;
  to: Vec3;
  risk: boolean;
  label: string;
}) {
  const color = risk ? "#ff5c5c" : "#2ee6d6";
  const mid: [number, number, number] = [(from.x + to.x) / 2, Math.max(from.y, to.y) + 0.35, (from.z + to.z) / 2];
  return (
    <group>
      <Line
        points={[
          [from.x, from.y + 0.1, from.z],
          [to.x, to.y + 0.4, to.z],
        ]}
        color={color}
        lineWidth={risk ? 2.5 : 1.2}
        dashed
        dashSize={0.12}
        gapSize={0.08}
      />
      <Html position={mid} center style={{ pointerEvents: "none" }}>
        <div
          className={`rounded px-2 py-0.5 font-mono text-[10px] ring-1 ${
            risk ? "bg-red-950/90 text-red-200 ring-red-500/50" : "bg-cyan-950/80 text-cyan-100 ring-cyan-500/40"
          }`}
        >
          {label}
        </div>
      </Html>
    </group>
  );
}

function SceneContent({
  humanRoot,
  joints,
  walkerPos,
  risk,
  distanceLabel,
}: {
  humanRoot: Vec3 | null;
  joints: Vec3[];
  walkerPos: Vec3 | null;
  risk: boolean;
  distanceLabel: string;
}) {
  const skColor = risk ? "#ff7a7a" : "#5ce1e6";
  const drawJoints =
    joints.length > 0 ? joints : humanRoot ? [{ ...humanRoot, y: humanRoot.y + 0.5 }] : [];

  return (
    <>
      <ambientLight intensity={0.35} />
      <pointLight position={[4, 4, 2]} intensity={1.1} color="#b8d4ff" />
      <pointLight position={[-3, 2, -2]} intensity={0.5} color="#2ee6d6" />

      <WireRoom />
      <GlowingFurniture position={[0.2, 0.25, -0.6]} size={[1.9, 0.5, 2.2]} color="#4a90d9" />
      <GlowingFurniture position={[3.8, 0.35, 1.2]} size={[0.65, 0.7, 0.7]} color="#6eb5ff" />

      {drawJoints.length > 0 ? <SkeletonRig joints={drawJoints} color={skColor} /> : null}

      {walkerPos ? <WalkerBox pos={walkerPos} label="obj_walker_01" /> : null}

      {humanRoot && walkerPos ? (
        <LaserLink from={humanRoot} to={walkerPos} risk={risk} label={distanceLabel} />
      ) : null}
    </>
  );
}

export default function SpatialTwinView({
  humanRoot,
  joints,
  walkerPos,
  risk,
  distanceLabel,
  showVideoAudit,
}: {
  humanRoot: Vec3 | null;
  joints: Vec3[];
  walkerPos: Vec3 | null;
  risk: boolean;
  distanceLabel: string;
  showVideoAudit: boolean;
}) {
  return (
    <div className="relative h-full min-h-[320px] w-full overflow-hidden rounded-xl border border-white/[0.08] bg-[#0a0a0a]">
      {showVideoAudit ? (
        <div
          className="pointer-events-none absolute inset-0 z-10 opacity-40"
          style={{
            background:
              "repeating-linear-gradient(0deg, transparent, transparent 2px, rgba(0,0,0,0.08) 3px), radial-gradient(ellipse at center, #1a2535 0%, #070b10 100%)",
            filter: "blur(14px) saturate(0.35)",
          }}
        />
      ) : null}
      <Canvas camera={{ position: [5.2, 3.4, 5.8], fov: 42 }} gl={{ antialias: true, alpha: true }}>
        <color attach="background" args={["#0a0a0a"]} />
        <fog attach="fog" args={["#0a0a0a", 8, 22]} />
        <SceneContent
          humanRoot={humanRoot}
          joints={joints}
          walkerPos={walkerPos}
          risk={risk}
          distanceLabel={distanceLabel}
        />
        <OrbitControls enableDamping dampingFactor={0.08} maxPolarAngle={Math.PI / 2.05} minDistance={3} maxDistance={14} />
      </Canvas>
      <div className="pointer-events-none absolute bottom-3 left-3 font-mono text-[10px] text-white/35">
        Live spatial twin · wireframe room · no camera imagery by default
      </div>
    </div>
  );
}
