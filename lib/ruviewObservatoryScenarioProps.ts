/**
 * Anchors mirror RuView `ui/observatory/js/scenario-props.js` (ScenarioProps / SCENARIO_PROPS).
 * Used only by the WiFi DensePose lab — not synced to PLECTO (avoids duplicate chair entity).
 */

import type { SceneEntity3D } from "@/components/Scene3DWorldCanvas";

/** scenario id → prop names shown in RuView observatory 3D */
export const RUVIEW_OBSERVATORY_SCENARIO_PROPS: Record<string, readonly string[]> = {
  empty_room: [],
  single_breathing: [],
  two_walking: [],
  fall_event: [],
  sleep_monitoring: ["bed"],
  intrusion_detect: ["door"],
  gesture_control: ["screen"],
  crowd_occupancy: ["desk", "desk2"],
  search_rescue: ["rubbleWall"],
  elderly_care: ["chair"],
  fitness_tracking: ["exerciseMat"],
  security_patrol: ["camera1", "camera2"],
};

/** World-space anchor (meters, Y up) — group origins / focal points from scenario-props.js */
const PROP_ANCHOR: Record<string, { x: number; y: number; z: number }> = {
  chair: { x: 1, y: 0, z: -1.5 },
  bed: { x: 3.5, y: 0, z: -3.5 },
  door: { x: -5.5, y: 0, z: -1 },
  exerciseMat: { x: 0, y: 0, z: 0 },
  rubbleWall: { x: 2, y: 0.6, z: 0 },
  screen: { x: 0, y: 0, z: -4.7 },
  desk: { x: -2, y: 0, z: -1 },
  desk2: { x: 2, y: 0, z: 1 },
  camera1: { x: 5, y: 3.5, z: -4.5 },
  camera2: { x: -5, y: 3.5, z: 4.5 },
};

export function ruviewObservatoryPropEntitiesForScenario(scenarioId: string): SceneEntity3D[] {
  const keys = RUVIEW_OBSERVATORY_SCENARIO_PROPS[scenarioId];
  if (!keys?.length) return [];
  const out: SceneEntity3D[] = [];
  for (const name of keys) {
    const p = PROP_ANCHOR[name];
    if (!p) continue;
    out.push({
      id: `ruview_anim_${scenarioId}_${name}`,
      concept: "furniture",
      position_m: { x: p.x, y: p.y, z: p.z },
      attributes: {
        source: "ruview_observatory",
        ruview_prop: name,
      },
    });
  }
  return out;
}
