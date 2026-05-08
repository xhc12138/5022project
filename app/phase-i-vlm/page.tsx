"use client";

import dynamic from "next/dynamic";

const PhaseIVlmWorkbench = dynamic(() => import("@/components/PhaseIVlmWorkbench"), {
  ssr: false,
  loading: () => (
    <div className="flex min-h-screen items-center justify-center bg-gcp-bg font-gcp text-sm text-gcp-muted">
      Loading Phase I VLM Workbench...
    </div>
  ),
});

export default function PhaseIVlmPage() {
  return <PhaseIVlmWorkbench />;
}
