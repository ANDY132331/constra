import { createAd } from "/phonead/core.js";
export default createAd({
  hook: { line: 0, big: "5 CALLS\n1 VAN", sub: "0 PAPERWORK DONE", size: 200 },
  phoneIn: 1,
  heads: [[1, 0.1, 2, "EVERY JOB", "IN ONE PLACE"], [2, 0, 3, "ESTIMATE", "TO INVOICE"], [3, 0, 4, "SENT BEFORE", "YOU PACK UP"]],
  screens: [[1, 0, "projects"], [2, 0, "invoice-detail"], [3, 0, "invoices"]],
  taps: [[3, 0.6, 0.5, 0.06]],
  chips: [[1, 1.2, 2, "Hours per job", 0.18, 0.4, -0.05], [1, 2.2, 2, "Budget vs spent", 0.8, 0.54, 0.04], [2, 1.2, 3, "PDF with your logo", 0.2, 0.44, -0.04], [3, 0.6, 4, "$28K collected", 0.8, 0.5, 0.04]],
  poses: [[1, 1.0, 0.7, "push"], [2, 0, 0.7, "left"], [3, 0, 0.7, "right"]],
  endLine: 4, endScreen: "invoices", tagline: "BUILT FOR PLUMBING CREWS",
});
