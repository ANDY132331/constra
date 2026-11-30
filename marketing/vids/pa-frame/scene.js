import { createAd } from "/phonead/core.js";
export default createAd({
  hook: { line: 0, big: "6 FRAMERS\n3 SITES", sub: "WHO'S WHERE?", icon: "pin", size: 200 },
  phoneIn: 1,
  heads: [[1, 0.1, 2, "PLAN TOMORROW", "TONIGHT"], [2, 0, 3, "WHO'S ON SITE", "RIGHT NOW"], [3, 0, 4, "FRIDAY?", "ALREADY DONE"]],
  screens: [[1, 0, "crewplan"], [2, 0, "crew"], [3, 0, "timesheets"]],
  taps: [[1, 2.4, 0.33, 0.2]],
  chips: [[1, 1.4, 2, "Plan sent to crew", 0.8, 0.5, 0.04], [2, 0.8, 3, "4 of 6 on site", 0.18, 0.42, -0.04], [3, 0.6, 4, "Overtime included", 0.2, 0.44, -0.04], [3, 1.4, 4, "PDF · Excel · Gusto", 0.8, 0.56, 0.04]],
  poses: [[1, 1.0, 0.7, "push"], [2, 0, 0.7, "left"], [3, 0, 0.7, "right"]],
  endLine: 4, endScreen: "dashboard", tagline: "BUILT FOR FRAMING CREWS",
});
