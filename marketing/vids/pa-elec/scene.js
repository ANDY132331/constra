import { createAd } from "/phonead/core.js";
export default createAd({
  hook: { line: 0, big: "3 JOBS\n2 APPRENTICES", sub: "1 NOTEBOOK", icon: "bolt", size: 165 },
  phoneIn: 1,
  heads: [[1, 0.1, 2, "PLAN THE CREW", "THE NIGHT BEFORE"], [2, 0, 3, "HOURS ADD", "THEMSELVES UP"], [3, 0, 4, "REPORTS", "FROM THE TRUCK"]],
  screens: [[1, 0, "crewplan"], [2, 0, "time"], [2, 2.2, "timesheets"], [3, 0, "daily"], [3, 1.3, "safety"]],
  taps: [[1, 2.4, 0.33, 0.2]],
  chips: [[1, 1.4, 2, "Tomorrow: 3 jobs", 0.18, 0.4, -0.05], [1, 2.6, 2, "Plan sent to crew", 0.82, 0.54, 0.04], [2, 0.9, 3, "📍 GPS + photo", 0.18, 0.4, -0.04], [2, 2.6, 3, "44.3h this week", 0.82, 0.56, 0.04], [3, 0.6, 4, "Daily report ✓", 0.2, 0.44, -0.04], [3, 1.6, 4, "Safety log ✓", 0.8, 0.56, 0.04]],
  poses: [[1, 1.0, 0.7, "push"], [2, 0, 0.7, "left"], [3, 0, 0.5, "swingR"], [3, 1.2, 0.5, "swingL"]],
  endLine: 4, endScreen: "dashboard", tagline: "BUILT FOR ELECTRICAL CREWS",
});
