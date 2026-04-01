import type { Metadata } from "next";
import RuViewDensePoseLab from "@/components/RuViewDensePoseLab";

export const metadata: Metadata = {
  title: "PLECTO AI — WiFi DensePose",
  description:
    "WiFi DensePose-style HUD with PLECTO scene graph, elderly-care demo stream, and optional sensing WebSocket overlay.",
};

export default function WifiDensePosePage() {
  return <RuViewDensePoseLab />;
}
