#!/usr/bin/env node
/*
 * Generates the README diagrams (docs/*.svg) with the same curve code as the
 * plugin, so every curve shown is one metapath actually computes.
 *   node docs/diagrams.js
 */
const fs = require("fs");
const path = require("path");
eval(fs.readFileSync(path.join(__dirname, "..", "hobby.jsx"), "utf8"));

const OUT = __dirname;
const SANS = "Helvetica, Arial, sans-serif";
const SERIF = "Georgia, 'Times New Roman', serif";
const C = {
  curve: "#1f1f1f", chord: "#9a9a9a", theta: "#a8843c", phi: "#2f6fb5",
  psi: "#c8443a", handle: "#2f6fb5", text: "#333", soft: "#777",
  t: ["#2f6fb5", "#1f1f1f", "#a8843c", "#c8443a"],
};
const DEG = Math.PI / 180;
const n2 = (v) => v.toFixed(1);
const P = (z) => n2(z.re) + " " + n2(z.im);

function svgDoc(w, h, body) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">\n` +
    `<rect width="${w}" height="${h}" rx="10" fill="#ffffff"/>\n${body}</svg>\n`;
}
const line = (a, b, col, w = 1.5, dash = "") =>
  `<line x1="${n2(a.re)}" y1="${n2(a.im)}" x2="${n2(b.re)}" y2="${n2(b.im)}" stroke="${col}" stroke-width="${w}"${dash ? ` stroke-dasharray="${dash}"` : ""}/>\n`;
const dot = (z, col = C.curve, r = 4.5) => `<circle cx="${n2(z.re)}" cy="${n2(z.im)}" r="${r}" fill="${col}"/>\n`;
const square = (z, col = C.handle, s = 7) =>
  `<rect x="${n2(z.re - s / 2)}" y="${n2(z.im - s / 2)}" width="${s}" height="${s}" fill="${col}"/>\n`;
/* text with simple math: x_{sub} and Greek letters, italic serif for math */
function mtext(x, y, s, opts = {}) {
  const size = opts.size || 17, col = opts.col || C.text, anchor = opts.anchor || "middle";
  const parts = [], sh = Math.round(size * 0.3);
  const re = /([^_]+?)(?:_\{([^}]*)\}|_(\w)|$)/g;
  let m, lowered = false;
  while ((m = re.exec(s)) && m[0] !== "") {
    parts.push(`<tspan${lowered ? ` dy="${-sh}"` : ""}>${m[1]}</tspan>`);
    lowered = false;
    const sub = m[2] || m[3];
    if (sub) { parts.push(`<tspan font-size="${Math.round(size * 0.68)}" dy="${sh}">${sub}</tspan>`); lowered = true; }
  }
  const fam = opts.sans ? SANS : SERIF;
  const style = opts.sans ? "" : ' font-style="italic"';
  return `<text x="${n2(x)}" y="${n2(y)}" font-family="${fam}" font-size="${size}"${style} fill="${col}" text-anchor="${anchor}">${parts.join("")}</text>\n`;
}
const label = (x, y, s, opts = {}) => mtext(x, y, s, Object.assign({ sans: true, size: 14, col: C.soft }, opts));
/* circular arc at c from angle a0 to a1 (screen angles, y down) */
function arc(c, r, a0, a1, col, w = 1.6) {
  const d = wrapAngle(a1 - a0);
  const p0 = cadd(c, cpolar(r, a0)), p1 = cadd(c, cpolar(r, a0 + d));
  return `<path d="M${P(p0)} A${r} ${r} 0 ${Math.abs(d) > Math.PI ? 1 : 0} ${d > 0 ? 1 : 0} ${P(p1)}" fill="none" stroke="${col}" stroke-width="${w}"/>\n`;
}
function curvePath(res, col = C.curve, w = 2.2, extra = "") {
  const N = res.nodes.length, segs = res.closed ? N : N - 1;
  let d = "M" + P(res.nodes[0].z);
  for (let k = 0; k < segs; k++) {
    const k1 = (k + 1) % N;
    d += ` C${P(res.out[k])} ${P(res.inn[k1])} ${P(res.nodes[k1].z)}`;
  }
  if (res.closed) d += " Z";
  return `<path d="${d}" fill="none" stroke="${col}" stroke-width="${w}"${extra}/>\n`;
}
const free = (pts) => pts.map(([x, y]) => node(cx(x, y), null, null, false));
const OPTS = { tension: 1, atleast: false, curl: 1 };
const write = (name, svg) => { fs.writeFileSync(path.join(OUT, name), svg); console.log("wrote docs/" + name); };

/* ---------- 1. notation: chords, psi, theta, phi ---------- */
{
  const pts = [[90, 330], [330, 150], [610, 270]];
  const res = metapath(free(pts), false, OPTS);
  const [z0, z1, z2] = res.nodes.map((n) => n.z);
  const a1 = carg(csub(z1, z0)), a2 = carg(csub(z2, z1));
  const at = carg(csub(res.out[1], z1));          /* tangent direction at z_k */
  let b = "";
  b += line(z0, z1, C.chord, 1.5, "6 5") + line(z1, z2, C.chord, 1.5, "6 5");
  b += line(z1, cadd(z1, cpolar(170, a1)), C.chord, 1.2, "2 4");           /* extension of d_{k-1} */
  b += line(cadd(z1, cpolar(-150, at)), cadd(z1, cpolar(170, at)), C.theta, 1.3, "8 4");
  b += curvePath(res);
  b += arc(z1, 120, a1, a2, C.psi) + arc(z1, 70, a1, at, C.phi) + arc(z1, 70, at, a2, C.theta);
  const mid = (r, x0, x1, s, col) => {
    const m = x0 + wrapAngle(x1 - x0) / 2, p = cadd(z1, cpolar(r, m));
    return mtext(p.re, p.im + 6, s, { col });
  };
  const pl = cadd(z1, cpolar(142, a2 - 0.16));
  b += mtext(pl.re + 6, pl.im + 8, "ψ_k", { col: C.psi }) + mid(88, a1, at, "φ_k", C.phi) + mid(88, at, a2, "θ_k", C.theta);
  b += [z0, z1, z2].map((z) => dot(z)).join("");
  b += mtext(z0.re - 4, z0.im + 30, "z_{k−1}") + mtext(z1.re - 10, z1.im - 18, "z_k") + mtext(z2.re + 10, z2.im + 30, "z_{k+1}");
  const m01 = cadd(z0, cpolar(cabs(csub(z1, z0)) / 2, a1)), m12 = cadd(z1, cpolar(cabs(csub(z2, z1)) / 2, a2));
  b += mtext(m01.re + 26, m01.im + 22, "d_{k−1}", { col: C.soft }) + mtext(m12.re - 6, m12.im + 30, "d_k", { col: C.soft });
  const tEnd = cadd(z1, cpolar(170, at));
  b += label(tEnd.re - 30, tEnd.im - 12, "tangent at z_k", { col: C.theta, anchor: "start" });
  b += label(30, 395, "θ + φ + ψ = 0 at every smooth point:  the tangent splits the turn ψ into θ and φ", { anchor: "start" });
  write("notation.svg", svgDoc(700, 415, b));
}

/* ---------- 2. one Bézier segment: handles from theta, phi ---------- */
{
  const z0 = cx(90, 200), z1 = cx(600, 200), l = 510;
  const th = 38 * DEG, ph = 26 * DEG;
  const rho = velocity(th, ph, 1), sig = velocity(ph, th, 1);
  const u = cadd(z0, cpolar(rho * l, -th)), v = cadd(z1, cpolar(sig * l, Math.PI + ph));
  let b = "";
  b += line(z0, z1, C.chord, 1.5, "6 5");
  b += line(z0, u, C.handle, 1.6) + line(z1, v, C.handle, 1.6);
  b += `<path d="M${P(z0)} C${P(u)} ${P(v)} ${P(z1)}" fill="none" stroke="${C.curve}" stroke-width="2.4"/>\n`;
  b += arc(z0, 62, 0, -th, C.theta) + arc(z1, 62, Math.PI, Math.PI + ph, C.phi);
  b += mtext(z0.re + 80, z0.im - 18, "θ_k", { col: C.theta }) + mtext(z1.re - 82, z1.im - 10, "φ_{k+1}", { col: C.phi });
  b += square(u) + square(v) + dot(z0) + dot(z1);
  b += mtext(z0.re, z0.im + 30, "z_k") + mtext(z1.re, z1.im + 30, "z_{k+1}");
  b += mtext(u.re - 6, u.im - 14, "u_k", { col: C.handle }) + mtext(v.re + 8, v.im - 14, "v_{k+1}", { col: C.handle });
  const hu = cadd(z0, cpolar(rho * l / 2, -th)), hv = cadd(z1, cpolar(sig * l / 2, Math.PI + ph));
  b += mtext(hu.re - 44, hu.im - 2, "ρ_k ℓ_k", { col: C.handle, size: 15 });
  b += mtext(hv.re + 44, hv.im + 6, "σ_{k+1} ℓ_k", { col: C.handle, size: 15 });
  b += mtext(345, 230, "d_k ,   ℓ_k = |d_k|", { col: C.soft, size: 15 });
  b += label(345, 272, `θ = 38°, φ = 26°, tension 1:  ρ = f(θ, φ) = ${rho.toFixed(3)},  σ = f(φ, θ) = ${sig.toFixed(3)}`);
  write("bezier.svg", svgDoc(690, 295, b));
}

/* ---------- 3. what the Pen tool handles mean ---------- */
{
  const W = 230, pts = [[28, 170], [115, 75], [202, 170]];
  const panels = [
    { title: "click", sub: "free point", mk: (B) => node(B, null, null, false), handles: [] },
    { title: "drag", sub: "fixed direction", mk: (B) => node(B, 14 * DEG, 14 * DEG, false),
      handles: [[-34, 14], [34, 14]] },
    { title: "Alt-drag a handle", sub: "corner, both sides fixed", mk: (B) => node(B, -10 * DEG, 75 * DEG, true),
      handles: [[-34, -10], [34, 75]] },
    { title: "one handle", sub: "corner, other side free", mk: (B) => node(B, null, 10 * DEG, true),
      handles: [[34, 10]] },
  ];
  let b = "";
  panels.forEach((p, i) => {
    const ox = 15 + i * W, sh = (x, y) => cx(ox + x, y);
    const A = sh(...pts[0]), B = sh(...pts[1]), Cc = sh(...pts[2]);
    const res = metapath([node(A, null, null, false), p.mk(B), node(Cc, null, null, false)], false, OPTS);
    if (i > 0) b += line(cx(ox - 2, 40), cx(ox - 2, 210), "#e3e3e3", 1);
    b += line(A, B, C.chord, 1, "4 4") + line(B, Cc, C.chord, 1, "4 4");
    b += curvePath(res);
    for (const [len, deg] of p.handles) {
      const hpt = cadd(B, cpolar(len, deg * DEG));
      b += line(B, hpt, C.handle, 1.6) + dot(hpt, C.handle, 3.5);
    }
    b += square(A, C.curve) + square(B, C.curve) + square(Cc, C.curve);
    b += label(ox + 115, 238, p.title, { col: C.text, size: 15 });
    b += label(ox + 115, 258, p.sub);
  });
  b += label(20, 26, "Pen tool input (blue handles) and the curve metapath builds through the same three points", { anchor: "start" });
  write("pen.svg", svgDoc(950, 278, b));
}

/* ---------- 4. tension ---------- */
{
  const pts = [[150, 110], [360, 70], [470, 210], [300, 330], [110, 270]];
  const ts = [0.75, 1, 1.5, 3];
  let b = `<polygon points="${pts.map((p) => p.join(",")).join(" ")}" fill="none" stroke="${C.chord}" stroke-dasharray="5 5"/>\n`;
  ts.forEach((t, i) => { b += curvePath(metapath(free(pts), true, { tension: t, atleast: false, curl: 1 }), C.t[i], 2.2); });
  b += pts.map(([x, y]) => dot(cx(x, y))).join("");
  ts.forEach((t, i) => {
    b += line(cx(540, 110 + i * 28), cx(575, 110 + i * 28), C.t[i], 3);
    b += label(585, 115 + i * 28, "tension " + t, { anchor: "start", col: C.text });
  });
  b += label(540, 250, "Higher tension pulls the", { anchor: "start" }) + label(540, 268, "curve toward the polygon.", { anchor: "start" });
  write("tension.svg", svgDoc(720, 380, b));
}

/* ---------- 5. end curl ---------- */
{
  const pts = [[150, 350], [290, 170], [450, 310], [590, 150]];
  const curls = [0, 1, 2, 4];
  let b = `<polyline points="${pts.map((p) => p.join(",")).join(" ")}" fill="none" stroke="${C.chord}" stroke-dasharray="5 5"/>\n`;
  curls.forEach((g, i) => { b += curvePath(metapath(free(pts), false, { tension: 1, atleast: false, curl: g }), C.t[i], 2.2); });
  b += pts.map(([x, y]) => dot(cx(x, y))).join("");
  curls.forEach((g, i) => {
    b += line(cx(30, 30 + i * 24), cx(62, 30 + i * 24), C.t[i], 3);
    b += label(70, 35 + i * 24, "end curl " + g, { anchor: "start", col: C.text });
  });
  b += label(30, 435, "Curl changes only the free ends; the middle segment barely moves.", { anchor: "start" });
  write("curl.svg", svgDoc(740, 455, b));
}

/* ---------- 6. no bulges: the triangle bound ---------- */
{
  const z0 = cx(80, 250), z1 = cx(560, 250), l = 480;
  const th = 62 * DEG, ph = 18 * DEG;
  const d = cx(l, 0);
  const plain = { tension: 0.75, atleast: false, curl: 1 }, bound = { tension: 0.75, atleast: true, curl: 1 };
  const seg = (o) => {
    const v = segmentVelocities(th, ph, o);
    return [cadd(z0, cpolar(v.rr * l, -th)), cadd(z1, cpolar(v.ss * l, Math.PI + ph))];
  };
  /* tangent lines meet at Pk: law of sines */
  const Pk = cadd(z0, cpolar(l * Math.sin(ph) / Math.sin(th + ph), -th));
  let b = `<polygon points="${P(z0)} ${P(Pk)} ${P(z1)}" fill="#f4ecdc" stroke="${C.theta}" stroke-width="1" stroke-dasharray="4 4"/>\n`;
  const [u1, v1] = seg(plain), [u2, v2] = seg(bound);
  b += `<path d="M${P(z0)} C${P(u1)} ${P(v1)} ${P(z1)}" fill="none" stroke="${C.psi}" stroke-width="2"/>\n`;
  b += `<path d="M${P(z0)} C${P(u2)} ${P(v2)} ${P(z1)}" fill="none" stroke="${C.curve}" stroke-width="2.4"/>\n`;
  b += line(z0, u1, C.psi, 1.2, "3 3") + line(z1, v1, C.psi, 1.2, "3 3") + square(u1, C.psi, 6) + square(v1, C.psi, 6);
  b += line(z0, u2, C.handle, 1.6) + line(z1, v2, C.handle, 1.6) + square(u2) + square(v2);
  b += dot(z0) + dot(z1) + dot(Pk, C.theta, 4);
  b += mtext(z0.re, z0.im + 28, "z_k") + mtext(z1.re, z1.im + 28, "z_{k+1}") + mtext(Pk.re - 22, Pk.im + 4, "P", { col: C.theta, anchor: "start" });
  b += arc(z0, 48, 0, -th, C.theta) + arc(z1, 60, Math.PI, Math.PI + ph, C.phi);
  b += mtext(z0.re + 60, z0.im - 12, "θ", { col: C.theta }) + mtext(z1.re - 78, z1.im - 6, "φ", { col: C.phi });
  b += line(cx(620, 80), cx(655, 80), C.psi, 2.5) + label(663, 85, "tension 0.75: handles", { anchor: "start", col: C.text });
  b += label(663, 103, "reach past P, the curve", { anchor: "start" }) + label(663, 121, "leaves the triangle", { anchor: "start" });
  b += line(cx(620, 160), cx(655, 160), C.curve, 2.5) + label(663, 165, "No bulges: handles cut", { anchor: "start", col: C.text });
  b += label(663, 183, "at P, the curve stays", { anchor: "start" }) + label(663, 201, "inside", { anchor: "start" });
  write("nobulges.svg", svgDoc(860, 290, b));
}

/* ---------- 7. matrix shapes ---------- */
{
  const N = 7, cell = 24;
  const grid = (ox, oy, filled, title, sub) => {
    let s = "";
    for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) {
      const f = filled(i, j);
      s += `<rect x="${ox + j * cell}" y="${oy + i * cell}" width="${cell - 2}" height="${cell - 2}" rx="3" fill="${f || "#f1f1f1"}"/>\n`;
    }
    s += label(ox + N * cell / 2, oy - 28, title, { col: C.text, size: 15 }) + label(ox + N * cell / 2, oy - 10, sub);
    return s;
  };
  const band = (i, j) => Math.abs(i - j) <= 1;
  let b = grid(50, 70, (i, j) => {
    if (!band(i, j)) return null;
    if (i === 0 || i === N - 1) return C.theta;
    return C.handle;
  }, "open run: tridiagonal", "first and last rows: end conditions");
  b += grid(330, 70, (i, j) => {
    if ((i === 0 && j === N - 1) || (i === N - 1 && j === 0)) return C.psi;
    return band(i, j) ? C.handle : null;
  }, "closed path: cyclic", "two corner entries wrap around");
  b += label(50, 268, "Thomas algorithm, O(n)", { anchor: "start", col: C.text });
  b += label(330, 268, "Sherman–Morrison + two Thomas solves, O(n)", { anchor: "start", col: C.text });
  write("matrix.svg", svgDoc(640, 290, b));
}
