// Reusable "product launch" ad: real Constra screens on a glossy 3D phone, kinetic headlines, feature chips,
// narrator captions and an end card. Each ad is a config + lines.json; every beat is keyed to a voice line,
// so re-recording a line re-times the picture.
//
// cfg = {
//   hook: { kind: "words", line: 0, big: "ZERO BARS", sub: "BASEMENT · LEVEL P2", icon: "nosignal" | "dollar" | "clock" | null }
//   phoneIn: line index the phone flies in on
//   heads:   [[line, offset, untilLine, "LINE ONE", "LINE TWO"], ...]
//   screens: [[line, offset, "time"], ...]           (shared/scr-<name>.png)
//   chips:   [[line, offset, untilLine, "label", fx, fy, rot], ...]
//   poses:   [[line, offset, dur, "center"|"left"|"right"|"push"|"swingL"|"swingR"], ...]
//   taps:    [[line, offset, fx, fy], ...]          (finger tap on the screen, fractions of the screen)
//   offline: [line, untilLine] | null                (saved-on-phone banner)
//   endLine: line index the end card starts on
// }
import * as THREE from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { clamp, lerp, ease, easeOut, easeBack, loadImg } from "/engine.js";
import { bed, sfx, actor, STYLES } from "/stage.js";

const YEL = "#F5C400";
const DISP = "'Barlow Condensed','Arial Narrow',sans-serif", MONO = "'IBM Plex Mono',monospace", SANS = "'IBM Plex Sans', sans-serif";
const rr = (c, x, y, w, h, r) => { c.beginPath(); c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r); c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath(); };

export function createAd(cfg) {
  let R, scene, cam, glc, phone, screenTex, scr, sctx, glare, icon, E_;
  const IMG = {};
  const L = (i) => E_.L(i);
  const at = (line, off = 0) => L(line) + off;
  const endT = () => at(cfg.endLine, -0.2);

  const POSES = (V) => {
    const X = V ? 0 : 0.95, Y = V ? -0.14 : 0;
    return {
      off: { x: X, y: -3.4, z: 0, rx: 0.4, ry: 0.9, rz: 0.2, s: 1 },
      center: { x: X, y: Y, z: 0, rx: 0.06, ry: -0.32, rz: 0.03, s: 1 },
      push: { x: X, y: Y, z: 0.12, rx: 0.02, ry: -0.14, rz: 0, s: 1 },
      left: { x: V ? -0.18 : X, y: Y, z: 0.08, rx: 0.03, ry: 0.3, rz: -0.02, s: 1 },
      right: { x: V ? 0.12 : X, y: Y, z: 0.1, rx: 0.02, ry: -0.26, rz: 0.02, s: 1 },
      swingL: { x: X, y: Y, z: 0.1, rx: 0.04, ry: 0.32, rz: 0, s: 1 },
      swingR: { x: X, y: Y, z: 0.1, rx: 0.04, ry: -0.32, rz: 0, s: 1 },
      tilt: { x: X, y: Y, z: 0, rx: 0.08, ry: -0.08, rz: 0.04, s: 1 },
      end: { x: V ? 0 : -0.95, y: V ? 0.5 : 0.05, z: -0.4, rx: 0.02, ry: -0.18, rz: 0, s: 0.72 },
      top: { x: V ? 0 : -0.95, y: V ? 0.46 : 0.05, z: -0.5, rx: 0.04, ry: 0.2, rz: -0.02, s: 0.62 },
    };
  };
  const keys = (E) => {
    const P = POSES(E.V);
    return [[0, 0.01, P.off], [at(cfg.phoneIn, -0.15), 0.9, P.center],
      ...cfg.poses.map(([l, o, d, n]) => [at(l, o), d, P[n]]),
      [endT(), 0.9, P.end]].sort((a, b) => a[0] - b[0]);
  };
  function pose(t, E) {
    const K = keys(E); let i = 0; for (let k = 0; k < K.length; k++) if (t >= K[k][0]) i = k;
    const [t0, dur, to] = K[i], from = i ? K[i - 1][2] : to, k = i === 1 ? easeBack(clamp((t - t0) / dur)) : ease(clamp((t - t0) / dur));
    const o = {}; for (const key in to) o[key] = lerp(from[key], to[key], k);
    o.vis = t > at(cfg.phoneIn, -0.3); return o;
  }
  const screenTL = () => [[0, cfg.screens[0][2]], ...cfg.screens.map(([l, o, n]) => [at(l, o), n]), [endT(), cfg.endScreen ?? "dashboard"]];

  function drawScreen(t) {
    const TL = screenTL(); let i = 0; for (let k = 0; k < TL.length; k++) if (t >= TL[k][0]) i = k;
    const w = scr.width, h = scr.height, k = easeOut(clamp((t - TL[i][0]) / 0.38));
    sctx.clearRect(0, 0, w, h); sctx.save(); rr(sctx, 0, 0, w, h, 92); sctx.clip(); sctx.fillStyle = "#0a0a0a"; sctx.fillRect(0, 0, w, h);
    if (i > 0 && k < 1 && TL[i - 1][1] !== TL[i][1]) { sctx.drawImage(IMG[TL[i - 1][1]], -k * w * 0.3, 0, w, h); sctx.fillStyle = `rgba(0,0,0,${k * 0.4})`; sctx.fillRect(0, 0, w, h); sctx.drawImage(IMG[TL[i][1]], (1 - k) * w, 0, w, h); }
    else sctx.drawImage(IMG[TL[i][1]], 0, 0, w, h);
    for (const [l, o, fx, fy] of cfg.taps ?? []) { const tap = t - at(l, o); if (tap > 0 && tap < 0.6) { sctx.fillStyle = `rgba(255,255,255,${0.45 * (1 - tap / 0.6)})`; sctx.beginPath(); sctx.arc(w * fx, h * fy, 30 + tap * 160, 0, Math.PI * 2); sctx.fill(); } }
    if (cfg.offline) {
      const [a, b] = cfg.offline, off = clamp((t - at(a)) / 0.3) * (1 - clamp((t - (at(b) - 0.3)) / 0.3));
      if (off > 0) { sctx.fillStyle = `rgba(0,0,0,${0.35 * off})`; sctx.fillRect(0, 0, w, h); sctx.globalAlpha = off; sctx.fillStyle = "#2a2412"; rr(sctx, 40, 130, w - 80, 110, 26); sctx.fill(); sctx.strokeStyle = YEL; sctx.lineWidth = 3; sctx.stroke(); sctx.fillStyle = YEL; sctx.font = `700 34px ${SANS}`; sctx.textBaseline = "middle"; sctx.fillText("Offline · saved on this phone", 80, 170); sctx.fillStyle = "#cfc7a8"; sctx.font = `500 26px ${SANS}`; sctx.fillText("Syncs when the signal comes back", 80, 210); sctx.globalAlpha = 1; }
    }
    sctx.restore(); screenTex.needsUpdate = true;
  }

  function background(c, t, E, u) {
    const { W, H } = E;
    c.fillStyle = "#0c0d0f"; c.fillRect(0, 0, W, H);
    const g = c.createRadialGradient(W / 2, H * 0.48, 0, W / 2, H * 0.48, Math.max(W, H) * 0.7);
    g.addColorStop(0, "rgba(245,196,0,0.16)"); g.addColorStop(0.45, "rgba(245,196,0,0.04)"); g.addColorStop(1, "rgba(0,0,0,0)");
    c.fillStyle = g; c.fillRect(0, 0, W, H);
    c.save(); c.strokeStyle = "rgba(255,255,255,0.035)"; c.lineWidth = 1; const s = 90 * u, o = (t * 12 * u) % s;
    for (let x = -s + o; x < W + s; x += s) { c.beginPath(); c.moveTo(x, 0); c.lineTo(x, H); c.stroke(); }
    for (let y = -s + o; y < H + s; y += s) { c.beginPath(); c.moveTo(0, y); c.lineTo(W, y); c.stroke(); }
    c.restore();
  }

  function drawIcon(c, kind, s, t) {
    c.save(); c.lineCap = "round"; c.lineJoin = "round";
    if (kind === "nosignal") {
      for (let i = 0; i < 4; i++) { c.fillStyle = i < 1 ? YEL : "rgba(255,255,255,0.18)"; rr(c, -s * 0.5 + i * s * 0.27, s * 0.35 - (i + 1) * s * 0.18, s * 0.18, (i + 1) * s * 0.18, s * 0.04); c.fill(); }
      c.strokeStyle = "#ff4d3d"; c.lineWidth = s * 0.08; c.beginPath(); c.moveTo(-s * 0.6, -s * 0.45); c.lineTo(s * 0.6, s * 0.45); c.stroke();
    } else if (kind === "dollar") {
      c.fillStyle = YEL; c.font = `800 ${s * 1.4}px ${DISP}`; c.textAlign = "center"; c.textBaseline = "middle"; c.fillText("$", 0, 0);
    } else if (kind === "pin") {
      c.fillStyle = YEL; c.beginPath(); c.arc(0, -s * 0.15, s * 0.42, Math.PI, 0); c.lineTo(0, s * 0.6); c.closePath(); c.fill(); c.fillStyle = "#0c0d0f"; c.beginPath(); c.arc(0, -s * 0.15, s * 0.16, 0, Math.PI * 2); c.fill();
      c.strokeStyle = "rgba(245,196,0,0.4)"; c.lineWidth = s * 0.04; for (let r = 0; r < 2; r++) { const p = ((t * 0.8 + r * 0.5) % 1); c.globalAlpha = 1 - p; c.beginPath(); c.ellipse(0, s * 0.6, s * (0.3 + p * 0.7), s * (0.1 + p * 0.22), 0, 0, Math.PI * 2); c.stroke(); } c.globalAlpha = 1;
    } else if (kind === "bolt") {
      c.fillStyle = YEL; c.beginPath(); c.moveTo(s * 0.1, -s * 0.7); c.lineTo(-s * 0.4, s * 0.1); c.lineTo(-s * 0.02, s * 0.1); c.lineTo(-s * 0.15, s * 0.7); c.lineTo(s * 0.4, -s * 0.12); c.lineTo(s * 0.02, -s * 0.12); c.closePath(); c.fill();
    }
    c.restore();
  }

  function hook(c, t, E, u) {
    const { W, H, V } = E, hk = cfg.hook; if (!hk) return;
    const a = at(hk.line, -0.1), b = at(cfg.phoneIn, -0.1); if (t > b + 0.7) return;
    const inn = easeBack(clamp((t - a) / 0.45)), out = ease((t - b) / 0.5);
    c.save(); c.globalAlpha = 1 - out; c.translate(W / 2, H * (hk.y ?? 0.42) - out * H * 0.2); c.scale(inn, inn); c.rotate(Math.sin(t * 30) * 0.004 * (1 - clamp((t - a) / 0.4)));
    c.textAlign = "center"; c.textBaseline = "middle";
    if (hk.icon) { c.save(); c.translate(0, -(V ? 330 : 260) * u); drawIcon(c, hk.icon, (V ? 220 : 170) * u, t); c.restore(); }
    c.fillStyle = YEL; c.font = `800 ${(V ? hk.size ?? 260 : (hk.size ?? 260) * 0.8) * u}px ${DISP}`;
    hk.big.split("\n").forEach((ln, i, arr) => c.fillText(ln, 0, (i - (arr.length - 1) / 2) * (V ? hk.size ?? 260 : (hk.size ?? 260) * 0.8) * u * 0.9));
    if (hk.sub) { c.fillStyle = "#ECEAE5"; c.font = `700 ${(V ? 54 : 46) * u}px ${MONO}`; c.letterSpacing = `${12 * u}px`; c.fillText(hk.sub, 0, (V ? 250 : 200) * u + (hk.big.split("\n").length - 1) * 110 * u); c.letterSpacing = "0px"; }
    c.restore();
    // optional second hook beat: a short line of type that slams in under the first
    for (const [l, o, txt] of hk.slams ?? []) {
      const k = t - at(l, o); if (k < 0 || t > b + 0.3) continue;
      const s = easeBack(clamp(k / 0.3)); c.save(); c.globalAlpha = 1 - out; c.translate(W / 2, H * (V ? 0.68 : 0.72)); c.rotate(-0.04); c.scale(s, s);
      c.font = `800 ${(V ? 96 : 80) * u}px ${DISP}`; const w = c.measureText(txt).width + 60 * u; c.fillStyle = "#ff4d3d"; rr(c, -w / 2, -64 * u, w, 128 * u, 14 * u); c.fill();
      c.fillStyle = "#fff"; c.textAlign = "center"; c.textBaseline = "middle"; c.fillText(txt, 0, 4 * u); c.restore();
    }
  }

  function headline(c, t, E, u) {
    const { W, H, V } = E;
    for (const [l, o, until, l1, l2] of cfg.heads) {
      const a = at(l, o), b = at(until, -0.1); const k = t - a; if (k < 0 || t > b + 0.3) continue;
      const inn = easeOut(clamp(k / 0.35)), out = ease((t - b) / 0.3);
      c.save(); c.globalAlpha = inn * (1 - out); c.textAlign = "center"; c.textBaseline = "alphabetic";
      const y = V ? 205 * u : H * 0.2, size = (V ? 150 : 130) * u, cx = V ? W / 2 : W * 0.3;
      c.font = `800 ${size}px ${DISP}`;
      c.fillStyle = "#ECEAE5"; c.fillText(l1, cx, y - (1 - inn) * 40 * u);
      c.fillStyle = YEL; c.fillText(l2, cx, y + size * 0.92 - (1 - inn) * 20 * u);
      c.restore();
    }
  }

  function chips(c, t, E, u) {
    const { W, H, V } = E;
    for (const [l, o, until, label, fx, fy, rot] of cfg.chips) {
      const a = at(l, o), b = at(until, -0.15); const k = t - a; if (k < 0 || t > b + 0.25) continue;
      const s = easeBack(clamp(k / 0.32)) * (1 - ease((t - b) / 0.25));
      const size = (V ? 46 : 40) * u; c.save(); c.font = `700 ${size}px ${SANS}`;
      const w = c.measureText(label).width + size * 1.2, h = size * 1.75;
      const x = clamp(V ? W * fx : W * (0.18 + fx * 0.3), w / 2 + 30 * u, W - w / 2 - 30 * u), y = H * fy + Math.sin(t * 2 + fx * 9) * 6 * u;
      c.translate(x, y); c.rotate(rot); c.scale(s, s);
      c.shadowColor = "rgba(0,0,0,0.5)"; c.shadowBlur = 30 * u; c.shadowOffsetY = 12 * u;
      c.fillStyle = YEL; rr(c, -w / 2, -h / 2, w, h, h / 2); c.fill(); c.shadowColor = "transparent";
      c.fillStyle = "#1A1600"; c.textAlign = "center"; c.textBaseline = "middle"; c.fillText(label, 0, 2 * u);
      c.restore();
    }
  }

  // ── people: illustrated crew who act the skit at the bottom of the frame ──
  let CAST = null;
  function buildCast(E) {
    if (!cfg.cast) return;
    const { W, H, V } = E, gy = V ? H * 0.885 : H * 0.95, off = (fx) => (fx < 0.5 ? -460 : W + 460);
    CAST = Object.entries(cfg.cast.chars).map(([who, d]) => {
      const keys = [{ at: 0, x: off(d.x), y: gy, flip: d.flip, mood: "neutral" }];
      for (const [l1, o1, l2, o2, names] of cfg.cast.scenes) {
        if (!names.includes(who)) continue;
        const a = at(l1, o1), b = at(l2, o2);
        keys.push({ at: a, x: off(d.x), flip: d.flip }, { at: a + 0.6, x: W * d.x }, { at: b, x: W * d.x }, { at: b + 0.6, x: off(d.x) });
      }
      for (const [l, o, w2, extra] of cfg.cast.moods ?? []) if (w2 === who) keys.push({ at: at(l, o), ...extra });
      keys.sort((p, q) => p.at - q.at);
      let cur = { ...keys[0] }; const out = keys.map((k) => (cur = { ...cur, ...k }));
      return { who, ch: d.ch, keys: out };
    });
  }
  function cast(c, t, E, u) {
    if (!CAST) return;
    const st = STYLES[cfg.cast.style ?? "comic"], sc = E.V ? 1.75 : 1.35;
    // a warm floor and a spotlight so the crew stands somewhere
    const on = cfg.cast.scenes.reduce((m, [l1, o1, l2, o2]) => Math.max(m, clamp((t - at(l1, o1)) / 0.5) * (1 - clamp((t - at(l2, o2)) / 0.6))), 0);
    if (on > 0) { const { W, H, V } = E, gy = V ? H * 0.885 : H * 0.95; c.save(); c.globalAlpha = on; const g = c.createLinearGradient(0, gy - 40 * u, 0, H); g.addColorStop(0, "rgba(245,196,0,0.10)"); g.addColorStop(1, "rgba(245,196,0,0)"); c.fillStyle = g; c.fillRect(0, gy - 40 * u, W, H); c.strokeStyle = "rgba(245,196,0,0.35)"; c.lineWidth = 3 * u; c.beginPath(); c.moveTo(0, gy); c.lineTo(W, gy); c.stroke(); c.restore(); }
    for (const a of CAST) actor(c, E, t, a.who, a.ch, st, a.keys, { scale: sc, seed: a.who.length });
  }

  function endCard(c, t, E, u) {
    const { W, H, V } = E, k = t - at(cfg.endLine, 0.2); if (k < 0) return;
    const a = easeOut(clamp(k / 0.5)), cx = V ? W / 2 : W * 0.68, top = V ? H * 0.66 : H * 0.3;
    c.save(); c.globalAlpha = a; c.textAlign = "center"; c.textBaseline = "alphabetic";
    if (icon) { const s = 110 * u * easeBack(clamp(k / 0.5)); c.drawImage(icon, cx - 330 * u - s / 2, top - 30 * u - s / 2, s, s); }
    c.fillStyle = "#fff"; c.font = `800 ${(V ? 170 : 150) * u}px ${DISP}`; c.fillText("CONSTRA", cx + (icon ? 50 * u : 0), top + 30 * u);
    c.fillStyle = YEL; c.font = `800 ${(V ? 64 : 56) * u}px ${DISP}`; c.fillText(cfg.tagline ?? "RUN THE JOB, NOT THE PAPERWORK", cx, top + 110 * u);
    const p = easeBack(clamp((k - 0.5) / 0.45)); c.save(); c.translate(cx, top + 210 * u); c.scale(p, p);
    c.fillStyle = YEL; rr(c, -300 * u, -52 * u, 600 * u, 104 * u, 52 * u); c.fill(); c.fillStyle = "#1A1600"; c.font = `700 ${50 * u}px ${MONO}`; c.textBaseline = "middle"; c.fillText("getconstra.com", 0, 3 * u); c.restore();
    c.globalAlpha = a * clamp((k - 1.0) / 0.4); c.fillStyle = "#cfd0d2"; c.font = `500 ${34 * u}px ${SANS}`; c.textBaseline = "alphabetic";
    c.fillText("Free while we launch", cx, top + 315 * u); c.fillText("Android: Google Play · iPhone: add to home screen", cx, top + 365 * u);
    c.restore();
  }

  return {
    lead: 0.3, endHold: cfg.endHold ?? 3.2, voices: cfg.voices ?? { VO: { gain: 1.1 } }, bedGain: 0.34, duckTo: 0.45, reverb: 0.05,
    async init(E) {
      E_ = E;
      const names = new Set([...cfg.screens.map((s) => s[2]), cfg.endScreen ?? "dashboard"]);
      for (const n of names) IMG[n] = await loadImg(`/assets/scr-${n}.png`);
      icon = await loadImg("/icon.png").catch(() => null);
      glc = document.createElement("canvas"); glc.width = E.W; glc.height = E.H;
      R = new THREE.WebGLRenderer({ canvas: glc, antialias: true, alpha: true, preserveDrawingBuffer: true });
      R.setPixelRatio(1); R.setSize(E.W, E.H, false); R.setClearColor(0x000000, 0);
      R.toneMapping = THREE.ACESFilmicToneMapping; R.outputColorSpace = THREE.SRGBColorSpace;
      scene = new THREE.Scene();
      const pm = new THREE.PMREMGenerator(R); scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture; pm.dispose();
      cam = new THREE.PerspectiveCamera(E.V ? 34 : 26, E.W / E.H, 0.1, 50); cam.position.set(0, 0, E.V ? 3.8 : 4.4);
      const key = new THREE.DirectionalLight("#fff4e0", 2.2); key.position.set(-2, 3, 4); scene.add(key);
      const rim = new THREE.DirectionalLight("#ffd34d", 2.5); rim.position.set(3, 1, -2); scene.add(rim);
      phone = new THREE.Group(); scene.add(phone);
      const W = 0.74, H = 1.56, D = 0.085;
      const body = new THREE.Mesh(new RoundedBoxGeometry(W, H, D, 6, 0.11), new THREE.MeshPhysicalMaterial({ color: cfg.phoneColor ?? "#3a3b40", metalness: 1, roughness: 0.28, clearcoat: 1, clearcoatRoughness: 0.15, envMapIntensity: 1.4 }));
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
      if (cfg.cast && !CAST) buildCast(E);
      background(c, t, E, u);
      hook(c, t, E, u);
      headline(c, t, E, u);
      const p = pose(t, E);
      phone.visible = p.vis;
      if (p.vis) {
        phone.position.set(p.x, p.y + 0.02 * Math.sin(t * 1.3), p.z); phone.rotation.set(p.rx + 0.02 * Math.sin(t * 0.9), p.ry + 0.04 * Math.sin(t * 0.7), p.rz); phone.scale.setScalar(p.s);
        drawScreen(t);
        glare.material.map.offset.x = -phone.rotation.y * 0.9 + 0.2;
        R.render(scene, cam);
        c.save(); const sx = W / 2 + p.x * W * 0.43, sy = H / 2 - p.y * H * 0.39 + (V ? 720 : 470) * u * p.s;
        const sg = c.createRadialGradient(sx, sy, 0, sx, sy, 300 * u * p.s); sg.addColorStop(0, "rgba(0,0,0,0.45)"); sg.addColorStop(1, "rgba(0,0,0,0)");
        c.fillStyle = sg; c.beginPath(); c.ellipse(sx, sy, 320 * u * p.s, 60 * u * p.s, 0, 0, Math.PI * 2); c.fill(); c.restore();
        c.drawImage(glc, 0, 0);
      }
      cast(c, t, E, u);
      chips(c, t, E, u);
      endCard(c, t, E, u);
      if (t < at(cfg.endLine, -0.1)) E.caption(c, t, { y: V ? H * 0.915 : H * 0.9, size: V ? 60 : 48, hi: YEL });
      if (t < 0.35) { c.fillStyle = `rgba(0,0,0,${1 - t / 0.35})`; c.fillRect(0, 0, W, H); }
    },
    audio(h, E) {
      bed(h, E, { bpm: cfg.bpm ?? 116, vol: 0.9, prog: cfg.prog ?? [[220, 277.2, 329.6], [196, 246.9, 293.7], [174.6, 220, 261.6], [196, 246.9, 293.7]], roots: cfg.roots ?? [55, 49, 43.65, 49] });
      if (cfg.hook?.big) sfx.thump(h, at(cfg.hook.line, -0.05));
      for (const [l, o] of cfg.hook?.slams ?? []) sfx.scratch(h, at(l, o));
      sfx.whoosh(h, at(cfg.phoneIn, -0.1), 0.6); sfx.thump(h, at(cfg.phoneIn, 0.45));
      for (const [l, o] of cfg.chips) sfx.pop(h, at(l, o));
      for (const [l, o] of cfg.screens.slice(1)) sfx.whoosh(h, at(l, o) - 0.05, 0.25);
      sfx.whoosh(h, endT(), 0.6); sfx.sparkle(h, at(cfg.endLine, 0.3));
    },
  };
}
