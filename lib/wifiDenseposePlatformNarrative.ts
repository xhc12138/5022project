/**
 * WiFi DensePose lab: ties each RuView scenario to PLECTO's value story —
 * persistent room understanding, interaction patterns in LTM, and predictive policy (closed-loop packs / FSM).
 */

export type NarrativeLive = {
  pose: string;
  activity: string;
  transition: string | null;
  motionLevel: string;
  persons: number;
  edgeModuleKeys: string[];
};

export type ScenarioRoomSeed = {
  summary_text: string;
  payload: Record<string, unknown>;
};

const DEFAULT_ZONE = "zone_living_room";

/** Curated room_environment seed so /perception/room/search returns hits during a pitch (requires LTM). */
export const SCENARIO_ROOM_SEED: Record<string, ScenarioRoomSeed> = {
  elderly_care: {
    summary_text:
      "Living room with dedicated seating: armchair at (1,-1.5)m, open floor for gait. Typical use: seated rest, stand-to-walk to kitchen; fall risk when transferring. Night-time low posture may be normal for this resident.",
    payload: {
      furniture: [{ label: "armchair", role: "primary_seat", approx_m: [1, 0, -1.5] }],
      routines: ["evening_TV", "morning_transfer"],
      accessibility: ["grab_bar_recommended_near_seat"],
    },
  },
  sleep_monitoring: {
    summary_text:
      "Bedroom zone with bed anchor; occupant often prone on mattress. Platform distinguishes habitual sleep posture from floor collapse using longitudinal baseline and bed proximity.",
    payload: {
      furniture: [{ label: "bed", role: "sleep_surface", approx_m: [3.5, 0, -3.5] }],
      routines: ["sleep_window_22_06"],
    },
  },
  fall_event: {
    summary_text:
      "Open living volume; critical pattern is rapid vertical drop of root joint with sustained floor contact. LTM debounces against known floor-resting habits per person_key.",
    payload: {
      hazards: [{ kind: "fall_transition", zone: "open_floor" }],
      response_playbook: ["verify_camera_clip", "notify_care_circle"],
    },
  },
  intrusion_detect: {
    summary_text:
      "Entry door geometry; interaction model predicts approach vectors and dwell at threshold. Cross-reference with expected visitor windows in memory.",
    payload: {
      ingress: [{ label: "main_door", approx_m: [-5.5, 0, -1] }],
      policies: ["unexpected_motion_at_door"],
    },
  },
  gesture_control: {
    summary_text:
      "Display wall interaction zone; history of gesture-to-command mappings stored as interaction_pattern chunks for the spatial agent.",
    payload: {
      surfaces: [{ label: "screen_wall", approx_m: [0, 1.2, -4.7] }],
      interaction_patterns: ["swipe_brightness", "point_select"],
    },
  },
  crowd_occupancy: {
    summary_text:
      "Multi-desk workspace; graph tracks near relationships between humans, desks, and egress. Predicts congestion and evacuation pinch points from recurring layouts.",
    payload: {
      furniture: [
        { label: "desk", approx_m: [-2, 0, -1] },
        { label: "desk2", approx_m: [2, 0, 1] },
      ],
      metrics: ["occupancy_peak_hours"],
    },
  },
  search_rescue: {
    summary_text:
      "Debris field with partial occlusion; LTM retains prior sweep notes and victim-last-seen anchors to prioritize probe paths.",
    payload: {
      terrain: [{ label: "rubble", approx_m: [2, 0.6, 0] }],
      mission_notes: ["thermal_false_positive_history"],
    },
  },
  fitness_tracking: {
    summary_text:
      "Exercise mat anchor; repetitive motion signatures journaled to LTM for adherence and fatigue trends relative to baseline heart/breathing from RF.",
    payload: {
      equipment: [{ label: "exercise_mat", approx_m: [0, 0, 0] }],
      routines: ["workout_session_30min"],
    },
  },
  security_patrol: {
    summary_text:
      "Camera mounts and patrol graph edges; correlates motion events with expected patrol schedule and static blind spots.",
    payload: {
      sensors: [
        { label: "camera1", approx_m: [5, 3.5, -4.5] },
        { label: "camera2", approx_m: [-5, 3.5, 4.5] },
      ],
    },
  },
  single_breathing: {
    summary_text:
      "Sparse room; dominant signal is micro-motion and breathing envelope. Environment model is minimal — memory focuses on person-specific vital baselines.",
    payload: { layout: "sparse", focus: "vital_baseline" },
  },
  two_walking: {
    summary_text:
      "Two tracked bodies; spatial graph maintains pairwise distances and crossing events for collision / escort analytics.",
    payload: { social_graph: "two_person_crossing" },
  },
  empty_room: {
    summary_text:
      "No persistent occupants; room_environment and pattern journals define expected empty state. Anomalies are presence without scheduled activity.",
    payload: { expected_state: "unoccupied" },
  },
};

export type PlatformNarrativeSnapshot = {
  scenarioId: string;
  zoneId: string;
  headline: string;
  environmentLines: string[];
  affordanceLines: string[];
  observation: string;
  prediction: string;
  closedLoopBridge: string;
  memoryQuery: string;
  roomSearchQuery: string;
};

function modulesLine(keys: string[]): string {
  if (!keys.length) return "ambient modules only";
  return keys.slice(0, 5).join(", ");
}

export function buildPlatformNarrative(scenarioId: string, live: NarrativeLive | null): PlatformNarrativeSnapshot {
  const zoneId = DEFAULT_ZONE;
  const m = live?.motionLevel ?? "—";
  const pose = live?.pose ?? "—";
  const act = live?.activity ?? "—";
  const tr = live?.transition;
  const persons = live?.persons ?? 0;
  const mods = modulesLine(live?.edgeModuleKeys ?? []);

  const templates: Record<
    string,
    Omit<PlatformNarrativeSnapshot, "scenarioId" | "observation" | "prediction" | "memoryQuery" | "roomSearchQuery">
  > = {
    elderly_care: {
      zoneId,
      headline: "Aging in place: furniture anchors + transfer risk",
      environmentLines: [
        "Topology: living zone with seated anchor (chair) and paths to kitchen/bath (from room_environment).",
        "LTM holds layout summary + routine tags — not just one frame of pose.",
      ],
      affordanceLines: [
        "Affordances: sit, stand, reach-from-chair; closed-loop pack tests low posture vs learned floor-rest baseline.",
        "/perception/pattern journals how this room is used across sessions.",
      ],
      closedLoopBridge:
        "Closed loop ingests the live graph, embeds a digest, runs safety_stub pack (baseline + FSM), then dispatches or NO_OP with memory-attached rules.",
    },
    sleep_monitoring: {
      zoneId,
      headline: "Sleep vs collapse: bed proximity + longitudinal posture",
      environmentLines: [
        "room_environment records bed anchor; scene graph links body to NEAR bed vs open floor.",
        "LTM distinguishes habitual prone-on-mattress from abnormal floor contact.",
      ],
      affordanceLines: [
        "Predictions: if low posture + near bed → likely sleep; if low + far from bed → escalate candidate for staff review.",
      ],
      closedLoopBridge: "Pack context + semantic recall shape the LLM goal; FSM debounces before ALERT_STAFF.",
    },
    fall_event: {
      zoneId,
      headline: "Fall choreography: fast vertical change + sustained floor pose",
      environmentLines: ["Open floor geometry; no bed cushion — different prior than sleep_monitoring."],
      affordanceLines: [
        "Interaction prediction: impact-like kinematics → high-priority dispatch path; LTM still suppresses if this person always rests on floor here.",
      ],
      closedLoopBridge: "safety_stub anomaly + baseline_store reduce false alarms from ‘usual’ floor behavior.",
    },
    intrusion_detect: {
      zoneId,
      headline: "Ingress semantics: door affordance vs expected access windows",
      environmentLines: ["Door prim in topology; motion vectors approaching threshold are first-class graph events."],
      affordanceLines: [
        "Predicted interaction: approach → dwell → open/close; mismatch with calendar/memory → policy interest.",
      ],
      closedLoopBridge: "Future intrusion pack could register on same kernel; today safety + spatial agent read shared LTM.",
    },
    gesture_control: {
      zoneId,
      headline: "Display-centric HCI: gesture history in LTM",
      environmentLines: ["Screen wall anchor; joints mapped to command hypotheses over time."],
      affordanceLines: [
        "Prediction: repeated pose trajectories become interaction_pattern chunks for RAG-grounded agents.",
      ],
      closedLoopBridge: "Pattern text + scene JSON → Gemini proposes NO_OP or device intents (stub commands in demo).",
    },
    crowd_occupancy: {
      zoneId,
      headline: "Multi-human + furniture: graph analytics over time",
      environmentLines: ["Desks and egress edges; occupancy peaks journaled into LTM for planning."],
      affordanceLines: [
        "Predictions: desk occupancy saturation, crossing events, near-hazard pairs (spill + foot traffic).",
      ],
      closedLoopBridge: "Spatial queries + memory hits inform remediation when spills or obstacles appear in graph.",
    },
    search_rescue: {
      zoneId,
      headline: "Debris + prior sweeps: memory-guided search",
      environmentLines: ["Rubble anchor; prior mission notes in LTM bias next probe targets."],
      affordanceLines: ["Predicted paths: lowest unexplored adjacency from last confirmed victim signal."],
      closedLoopBridge: "Same ingest→embed→intent pipeline; domain pack could swap to SAR-specific dispatch later.",
    },
    fitness_tracking: {
      zoneId,
      headline: "Mat-bound activity: repetition + vitals fusion",
      environmentLines: ["Exercise mat anchor; session embeddings correlate pose variance with HR/BR from RF."],
      affordanceLines: ["Predict fatigue or interrupted session vs baseline week stored in memory_chunk."],
      closedLoopBridge: "Closed loop can remain safety-focused while LTM stores workout adherence narratives.",
    },
    security_patrol: {
      zoneId,
      headline: "Static sensors + moving people: blind-spot memory",
      environmentLines: ["Camera mounts as topology; motion outside frustum inferred from RF mesh."],
      affordanceLines: ["Predict patrol timing conflicts and persistent occlusions logged over weeks."],
      closedLoopBridge: "Dispatch layer could route to VMS or robot patrol — JSON dispatch is the contract.",
    },
    single_breathing: {
      zoneId,
      headline: "Minimal geometry; maximal personal baseline",
      environmentLines: ["Sparse room model; LTM emphasizes person-specific breathing/micro-motion signature."],
      affordanceLines: ["Prediction: deviation from own baseline vs population default."],
      closedLoopBridge: "Pose stream + latent motion (optional) feed memory for semantic search in pose pipeline lab.",
    },
    two_walking: {
      zoneId,
      headline: "Dyadic motion: distances, crossings, social spacing",
      environmentLines: ["Two tracks; pairwise edges in graph updated every ingest."],
      affordanceLines: ["Predict encounter type: pass-by vs prolonged co-location near furniture."],
      closedLoopBridge: "Graph density triggers different intent text for the spatial agent.",
    },
    empty_room: {
      zoneId,
      headline: "Negative space: expected absence",
      environmentLines: ["room_environment marks typical empty state; presence becomes anomaly."],
      affordanceLines: ["Predict unexpected occupancy windows vs calendar / historical pattern."],
      closedLoopBridge: "Useful for after-hours monitoring narratives tied to LTM.",
    },
  };

  const base = templates[scenarioId] ?? {
    zoneId,
    headline: "Room + interaction model (generic scenario)",
    environmentLines: [
      "Scene graph + room_environment summaries persist beyond a single skeleton frame.",
      "POST /perception/room upserts layout; POST /perception/pattern journals how people use objects.",
    ],
    affordanceLines: [
      "Bodies are linked to zones and furniture via metric positions and NEAR edges.",
    ],
    closedLoopBridge:
      "Each tick: snapshot → LTM digest → pack stages (e.g. safety_stub) → intent → LLM or rules → dispatch JSON.",
  };

  const observation = live
    ? `Live: ${persons} person(s), pose “${pose}”, motion “${m}”, pattern “${act}”${tr ? ` (Δ ${tr})` : ""}; modules: ${mods}.`
    : "Start streaming to bind live pose, RF modules, and pattern_sequence into this narrative.";

  let prediction = "";
  if (!live) {
    prediction =
      "Prediction layer activates once streams feed the graph: compare current interaction to room_environment + memory_chunk retrieval.";
  } else {
    switch (scenarioId) {
      case "elderly_care":
        prediction =
          pose === "sitting" || pose === "standing"
            ? "Likely safe transfer or rest at chair anchor; monitor for sudden height drop inconsistent with baseline."
            : "Low posture: compare to LTM floor-rest profile before treating as fall; bed/chair proximity from graph matters.";
        break;
      case "sleep_monitoring":
        prediction =
          pose === "sleeping" || pose === "lying"
            ? "High probability of on-bed rest if graph shows NEAR bed; else candidate abnormal floor rest."
            : "Watch for transition into prone + away-from-bed — escalation path for safety FSM.";
        break;
      case "fall_event":
        prediction = "Kinematic prior favors urgent check unless baseline says habitual floor activity in this room.";
        break;
      case "intrusion_detect":
        prediction = "Door-region motion outside learned quiet hours → raise policy relevance score in intent string.";
        break;
      case "gesture_control":
        prediction = "Gesture intensity + screen proximity → predict UI command class; store successful sequences in LTM.";
        break;
      case "crowd_occupancy":
        prediction = persons >= 2
          ? "Crossing and desk NEAR events may predict queueing or egress pressure."
          : "Low occupancy; room_environment desk layout still informs future congestion forecasts.";
        break;
      default:
        prediction =
          "Graph + LTM retrieval condition the spatial agent and rule head: same skeleton, different predictions per room memory.";
    }
  }

  const memoryQuery = `${scenarioId} ${zoneId} human interaction furniture routine safety ${pose} ${act}`.slice(0, 420);
  const roomSearchQuery = `${scenarioId} living room layout furniture occupant routine`.slice(0, 200);

  return {
    scenarioId,
    zoneId,
    headline: base.headline,
    environmentLines: base.environmentLines,
    affordanceLines: base.affordanceLines,
    observation,
    prediction,
    closedLoopBridge: base.closedLoopBridge,
    memoryQuery,
    roomSearchQuery,
  };
}

export function scenarioRoomSeedOrDefault(scenarioId: string): ScenarioRoomSeed {
  return (
    SCENARIO_ROOM_SEED[scenarioId] ?? {
      summary_text: `Demo room ${scenarioId}: synthetic observatory stream; seed for semantic room search and LTM.`,
      payload: { scenario: scenarioId, source: "wifi_densepose_lab_seed" },
    }
  );
}
