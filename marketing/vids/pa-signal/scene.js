import { createAd } from "/phonead/core.js";
export default createAd({
  hook: { line: 0, big: "ZERO BARS", sub: "BASEMENT · LEVEL P2", icon: "nosignal", size: 210, slams: [[1, 0.2, "MOST APPS: ✕"]] },
  phoneIn: 2,
  heads: [[2, 0.1, 3, "CONSTRA", "KEEPS GOING"], [3, 0, 4, "WORKS WITH", "NO SIGNAL"], [4, 0, 5, "SYNCS WHEN", "YOU'RE BACK"]],
  screens: [[2, 0, "time"], [3, 0.9, "daily"], [3, 2.0, "safety"], [4, 0.2, "dashboard"]],
  offline: [2, 4],
  chips: [[3, 0.3, 4, "Clock-in saved", 0.18, 0.4, -0.05], [3, 1.2, 4, "Daily report saved", 0.82, 0.52, 0.04], [3, 2.2, 4, "Safety log saved", 0.2, 0.64, -0.03], [4, 1.6, 5, "✓ Synced", 0.8, 0.42, 0.04]],
  poses: [[3, 0, 0.6, "swingL"], [3, 1.1, 0.5, "swingR"], [4, 0, 0.7, "push"]],
  endLine: 5, endScreen: "dashboard",
});
