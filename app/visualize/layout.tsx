import { Roboto } from "next/font/google";
import type { Metadata } from "next";

const roboto = Roboto({
  weight: ["400", "500", "700"],
  subsets: ["latin"],
  variable: "--font-roboto",
  display: "swap",
});

export const metadata: Metadata = {
  title: "PLECTO AI — Operations visualizer",
  description: "Scene graph and platform metrics in a cloud-console style view.",
};

export default function VisualizeLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <div
      className={`${roboto.variable} font-gcp min-h-screen bg-gcp-bg text-gcp-text antialiased`}
    >
      {children}
    </div>
  );
}
