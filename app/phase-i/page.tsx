"use client";

import dynamic from "next/dynamic";

const PhaseIWorkbench = dynamic(() => import("@/components/PhaseIWorkbench"), {
  ssr: false,
  loading: () => (
    <div className="flex min-h-screen items-center justify-center bg-gcp-bg font-gcp text-sm text-gcp-muted">
      Loading Phase I workbench...
    </div>
  ),
});

export default function PhaseIPage() {
  return <PhaseIWorkbench />;
}
