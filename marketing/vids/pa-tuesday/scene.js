import { createAd } from "/phonead/core.js";
const CH = {
  Mac: { skin: "#e8b98a", shirt: "#f4f4f4", sleeve: "#f4f4f4", pants: "#1f2a44", hat: "#ffffff", hair: "#3a2519", hairStyle: "short", stache: true, logo: "#F5C400" },
  Dev: { skin: "#a56f4a", shirt: "#444b57", vest: "#ff7a1c", pants: "#5b4a3a", hat: "#ff7a1c", hair: "#1d1410", hairStyle: "short", beard: true, w: 1.1 },
  Jess: { skin: "#f3c9a5", shirt: "#c2336b", pants: "#2b2f3a", vest: "#F5C400", hat: "#F5C400", hair: "#7a3b1d", hairStyle: "ponytail", glove: "#2a2a2d" },
};
export default createAd({
  voices: { Mac: { pan: -0.15 }, Dev: { pan: 0.2 }, Jess: { pan: 0 }, VO: { gain: 1.1 } },
  cast: {
    style: "comic",
    chars: { Mac: { ch: CH.Mac, x: 0.24, flip: 1 }, Dev: { ch: CH.Dev, x: 0.76, flip: -1 }, Jess: { ch: CH.Jess, x: 0.74, flip: -1 } },
    scenes: [[0, -0.6, 3, 0.9, ["Mac"]], [0, -0.6, 3, -0.4, ["Dev"]], [3, -0.3, 3, 0.9, ["Jess"]], [6, -0.7, 7, 1.0, ["Mac", "Dev"]]],
    moods: [
      [0, 0, "Mac", { mood: "neutral", prop: "clipboard", propHand: "R", armR: [1.0, 0.5] }],
      [1, 0, "Dev", { mood: "happy" }], [2, 0, "Mac", { mood: "angry" }], [2, 0.8, "Dev", { mood: "shock", sweat: true }],
      [3, 0, "Jess", { mood: "smug", prop: "phone", propHand: "R", armR: [1.4, 0.6] }],
      [6, 0, "Mac", { mood: "neutral", prop: undefined, armR: undefined }], [6, 0, "Dev", { mood: "neutral", sweat: false }],
      [7, 0, "Dev", { mood: "happy" }], [7, 0.3, "Mac", { mood: "happy" }],
    ],
  },
  hook: { line: 0, big: "TUESDAY?", sub: "HOURS: ???", size: 230, y: 0.3 },
  heads: [[0, -0.3, 3, "PAYROLL DAY", "4:58 PM"], [4, 0.1, 5, "CLOCK IN", "WITH PROOF"], [5, 0, 6, "HOURS ADD", "THEMSELVES UP"]],
  phoneIn: 4,
  screens: [[4, 0, "time"], [5, -0.1, "timesheets"]],
  chips: [[4, 1.1, 5, "📍 GPS verified", 0.16, 0.36, -0.05], [4, 1.9, 5, "📸 Live photo", 0.84, 0.5, 0.04], [5, 0.6, 6, "Overtime ✓", 0.18, 0.44, -0.04], [5, 1.2, 6, "44.3h this week", 0.82, 0.56, 0.04]],
  poses: [[4, 0.9, 0.8, "push"], [5, -0.1, 0.7, "left"], [6, -0.5, 0.8, "top"]],
  endLine: 8, endScreen: "timesheets",
});
