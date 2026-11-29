import { createAd } from "/phonead/core.js";
export default createAd({
  hook: { line: 0, big: "JOB DONE.", sub: "INVOICE: NOT SENT", icon: "dollar", slams: [[1, 0.4, "DAY 47: STILL UNPAID"]] },
  phoneIn: 2,
  heads: [[2, 0.1, 3, "INVOICE", "FROM THE JOB"], [3, 0, 4, "SENT BEFORE", "THE DRIVEWAY"], [4, 0, 5, "PAID? OVERDUE?", "AT A GLANCE"]],
  screens: [[2, 0, "invoice-detail"], [4, -0.1, "invoices"]],
  taps: [[3, 1.4, 0.5, 0.06]],
  chips: [[3, 0.6, 4, "PDF with your logo", 0.18, 0.4, -0.05], [3, 1.6, 4, "✉ Sent to client", 0.82, 0.54, 0.04], [4, 0.8, 5, "$28K collected", 0.2, 0.4, -0.04], [4, 1.4, 5, "1 overdue", 0.8, 0.56, 0.04]],
  poses: [[3, 0, 0.7, "push"], [4, -0.1, 0.7, "left"]],
  endLine: 5, endScreen: "invoices", tagline: "GET PAID FOR THE WORK YOU DID",
});
