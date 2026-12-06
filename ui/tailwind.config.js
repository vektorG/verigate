/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        // Surfaces (DESIGN_BRAIN §4)
        bg: "#0A0A0B",
        surface: "#131316",
        "surface-2": "#1A1A1E",
        line: "rgba(255, 255, 255, 0.08)",
        // Text hierarchy
        primary: "#E4E4E7",
        secondary: "#A9A9B2",
        muted: "#7D7D87",
        // One brand accent: teal. Passed/allow use the same hue family.
        accent: "#2DD4BF",
        passed: "#5EEAD4",
        // Semantic state colours (functional, not accents)
        idle: "#71717A",
        active: "#2DD4BF",
        blocked: "#F87171",
        warning: "#A1A1AA",
        // Legacy aliases retained so existing utility names keep working.
        ink: "#0A0A0B",
        panel: "#131316",
        raised: "#1A1A1E",
        danger: "#F87171",
        warn: "#A1A1AA",
      },
      fontFamily: {
        sans: ["Geist", "Inter", "system-ui", "sans-serif"],
        mono: ["Geist Mono", "JetBrains Mono", "ui-monospace", "monospace"],
      },
      borderRadius: {
        DEFAULT: "6px",
        panel: "8px",
        control: "6px",
        field: "4px",
      },
    },
  },
  plugins: [],
};
