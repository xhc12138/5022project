import type { Config } from "tailwindcss";

const config: Config = {
  content: ["./app/**/*.{js,ts,jsx,tsx,mdx}", "./components/**/*.{js,ts,jsx,tsx,mdx}"],
  theme: {
    extend: {
      fontFamily: {
        display: ["var(--font-syne)", "system-ui", "sans-serif"],
        sans: ["var(--font-dm)", "system-ui", "sans-serif"],
        gcp: [
          "var(--font-roboto)",
          "Roboto",
          "Helvetica Neue",
          "Arial",
          "sans-serif",
        ],
      },
      colors: {
        void: "#07090d",
        surface: "#0f1419",
        elevated: "#161d26",
        mist: "#8b9cb3",
        accent: "#2ee6d6",
        accentMuted: "#1a9e94",
        warn: "#f5a623",
        danger: "#ff5c5c",
        gcp: {
          bg: "#f8f9fa",
          surface: "#ffffff",
          hairline: "#dadce0",
          text: "#202124",
          muted: "#5f6368",
          blue: "#1a73e8",
          blueDark: "#185abc",
          green: "#1e8e3e",
          amber: "#f9ab00",
          red: "#d93025",
          rowHover: "#f1f3f4",
          chip: "#e8f0fe",
          chipText: "#1967d2",
        },
      },
    },
  },
  plugins: [],
};

export default config;
