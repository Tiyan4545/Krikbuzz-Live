import type { Config } from "tailwindcss";

const config: Config = {
  content: [
    "./src/pages/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/components/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/app/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      colors: {
        paper: "#F6F5F1",
        card: "#FFFFFF",
        ink: "#161917",
        muted: "#5C635E",
        line: "#E4E1D8",
        pavilion: "#111814",
        turf: "#0E7C47",
        boundary: "#D97706",
        wicket: "#C81E1E",
      },
      fontFamily: {
        sans: [
          "Plus Jakarta Sans",
          "Segoe UI",
          "system-ui",
          "-apple-system",
          "sans-serif",
        ],
        mono: ["JetBrains Mono", "Consolas", "ui-monospace", "monospace"],
      },
    },
  },
  plugins: [],
};

export default config;
