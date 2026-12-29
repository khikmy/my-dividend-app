import type { Config } from "tailwindcss";
import plugin from "tailwindcss/plugin";
import { brandColors, darkVariables, lightVariables, themedColors } from "./theme/colors";

/**
 * やわらかい配色テーマ。色の定義は theme/colors.ts(ライト・ダークとも)。
 * 角丸・影は Tailwind 標準のまま。
 * ダークは <html class="dark"> で切り替える(components/ThemeToggle.tsx)。
 */
const config: Config = {
  darkMode: "class",
  content: [
    "./pages/**/*.{js,ts,jsx,tsx,mdx}",
    "./components/**/*.{js,ts,jsx,tsx,mdx}",
    "./app/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      colors: brandColors,
      backgroundColor: themedColors("bg"),
      textColor: themedColors("text"),
      borderColor: themedColors("border"),
    },
  },
  plugins: [
    plugin(({ addBase }) => {
      addBase({ ":root": lightVariables, ".dark": darkVariables });
    }),
  ],
};
export default config;
