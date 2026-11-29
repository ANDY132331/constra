import { createAd } from "/phonead/core.js";
export default createAd({
  hook: { line: 0, big: "ON SITE?", sub: "OR ON THE COUCH?", icon: "pin" },
  phoneIn: 1,
  heads: [[1, 0.1, 2, "CLOCK IN", "WITH PROOF"], [2, 0, 3, "LEFT THE SITE?", "YOU'LL KNOW"], [3, 0, 4, "WHO'S ON SITE", "RIGHT NOW"]],
  screens: [[1, 0, "time"], [3, -0.1, "crew"]],
  chips: [[1, 1.2, 2, "📍 GPS verified", 0.16, 0.36, -0.05], [1, 2.0, 2, "📸 Live photo", 0.84, 0.5, 0.04], [2, 1.0, 3, "⚠ Marco left Queen St · 2:14 PM", 0.5, 0.62, -0.02], [3, 0.6, 4, "4 of 6 on site", 0.8, 0.4, 0.04]],
  poses: [[1, 0.9, 0.8, "push"], [2, 0, 0.7, "left"], [3, -0.1, 0.7, "right"]],
  endLine: 4, endScreen: "crew",
});
