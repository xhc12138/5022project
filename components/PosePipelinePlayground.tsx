"use client";

import Link from "next/link";
import dynamic from "next/dynamic";
import { useCallback, useEffect, useMemo, useState } from "react";

import type { SceneEdge3D, SceneEntity3D } from "@/components/Scene3DWorldCanvas";

const Scene3DWorldCanvas = dynamic(() => import("@/components/Scene3DWorldCanvas"), { ssr: false });

const API = "/api/plecto";

type ScenePayload = {
  entities?: Array<{
    id: string;
    concept: string;
    position_m?: { x: number; y: number; z: number };
    zone_id?: string | null;
    attributes?: Record<string, string>;
  }>;
  edges?: Array<{ subject: string; object: string; predicate: string }>;
  topology?: Array<{
    id: string;
    label?: string;
    bounds_min_m?: { x: number; y: number; z: number };
    bounds_max_m?: { x: number; y: number; z: number };
  }>;
};

async function apiGet(path: string): Promise<unknown> {
  const r = await fetch(`${API}${path}`, { cache: "no-store" });
  const text = await r.text();
  if (!r.ok) throw new Error(text || r.statusText);
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

async function apiPost(path: string, body: object): Promise<unknown> {
  const r = await fetch(`${API}${path}`, {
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

function buildSyntheticFrame(i: number, personId: string) {
  const t = Date.now();
  const x = 0.1 * i;
  const root = { x, y: 1.0 + Math.sin(i * 0.2) * 0.05, z: 0.15 * Math.sin(i * 0.15) };
  return {
    person_tracking_id: personId,
    observed_at_unix_ms: t,
    root_position_m: root,
    joints: [
      { name: "neck", position_m: { x: root.x, y: root.y + 0.25, z: root.z } },
      { name: "pelvis", position_m: { x: root.x, y: root.y - 0.1, z: root.z } },
      { name: "right_elbow", position_m: { x: root.x + 0.35 + i * 0.01, y: root.y + 0.1, z: root.z } },
    ],
    hands: [
      {
        side: "right",
        wrist_m: { x: root.x + 0.45 + i * 0.012, y: root.y, z: root.z + 0.05 },
        landmarks: [{ name: "index_tip", m: { x: root.x + 0.5, y: root.y + 0.02, z: root.z + 0.08 } }],
      },
    ],
  };
}

export default function PosePipelinePlayground() {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [poseConfig, setPoseConfig] = useState<Record<string, unknown> | null>(null);
  const [buffers, setBuffers] = useState<unknown>(null);
  const [scene, setScene] = useState<ScenePayload | null>(null);
  const [lastBodyResponse, setLastBodyResponse] = useState<unknown>(null);
  const [memoryHits, setMemoryHits] = useState<unknown>(null);
  const [streamIdx, setStreamIdx] = useState(0);
  const [personId, setPersonId] = useState("demo_person");
  const [gatewayId, setGatewayId] = useState("ui_pose_lab");
  const [motionQuery, setMotionQuery] = useState("elbow movement reaching forward");
  const [motionLatentToggle, setMotionLatentToggle] = useState(true);

  const run = useCallback(async (label: string, fn: () => Promise<void>) => {
    setBusy(label);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  }, []);

  const vizEntities = useMemo((): SceneEntity3D[] => {
    const ents = scene?.entities ?? [];
    return ents.map((e) => ({
      id: e.id,
      concept: e.concept,
      position_m: e.position_m,
      zone_id: e.zone_id,
      attributes: e.attributes,
    }));
  }, [scene]);

  const vizEdges = useMemo((): SceneEdge3D[] => {
    return (scene?.edges ?? []).map((e) => ({
      subject: e.subject,
      object: e.object,
      predicate: e.predicate,
    }));
  }, [scene]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [cfg, buf] = await Promise.all([apiGet("/perception/pose/config"), apiGet("/perception/pose/buffers")]);
        if (!cancelled) {
          setPoseConfig(cfg as Record<string, unknown>);
          setBuffers(buf);
        }
      } catch (e) {
        if (!cancelled) setError(e instanceof Error ? e.message : String(e));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const sendOneFrame = useCallback(
    async (index: number) => {
      const frame = buildSyntheticFrame(index, personId);
      const res = await apiPost("/perception/body", {
        gateway_id: gatewayId,
        frame,
        motion_latent: motionLatentToggle,
        motion_latent_pipeline_version: "ui_synthetic_v1",
      });
      setLastBodyResponse(res);
      setScene((await apiGet("/scene")) as ScenePayload);
      setBuffers(await apiGet("/perception/pose/buffers"));
    },
    [gatewayId, personId, motionLatentToggle],
  );

  const streamFrames = useCallback(async () => {
    for (let k = 0; k < 20; k++) {
      const idx = streamIdx + k;
      await sendOneFrame(idx);
      await new Promise((r) => setTimeout(r, 40));
    }
    setStreamIdx((s) => s + 20);
  }, [sendOneFrame, streamIdx]);

  return (
    <div className="min-h-screen bg-void text-white">
      <div className="max-w-6xl mx-auto px-4 py-10">
        <header className="mb-10">
          <p className="text-teal-400/90 text-sm font-medium tracking-widest uppercase mb-2">PLECTO AI</p>
          <h1 className="font-display text-3xl md:text-4xl font-bold tracking-tight">Pose two-track lab</h1>
          <p className="mt-3 text-mist max-w-2xl text-sm leading-relaxed">
            <strong className="text-white/90">Hot track</strong>: metric joints sync to the live scene graph (
            <code className="text-teal-300/90">/perception/body</code>).{" "}
            <strong className="text-white/90">Slow track</strong>: sliding window → text motion summary → pgvector (
            <code className="text-teal-300/90">kind=pose_motion_latent</code>).
          </p>
          <div className="mt-5 flex flex-wrap gap-3">
            <Link
              href="/"
              className="text-sm text-mist hover:text-white underline-offset-4 hover:underline"
            >
              ← Operations console
            </Link>
            <Link
              href="/visualize"
              className="text-sm text-mist hover:text-white underline-offset-4 hover:underline"
            >
              Graphical console
            </Link>
          </div>
        </header>

        {error ? (
          <div className="mb-6 rounded-xl border border-red-500/40 bg-red-500/10 px-4 py-3 text-sm text-red-200">
            {error}
          </div>
        ) : null}

        <div className="grid gap-8 lg:grid-cols-2">
          <section className="rounded-2xl border border-white/[0.08] bg-surface/90 p-6 space-y-4">
            <h2 className="font-display text-lg font-semibold text-white">Controls</h2>
            <label className="block text-xs text-mist">
              gateway_id
              <input
                value={gatewayId}
                onChange={(e) => setGatewayId(e.target.value)}
                className="mt-1 w-full rounded-lg bg-elevated border border-white/10 px-3 py-2 text-sm text-white"
              />
            </label>
            <label className="block text-xs text-mist">
              person_tracking_id
              <input
                value={personId}
                onChange={(e) => setPersonId(e.target.value)}
                className="mt-1 w-full rounded-lg bg-elevated border border-white/10 px-3 py-2 text-sm text-white"
              />
            </label>
            <label className="flex items-center gap-2 text-sm text-mist cursor-pointer">
              <input
                type="checkbox"
                checked={motionLatentToggle}
                onChange={(e) => setMotionLatentToggle(e.target.checked)}
                className="rounded border-white/20"
              />
              Enable motion-latent buffer on each POST
            </label>
            <div className="flex flex-wrap gap-2 pt-2">
              <button
                type="button"
                disabled={!!busy}
                onClick={() => run("one", () => sendOneFrame(streamIdx).then(() => setStreamIdx((s) => s + 1)))}
                className="rounded-lg bg-teal-600 px-4 py-2 text-sm font-semibold hover:bg-teal-500 disabled:opacity-50"
              >
                Send 1 frame
              </button>
              <button
                type="button"
                disabled={!!busy}
                onClick={() => run("stream", streamFrames)}
                className="rounded-lg bg-white/10 px-4 py-2 text-sm font-semibold hover:bg-white/15 disabled:opacity-50"
              >
                Stream 20 frames
              </button>
              <button
                type="button"
                disabled={!!busy}
                onClick={() =>
                  run("flush", async () => {
                    const res = await apiPost("/perception/pose/flush-latent", {
                      gateway_id: gatewayId,
                      person_tracking_id: personId,
                      min_frames: 2,
                      pipeline_version: "ui_manual_flush",
                    });
                    setLastBodyResponse(res);
                    setBuffers(await apiGet("/perception/pose/buffers"));
                  })
                }
                className="rounded-lg border border-teal-500/40 text-teal-200 px-4 py-2 text-sm font-semibold hover:bg-teal-500/10 disabled:opacity-50"
              >
                Flush buffer → LTM
              </button>
            </div>
            <button
              type="button"
              disabled={!!busy}
              onClick={() =>
                run("refresh", async () => {
                  setPoseConfig((await apiGet("/perception/pose/config")) as Record<string, unknown>);
                  setBuffers(await apiGet("/perception/pose/buffers"));
                  setScene((await apiGet("/scene")) as ScenePayload);
                })
              }
              className="text-xs text-mist hover:text-white underline"
            >
              Refresh config / buffers / scene
            </button>
            <div className="text-xs text-mist space-y-1">
              <p>
                Auto-ingest when buffered frames ≥ window (default 16). Requires{" "}
                <code className="text-white/70">DATABASE_URL</code> and{" "}
                <code className="text-white/70">PLECTO_POSE_LATENT_INGEST=1</code>.
              </p>
            </div>
          </section>

          <section className="rounded-2xl border border-white/[0.08] bg-surface/90 p-6 space-y-3">
            <h2 className="font-display text-lg font-semibold text-white">Motion memory search</h2>
            <label className="block text-xs text-mist">
              Query (metadata_kind filters to pose latents)
              <input
                value={motionQuery}
                onChange={(e) => setMotionQuery(e.target.value)}
                className="mt-1 w-full rounded-lg bg-elevated border border-white/10 px-3 py-2 text-sm text-white"
              />
            </label>
            <button
              type="button"
              disabled={!!busy}
              onClick={() =>
                run("mem", async () => {
                  setMemoryHits(
                    await apiPost("/memory/query", {
                      query: motionQuery,
                      top_k: 6,
                      metadata_kind: "pose_motion_latent",
                    }),
                  );
                })
              }
              className="rounded-lg bg-violet-600/90 px-4 py-2 text-sm font-semibold hover:bg-violet-500 disabled:opacity-50"
            >
              Search pose_motion_latent chunks
            </button>
          </section>
        </div>

        <div className="mt-8 grid gap-8 lg:grid-cols-2">
          <section className="rounded-2xl border border-white/[0.08] bg-surface/90 p-4 min-h-[320px]">
            <h3 className="text-sm font-semibold text-white mb-2">3D — environment + pose</h3>
            <div className="h-[300px] rounded-lg overflow-hidden border border-white/10 bg-[#e8eef4]">
              <Scene3DWorldCanvas entities={vizEntities} edges={vizEdges} topology={scene?.topology} compact />
            </div>
            <p className="mt-2 text-[11px] text-mist">
              Full scene graph: semantic proxies for objects/furniture, zone shells, and skeletal limbs from{" "}
              <code className="text-white/80">body_joint</code> / <code className="text-white/80">hand</code>.
            </p>
          </section>

          <section className="rounded-2xl border border-white/[0.08] bg-surface/90 p-4">
            <h3 className="text-sm font-semibold text-white mb-2">Coordinator & last response</h3>
            <pre className="text-[11px] leading-relaxed text-mist/95 bg-elevated border border-white/5 rounded-lg p-3 overflow-auto max-h-[200px]">
              {JSON.stringify({ poseConfig, buffers }, null, 2)}
            </pre>
            <pre className="mt-3 text-[11px] leading-relaxed text-teal-100/90 bg-black/30 border border-teal-500/20 rounded-lg p-3 overflow-auto max-h-[180px]">
              {JSON.stringify(lastBodyResponse, null, 2)}
            </pre>
          </section>
        </div>

        {memoryHits ? (
          <section className="mt-8 rounded-2xl border border-white/[0.08] bg-surface/90 p-4">
            <h3 className="text-sm font-semibold text-white mb-2">Memory hits</h3>
            <pre className="text-xs text-mist/95 overflow-auto max-h-[360px]">{JSON.stringify(memoryHits, null, 2)}</pre>
          </section>
        ) : null}
      </div>
    </div>
  );
}
