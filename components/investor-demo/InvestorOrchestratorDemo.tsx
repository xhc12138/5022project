"use client";

import { JetBrains_Mono } from "next/font/google";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Line, LineChart, ReferenceDot, ReferenceLine, ResponsiveContainer } from "recharts";
import {
  buildDemoSpatialPayload,
  findHumanRoot,
  findWalker,
  jointsForPerson,
  dist3,
  type SceneGraph,
} from "@/lib/investor-demo/scene";
import SpatialTwinView from "./SpatialTwinView";
import {
  DEMO_GATEWAY_ID,
  DEMO_PERSON_KEY,
  DEMO_ROOM_ID,
  SARAH_ROOT_NEAR_BED,
  WALKER_FAR,
  WALKER_NEAR,
  buildSeatedFrame,
  buildStandingFrame,
  fetchClosedLoopStatus,
  fetchSafetyDebug,
  fetchScene,
  postSafetyFeedback,
  pushBodyFrame,
  runClosedLoopTick,
  syncRoomFurnitureAndWalker,
} from "./platform-actions";

const mono = JetBrains_Mono({ subsets: ["latin"], variable: "--font-ibm" });

type NursePhase = "idle" | "alert" | "active" | "resolve";

function formatDwell(temporal: SceneGraph["temporal"], humanId: string | null): string {
  if (!temporal || !humanId) return "—";
  const t = temporal[humanId];
  if (!t?.stationary_since_unix_ms) return "—";
  const ms = Date.now() - t.stationary_since_unix_ms;
  if (ms < 0) return "—";
  const h = Math.floor(ms / 3_600_000);
  const m = Math.floor((ms % 3_600_000) / 60_000);
  return `${String(h).padStart(2, "0")} hrs ${String(m).padStart(2, "0")} mins`;
}

function fsmDisplayLine(
  fsmState: string | undefined,
  payloadTriggered: boolean,
): string {
  const s = (fsmState ?? "monitoring").toLowerCase();
  if (s === "escalated") return "[DAY_ACTIVE] -> [ALERT: MOBILITY_ENVELOPE]";
  if (s === "candidate") return "[NIGHT_SLEEP] -> [TRANSITION: DAY_ACTIVE] ⚠";
  if (payloadTriggered) return "[NIGHT_SLEEP] -> [TRANSITION: DAY_ACTIVE] ⚠";
  return "[NIGHT_SLEEP] -> [TRANSITION: DAY_ACTIVE]";
}

function terminalLinesFromTick(tick: unknown): string[] {
  if (!tick || typeof tick !== "object") return [];
  const o = tick as Record<string, unknown>;
  const lines: string[] = [];
  lines.push(`> TICK @ ${o.ts_unix_ms ?? "?"}`);
  const stages = o.stages as Record<string, unknown> | undefined;
  if (!stages) return lines;
  const ingest = stages.ingest as Record<string, unknown> | undefined;
  if (ingest) {
    lines.push(
      `> INGEST entities=${ingest.entity_count ?? "?"} edges=${ingest.edge_count ?? "?"}`,
    );
  }
  const anomaly = stages.anomaly as { items?: unknown[] } | undefined;
  if (anomaly?.items?.length) {
    lines.push(`> ANOMALY_HEAD: ${JSON.stringify(anomaly.items[0]).slice(0, 120)}…`);
  }
  const packs = stages.packs as Record<string, unknown> | undefined;
  const safety = packs?.safety_stub as Record<string, unknown> | undefined;
  if (safety?.anomaly) {
    lines.push(`> PACK safety_stub.anomaly [OK]`);
  }
  const intent = stages.intent as Record<string, unknown> | undefined;
  if (intent?.goal) {
    lines.push(`> INTENT_GOAL: ${String(intent.goal).slice(0, 140)}…`);
  }
  const dispatch = stages.dispatch as Record<string, unknown> | undefined;
  const items = (dispatch?.items as unknown[]) ?? [];
  lines.push(`> DISPATCH source=${dispatch?.source ?? "?"} count=${items.length}`);
  for (const it of items.slice(0, 3)) {
    lines.push(`>   ${JSON.stringify(it)}`);
  }
  return lines.slice(0, 24);
}

export default function InvestorOrchestratorDemo() {
  const [scene, setScene] = useState<SceneGraph | null>(null);
  const [safety, setSafety] = useState<Awaited<ReturnType<typeof fetchSafetyDebug>> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [auditVideo, setAuditVideo] = useState(false);
  const [episodic, setEpisodic] = useState<string[]>([
    "08:00 — Routine matched: waking up (demo seed).",
  ]);
  const [consoleLines, setConsoleLines] = useState<string[]>([
    "> EXTRACTING POSE… [OK]",
    "> QUERYING LTM: sarah_302_gait… [OK]",
    "> FSM CHECK: Transition to [STANDING] requires [MOBILITY_AID] within 1.0m.",
    "> Awaiting live scene from orchestrator…",
  ]);
  const [nursePhase, setNursePhase] = useState<NursePhase>("idle");
  const [slideAccept, setSlideAccept] = useState(0);
  const [countdownSec, setCountdownSec] = useState(105);

  const refresh = useCallback(async () => {
    try {
      const [sc, sf] = await Promise.all([fetchScene(), fetchSafetyDebug()]);
      setScene(sc);
      setSafety(sf);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, []);

  useEffect(() => {
    void refresh();
    const id = setInterval(() => void refresh(), 1200);
    return () => clearInterval(id);
  }, [refresh]);

  useEffect(() => {
    if (nursePhase !== "active") return;
    const id = setInterval(() => {
      setCountdownSec((c) => (c > 0 ? c - 1 : 0));
    }, 1000);
    return () => clearInterval(id);
  }, [nursePhase]);

  const humanEnt = scene?.entities ? findHumanRoot(scene.entities, DEMO_PERSON_KEY) : null;
  const walkerEnt = scene?.entities ? findWalker(scene.entities) : null;
  const joints = scene?.entities ? jointsForPerson(scene.entities, DEMO_PERSON_KEY) : [];
  const humanRootPos = humanEnt?.position_m ?? null;
  const walkerPos = walkerEnt?.position_m ?? null;

  const fsmState = safety?.fsm?.people?.[DEMO_PERSON_KEY]?.state;

  const payload = useMemo(() => {
    const base = buildDemoSpatialPayload(scene, {
      roomId: DEMO_ROOM_ID,
      personKey: DEMO_PERSON_KEY,
      fsmMode: "",
      ltmVariance: 0.15,
    });
    if (!base) return null;
    const triggered = base.anomaly_head.triggered;
    return {
      ...base,
      fsm_mode: fsmDisplayLine(fsmState, triggered),
    };
  }, [scene, fsmState]);

  const risk = Boolean(payload?.anomaly_head.triggered);
  const dist =
    humanRootPos && walkerPos ? Math.round(dist3(humanRootPos, walkerPos) * 10) / 10 : 0;
  const distanceLabel =
    humanRootPos && walkerPos
      ? risk
        ? `Distance: ${dist}m (Out of Bounds)`
        : `Distance: ${dist}m (OK)`
      : "Distance: —";

  const dwell = formatDwell(scene?.temporal ?? undefined, humanEnt?.id ?? null);

  const sparkData = useMemo(
    () =>
      [40, 44, 46, 45, 48, 50, 49, 51, 50, 52, 51, 42].map((v, i) => ({
        i: String(i),
        baseline: 48,
        sample: v,
      })),
    [],
  );

  const pushLog = useCallback((line: string) => {
    setEpisodic((prev) => [`${new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })} — ${line}`, ...prev].slice(0, 14));
  }, []);

  const appendConsole = useCallback((lines: string[]) => {
    setConsoleLines((prev) => [...lines, ...prev].slice(0, 40));
  }, []);

  const runInit = async () => {
    setBusy("Seeding room + baseline pose…");
    setError(null);
    try {
      await syncRoomFurnitureAndWalker(WALKER_NEAR);
      await pushBodyFrame(buildSeatedFrame(SARAH_ROOT_NEAR_BED));
      pushLog("Routine matched: resident seated; walker in envelope.");
      appendConsole([
        "> SEED: furniture + walker (in reach) [OK]",
        "> POSE: seated / rest [OK]",
      ]);
      setNursePhase("idle");
      await refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  };

  const runRiskBeat = async () => {
    setBusy("Publishing risk scenario to orchestrator…");
    setError(null);
    try {
      await syncRoomFurnitureAndWalker(WALKER_FAR);
      await pushBodyFrame(buildStandingFrame(SARAH_ROOT_NEAR_BED));
      pushLog("Anomaly: standing transition with mobility aid out of reach envelope.");
      appendConsole([
        "> EXTRACTING POSE… [OK]",
        "> SPATIAL STATE: Walker is 2.1m. Score: 0.92 (HIGH RISK).",
        "> ACTION: Triggering Task_ID_4402",
      ]);
      setNursePhase("alert");
      setSlideAccept(0);
      setCountdownSec(105);
      await refresh();
      try {
        const tick = await runClosedLoopTick();
        appendConsole(terminalLinesFromTick(tick));
      } catch {
        appendConsole(["> CLOSED_LOOP_TICK: orchestrator unavailable or error (UI still live)."]);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  };

  const runClosedLoopOnly = async () => {
    setBusy("Running closed-loop tick…");
    try {
      const tick = await runClosedLoopTick();
      appendConsole(terminalLinesFromTick(tick));
      try {
        const st = await fetchClosedLoopStatus();
        const h = st.history?.[0];
        if (h) appendConsole([`> HISTORY_HEAD: ${JSON.stringify(h).slice(0, 160)}…`]);
      } catch {
        /* ignore */
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  };

  const onMarkSafe = async () => {
    setBusy("Closing loop…");
    try {
      await syncRoomFurnitureAndWalker(WALKER_NEAR);
      await pushBodyFrame(buildSeatedFrame(SARAH_ROOT_NEAR_BED));
      await postSafetyFeedback("false_alarm", "upright_or_ambiguous");
      pushLog("Task resolved: walker returned; state normalized.");
      appendConsole(["> RESOLUTION: MARK_SAFE [OK]", "> LTM_FEEDBACK: false_alarm recorded (stub baseline)."]);
      setNursePhase("idle");
      await refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  };

  return (
    <div
      className={`min-h-screen bg-[#121212] text-mist ${mono.variable}`}
      style={{ fontFamily: "var(--font-dm), system-ui, sans-serif" }}
    >
      <header className="border-b border-white/[0.06] bg-black/40 px-6 py-4 backdrop-blur-md">
        <div className="mx-auto flex max-w-[1600px] flex-wrap items-center justify-between gap-3">
          <div>
            <p className="font-mono text-[10px] uppercase tracking-[0.2em] text-cyan-400/80">
              PLECTO · Investor demo
            </p>
            <h1 className="font-display text-xl font-semibold text-white">Spatial Intelligence · Room {DEMO_ROOM_ID}</h1>
            <p className="mt-1 max-w-2xl text-sm text-white/55">
              Live twin fed by Platform orchestrator (<code className="font-mono text-cyan-200/90">/scene</code>,{" "}
              <code className="font-mono text-cyan-200/90">/perception/body</code>, gateway{" "}
              <code className="font-mono text-cyan-200/90">/sync/entities</code>).
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Link
              href="/"
              className="rounded-lg border border-white/10 bg-white/[0.03] px-3 py-2 text-sm text-white/80 hover:bg-white/[0.06]"
            >
              ← Dev dashboard
            </Link>
            <button
              type="button"
              onClick={() => void refresh()}
              className="rounded-lg border border-cyan-500/30 bg-cyan-500/10 px-3 py-2 text-sm text-cyan-100 hover:bg-cyan-500/15"
            >
              Refresh state
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto grid max-w-[1600px] gap-4 p-4 lg:grid-cols-[minmax(240px,1fr)_minmax(0,3fr)_minmax(260px,1fr)] lg:items-start">
        {/* Panel B — LTM */}
        <aside className="font-mono text-xs lg:sticky lg:top-4">
          <div className="rounded-xl border border-white/[0.07] bg-black/35 p-4">
            <p className="text-[10px] uppercase tracking-widest text-white/40">Panel B</p>
            <h2 className="mt-1 text-sm font-semibold text-white">LTM &amp; baseline</h2>
            <p className="mt-3 text-cyan-300/90">ENTITY: [person_key: {DEMO_PERSON_KEY}]</p>
            <p className="mt-2 text-amber-200/90">
              Current mode:{" "}
              <span className="text-cyan-200">{fsmDisplayLine(fsmState, risk)}</span>
            </p>
            <p className="mt-2 text-white/60">
              Dwell time: <span className="text-white">{dwell}</span>
            </p>
            <div className="mt-4">
              <p className="mb-1 text-[10px] uppercase text-white/35">Morning stand velocity (stub)</p>
              <div className="h-24 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={sparkData} margin={{ top: 4, right: 4, left: -18, bottom: 0 }}>
                    <ReferenceLine y={48} stroke="#5c6b7a" strokeDasharray="4 4" />
                    <Line type="monotone" dataKey="baseline" stroke="#3d5a80" dot={false} strokeWidth={1} />
                    <Line type="monotone" dataKey="sample" stroke="#2ee6d6" strokeWidth={2} dot={false} />
                    <ReferenceDot
                      x={sparkData[sparkData.length - 1]?.i}
                      y={sparkData[sparkData.length - 1]?.sample}
                      r={4}
                      fill="#f5a623"
                      stroke="#b8730a"
                      strokeWidth={1}
                    />
                  </LineChart>
                </ResponsiveContainer>
              </div>
              <p className="mt-1 text-[10px] text-amber-200/80">Current sample ~15% below rolling average (demo).</p>
            </div>
            <div className="mt-5 border-t border-white/[0.06] pt-4">
              <p className="text-[10px] uppercase text-white/35">Episodic log</p>
              <ul className="mt-2 space-y-2 text-[11px] leading-relaxed text-white/70">
                {episodic.map((line) => (
                  <li key={line}>{line}</li>
                ))}
              </ul>
            </div>
          </div>
        </aside>

        {/* Panel A — Twin */}
        <section className="min-w-0">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="font-mono text-[10px] uppercase tracking-widest text-white/40">Panel A</p>
              <h2 className="text-sm font-semibold text-white">Live spatial twin</h2>
            </div>
            <div className="flex flex-wrap gap-2 font-mono text-[11px]">
              <span
                className={`rounded px-2 py-1 ring-1 ${
                  risk ? "bg-red-950/60 text-red-200 ring-red-500/40" : "bg-cyan-950/50 text-cyan-100 ring-cyan-500/30"
                }`}
              >
                {risk ? "Critical" : "Normal"}
              </span>
              <span className="rounded bg-white/[0.04] px-2 py-1 text-white/50 ring-1 ring-white/10">
                gateway: {DEMO_GATEWAY_ID}
              </span>
            </div>
          </div>
          <SpatialTwinView
            humanRoot={humanRootPos}
            joints={joints}
            walkerPos={walkerPos}
            risk={risk}
            distanceLabel={distanceLabel}
            showVideoAudit={auditVideo}
          />
          <div className="mt-3 flex flex-wrap gap-2">
            <button
              type="button"
              disabled={!!busy}
              onClick={() => void runInit()}
              className="rounded-lg border border-white/15 bg-white/[0.05] px-3 py-2 text-xs text-white hover:bg-white/[0.08] disabled:opacity-40"
            >
              Reset safe state
            </button>
            <button
              type="button"
              disabled={!!busy}
              onClick={() => void runRiskBeat()}
              className="rounded-lg border border-amber-500/40 bg-amber-500/15 px-3 py-2 text-xs text-amber-100 hover:bg-amber-500/25 disabled:opacity-40"
            >
              Simulate: stand + walker far
            </button>
            <button
              type="button"
              disabled={!!busy}
              onClick={() => void runClosedLoopOnly()}
              className="rounded-lg border border-white/10 px-3 py-2 text-xs text-white/80 hover:bg-white/[0.05] disabled:opacity-40"
            >
              Run closed-loop tick
            </button>
          </div>
          {busy ? <p className="mt-2 font-mono text-[11px] text-cyan-300/90">{busy}</p> : null}
          {error ? (
            <pre className="mt-2 overflow-x-auto rounded-lg border border-red-500/30 bg-red-950/20 p-3 font-mono text-[11px] text-red-200">
              {error}
            </pre>
          ) : null}
        </section>

        {/* Panel C + mobile */}
        <div className="space-y-4 lg:sticky lg:top-4">
          <div className="rounded-xl border border-white/[0.07] bg-black/50 p-4 font-mono text-[11px]">
            <p className="text-[10px] uppercase tracking-widest text-white/40">Panel C</p>
            <h2 className="mt-1 text-sm font-semibold text-white">VLA reasoning head</h2>
            <div className="mt-3 max-h-[220px] overflow-y-auto rounded-lg bg-black/80 p-3 text-emerald-400/95 ring-1 ring-emerald-500/20">
              {consoleLines.map((line, idx) => (
                <div key={`${idx}-${line.slice(0, 24)}`} className="whitespace-pre-wrap leading-relaxed">
                  {line}
                </div>
              ))}
            </div>
            <div className="mt-3 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setAuditVideo((v) => !v)}
                className="rounded border border-white/15 bg-white/[0.04] px-2 py-1 text-[10px] text-white/80 hover:bg-white/[0.07]"
              >
                {auditVideo ? "Hide audit layer" : "View raw video (audit)"}
              </button>
              <button
                type="button"
                onClick={() =>
                  appendConsole([
                    "> OVERRIDE: baseline window extended +12h (demo stub — no server write).",
                  ])
                }
                className="rounded border border-white/15 bg-white/[0.04] px-2 py-1 text-[10px] text-white/80 hover:bg-white/[0.07]"
              >
                Override LTM baseline
              </button>
            </div>
          </div>

          <div className="rounded-xl border border-amber-500/25 bg-gradient-to-b from-amber-950/40 to-black/40 p-4">
            <p className="font-mono text-[10px] uppercase tracking-widest text-amber-200/60">Mobile · Nurse</p>
            {nursePhase === "alert" ? (
              <div className="mt-3 space-y-3">
                <p className="text-lg font-semibold text-amber-100">⚠️ FALL RISK: Room {DEMO_ROOM_ID}</p>
                <p className="text-sm text-amber-200/80">Sarah attempting to stand. Walker is out of reach.</p>
                <div>
                  <label className="text-[10px] text-white/45">Slide to accept dispatch</label>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    value={slideAccept}
                    onChange={(e) => setSlideAccept(Number(e.target.value))}
                    className="mt-1 w-full accent-amber-400"
                  />
                  <button
                    type="button"
                    disabled={slideAccept < 92}
                    onClick={() => {
                      setNursePhase("active");
                      pushLog("Nurse accepted dispatch.");
                    }}
                    className="mt-2 w-full rounded-lg bg-amber-500 py-2 text-sm font-semibold text-black disabled:opacity-30"
                  >
                    Confirm accept
                  </button>
                </div>
              </div>
            ) : null}

            {nursePhase === "active" ? (
              <div className="mt-3 space-y-3 font-mono text-xs">
                <p className="text-2xl text-white tabular-nums">
                  {String(Math.floor(countdownSec / 60)).padStart(2, "0")}:
                  {String(countdownSec % 60).padStart(2, "0")}
                </p>
                <p className="text-white/70">
                  LTM indicates Sarah requires walker for morning transitions. Walker detected {dist || "—"}m from bed
                  area.
                </p>
                <div className="relative mx-auto mt-2 h-36 w-36 rounded-xl border border-white/10 bg-black/50">
                  <span className="absolute left-4 top-4 h-3 w-5 rounded-sm bg-blue-500/60 ring-1 ring-blue-300/40" title="bed" />
                  <span
                    className="absolute bottom-6 right-5 h-3 w-3 rounded-sm bg-amber-400 ring-1 ring-amber-200/50"
                    title="walker"
                  />
                  <span className="absolute left-1/2 top-1/2 h-2 w-2 -translate-x-1/2 -translate-y-1/2 rounded-full bg-red-500 shadow-[0_0_12px_rgba(239,68,68,0.8)]" />
                  <p className="absolute bottom-1 left-0 right-0 text-center text-[9px] text-white/35">Top-down sketch</p>
                </div>
                <button
                  type="button"
                  onClick={() => setNursePhase("resolve")}
                  className="w-full rounded-lg bg-white/10 py-2 text-sm text-white hover:bg-white/15"
                >
                  Arrived at room
                </button>
                <button
                  type="button"
                  onClick={() => void onMarkSafe()}
                  className="w-full rounded-lg border border-white/15 py-2 text-sm text-white/70 hover:bg-white/[0.05]"
                >
                  False alarm (skip task)
                </button>
              </div>
            ) : null}

            {nursePhase === "resolve" ? (
              <div className="mt-3 space-y-3 text-sm">
                <p className="text-white/85">Task resolved. Please verify new state.</p>
                <button
                  type="button"
                  onClick={() => void onMarkSafe()}
                  className="w-full rounded-lg bg-emerald-600 py-2 font-semibold text-white hover:bg-emerald-500"
                >
                  Mark safe
                </button>
                <button
                  type="button"
                  onClick={() => {
                    pushLog('Baseline note: "Resident fatigued — meds adjusted (demo)."');
                    appendConsole(["> LTM_NOTE queued (client-only demo label)."]);
                  }}
                  className="w-full rounded-lg border border-white/15 py-2 text-white/75 hover:bg-white/[0.05]"
                >
                  Update baseline
                </button>
              </div>
            ) : null}

            {nursePhase === "idle" ? (
              <p className="mt-3 text-xs text-white/45">No active dispatch. Trigger the risk beat on the twin panel.</p>
            ) : null}
          </div>

          <details className="rounded-xl border border-white/[0.06] bg-black/30 p-3 font-mono text-[10px] text-white/50">
            <summary className="cursor-pointer text-white/70">Spatial payload (derived)</summary>
            <pre className="mt-2 max-h-48 overflow-auto text-[10px] leading-relaxed text-cyan-100/80">
              {JSON.stringify(payload, null, 2)}
            </pre>
          </details>
        </div>
      </main>
    </div>
  );
}
