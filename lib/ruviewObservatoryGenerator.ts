/**
 * Wraps vendored RuView `DemoDataGenerator` for all observatory scenarios.
 */

import { DemoDataGenerator, SCENARIOS } from "./vendor/ruviewObservatoryDemoData.js";

export const RUVIEW_OBSERVATORY_SCENARIOS = SCENARIOS as readonly string[];

export type RuViewObservatoryScenarioId = (typeof SCENARIOS)[number];

const LOOP_SEC: Record<string, number> = {
  empty_room: 40,
  single_breathing: 28,
  two_walking: 26,
  fall_event: 22,
  sleep_monitoring: 30,
  intrusion_detect: 32,
  gesture_control: 28,
  crowd_occupancy: 50,
  search_rescue: 48,
  elderly_care: 32,
  fitness_tracking: 32,
  security_patrol: 42,
};

export function ruviewScenarioLoopSeconds(scenarioId: string): number {
  return LOOP_SEC[scenarioId] ?? 36;
}

function cloneFrameForReact(f: Record<string, unknown>): Record<string, unknown> {
  const out = { ...f };
  const nodes = f.nodes;
  if (Array.isArray(nodes) && nodes[0] && typeof nodes[0] === "object") {
    const n0 = nodes[0] as Record<string, unknown>;
    const amp = n0.amplitude;
    if (amp instanceof Float32Array) {
      out.nodes = [{ ...n0, amplitude: Array.from(amp) }, ...nodes.slice(1)];
    }
  }
  const obs = f._observatory;
  if (obs && typeof obs === "object") {
    const o = obs as Record<string, unknown>;
    const v = o.per_subcarrier_variance;
    if (v instanceof Float32Array) {
      out._observatory = { ...o, per_subcarrier_variance: Array.from(v) };
    }
  }
  return out;
}

/** One sensing frame at simulation time `t` (seconds) for a named RuView scenario. */
export function generateRuViewObservatoryFrame(scenarioId: string, t: number): Record<string, unknown> {
  const idx = SCENARIOS.indexOf(scenarioId as RuViewObservatoryScenarioId);
  if (idx < 0) throw new Error(`Unknown RuView scenario: ${scenarioId}`);
  const gen = new DemoDataGenerator();
  gen.setScenario(scenarioId);
  const raw = (gen as unknown as { _generate: (i: number, tt: number) => Record<string, unknown> })._generate(
    idx,
    t,
  );
  return cloneFrameForReact(raw);
}

export function isRuViewScenarioId(s: string): s is RuViewObservatoryScenarioId {
  return SCENARIOS.includes(s as RuViewObservatoryScenarioId);
}
