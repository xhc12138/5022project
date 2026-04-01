"use client";

import Link from "next/link";
import dynamic from "next/dynamic";
import { useCallback, useEffect, useState } from "react";

const API = "/api/plecto";

const FlowGraphEditor = dynamic(
  () => import("@/components/FlowGraphEditor").then((m) => m.FlowGraphEditor),
  { ssr: false, loading: () => <p className="text-sm text-zinc-500 py-8">Loading graph editor…</p> }
);

type FlowConfig = {
  closed_loop_goal_override?: string;
  goal_suffix?: string;
  agent_goal_hint?: string;
  yolo_default_texts?: string;
  dispatch_hooks?: { id?: string; url: string; secret?: string }[];
  metadata?: Record<string, unknown>;
};

function tenantHeaders(tenantId: string): Record<string, string> {
  const h: Record<string, string> = {};
  if (tenantId.trim()) h["X-PLECTO-Tenant-Id"] = tenantId.trim();
  return h;
}

async function apiGet(path: string, tenantId = ""): Promise<unknown> {
  const r = await fetch(`${API}${path}`, { cache: "no-store", headers: tenantHeaders(tenantId) });
  const text = await r.text();
  if (!r.ok) throw new Error(text || r.statusText);
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

async function apiPut(path: string, body: object, token: string, tenantId = ""): Promise<unknown> {
  const h: Record<string, string> = { "Content-Type": "application/json", ...tenantHeaders(tenantId) };
  if (token.trim()) h["X-PLECTO-Tenant-Token"] = token.trim();
  const r = await fetch(`${API}${path}`, { method: "PUT", headers: h, body: JSON.stringify(body) });
  const text = await r.text();
  if (!r.ok) throw new Error(text || r.statusText);
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

async function apiPost(path: string, body: object, token: string, tenantId = ""): Promise<unknown> {
  const h: Record<string, string> = { "Content-Type": "application/json", ...tenantHeaders(tenantId) };
  if (token.trim()) h["X-PLECTO-Tenant-Token"] = token.trim();
  const r = await fetch(`${API}${path}`, { method: "POST", headers: h, body: JSON.stringify(body) });
  const text = await r.text();
  if (!r.ok) throw new Error(text || r.statusText);
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

export default function PlatformFlowsPage() {
  const [goalOverride, setGoalOverride] = useState("");
  const [goalSuffix, setGoalSuffix] = useState("");
  const [agentHint, setAgentHint] = useState("");
  const [yoloTexts, setYoloTexts] = useState("");
  const [webhookUrl, setWebhookUrl] = useState("");
  const [webhookSecret, setWebhookSecret] = useState("");
  const [hooksJson, setHooksJson] = useState("");
  const [tenantToken, setTenantToken] = useState("");
  const [tenantId, setTenantId] = useState("");
  const [tab, setTab] = useState<"form" | "graph">("form");
  const [graphStatus, setGraphStatus] = useState<string | null>(null);
  const [graphError, setGraphError] = useState<string | null>(null);
  const [metaJson, setMetaJson] = useState("{}");
  const [hooksCatalog, setHooksCatalog] = useState<unknown>(null);
  const [testUrl, setTestUrl] = useState("");
  const [testSecret, setTestSecret] = useState("");
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setError(null);
    const data = (await apiGet("/platform/tenant/flow", tenantId)) as FlowConfig;
    setGoalOverride(data.closed_loop_goal_override ?? "");
    setGoalSuffix(data.goal_suffix ?? "");
    setAgentHint(data.agent_goal_hint ?? "");
    setYoloTexts(data.yolo_default_texts ?? "");
    setHooksJson(
      data.dispatch_hooks?.length ? JSON.stringify(data.dispatch_hooks, null, 2) : ""
    );
    if (data.dispatch_hooks?.length === 1 && data.dispatch_hooks[0].url) {
      setWebhookUrl(data.dispatch_hooks[0].url);
    } else if (!data.dispatch_hooks?.length) {
      setWebhookUrl("");
    }
    setMetaJson(JSON.stringify(data.metadata ?? {}, null, 2));
    setHooksCatalog(await apiGet("/platform/dispatch-hooks", tenantId));
  }, [tenantId]);

  useEffect(() => {
    void load().catch((e) => setError(e instanceof Error ? e.message : String(e)));
  }, [load]);

  const save = async () => {
    setBusy(true);
    setError(null);
    setStatus(null);
    try {
      let dispatch_hooks: object[];
      if (hooksJson.trim()) {
        const parsed = JSON.parse(hooksJson) as unknown;
        if (!Array.isArray(parsed)) throw new Error("dispatch_hooks JSON must be an array");
        dispatch_hooks = parsed as object[];
      } else if (webhookUrl.trim()) {
        dispatch_hooks = [
          {
            id: "primary",
            url: webhookUrl.trim(),
            ...(webhookSecret.trim() ? { secret: webhookSecret.trim() } : {}),
          },
        ];
      } else {
        dispatch_hooks = [];
      }
      const metadata = JSON.parse(metaJson || "{}") as Record<string, unknown>;
      if (typeof metadata !== "object" || metadata === null) throw new Error("metadata must be a JSON object");

      const body: Record<string, unknown> = {
        closed_loop_goal_override: goalOverride,
        goal_suffix: goalSuffix,
        agent_goal_hint: agentHint,
        yolo_default_texts: yoloTexts,
        metadata,
        dispatch_hooks,
      };

      await apiPut("/platform/tenant/flow", body, tenantToken, tenantId);
      setStatus("Saved. Dispatch hooks and goals updated on the orchestrator.");
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const ping = async () => {
    setBusy(true);
    setError(null);
    setStatus(null);
    try {
      if (!testUrl.trim()) throw new Error("Enter a test webhook URL");
      const res = await apiPost(
        "/platform/dispatch-hooks/test",
        { url: testUrl.trim(), secret: testSecret.trim() || null },
        tenantToken,
        tenantId
      );
      setStatus(`Test sent. Response: ${JSON.stringify(res)}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className={`mx-auto px-4 py-10 md:py-14 text-white ${tab === "graph" ? "max-w-6xl" : "max-w-3xl"}`}
    >
      <p className="text-sm text-emerald-400/90 font-medium tracking-widest uppercase mb-2">PLECTO</p>
      <h1 className="text-3xl font-bold tracking-tight mb-2">Tenant flows &amp; dispatch hooks</h1>
      <p className="text-zinc-400 text-sm leading-relaxed mb-8">
        Low-code defaults: adjust closed-loop goals, YOLO prompt list, and HTTPS webhooks that receive every
        dispatch envelope from the orchestrator (closed loop + spatial dispatch). With{" "}
        <code className="text-emerald-300/90">DATABASE_URL</code>, flows are also versioned in Postgres per tenant; the
        graph editor shares the same JSON schema as the compiler. Set{" "}
        <code className="text-emerald-300/90">PLECTO_TENANT_FLOW_TOKEN</code> on the server and paste the same value
        below to authorize writes.
      </p>

      <Link href="/" className="text-sm text-zinc-500 hover:text-zinc-300 mb-8 inline-block">
        ← Operations console
      </Link>

      {error ? (
        <div className="mb-6 rounded-lg border border-red-500/40 bg-red-500/10 px-4 py-3 text-sm text-red-200">
          {error}
        </div>
      ) : null}
      {status ? (
        <div className="mb-6 rounded-lg border border-emerald-500/35 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-100">
          {status}
        </div>
      ) : null}

      <div className="flex gap-2 mb-6">
        <button
          type="button"
          onClick={() => setTab("form")}
          className={`rounded-lg px-4 py-2 text-sm font-medium ${
            tab === "form" ? "bg-emerald-600 text-white" : "bg-white/5 text-zinc-400 hover:bg-white/10"
          }`}
        >
          Form
        </button>
        <button
          type="button"
          onClick={() => setTab("graph")}
          className={`rounded-lg px-4 py-2 text-sm font-medium ${
            tab === "graph" ? "bg-emerald-600 text-white" : "bg-white/5 text-zinc-400 hover:bg-white/10"
          }`}
        >
          Graph editor
        </button>
      </div>

      <section className="space-y-6 rounded-2xl border border-white/10 bg-zinc-950/80 p-6">
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-zinc-500 mb-1">
              X-PLECTO-Tenant-Id (optional)
            </label>
            <input
              value={tenantId}
              onChange={(e) => setTenantId(e.target.value)}
              placeholder="default — sent to versioned flow APIs"
              className="w-full rounded-lg bg-black/50 border border-white/10 px-3 py-2 text-sm font-mono"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-zinc-500 mb-1">
              X-PLECTO-Tenant-Token (client only)
            </label>
            <input
              type="password"
              value={tenantToken}
              onChange={(e) => setTenantToken(e.target.value)}
              placeholder="Required on server when PLECTO_TENANT_FLOW_TOKEN is set"
              className="w-full rounded-lg bg-black/50 border border-white/10 px-3 py-2 text-sm"
            />
          </div>
        </div>

        {tab === "graph" ? (
          <div className="space-y-3">
            {graphError ? (
              <div className="rounded-lg border border-red-500/40 bg-red-500/10 px-4 py-3 text-sm text-red-200">
                {graphError}
              </div>
            ) : null}
            {graphStatus ? (
              <div className="rounded-lg border border-emerald-500/35 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-100">
                {graphStatus}
              </div>
            ) : null}
            <FlowGraphEditor
              tenantToken={tenantToken}
              tenantId={tenantId}
              flowSlug="default"
              onStatus={(msg) => {
                setGraphError(null);
                setGraphStatus(msg);
              }}
              onError={(msg) => {
                setGraphStatus(null);
                setGraphError(msg);
              }}
            />
          </div>
        ) : null}

        {tab === "form" ? (
          <>
        <div>
          <label className="block text-xs font-semibold uppercase tracking-wider text-zinc-500 mb-1">
            Closed-loop goal override
          </label>
          <textarea
            value={goalOverride}
            onChange={(e) => setGoalOverride(e.target.value)}
            rows={3}
            placeholder="Leave empty to use PLECTO_CLOSED_LOOP_DEFAULT_GOAL from env"
            className="w-full rounded-lg bg-black/50 border border-white/10 px-3 py-2 text-sm font-mono"
          />
        </div>
        <div>
          <label className="block text-xs font-semibold uppercase tracking-wider text-zinc-500 mb-1">
            Goal suffix
          </label>
          <textarea
            value={goalSuffix}
            onChange={(e) => setGoalSuffix(e.target.value)}
            rows={2}
            className="w-full rounded-lg bg-black/50 border border-white/10 px-3 py-2 text-sm"
          />
        </div>
        <div>
          <label className="block text-xs font-semibold uppercase tracking-wider text-zinc-500 mb-1">
            Domain / operator hint (appended to goal for the LLM)
          </label>
          <textarea
            value={agentHint}
            onChange={(e) => setAgentHint(e.target.value)}
            rows={2}
            className="w-full rounded-lg bg-black/50 border border-white/10 px-3 py-2 text-sm"
          />
        </div>
        <div>
          <label className="block text-xs font-semibold uppercase tracking-wider text-zinc-500 mb-1">
            Default YOLO texts (comma-separated)
          </label>
          <input
            value={yoloTexts}
            onChange={(e) => setYoloTexts(e.target.value)}
            placeholder="person,cup,bottle,walker"
            className="w-full rounded-lg bg-black/50 border border-white/10 px-3 py-2 text-sm font-mono"
          />
        </div>

        <div className="border-t border-white/10 pt-6">
          <h2 className="text-sm font-semibold text-zinc-300 mb-3">Primary downstream webhook</h2>
          <input
            value={webhookUrl}
            onChange={(e) => setWebhookUrl(e.target.value)}
            placeholder="https://api.client.com/plecto/dispatch"
            className="w-full rounded-lg bg-black/50 border border-white/10 px-3 py-2 text-sm mb-2"
          />
          <input
            type="password"
            value={webhookSecret}
            onChange={(e) => setWebhookSecret(e.target.value)}
            placeholder="Optional HMAC secret → X-PLECTO-Signature header"
            className="w-full rounded-lg bg-black/50 border border-white/10 px-3 py-2 text-sm"
          />
          <p className="text-xs text-zinc-500 mt-2">
            If you fill &quot;Advanced JSON&quot; below, it replaces this single-webhook row on save.
          </p>
        </div>

        <div>
          <label className="block text-xs font-semibold uppercase tracking-wider text-zinc-500 mb-1">
            Advanced: dispatch_hooks JSON
          </label>
          <textarea
            value={hooksJson}
            onChange={(e) => setHooksJson(e.target.value)}
            rows={6}
            placeholder='[{"id":"nurse","url":"https://...","secret":"..."}]'
            className="w-full rounded-lg bg-black/50 border border-white/10 px-3 py-2 text-xs font-mono"
          />
        </div>

        <div>
          <label className="block text-xs font-semibold uppercase tracking-wider text-zinc-500 mb-1">
            Metadata JSON
          </label>
          <textarea
            value={metaJson}
            onChange={(e) => setMetaJson(e.target.value)}
            rows={3}
            className="w-full rounded-lg bg-black/50 border border-white/10 px-3 py-2 text-xs font-mono"
          />
        </div>

        <button
          type="button"
          disabled={busy}
          onClick={() => void save()}
          className="rounded-lg bg-emerald-600 hover:bg-emerald-500 px-5 py-2.5 text-sm font-semibold disabled:opacity-50"
        >
          {busy ? "Saving…" : "Save flow config"}
        </button>
          </>
        ) : null}
      </section>

      <section className="mt-10 space-y-4 rounded-2xl border border-white/10 bg-zinc-950/80 p-6">
        <h2 className="text-lg font-semibold text-zinc-200">Effective hooks</h2>
        <pre className="text-xs text-zinc-400 overflow-x-auto bg-black/40 rounded-lg p-4">
          {JSON.stringify(hooksCatalog, null, 2)}
        </pre>

        <h3 className="text-sm font-semibold text-zinc-300 pt-4">Ping one URL</h3>
        <input
          value={testUrl}
          onChange={(e) => setTestUrl(e.target.value)}
          placeholder="https://httpbin.org/post"
          className="w-full rounded-lg bg-black/50 border border-white/10 px-3 py-2 text-sm mb-2"
        />
        <input
          type="password"
          value={testSecret}
          onChange={(e) => setTestSecret(e.target.value)}
          placeholder="Optional secret for signature test"
          className="w-full rounded-lg bg-black/50 border border-white/10 px-3 py-2 text-sm mb-2"
        />
        <button
          type="button"
          disabled={busy}
          onClick={() => void ping()}
          className="rounded-lg border border-white/20 bg-white/5 hover:bg-white/10 px-4 py-2 text-sm disabled:opacity-50"
        >
          POST test envelope
        </button>
      </section>
    </div>
  );
}
