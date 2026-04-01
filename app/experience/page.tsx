import type { Metadata } from "next";
import InvestorExperience from "@/components/InvestorExperience";

export const metadata: Metadata = {
  title: "PLECTO AI — Platform walkthrough",
  description:
    "Guided tour for pitches: perception to structured scene, 3D twin, body model, and spatial / memory reasoning.",
};

export default function ExperiencePage() {
  return <InvestorExperience />;
}
