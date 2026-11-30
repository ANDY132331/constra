import { createAd } from "/phonead/core.js";
const CH = {
  Mac: { skin: "#e8b98a", shirt: "#f4f4f4", sleeve: "#f4f4f4", pants: "#1f2a44", hat: "#ffffff", hair: "#3a2519", hairStyle: "short", stache: true, logo: "#F5C400" },
  Dev: { skin: "#a56f4a", shirt: "#444b57", vest: "#ff7a1c", pants: "#5b4a3a", hat: "#ff7a1c", hair: "#1d1410", hairStyle: "short", beard: true, w: 1.1 },
  Jess: { skin: "#f3c9a5", shirt: "#c2336b", pants: "#2b2f3a", vest: "#F5C400", hat: "#F5C400", hair: "#7a3b1d", hairStyle: "ponytail", glove: "#2a2a2d" },
};
export default createAd({
  voices: { Mac: { pan: -0.15 }, Dev: { pan: 0.2 }, Jess: { pan: -0.1 }, VO: { gain: 1.1 } },
  cast: {
    style: "comic",
    chars: { Jess: { ch: CH.Jess, x: 0.24, flip: 1 }, Dev: { ch: CH.Dev, x: 0.76, flip: -1 }, Mac: { ch: CH.Mac, x: 0.24, flip: 1 } },
    scenes: [[0, -0.6, 1, 1.0, ["Jess"]], [0, -0.6, 2, 1.2, ["Dev"]], [2, -0.4, 2, 1.2, ["Mac"]], [5, -0.7, 5, 1.0, ["Dev"]]],
    moods: [
      [0, 0, "Jess", { mood: "angry", prop: "phone", propHand: "R", armR: [1.4, 0.6] }],
      [1, 0, "Dev", { mood: "smug" }], [2, 0, "Mac", { mood: "angry" }], [2, 0.6, "Dev", { mood: "shock", sweat: true }],
      [5, -0.7, "Dev", { mood: "happy", sweat: false }],
    ],
  },
  hook: { line: 0, big: "OUT: 2:04 AM", sub: "DEV · TUESDAY", size: 165, y: 0.3 },
  phoneIn: 3,
  heads: [[3, 0.1, 4, "STILL CLOCKED IN?", "WE'LL NUDGE THEM"], [4, 0, 5, "FIX IT.", "APPROVE IT."]],
  screens: [[3, 0, "time"], [4, 0, "timesheets"]],
  chips: [[3, 1.4, 4, "Still clocked in after 10h", 0.5, 0.62, -0.03], [4, 0.9, 5, "Edited: out 3:30 PM", 0.2, 0.44, -0.04], [4, 1.8, 5, "Approved", 0.8, 0.54, 0.04]],
  poses: [[3, 1.0, 0.7, "push"], [4, 0, 0.7, "left"], [5, -0.5, 0.8, "top"]],
  endLine: 6, endScreen: "timesheets",
});
