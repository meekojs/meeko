import { defineMeekoConfig } from "@meekojs/meeko/framework";

export default defineMeekoConfig({
  layers: [],
  modules: [],
  imports: { serverDirs: [] },
  // CSP, nosniff, Referrer-Policy and the other security headers in production.
  server: { adapter: "node", secureDefaults: true },
});
