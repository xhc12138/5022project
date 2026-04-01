"use client";

import dynamic from "next/dynamic";

const GcpConsoleVisualizer = dynamic(() => import("@/components/GcpConsoleVisualizer"), {
  ssr: false,
  loading: () => (
    <div className="flex min-h-screen items-center justify-center bg-gcp-bg font-gcp text-sm text-gcp-muted">
      Loading operations console…
    </div>
  ),
});

export default function VisualizePage() {
  return <GcpConsoleVisualizer />;
}
