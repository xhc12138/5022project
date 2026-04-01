"use client";

import dynamic from "next/dynamic";

const InvestorOrchestratorDemo = dynamic(
  () => import("@/components/investor-demo/InvestorOrchestratorDemo"),
  {
    ssr: false,
    loading: () => (
      <div className="min-h-screen bg-[#121212] p-8 font-sans text-white/50">Loading demo…</div>
    ),
  },
);

export default function InvestorDemoClient() {
  return <InvestorOrchestratorDemo />;
}
