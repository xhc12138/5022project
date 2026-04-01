/**
 * One-shot sequence: journal scene → vector query → derived goal → LLM agent → rule dispatch.
 * Used by the WiFi DensePose lab to illustrate the full operator loop against a live orchestrator.
 */

const PLECTO = "/api/plecto";

/** Subset of lab HUD fields used to build the operator goal (avoids circular imports). */
export type ClosedLoopLiveContext = {
  persons: number;
  motionLevel: string;
  pose: string;
  hr: number;
  br: number;
} | null;

export type ClosedLoopStepId = "ingest" | "embed" | "intent" | "llm" | "dispatch";

export type ClosedLoopStepResult = {
  id: ClosedLoopStepId;
  label: string;
  ok: boolean;
  detail?: string;
  data?: unknown;
};

async function postJson(path: string, body: object = {}): Promise<{ ok: boolean; status: number; json: unknown }> {
  const r = await fetch(`${PLECTO}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const text = await r.text();
  let json: unknown = text;
  try {
    json = JSON.parse(text);
  } catch {
    /* plain text */
  }
  return { ok: r.ok, status: r.status, json };
}

async function postQuery(path: string, query: Record<string, string>, body: object = {}): Promise<{ ok: boolean; status: number; json: unknown }> {
  const qs = new URLSearchParams(query).toString();
  const r = await fetch(`${PLECTO}${path}?${qs}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const text = await r.text();
  let json: unknown = text;
  try {
    json = JSON.parse(text);
  } catch {
    /* plain text */
  }
  return { ok: r.ok, status: r.status, json };
}

export function buildClosedLoopGoal(scenarioId: string, live: ClosedLoopLiveContext): string {
  const s = scenarioId.replace(/_/g, " ");
  if (!live) {
    return `Assess the current PLECTO scene for spatial safety and care operations (scenario context: ${s}). Return a JSON array of actions, or NO_OP if nothing is needed.`;
  }
  return (
    `Living room digital twin · ${s}: ${live.persons} person(s), motion=${live.motionLevel}, pose=${live.pose}, ` +
    `vitals HR~${live.hr} BR~${live.br}. Decide if any spatial or care dispatch is needed; use ALERT_STAFF, DISPATCH_CLEANER, or NO_OP as appropriate.`
  );
}

export async function runClosedLoopSequence(args: {
  selectedScenario: string;
  live: ClosedLoopLiveContext;
  dispatchIntent?: string;
}): Promise<{
  steps: ClosedLoopStepResult[];
  goal: string;
}> {
  const { selectedScenario, live } = args;
  const dispatchIntent = args.dispatchIntent ?? "remediation";
  const steps: ClosedLoopStepResult[] = [];
  const goal = buildClosedLoopGoal(selectedScenario, live);

  // 1) Ingest — episodic scene snapshot into LTM (embeds server-side)
  const journal = await postJson("/memory/journal/scene", {});
  steps.push({
    id: "ingest",
    label: "Ingest",
    ok: journal.ok,
    detail: journal.ok
      ? `spatial_snapshot → LTM (${(journal.json as { id?: string })?.id ?? "ok"})`
      : `skipped or failed (${journal.status})`,
    data: journal.json,
  });

  // 2) Embed / retrieve — semantic query over the same memory index
  const embedQuery =
    `${goal.slice(0, 400)} spatial safety interaction_pattern pose_motion_latent`.slice(0, 512);
  const mem = await postJson("/memory/query", { query: embedQuery, top_k: 6 });
  const hitCount = Array.isArray((mem.json as { hits?: unknown[] })?.hits) ? (mem.json as { hits: unknown[] }).hits.length : 0;
  steps.push({
    id: "embed",
    label: "Embed · retrieve",
    ok: mem.ok,
    detail: mem.ok ? `${hitCount} vector hit(s)` : `LTM query failed (${mem.status})`,
    data: mem.json,
  });

  // 3) Intent — operator goal (client-side; shown for audit)
  steps.push({
    id: "intent",
    label: "Intent",
    ok: true,
    detail: goal.slice(0, 220) + (goal.length > 220 ? "…" : ""),
  });

  // 4) LLM — LangGraph + Gemini (503 if agent disabled)
  const agent = await postJson("/agent/run", { goal, thread_id: "wifi_densepose_loop" });
  const actions = (agent.json as { actions?: unknown })?.actions;
  steps.push({
    id: "llm",
    label: "LLM",
    ok: agent.ok,
    detail: agent.ok
      ? `actions: ${Array.isArray(actions) ? actions.length : 0}`
      : `agent unavailable (${agent.status})`,
    data: agent.json,
  });

  // 5) Dispatch — rule head + optional memory on orchestrator
  const disp = await postQuery(
    "/spatial/action/dispatch",
    { intent: dispatchIntent, priority: "normal", use_memory: "true" },
    {},
  );
  const list = (disp.json as { dispatches?: unknown[] })?.dispatches;
  steps.push({
    id: "dispatch",
    label: "Dispatch",
    ok: disp.ok,
    detail: disp.ok
      ? `${Array.isArray(list) ? list.length : 0} dispatch(es) · ${dispatchIntent}`
      : `dispatch failed (${disp.status})`,
    data: disp.json,
  });

  return { steps, goal };
}
