import { NextRequest, NextResponse } from "next/server";

function orchestratorBase(): string {
  return process.env.PLECTO_ORCHESTRATOR_URL?.replace(/\/$/, "") || "http://127.0.0.1:19080";
}

async function proxy(req: NextRequest, pathSegments: string[] | undefined) {
  const sub = pathSegments?.filter(Boolean).join("/") ?? "";
  const path = sub ? `${sub}` : "";
  const search = req.nextUrl.search;
  const url = `${orchestratorBase()}/${path}${search}`;

  const headers = new Headers();
  const ct = req.headers.get("content-type");
  if (ct) headers.set("content-type", ct);
  const tenantTok = req.headers.get("x-plecto-tenant-token");
  if (tenantTok) headers.set("x-plecto-tenant-token", tenantTok);
  const tenantId = req.headers.get("x-plecto-tenant-id");
  if (tenantId) headers.set("x-plecto-tenant-id", tenantId);

  const init: RequestInit = {
    method: req.method,
    headers,
    cache: "no-store",
  };

  if (req.method !== "GET" && req.method !== "HEAD") {
    const buf = await req.arrayBuffer();
    if (buf.byteLength) init.body = buf;
  }

  try {
    const res = await fetch(url, init);
    const text = await res.text();
    const out = new NextResponse(text, { status: res.status });
    const rt = res.headers.get("content-type");
    if (rt) out.headers.set("content-type", rt);
    return out;
  } catch (err) {
    console.error("Proxy error:", err);
    return NextResponse.json(
      { status: "error", message: "Orchestrator unreachable", error: String(err) },
      { status: 503 }
    );
  }
}

type Ctx = { params: Promise<{ path?: string[] }> };

export async function GET(req: NextRequest, ctx: Ctx) {
  const { path } = await ctx.params;
  return proxy(req, path);
}

export async function POST(req: NextRequest, ctx: Ctx) {
  const { path } = await ctx.params;
  return proxy(req, path);
}

export async function PUT(req: NextRequest, ctx: Ctx) {
  const { path } = await ctx.params;
  return proxy(req, path);
}

export async function DELETE(req: NextRequest, ctx: Ctx) {
  const { path } = await ctx.params;
  return proxy(req, path);
}
