// "4:58 on Friday" - a product-launch style ad for Constra. Real app screens on a glossy 3D phone (three.js),
// big kinetic type behind it, feature chips in front, a narrator with word-by-word captions, an end card.
// Every beat is timed from the voice lines, so re-recording a line re-times the picture.
import * as THREE from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { clamp, lerp, ease, easeOut, easeBack, loadImg } from "/engine.js";
import { bed, sfx } from "/stage.js";

const YEL = "#F5C400", INK = "#151617", PAPER = "#F5F1E6";
const SCREENS = ["dashboard", "time", "crew", "timesheets", "invoices", "daily", "safety"];
const DISP = "'Barlow Condensed','Arial Narrow',sans-serif", MONO = "'IBM Plex Mono',monospace", HAND = "Caveat, cursive";

let R, scene, cam, glc, phone, screenTex, scr, sctx, glare, IMG = {}, icon, E_;
const L = (i) => E_.L(i), LE = (i) => E_.LE(i);

export default {
  lead: 0.3, endHold: 3.2, voices: { VO: { gain: 1.1 } }, bedGain: 0.34, duckTo: 0.45, reverb: 0.05,
  async init(E) {
    E_ = E;
    for (const n of SCREENS) IMG[n] = await loadImg(`/assets/${n}.png`);
    icon = await loadImg("/icon.png").catch(() => null);
    glc = document.createElement("canvas"); glc.width = E.W; glc.height = E.H;
    R = new THREE.WebGLRenderer({ canvas: glc, antialias: true, alpha: true, preserveDrawingBuffer: true });
    R.setPixelRatio(1); R.setSize(E.W, E.H, false); R.setClearColor(0x000000, 0);
    R.toneMapping = THREE.ACESFilmicToneMapping; R.toneMappingExposure = 1.0; R.outputColorSpace = THREE.SRGBColorSpace;
    scene = new THREE.Scene();
    const pm = new THREE.PMREMGenerator(R); scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture; pm.dispose();
    cam = new THREE.PerspectiveCamera(E.V ? 34 : 26, E.W / E.H, 0.1, 50); cam.position.set(0, 0, E.V ? 3.8 : 4.4);
    const key = new THREE.DirectionalLight("#fff4e0", 2.2); key.position.set(-2, 3, 4); scene.add(key);
    const rim = new THREE.DirectionalLight("#ffd34d", 2.5); rim.position.set(3, 1, -2); scene.add(rim);
    // ── the phone: titanium body, black glass, screen with the app on it, a moving glare ──
    phone = new THREE.Group(); scene.add(phone);
    const W = 0.74, H = 1.56, D = 0.085;
    const body = new THREE.Mesh(new RoundedBoxGeometry(W, H, D, 6, 0.11), new THREE.MeshPhysicalMaterial({ color: "#3a3b40", metalness: 1, roughness: 0.28, clearcoat: 1, clearcoatRoughness: 0.15, envMapIntensity: 1.4 }));
    phone.add(body);
    const glass = new THREE.Mesh(new RoundedBoxGeometry(W - 0.018, H - 0.018, 0.004, 6, 0.1), new THREE.MeshPhysicalMaterial({ color: "#050506", roughness: 0.05, metalness: 0.2, clearcoat: 1 }));
    glass.position.z = D / 2 + 0.001; phone.add(glass);
    for (const [y, h] of [[0.36, 0.14], [0.17, 0.14]]) { const b = new THREE.Mesh(new RoundedBoxGeometry(0.012, h, 0.03, 2, 0.005), body.material); b.position.set(-W / 2 - 0.004, y, 0); phone.add(b); }
    const pw = new THREE.Mesh(new RoundedBoxGeometry(0.012, 0.22, 0.03, 2, 0.005), body.material); pw.position.set(W / 2 + 0.004, 0.25, 0); phone.add(pw);
    scr = document.createElement("canvas"); scr.width = 780; scr.height = 1688; sctx = scr.getContext("2d");
    screenTex = new THREE.CanvasTexture(scr); screenTex.colorSpace = THREE.SRGBColorSpace; screenTex.anisotropy = 8;
    const screen = new THREE.Mesh(new THREE.PlaneGeometry(0.69, 0.69 * 1688 / 780), new THREE.MeshBasicMaterial({ map: screenTex, transparent: true, toneMapped: false }));
    screen.position.z = D / 2 + 0.0045; phone.add(screen);
    const gc = document.createElement("canvas"); gc.width = 256; gc.height = 512; const gg = gc.getContext("2d");
    const grad = gg.createLinearGradient(0, 0, 256, 512); grad.addColorStop(0, "rgba(255,255,255,0)"); grad.addColorStop(0.45, "rgba(255,255,255,0)"); grad.addColorStop(0.5, "rgba(255,255,255,0.22)"); grad.addColorStop(0.58, "rgba(255,255,255,0)"); gg.fillStyle = grad; gg.fillRect(0, 0, 256, 512);
    const gt = new THREE.CanvasTexture(gc); gt.wrapS = THREE.RepeatWrapping;
    glare = new THREE.Mesh(new THREE.PlaneGeometry(0.69, 1.49), new THREE.MeshBasicMaterial({ map: gt, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
    glare.position.z = D / 2 + 0.006; phone.add(glare);
  },
  draw(t, c, E) {
    const { W, H, V } = E, u = V ? W / 1080 : H / 1080;
    background(c, t, E, u);
    hook(c, t, E, u);
    headline(c, t, E, u);
    // phone
    const p = pose(t, E);
    phone.visible = p.vis;
    if (p.vis) {
      phone.position.set(p.x, p.y + 0.02 * Math.sin(t * 1.3), p.z); phone.rotation.set(p.rx + 0.02 * Math.sin(t * 0.9), p.ry + 0.04 * Math.sin(t * 0.7), p.rz); phone.scale.setScalar(p.s);
      drawScreen(t);
      glare.material.map.offset.x = -phone.rotation.y * 0.9 + 0.2;
      R.render(scene, cam);
      // soft shadow under the phone
      c.save(); const sx = W / 2 + p.x * W * 0.43, sy = H / 2 - p.y * H * 0.39 + (V ? 720 : 470) * u * p.s;
      const sg = c.createRadialGradient(sx, sy, 0, sx, sy, 300 * u * p.s); sg.addColorStop(0, "rgba(0,0,0,0.45)"); sg.addColorStop(1, "rgba(0,0,0,0)");
      c.fillStyle = sg; c.beginPath(); c.ellipse(sx, sy, 320 * u * p.s, 60 * u * p.s, 0, 0, Math.PI * 2); c.fill(); c.restore();
      c.drawImage(glc, 0, 0);
    }
    chips(c, t, E, u);
    endCard(c, t, E, u);
    if (t < L(9) - 0.1) E.caption(c, t, { y: V ? H * 0.915 : H * 0.9, size: V ? 60 : 48, hi: YEL });
    if (t < 0.35) { c.fillStyle = `rgba(0,0,0,${1 - t / 0.35})`; c.fillRect(0, 0, W, H); }
  },
  audio(h, E) {
    bed(h, E, { bpm: 116, vol: 0.9, prog: [[220, 277.2, 329.6], [196, 246.9, 293.7], [174.6, 220, 261.6], [196, 246.9, 293.7]], roots: [55, 49, 43.65, 49] });
    sfx.thump(h, L(0) - 0.05);
    sfx.scratch(h, L(1) + 0.9);
    sfx.whoosh(h, L(2) - 0.1, 0.6); sfx.thump(h, L(2) + 0.45);
    for (const t of chipTimes()) sfx.pop(h, t);
    sfx.whoosh(h, L(5) - 0.15); sfx.whoosh(h, L(6) - 0.15);
    [0, 0.55, 1.1].forEach((d) => sfx.whoosh(h, L(7) + d, 0.25));
    sfx.whoosh(h, L(9) - 0.2, 0.6); sfx.sparkle(h, L(9) + 0.3);
  },
};

// ───────────────────────── background and hook ─────────────────────────
function background(c, t, E, u) {
  const { W, H } = E;
  c.fillStyle = "#0c0d0f"; c.fillRect(0, 0, W, H);
  const g = c.createRadialGradient(W / 2, H * 0.48, 0, W / 2, H * 0.48, Math.max(W, H) * 0.7);
  g.addColorStop(0, "rgba(245,196,0,0.16)"); g.addColorStop(0.45, "rgba(245,196,0,0.04)"); g.addColorStop(1, "rgba(0,0,0,0)");
  c.fillStyle = g; c.fillRect(0, 0, W, H);
  // faint blueprint grid drifting
  c.save(); c.strokeStyle = "rgba(255,255,255,0.035)"; c.lineWidth = 1; const s = 90 * u, o = (t * 12 * u) % s;
  for (let x = -s + o; x < W + s; x += s) { c.beginPath(); c.moveTo(x, 0); c.lineTo(x, H); c.stroke(); }
  for (let y = -s + o; y < H + s; y += s) { c.beginPath(); c.moveTo(0, y); c.lineTo(W, y); c.stroke(); }
  c.restore();
}

function hook(c, t, E, u) {
  const { W, H, V } = E; if (t > L(2) + 1) return;
  const out = ease((t - (L(2) - 0.1)) / 0.6);
  // 4:58 clock
  const cin = easeBack(clamp((t - L(0) + 0.1) / 0.45)), up = ease((t - L(1)) / 0.5);
  c.save(); c.globalAlpha = (1 - out) * (1 - ease((t - L(1) - 0.25) / 0.3)); c.translate(W / 2, lerp(H * 0.42, H * 0.12, up)); c.scale(cin * lerp(1, 0.42, up), cin * lerp(1, 0.42, up));
  c.textAlign = "center"; c.textBaseline = "middle"; c.fillStyle = YEL; c.font = `800 ${V ? 400 : 330}px ${DISP}`;
  const colon = Math.floor(t * 2) % 2 ? " " : ":"; c.fillText(`4${colon}58`, 0, 0);
  c.fillStyle = "#ECEAE5"; c.font = `700 ${V ? 64 : 54}px ${MONO}`; c.letterSpacing = "18px"; c.fillText("FRIDAY · PM", 0, (V ? 230 : 200)); c.letterSpacing = "0px";
  c.restore();
  // the paper timesheet nobody can read
  const pin = easeBack(clamp((t - L(1) - 0.15) / 0.5));
  if (pin > 0) {
    c.save(); const fly = out; c.globalAlpha = 1 - fly * 0.9;
    c.translate(W / 2 + fly * W * 0.6, H * (V ? 0.53 : 0.58) - fly * H * 0.3); c.rotate(-0.06 + fly * 1.2); c.scale(pin * (1 - fly * 0.6), pin * (1 - fly * 0.6));
    const pw = (V ? 760 : 620) * u, ph = (V ? 900 : 640) * u;
    c.shadowColor = "rgba(0,0,0,0.55)"; c.shadowBlur = 50 * u; c.shadowOffsetY = 24 * u; c.fillStyle = PAPER; c.fillRect(-pw / 2, -ph / 2, pw, ph); c.shadowColor = "transparent";
    c.strokeStyle = "rgba(40,90,160,0.25)"; c.lineWidth = 2 * u; for (let y = -ph / 2 + 120 * u; y < ph / 2; y += 70 * u) { c.beginPath(); c.moveTo(-pw / 2, y); c.lineTo(pw / 2, y); c.stroke(); }
    c.strokeStyle = "rgba(200,40,40,0.35)"; c.beginPath(); c.moveTo(-pw / 2 + 90 * u, -ph / 2); c.lineTo(-pw / 2 + 90 * u, ph / 2); c.stroke();
    c.fillStyle = "#2b2b33"; c.font = `700 ${58 * u}px ${HAND}`; c.textAlign = "left"; c.fillText("HOURS — week of ???", -pw / 2 + 110 * u, -ph / 2 + 90 * u);
    const rows = [["Mon", "Marco 8h  Dev 8h"], ["Tue", "Marco ??  Dev 9h? 7h?"], ["Wed", "Jen 8.5  (rain?)"], ["Thu", "Sam ... ask Marco"]];
    rows.forEach(([d, txt], i) => { const y = -ph / 2 + (190 + i * 140) * u; const k = clamp((t - L(1) - 0.3 - i * 0.18) / 0.25); if (k <= 0) return; c.globalAlpha = (1 - fly * 0.9) * k; c.fillText(d, -pw / 2 + 110 * u, y); c.fillText(txt, -pw / 2 + 220 * u, y); });
    c.globalAlpha = 1 - fly * 0.9;
    // coffee ring and the red circle around Tuesday
    c.strokeStyle = "rgba(120,70,30,0.35)"; c.lineWidth = 10 * u; c.beginPath(); c.arc(pw * 0.28, ph * 0.28, 90 * u, 0.3, 5.9); c.stroke();
    const k2 = clamp((t - L(1) - 1.2) / 0.4);
    if (k2 > 0) { c.strokeStyle = "#d22"; c.lineWidth = 9 * u; c.beginPath(); c.ellipse(-pw / 2 + 360 * u, -ph / 2 + 320 * u, 300 * u, 70 * u, -0.05, 0, Math.PI * 2 * k2); c.stroke(); }
    c.restore();
  }
}

// ───────────────────────── big words behind the phone ─────────────────────────
const HEADS = () => [
  [L(1) + 0.6, L(2) - 0.2, "WHO WORKED", "TUESDAY?"],
  [L(2) + 0.1, L(3) - 0.1, "MEET", "CONSTRA"],
  [L(3), L(5) - 0.1, "CLOCK IN", "WITH PROOF"],
  [L(5), L(6) - 0.1, "HOURS ADD", "THEMSELVES UP"],
  [L(6), L(7) - 0.1, "PAYROLL IN", "ONE TAP"],
  [L(7), L(8) - 0.1, "ONE APP.", "THE WHOLE JOB."],
  [L(8), L(9) - 0.2, "NO SIGNAL?", "NO PROBLEM."],
];
function headline(c, t, E, u) {
  const { W, H, V } = E;
  for (const [a, b, l1, l2] of HEADS()) {
    const k = t - a; if (k < 0 || t > b + 0.3) continue;
    const inn = easeOut(clamp(k / 0.35)), out = ease((t - b) / 0.3);
    c.save(); c.globalAlpha = inn * (1 - out); c.textAlign = "center"; c.textBaseline = "alphabetic";
    const y = V ? 205 * u : H * 0.2, size = (V ? 150 : 130) * u;
    c.font = `800 ${size}px ${DISP}`;
    c.fillStyle = "#ECEAE5"; c.fillText(l1, W / 2, y - (1 - inn) * 40 * u);
    c.fillStyle = YEL; c.fillText(l2, W / 2, y + size * 0.92 - (1 - inn) * 20 * u);
    c.restore();
  }
}

// ───────────────────────── phone pose and screen ─────────────────────────
function keys(E) {
  const V = E.V, X = V ? 0 : 0.95;
  return [
    [0, 0.01, { x: X, y: -3.4, z: 0, rx: 0.4, ry: 0.9, rz: 0.2, s: 1 }],
    [L(2) - 0.15, 0.9, { x: X, y: V ? -0.1 : 0, z: 0, rx: 0.06, ry: -0.32, rz: 0.03, s: 1 }],
    [L(3) - 0.1, 0.8, { x: X, y: V ? -0.1 : 0, z: 0.12, rx: 0.02, ry: -0.14, rz: 0, s: 1 }],
    [L(5) - 0.15, 0.7, { x: V ? -0.18 : X, y: V ? -0.1 : 0, z: 0.08, rx: 0.03, ry: 0.3, rz: -0.02, s: 1 }],
    [L(6) - 0.15, 0.7, { x: V ? 0.12 : X, y: V ? -0.1 : 0, z: 0.1, rx: 0.02, ry: -0.26, rz: 0.02, s: 1 }],
    [L(7), 0.4, { x: X, y: V ? -0.1 : 0, z: 0.1, rx: 0.04, ry: 0.32, rz: 0, s: 1 }],
    [L(7) + 0.6, 0.4, { x: X, y: V ? -0.1 : 0, z: 0.1, rx: 0.04, ry: -0.32, rz: 0, s: 1 }],
    [L(7) + 1.2, 0.4, { x: X, y: V ? -0.1 : 0, z: 0.1, rx: 0.04, ry: 0.28, rz: 0, s: 1 }],
    [L(8) - 0.1, 0.7, { x: X, y: V ? -0.1 : 0, z: 0, rx: 0.08, ry: -0.08, rz: 0.04, s: 1 }],
    [L(9) - 0.2, 0.9, { x: V ? 0 : -0.95, y: V ? 0.5 : 0.05, z: -0.4, rx: 0.02, ry: -0.18, rz: 0, s: 0.72 }],
  ];
}
function pose(t, E) {
  const K = keys(E); let i = 0; for (let k = 0; k < K.length; k++) if (t >= K[k][0]) i = k;
  const [t0, dur, to] = K[i], from = i ? K[i - 1][2] : to, k = i === 1 ? easeBack(clamp((t - t0) / dur)) : ease(clamp((t - t0) / dur));
  const o = {}; for (const key in to) o[key] = lerp(from[key], to[key], k);
  o.vis = t > L(2) - 0.3; return o;
}
const SCREEN_TL = () => [[0, "dashboard"], [L(3) - 0.1, "time"], [L(5) - 0.1, "crew"], [L(6) - 0.1, "timesheets"], [L(7) - 0.05, "invoices"], [L(7) + 0.55, "daily"], [L(7) + 1.1, "safety"], [L(9) - 0.2, "dashboard"]];
function drawScreen(t) {
  const TL = SCREEN_TL(); let i = 0; for (let k = 0; k < TL.length; k++) if (t >= TL[k][0]) i = k;
  const w = scr.width, h = scr.height, k = easeOut(clamp((t - TL[i][0]) / 0.38));
  sctx.clearRect(0, 0, w, h); sctx.save(); rr(sctx, 0, 0, w, h, 92); sctx.clip(); sctx.fillStyle = "#0a0a0a"; sctx.fillRect(0, 0, w, h);
  if (i > 0 && k < 1) { sctx.drawImage(IMG[TL[i - 1][1]], -k * w * 0.3, 0, w, h); sctx.fillStyle = `rgba(0,0,0,${k * 0.4})`; sctx.fillRect(0, 0, w, h); }
  sctx.drawImage(IMG[TL[i][1]], (1 - k) * w * (i > 0 ? 1 : 0), 0, w, h);
  // finger tap on "Download PDF"
  const tap = t - (L(6) + 0.9);
  if (tap > 0 && tap < 0.6) { sctx.fillStyle = `rgba(255,255,255,${0.45 * (1 - tap / 0.6)})`; sctx.beginPath(); sctx.arc(w * 0.5, h * 0.305, 30 + tap * 160, 0, Math.PI * 2); sctx.fill(); }
  // no signal: dim the status, show the saved-on-phone banner
  const off = clamp((t - L(8)) / 0.3) * (1 - clamp((t - (L(9) - 0.3)) / 0.3));
  if (off > 0) { sctx.fillStyle = `rgba(0,0,0,${0.35 * off})`; sctx.fillRect(0, 0, w, h); sctx.globalAlpha = off; sctx.fillStyle = "#2a2412"; rr(sctx, 40, 130, w - 80, 110, 26); sctx.fill(); sctx.strokeStyle = YEL; sctx.lineWidth = 3; sctx.stroke(); sctx.fillStyle = YEL; sctx.font = "700 34px 'IBM Plex Sans', sans-serif"; sctx.textBaseline = "middle"; sctx.fillText("Offline · saved on this phone", 80, 170); sctx.fillStyle = "#cfc7a8"; sctx.font = "500 26px 'IBM Plex Sans', sans-serif"; sctx.fillText("Syncs when the signal comes back", 80, 210); sctx.globalAlpha = 1; }
  sctx.restore(); screenTex.needsUpdate = true;
}
function rr(c, x, y, w, h, r) { c.beginPath(); c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r); c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath(); }

// ───────────────────────── chips in front ─────────────────────────
const CHIPS = () => [
  [L(3) + 0.9, L(5) - 0.15, "📍 GPS verified", 0.16, 0.36, -0.05],
  [L(3) + 1.6, L(5) - 0.15, "📸 Photo on every punch", 0.84, 0.5, 0.04],
  [L(4) + 0.3, L(5) - 0.15, "4 on site right now", 0.2, 0.64, -0.03],
  [L(5) + 0.4, L(6) - 0.15, "8h 12m today", 0.8, 0.4, 0.04],
  [L(5) + 0.8, L(6) - 0.15, "44.3h this week", 0.78, 0.56, -0.04],
  [L(6) + 1.1, L(7) - 0.1, "PDF", 0.16, 0.42, -0.06],
  [L(6) + 1.35, L(7) - 0.1, "Excel", 0.84, 0.47, 0.05],
  [L(6) + 1.6, L(7) - 0.1, "Gusto · QuickBooks", 0.24, 0.6, 0.03],
];
const chipTimes = () => CHIPS().map((x) => x[0]);
function chips(c, t, E, u) {
  const { W, H, V } = E;
  for (const [a, b, label, fx, fy, rot] of CHIPS()) {
    const k = t - a; if (k < 0 || t > b + 0.25) continue;
    const s = easeBack(clamp(k / 0.32)) * (1 - ease((t - b) / 0.25));
    let x = V ? W * fx : W * (0.18 + fx * 0.3); const y = H * fy + Math.sin(t * 2 + fx * 9) * 6 * u;
    c.save(); c.translate(x, y); c.rotate(rot); c.scale(s, s);
    const size = (V ? 46 : 40) * u; c.font = `700 ${size}px 'IBM Plex Sans', sans-serif`; const w = c.measureText(label).width + size * 1.2, h = size * 1.75; x = clamp(x, w / 2 + 30 * u, W - w / 2 - 30 * u); c.setTransform(1, 0, 0, 1, 0, 0); c.translate(x, y); c.rotate(rot); c.scale(s, s);
    c.shadowColor = "rgba(0,0,0,0.5)"; c.shadowBlur = 30 * u; c.shadowOffsetY = 12 * u;
    c.fillStyle = YEL; rr(c, -w / 2, -h / 2, w, h, h / 2); c.fill(); c.shadowColor = "transparent";
    c.fillStyle = "#1A1600"; c.textAlign = "center"; c.textBaseline = "middle"; c.fillText(label, 0, 2 * u);
    c.restore();
  }
}

// ───────────────────────── end card ─────────────────────────
function endCard(c, t, E, u) {
  const { W, H, V } = E, k = t - L(9) - 0.2; if (k < 0) return;
  const a = easeOut(clamp(k / 0.5)), cx = V ? W / 2 : W * 0.68, top = V ? H * 0.66 : H * 0.3;
  c.save(); c.globalAlpha = a; c.textAlign = "center"; c.textBaseline = "alphabetic";
  if (icon) { const s = 110 * u * easeBack(clamp(k / 0.5)); c.drawImage(icon, cx - 330 * u - s / 2, top - 30 * u - s / 2, s, s); }
  c.fillStyle = "#fff"; c.font = `800 ${(V ? 170 : 150) * u}px ${DISP}`; c.fillText("CONSTRA", cx + (icon ? 50 * u : 0), top + 30 * u);
  c.fillStyle = YEL; c.font = `800 ${(V ? 64 : 56) * u}px ${DISP}`; c.fillText("RUN THE JOB, NOT THE PAPERWORK", cx, top + 110 * u);
  const p = easeBack(clamp((k - 0.5) / 0.45)); c.save(); c.translate(cx, top + 210 * u); c.scale(p, p);
  c.fillStyle = YEL; rr(c, -300 * u, -52 * u, 600 * u, 104 * u, 52 * u); c.fill(); c.fillStyle = "#1A1600"; c.font = `700 ${50 * u}px ${MONO}`; c.textBaseline = "middle"; c.fillText("getconstra.com", 0, 3 * u); c.restore();
  c.globalAlpha = a * clamp((k - 1.0) / 0.4); c.fillStyle = "#cfd0d2"; c.font = `500 ${34 * u}px 'IBM Plex Sans', sans-serif`; c.textBaseline = "alphabetic";
  c.fillText("Free while we launch", cx, top + 315 * u); c.fillText("Android: Google Play · iPhone: add to home screen", cx, top + 365 * u);
  c.restore();
}
