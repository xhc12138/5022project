import type { ReactNode } from "react";
import { Inter, JetBrains_Mono } from "next/font/google";

const inter = Inter({
  subsets: ["latin"],
  variable: "--font-rv-inter",
  display: "swap",
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ["latin"],
  variable: "--font-rv-mono",
  display: "swap",
});

export default function WifiDensePoseLayout({ children }: { children: ReactNode }) {
  return (
    <div
      className={`ruview-observatory ${inter.variable} ${jetbrainsMono.variable} min-h-screen bg-[#080c14] text-[#e8ece0] antialiased`}
    >
      {children}
    </div>
  );
}
