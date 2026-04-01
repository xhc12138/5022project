import { NextRequest, NextResponse } from "next/server";

/** RuView wifi-densepose Docker: HTTP 3000 (see RuView README). */
function ruviewBase(): string {
  return process.env.RUVIEW_HTTP_URL?.replace(/\/$/, "") || "http://127.0.0.1:3000";
}

async function proxy(req: NextRequest, pathSegments: string[] | undefined) {
  const sub = pathSegments?.filter(Boolean).join("/") ?? "";
  const path = sub ? `${sub}` : "";
  const search = req.nextUrl.search;
  const url = `${ruviewBase()}/${path}${search}`;

  const headers = new Headers();
  const ct = req.headers.get("content-type");
  if (ct) headers.set("content-type", ct);

  const init: RequestInit = {
    method: req.method,
    headers,
    cache: "no-store",
  };

  if (req.method !== "GET" && req.method !== "HEAD") {
    const buf = await req.arrayBuffer();
    if (buf.byteLength) init.body = buf;
  }

  const res = await fetch(url, init);
  const text = await res.text();
  const out = new NextResponse(text, { status: res.status });
  const rt = res.headers.get("content-type");
  if (rt) out.headers.set("content-type", rt);
  return out;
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
