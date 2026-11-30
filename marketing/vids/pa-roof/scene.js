import { createAd } from "/phonead/core.js";
export default createAd({
  hook: { line: 0, big: "RAIN AT 2PM", sub: "CREW ON THE ROOF AT 7", size: 220 },
  phoneIn: 1,
  heads: [[1, 0.1, 2, "PLAN AROUND", "THE WEATHER"], [2, 0, 3, "CLOCK IN", "ON THE ROOF"], [3, 0, 4, "REPORTS THAT", "WRITE THEMSELVES"]],
  screens: [[1, 0, "schedule"], [2, 0, "time"], [3, 0, "daily"]],
  chips: [[1, 1.4, 2, "7-day forecast", 0.18, 0.4, -0.05], [1, 2.6, 2, "Possible delays flagged", 0.8, 0.54, 0.04], [2, 0.8, 3, "GPS + photo", 0.18, 0.42, -0.04], [3, 0.8, 4, "Hours + weather added", 0.8, 0.5, 0.04]],
  poses: [[1, 1.0, 0.7, "push"], [2, 0, 0.7, "left"], [3, 0, 0.7, "right"]],
  endLine: 4, endScreen: "dashboard", tagline: "BUILT FOR ROOFING CREWS",
});
