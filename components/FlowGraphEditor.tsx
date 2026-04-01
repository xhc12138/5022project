"use client";

import "@xyflow/react/dist/style.css";

import {
  addEdge,
  Background,
  BackgroundVariant,
  ConnectionLineType,
  Controls,
  Handle,
  MiniMap,
  Panel,
  Position,
  ReactFlow,
  type Connection,
  type Edge,
  type Node,
  type NodeChange,
  type NodeProps,
  type NodeTypes,
  useEdgesState,
  useNodesState,
} from "@xyflow/react";
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";

const API = "/api/plecto";

/** Must match orchestrator `plecto_core/tenant_flow/compile.py` */
export const FLOW_START_ID = "plecto-flow-start";
export const FLOW_END_ID = "plecto-flow-end";

const PINNED_IDS = new Set([FLOW_START_ID, FLOW_END_ID]);

type PaletteKind =
  | "flowGoal"
  | "flowGoalSuffix"
  | "flowAgentHint"
  | "flowYolo"
  | "flowWebhook"
  | "flowMetaKV";

const PALETTE: { type: PaletteKind; label: string }[] = [
  { type: "flowGoal", label: "Goal override" },
  { type: "flowGoalSuffix", label: "Goal suffix" },
  { type: "flowAgentHint", label: "Agent hint" },
  { type: "flowYolo", label: "YOLO texts" },
  { type: "flowWebhook", label: "Webhook" },
  { type: "flowMetaKV", label: "Metadata KV" },
];

const EDGE_DEFAULT = {
  type: "smoothstep" as const,
  style: { stroke: "#71717a", strokeWidth: 1.5 },
};

function DifyVarRow({ name, typ, hint }: { name: string; typ: string; hint?: string }) {
  return (
    <div className="border-t border-white/[0.07] pt-1.5 first:border-0 first:pt-0">
      <div className="flex justify-between gap-2 text-[10px] leading-tight">
        <span className="font-mono text-violet-200/90 truncate">{name}</span>
        <span className="text-zinc-500 shrink-0 text-[9px] uppercase tracking-wide">{typ}</span>
      </div>
      {hint ? <p className="text-[9px] text-zinc-500 mt-0.5 font-mono truncate">{hint}</p> : null}
    </div>
  );
}

/** Dify-like card: header strip + I/O on left/right for horizontal flow. */
function DifyStepCard({
  header,
  headerClass,
  selected,
  children,
}: {
  header: string;
  headerClass: string;
  selected?: boolean;
  children: ReactNode;
}) {
  return (
    <div
      className={`relative rounded-xl border overflow-hidden shadow-xl cursor-grab active:cursor-grabbing min-w-[200px] max-w-[268px] transition-[box-shadow,border-color] ${
        selected ? "border-white/25 ring-2 ring-emerald-500/20 shadow-black/40" : "border-white/[0.12] shadow-black/30"
      }`}
    >
      <Handle
        id="in"
        type="target"
        position={Position.Left}
        className="!w-3 !h-3 !rounded-full !border-2 !border-zinc-950 !bg-sky-400 !opacity-95 hover:!opacity-100"
      />
      <Handle
        id="out"
        type="source"
        position={Position.Right}
        className="!w-3 !h-3 !rounded-full !border-2 !border-zinc-950 !bg-amber-400 !opacity-95 hover:!opacity-100"
      />
      <div className={`px-3 py-2 ${headerClass}`}>
        <div className="text-[11px] font-semibold tracking-wide text-white/95 uppercase pl-1">{header}</div>
      </div>
      <div className="bg-zinc-950/95 px-3 py-2">{children}</div>
    </div>
  );
}

function FlowStartNode({ selected }: NodeProps<Node<{ label?: string }>>) {
  return (
    <div
      className={`relative rounded-xl border overflow-hidden shadow-xl cursor-grab active:cursor-grabbing min-w-[196px] max-w-[220px] transition-[box-shadow,border-color] ${
        selected ? "border-emerald-400/50 ring-2 ring-emerald-500/25" : "border-emerald-700/40"
      }`}
    >
      <Handle
        id="out"
        type="source"
        position={Position.Right}
        className="!w-3 !h-3 !rounded-full !border-2 !border-zinc-950 !bg-emerald-400"
      />
      <div className="bg-gradient-to-r from-emerald-800/95 to-emerald-700/90 px-3 py-2">
        <div className="text-[11px] font-bold tracking-[0.12em] text-white uppercase">Start</div>
        <p className="text-[9px] text-emerald-100/75 mt-0.5">Tenant flow entry</p>
      </div>
      <div className="bg-zinc-950/98 px-3 py-2">
        <p className="text-[9px] text-zinc-500 uppercase tracking-wider mb-1.5">Outputs</p>
        <DifyVarRow name="flow_context" typ="string" hint="Triggers downstream {{in}}" />
        <DifyVarRow name="tenant_signal" typ="string" hint="Optional chaining" />
      </div>
    </div>
  );
}

function FlowEndNode({ selected }: NodeProps<Node<{ label?: string }>>) {
  return (
    <div
      className={`relative rounded-xl border overflow-hidden shadow-xl cursor-grab active:cursor-grabbing min-w-[196px] max-w-[220px] transition-[box-shadow,border-color] ${
        selected ? "border-amber-400/45 ring-2 ring-amber-500/20" : "border-zinc-600/50"
      }`}
    >
      <Handle
        id="in"
        type="target"
        position={Position.Left}
        className="!w-3 !h-3 !rounded-full !border-2 !border-zinc-950 !bg-sky-400"
      />
      <div className="bg-gradient-to-r from-zinc-700/95 to-zinc-800/95 px-3 py-2">
        <div className="text-[11px] font-bold tracking-[0.12em] text-white uppercase">End</div>
        <p className="text-[9px] text-zinc-300/80 mt-0.5">Compiled tenant config</p>
      </div>
      <div className="bg-zinc-950/98 px-3 py-2">
        <p className="text-[9px] text-zinc-500 uppercase tracking-wider mb-1.5">Consumes</p>
        <DifyVarRow name="pipeline" typ="object" hint="Goals · hooks · meta" />
      </div>
    </div>
  );
}

function GoalNode({ data, selected }: NodeProps<Node<{ override?: string }>>) {
  const t = String(data.override ?? "").trim() || "—";
  const prev = t.length > 72 ? `${t.slice(0, 72)}…` : t;
  return (
    <DifyStepCard header="Goal override" headerClass="bg-emerald-900/90" selected={selected}>
      <DifyVarRow name="override" typ="string" hint={prev} />
      <DifyVarRow name="out" typ="string" hint="→ next {{in}}" />
    </DifyStepCard>
  );
}

function SuffixNode({ data, selected }: NodeProps<Node<{ text?: string }>>) {
  const t = String(data.text ?? "").trim() || "—";
  const prev = t.length > 72 ? `${t.slice(0, 72)}…` : t;
  return (
    <DifyStepCard header="Goal suffix" headerClass="bg-cyan-900/85" selected={selected}>
      <DifyVarRow name="text" typ="string" hint={prev} />
    </DifyStepCard>
  );
}

function HintNode({ data, selected }: NodeProps<Node<{ text?: string }>>) {
  const t = String(data.text ?? "").trim() || "—";
  const prev = t.length > 72 ? `${t.slice(0, 72)}…` : t;
  return (
    <DifyStepCard header="Agent hint" headerClass="bg-teal-900/85" selected={selected}>
      <DifyVarRow name="text" typ="string" hint={prev} />
    </DifyStepCard>
  );
}

function YoloNode({ data, selected }: NodeProps<Node<{ texts?: string }>>) {
  const t = String(data.texts ?? "").trim() || "—";
  const prev = t.length > 64 ? `${t.slice(0, 64)}…` : t;
  return (
    <DifyStepCard header="YOLO texts" headerClass="bg-orange-900/80" selected={selected}>
      <DifyVarRow name="texts" typ="string" hint={prev} />
    </DifyStepCard>
  );
}

function WebhookNode({ data, selected }: NodeProps<Node<{ url?: string; hookId?: string }>>) {
  const u = String(data.url ?? "").trim() || "—";
  const prev = u.length > 56 ? `${u.slice(0, 56)}…` : u;
  return (
    <DifyStepCard header="Webhook" headerClass="bg-violet-900/88" selected={selected}>
      <DifyVarRow name="url" typ="string" hint={prev} />
      <DifyVarRow name="hookId" typ="string" hint={String(data.hookId ?? "").trim() || "—"} />
    </DifyStepCard>
  );
}

function MetaNode({ data, selected }: NodeProps<Node<{ key?: string; value?: unknown }>>) {
  const k = String(data.key ?? "").trim() || "key";
  const raw = JSON.stringify(data.value);
  const prev = raw.length > 64 ? `${raw.slice(0, 64)}…` : raw;
  return (
    <DifyStepCard header="Metadata" headerClass="bg-pink-950/85" selected={selected}>
      <DifyVarRow name="key" typ="string" hint={k} />
      <DifyVarRow name="value" typ="object" hint={prev} />
    </DifyStepCard>
  );
}

const nodeTypes: NodeTypes = {
  flowStart: FlowStartNode,
  flowEnd: FlowEndNode,
  flowGoal: GoalNode,
  flowGoalSuffix: SuffixNode,
  flowAgentHint: HintNode,
  flowYolo: YoloNode,
  flowWebhook: WebhookNode,
  flowMetaKV: MetaNode,
};

function createInitialNodes(): Node[] {
  return [
    {
      id: FLOW_START_ID,
      type: "flowStart",
      position: { x: 0, y: 120 },
      data: { label: "Start" },
      deletable: false,
    },
    {
      id: FLOW_END_ID,
      type: "flowEnd",
      position: { x: 640, y: 120 },
      data: { label: "End" },
      deletable: false,
    },
  ];
}

function createInitialEdges(): Edge[] {
  return [
    {
      id: "e-start-end",
      source: FLOW_START_ID,
      target: FLOW_END_ID,
      sourceHandle: "out",
      targetHandle: "in",
      ...EDGE_DEFAULT,
    },
  ];
}

function ensureStartEnd(nodes: Node[], edges: Edge[]): { nodes: Node[]; edges: Edge[] } {
  const hasStart = nodes.some((n) => n.type === "flowStart" || n.id === FLOW_START_ID);
  const hasEnd = nodes.some((n) => n.type === "flowEnd" || n.id === FLOW_END_ID);
  let outNodes = [...nodes];
  let outEdges = [...edges];
  if (!hasStart) {
    outNodes = [
      {
        id: FLOW_START_ID,
        type: "flowStart",
        position: { x: 0, y: 120 },
        data: {},
        deletable: false,
      },
      ...outNodes,
    ];
  }
  if (!hasEnd) {
    outNodes = [
      ...outNodes,
      {
        id: FLOW_END_ID,
        type: "flowEnd",
        position: { x: 640, y: 120 },
        data: {},
        deletable: false,
      },
    ];
  }
  const connectedToEnd = outEdges.some((e) => e.target === FLOW_END_ID);
  const connectedFromStart = outEdges.some((e) => e.source === FLOW_START_ID);
  if (!connectedFromStart && !connectedToEnd) {
    outEdges = [
      ...outEdges,
      {
        id: `e-autostart-${Date.now()}`,
        source: FLOW_START_ID,
        target: FLOW_END_ID,
        sourceHandle: "out",
        targetHandle: "in",
        ...EDGE_DEFAULT,
      },
    ];
  }
  return { nodes: outNodes, edges: outEdges };
}

function headers(token: string, tenantId: string): Record<string, string> {
  const h: Record<string, string> = { "Content-Type": "application/json" };
  if (token.trim()) h["X-PLECTO-Tenant-Token"] = token.trim();
  const tid = tenantId.trim();
  if (tid) h["X-PLECTO-Tenant-Id"] = tid;
  return h;
}

async function parseJson(res: Response): Promise<unknown> {
  const text = await res.text();
  if (!res.ok) throw new Error(text || res.statusText);
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return text;
  }
}

function emptyData(kind: PaletteKind): Record<string, unknown> {
  switch (kind) {
    case "flowGoal":
      return { override: "" };
    case "flowGoalSuffix":
    case "flowAgentHint":
      return { text: "" };
    case "flowYolo":
      return { texts: "" };
    case "flowWebhook":
      return { url: "", secret: "", hookId: "primary" };
    case "flowMetaKV":
      return { key: "", value: "" };
    default:
      return {};
  }
}

export type FlowGraphEditorProps = {
  tenantToken: string;
  tenantId: string;
  flowSlug?: string;
  onStatus?: (msg: string) => void;
  onError?: (msg: string) => void;
};

export function FlowGraphEditor({
  tenantToken,
  tenantId,
  flowSlug = "default",
  onStatus,
  onError,
}: FlowGraphEditorProps) {
  const slug = flowSlug.trim() || "default";
  const [nodes, setNodes, onNodesChangeBase] = useNodesState(createInitialNodes());
  const [edges, setEdges, onEdgesChange] = useEdgesState(createInitialEdges());
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [versions, setVersions] = useState<{ version: number; published: boolean; id: string }[]>([]);
  const [pickedVersion, setPickedVersion] = useState<number | null>(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);

  const onNodesChange = useCallback(
    (changes: NodeChange<Node>[]) => {
      const filtered = changes.filter((ch) => {
        if (ch.type === "remove") {
          return !PINNED_IDS.has(ch.id);
        }
        return true;
      });
      onNodesChangeBase(filtered);
    },
    [onNodesChangeBase]
  );

  const selectedNode = useMemo(
    () => (selectedId ? nodes.find((n) => n.id === selectedId) : undefined),
    [nodes, selectedId]
  );

  const incomingEdges = useMemo(() => {
    if (!selectedId) return [];
    return edges.filter((e) => e.target === selectedId);
  }, [edges, selectedId]);

  const isValidConnection = useCallback((c: Connection | Edge) => {
    if (!c.source || !c.target) return false;
    if (c.target === FLOW_START_ID) return false;
    if (c.source === FLOW_END_ID) return false;
    return true;
  }, []);

  const onConnect = useCallback(
    (params: Connection) =>
      setEdges((eds) =>
        addEdge(
          {
            ...params,
            sourceHandle: params.sourceHandle ?? "out",
            targetHandle: params.targetHandle ?? "in",
            ...EDGE_DEFAULT,
          },
          eds
        )
      ),
    [setEdges]
  );

  const refreshVersions = useCallback(async () => {
    const q = new URLSearchParams({ flow_slug: slug });
    const res = await fetch(`${API}/platform/flows/versions?${q}`, {
      cache: "no-store",
      headers: headers("", tenantId),
    });
    const data = (await parseJson(res)) as { versions?: { version: number; published: boolean; id: string }[] };
    setVersions(data.versions ?? []);
  }, [slug, tenantId]);

  useEffect(() => {
    void refreshVersions().catch((e) => onError?.(e instanceof Error ? e.message : String(e)));
  }, [refreshVersions, onError]);

  useEffect(() => {
    if (!versions.length || pickedVersion !== null) return;
    const pub = versions.find((x) => x.published);
    setPickedVersion((pub ?? versions[0]).version);
  }, [versions, pickedVersion]);

  const loadGraph = useCallback(
    (graph: { nodes?: Node[]; edges?: Edge[] }) => {
      const n = graph.nodes ?? [];
      const e = graph.edges ?? [];
      const merged = ensureStartEnd(
        n.map((x) => ({ ...x, data: { ...(x.data as object) } })) as Node[],
        e.map((x) => ({ ...x })) as Edge[]
      );
      setNodes(merged.nodes);
      setEdges(merged.edges);
      setSelectedId(null);
    },
    [setEdges, setNodes]
  );

  const loadVersion = useCallback(
    async (version: number) => {
      setBusy(true);
      onError?.("");
      try {
        const q = new URLSearchParams({ flow_slug: slug });
        const res = await fetch(`${API}/platform/flows/versions/${version}?${q}`, {
          cache: "no-store",
          headers: headers("", tenantId),
        });
        const row = (await parseJson(res)) as { graph?: { nodes: Node[]; edges: Edge[] } };
        if (row.graph) loadGraph(row.graph);
        onStatus?.(`Loaded version ${version}`);
      } catch (e) {
        onError?.(e instanceof Error ? e.message : String(e));
      } finally {
        setBusy(false);
      }
    },
    [loadGraph, onError, onStatus, slug, tenantId]
  );

  const loadFromLive = useCallback(async () => {
    setBusy(true);
    onError?.("");
    try {
      const res = await fetch(`${API}/platform/tenant/flow/graph`, { cache: "no-store" });
      const data = (await parseJson(res)) as { graph?: { nodes: Node[]; edges: Edge[] } };
      if (data.graph) loadGraph(data.graph);
      onStatus?.("Loaded graph from live orchestrator config");
    } catch (e) {
      onError?.(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }, [loadGraph, onError, onStatus]);

  const addNode = useCallback(
    (kind: PaletteKind) => {
      const id =
        typeof crypto !== "undefined" && crypto.randomUUID
          ? crypto.randomUUID()
          : `n_${Date.now()}_${Math.random().toString(16).slice(2)}`;
      setNodes((nds) => {
        const mids = nds.filter((n) => !PINNED_IDS.has(n.id));
        const maxX = mids.reduce((acc, n) => Math.max(acc, n.position.x), 200);
        const rowY = 100 + (mids.length % 4) * 28;
        const node: Node = {
          id,
          type: kind,
          position: { x: maxX + 260, y: rowY },
          data: emptyData(kind),
        };
        return [...nds, node];
      });
      setSelectedId(id);
    },
    [setNodes]
  );

  const deleteSelected = useCallback(() => {
    if (!selectedId || PINNED_IDS.has(selectedId)) return;
    setNodes((nds) => nds.filter((n) => n.id !== selectedId));
    setEdges((eds) => eds.filter((e) => e.source !== selectedId && e.target !== selectedId));
    setSelectedId(null);
  }, [selectedId, setEdges, setNodes]);

  const patchSelectedData = useCallback(
    (patch: Record<string, unknown>) => {
      if (!selectedId || PINNED_IDS.has(selectedId)) return;
      setNodes((nds) =>
        nds.map((n) => (n.id === selectedId ? { ...n, data: { ...n.data, ...patch } } : n))
      );
    },
    [selectedId, setNodes]
  );

  const insertInToken = useCallback((current: string, setter: (v: string) => void) => {
    const token = "{{in}}";
    if (current.includes(token)) return;
    setter(current + (current && !current.endsWith(" ") ? " " : "") + token);
  }, []);

  const saveNewVersion = useCallback(async () => {
    setBusy(true);
    onError?.("");
    try {
      const graph = {
        nodes: nodes.map((n) => ({
          id: n.id,
          type: n.type,
          position: n.position,
          data: n.data,
          deletable: n.deletable,
        })),
        edges: edges.map((e) => ({
          id: e.id,
          source: e.source,
          target: e.target,
          sourceHandle: e.sourceHandle,
          targetHandle: e.targetHandle,
        })),
      };
      const res = await fetch(`${API}/platform/flows/versions`, {
        method: "POST",
        headers: headers(tenantToken, tenantId),
        body: JSON.stringify({
          flow_slug: slug,
          graph,
          note: note.trim() || null,
        }),
      });
      await parseJson(res);
      onStatus?.("Saved new flow version");
      setNote("");
      await refreshVersions();
    } catch (e) {
      onError?.(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }, [edges, nodes, note, onError, onStatus, refreshVersions, slug, tenantId, tenantToken]);

  const publishPicked = useCallback(async () => {
    if (pickedVersion === null) return;
    setBusy(true);
    onError?.("");
    try {
      const q = new URLSearchParams({ flow_slug: slug });
      const res = await fetch(`${API}/platform/flows/versions/${pickedVersion}/publish?${q}`, {
        method: "POST",
        headers: headers(tenantToken, tenantId),
      });
      await parseJson(res);
      onStatus?.(`Published version ${pickedVersion} to runtime (+ file if configured)`);
      await refreshVersions();
    } catch (e) {
      onError?.(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }, [onError, onStatus, pickedVersion, refreshVersions, slug, tenantId, tenantToken]);

  const panelFields = selectedNode ? (
    <div className="space-y-3 text-xs">
      {selectedNode.type === "flowStart" || selectedNode.type === "flowEnd" ? (
        <p className="text-zinc-400 leading-relaxed">
          Fixed anchors (still draggable on canvas). Wire <strong className="text-zinc-300">Start → right</strong>{" "}
          to the first step and <strong className="text-zinc-300">left → End</strong> from the last. Steps use{" "}
          <code className="text-sky-300/90">in</code> (left) and <code className="text-amber-300/90">out</code> (right)
          like Dify.
        </p>
      ) : null}

      {!PINNED_IDS.has(selectedNode.id) && incomingEdges.length > 0 ? (
        <div className="rounded border border-sky-500/25 bg-sky-500/5 px-2 py-2">
          <p className="text-[10px] font-semibold uppercase text-sky-400/90 mb-1">Incoming</p>
          <ul className="text-[10px] text-zinc-400 list-disc pl-4 space-y-0.5">
            {incomingEdges.map((e) => (
              <li key={e.id}>
                from <span className="font-mono text-zinc-300">{e.source}</span>
              </li>
            ))}
          </ul>
          <p className="text-[10px] text-zinc-500 mt-2">
            Use <code className="text-emerald-300/80">{"{{in}}"}</code> in text fields to splice upstream outputs
            (concatenated in stable order).
          </p>
        </div>
      ) : null}

      {selectedNode.type === "flowGoal" ? (
        <label className="block">
          <span className="text-zinc-500 uppercase text-[10px] font-semibold">Override</span>
          <textarea
            className="mt-1 w-full rounded bg-black/40 border border-white/10 px-2 py-1.5 text-zinc-200"
            rows={3}
            value={String(selectedNode.data.override ?? "")}
            onChange={(e) => patchSelectedData({ override: e.target.value })}
          />
          <button
            type="button"
            className="mt-1 text-[10px] text-emerald-400/90 hover:text-emerald-300 underline"
            onClick={() =>
              insertInToken(String(selectedNode.data.override ?? ""), (v) =>
                patchSelectedData({ override: v })
              )
            }
          >
            + Insert {"{{in}}"}
          </button>
        </label>
      ) : null}
      {selectedNode.type === "flowGoalSuffix" || selectedNode.type === "flowAgentHint" ? (
        <label className="block">
          <span className="text-zinc-500 uppercase text-[10px] font-semibold">Text</span>
          <textarea
            className="mt-1 w-full rounded bg-black/40 border border-white/10 px-2 py-1.5 text-zinc-200"
            rows={3}
            value={String(selectedNode.data.text ?? "")}
            onChange={(e) => patchSelectedData({ text: e.target.value })}
          />
          <button
            type="button"
            className="mt-1 text-[10px] text-emerald-400/90 hover:text-emerald-300 underline"
            onClick={() =>
              insertInToken(String(selectedNode.data.text ?? ""), (v) => patchSelectedData({ text: v }))
            }
          >
            + Insert {"{{in}}"}
          </button>
        </label>
      ) : null}
      {selectedNode.type === "flowYolo" ? (
        <label className="block">
          <span className="text-zinc-500 uppercase text-[10px] font-semibold">Comma-separated</span>
          <input
            className="mt-1 w-full rounded bg-black/40 border border-white/10 px-2 py-1.5 font-mono text-zinc-200"
            value={String(selectedNode.data.texts ?? "")}
            onChange={(e) => patchSelectedData({ texts: e.target.value })}
          />
          <button
            type="button"
            className="mt-1 text-[10px] text-emerald-400/90 hover:text-emerald-300 underline"
            onClick={() =>
              insertInToken(String(selectedNode.data.texts ?? ""), (v) => patchSelectedData({ texts: v }))
            }
          >
            + Insert {"{{in}}"}
          </button>
        </label>
      ) : null}
      {selectedNode.type === "flowWebhook" ? (
        <>
          <label className="block">
            <span className="text-zinc-500 uppercase text-[10px] font-semibold">URL</span>
            <input
              className="mt-1 w-full rounded bg-black/40 border border-white/10 px-2 py-1.5 text-zinc-200"
              value={String(selectedNode.data.url ?? "")}
              onChange={(e) => patchSelectedData({ url: e.target.value })}
            />
            <button
              type="button"
              className="mt-1 text-[10px] text-emerald-400/90 hover:text-emerald-300 underline"
              onClick={() =>
                insertInToken(String(selectedNode.data.url ?? ""), (v) => patchSelectedData({ url: v }))
              }
            >
              + Insert {"{{in}}"}
            </button>
          </label>
          <label className="block">
            <span className="text-zinc-500 uppercase text-[10px] font-semibold">Hook id</span>
            <input
              className="mt-1 w-full rounded bg-black/40 border border-white/10 px-2 py-1.5 font-mono text-zinc-200"
              value={String(selectedNode.data.hookId ?? "")}
              onChange={(e) => patchSelectedData({ hookId: e.target.value })}
            />
          </label>
          <label className="block">
            <span className="text-zinc-500 uppercase text-[10px] font-semibold">Secret</span>
            <input
              type="password"
              className="mt-1 w-full rounded bg-black/40 border border-white/10 px-2 py-1.5 text-zinc-200"
              value={String(selectedNode.data.secret ?? "")}
              onChange={(e) => patchSelectedData({ secret: e.target.value })}
            />
          </label>
        </>
      ) : null}
      {selectedNode.type === "flowMetaKV" ? (
        <>
          <label className="block">
            <span className="text-zinc-500 uppercase text-[10px] font-semibold">Key</span>
            <input
              className="mt-1 w-full rounded bg-black/40 border border-white/10 px-2 py-1.5 font-mono text-zinc-200"
              value={String(selectedNode.data.key ?? "")}
              onChange={(e) => patchSelectedData({ key: e.target.value })}
            />
          </label>
          <label className="block">
            <span className="text-zinc-500 uppercase text-[10px] font-semibold">Value (JSON)</span>
            <textarea
              className="mt-1 w-full rounded bg-black/40 border border-white/10 px-2 py-1.5 font-mono text-zinc-200"
              rows={2}
              value={
                typeof selectedNode.data.value === "string"
                  ? (selectedNode.data.value as string)
                  : JSON.stringify(selectedNode.data.value ?? "")
              }
              onChange={(e) => {
                const raw = e.target.value;
                try {
                  patchSelectedData({ value: JSON.parse(raw) as unknown });
                } catch {
                  patchSelectedData({ value: raw });
                }
              }}
            />
            <button
              type="button"
              className="mt-1 text-[10px] text-emerald-400/90 hover:text-emerald-300 underline"
              onClick={() => {
                const cur =
                  typeof selectedNode.data.value === "string"
                    ? (selectedNode.data.value as string)
                    : JSON.stringify(selectedNode.data.value ?? "");
                insertInToken(cur, (v) => patchSelectedData({ value: v }));
              }}
            >
              + Insert {"{{in}}"} (string value)
            </button>
          </label>
        </>
      ) : null}
      {!PINNED_IDS.has(selectedNode.id) ? (
        <button
          type="button"
          onClick={() => deleteSelected()}
          className="text-red-300/90 hover:text-red-200 text-[11px] underline"
        >
          Remove node
        </button>
      ) : null}
    </div>
  ) : (
    <p className="text-xs text-zinc-500">Select a node to edit fields.</p>
  );

  return (
    <div className="flex flex-col gap-4 lg:flex-row">
      <div className="flex-1 min-h-[min(70vh,560px)] min-w-0 rounded-xl border border-white/10 overflow-hidden bg-[#1a1a1c]">
        <ReactFlow
          nodes={nodes}
          edges={edges}
          onNodesChange={onNodesChange}
          onEdgesChange={onEdgesChange}
          onConnect={onConnect}
          isValidConnection={isValidConnection}
          nodeTypes={nodeTypes}
          nodesDraggable
          nodesConnectable
          elementsSelectable
          zoomOnScroll
          zoomOnPinch
          panOnDrag
          selectionOnDrag={false}
          elevateNodesOnSelect
          minZoom={0.15}
          maxZoom={1.85}
          defaultEdgeOptions={EDGE_DEFAULT}
          connectionLineType={ConnectionLineType.SmoothStep}
          fitView
          fitViewOptions={{ padding: 0.2, maxZoom: 1.25 }}
          proOptions={{ hideAttribution: true }}
          onSelectionChange={({ nodes: sn }) => setSelectedId(sn[0]?.id ?? null)}
          colorMode="dark"
        >
          <Background gap={20} size={1} color="rgba(255,255,255,0.055)" variant={BackgroundVariant.Dots} />
          <Panel
            position="top-left"
            className="text-[10px] text-zinc-400 bg-zinc-900/85 backdrop-blur-sm rounded-lg px-2.5 py-1.5 border border-white/10 max-w-[200px] leading-snug m-2"
          >
            Drag nodes anywhere · wheel zoom · drag background to pan · link left/right ports
          </Panel>
          <Controls className="!bg-zinc-900/90 !border-white/10 [&_button]:!fill-zinc-200" />
          <MiniMap
            className="!bg-zinc-900/85 !border-white/10 rounded-lg overflow-hidden"
            nodeStrokeWidth={2}
            maskColor="rgba(0,0,0,0.5)"
            pannable
            zoomable
          />
        </ReactFlow>
      </div>

      <div className="w-full lg:w-80 shrink-0 space-y-4">
        <div>
          <p className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500 mb-2">Add node</p>
          <div className="flex flex-wrap gap-1.5">
            {PALETTE.map((p) => (
              <button
                key={p.type}
                type="button"
                disabled={busy}
                onClick={() => addNode(p.type)}
                className="rounded-md border border-white/15 bg-white/5 px-2 py-1 text-[11px] hover:bg-white/10 disabled:opacity-40"
              >
                {p.label}
              </button>
            ))}
          </div>
        </div>

        <div className="rounded-lg border border-white/10 bg-zinc-950/80 p-3">
          <p className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500 mb-2">Selection</p>
          {panelFields}
        </div>

        <div className="rounded-lg border border-white/10 bg-zinc-950/80 p-3 space-y-2">
          <p className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">Versions</p>
          <div className="flex gap-2 items-center flex-wrap">
            <select
              className="flex-1 min-w-[120px] rounded bg-black/40 border border-white/10 px-2 py-1.5 text-xs"
              value={pickedVersion ?? ""}
              onChange={(e) => setPickedVersion(e.target.value ? Number(e.target.value) : null)}
            >
              {versions.map((v) => (
                <option key={v.id} value={v.version}>
                  v{v.version}
                  {v.published ? " (live)" : ""}
                </option>
              ))}
            </select>
            <button
              type="button"
              disabled={busy || pickedVersion === null}
              onClick={() => pickedVersion !== null && void loadVersion(pickedVersion)}
              className="rounded border border-white/15 px-2 py-1.5 text-xs hover:bg-white/5 disabled:opacity-40"
            >
              Load
            </button>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={() => void loadFromLive()}
            className="w-full rounded border border-emerald-500/30 bg-emerald-500/10 px-2 py-1.5 text-xs text-emerald-100 hover:bg-emerald-500/15 disabled:opacity-40"
          >
            Seed from live config
          </button>
          <label className="block text-xs text-zinc-400">
            Note (optional)
            <input
              value={note}
              onChange={(e) => setNote(e.target.value)}
              className="mt-1 w-full rounded bg-black/40 border border-white/10 px-2 py-1"
              placeholder="e.g. tighten YOLO list"
            />
          </label>
          <button
            type="button"
            disabled={busy}
            onClick={() => void saveNewVersion()}
            className="w-full rounded-lg bg-emerald-600 hover:bg-emerald-500 px-3 py-2 text-sm font-semibold disabled:opacity-50"
          >
            Save new version
          </button>
          <button
            type="button"
            disabled={busy || pickedVersion === null}
            onClick={() => void publishPicked()}
            className="w-full rounded-lg border border-amber-500/40 bg-amber-500/10 hover:bg-amber-500/20 px-3 py-2 text-sm font-semibold text-amber-100 disabled:opacity-50"
          >
            Publish selected to runtime
          </button>
          <p className="text-[10px] text-zinc-500 leading-relaxed">
            Layout inspired by Dify: horizontal flow, left/right ports, smooth edges. Compiler walks from{" "}
            <strong className="text-zinc-400">Start</strong> along edges; <code className="text-zinc-400">{"{{in}}"}</code>{" "}
            splices upstream text (<code className="text-zinc-400">plecto.flow.v2</code>).
          </p>
        </div>
      </div>
    </div>
  );
}
