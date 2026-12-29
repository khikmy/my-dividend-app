import type { Config } from "tailwindcss";
import { brandColors, colorsFor } from "./theme/colors";

/**
 * ダークの配色テーマ。色の定義は theme/colors.ts。
 * 角丸・影は Tailwind 標準のまま。
 */
const config: Config = {
  content: [
    "./pages/**/*.{js,ts,jsx,tsx,mdx}",
    "./components/**/*.{js,ts,jsx,tsx,mdx}",
    "./app/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      colors: brandColors,
      backgroundColor: colorsFor("bg"),
      textColor: colorsFor("text"),
      borderColor: colorsFor("border"),
    },
  },
  plugins: [],
};
export default config;
