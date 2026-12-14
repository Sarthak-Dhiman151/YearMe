import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  // GitHub Pages project sites are served from /<repository>/.
  base: "/YearMe/",
  plugins: [react()],
  server: { host: "0.0.0.0", allowedHosts: true },
});
