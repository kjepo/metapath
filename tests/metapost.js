/* Compares hobby.jsx with MetaPost itself. Needs `mpost` (TeX Live / MacTeX).
   Run: node tests/metapost.js
   Builds ~60 paths (open and closed; several tensions, "tension atleast",
   curls, given directions and corners), asks MetaPost for every control
   point, and checks ours agree to 1e-4 (relative). Exit code 1 on mismatch. */
const fs = require("fs"), { execSync } = require("child_process");
const os = require("os"), path = require("path");
eval(fs.readFileSync(path.join(__dirname, "..", "hobby.jsx"), "utf8"));
const R = Math.PI / 180;
const pts9 = [[0,0],[30,20],[70,-15],[100,60],[150,10],[200,90],[170,140],[90,120],[40,160]];
const pts5 = [[0,0],[60,40],[40,90],[10,70],[30,50]];
// spec: [x, y, inDeg|null, outDeg|null, corner]
const free = (p) => p.map(([x, y]) => [x, y, null, null, false]);
const cases = [];
for (const T of [1, 0.8, 1.7, 3]) for (const atleast of [false, true]) for (const curl of [1, 0, 2.5])
  for (const closed of [false, true]) cases.push({ pts: free(pts9), closed, opts: { tension: T, atleast, curl } });
const mixed = free(pts9);
mixed[2] = [70, -15, 40, 40, false];          // fixed direction
mixed[4] = [150, 10, 20, 110, true];          // corner, both sides given
mixed[6] = [170, 140, null, 200, true];       // corner, in side curl
mixed[0] = [0, 0, null, 80, false];           // open start direction
for (const T of [1, 1.4]) for (const atleast of [false, true]) for (const closed of [false, true])
  cases.push({ pts: mixed, closed, opts: { tension: T, atleast, curl: 1.3 } });
const c2 = free(pts5); c2[3] = [10, 70, null, null, true];  // curl-curl corner
cases.push({ pts: c2, closed: true, opts: { tension: 1, atleast: false, curl: 1 } });
cases.push({ pts: c2, closed: false, opts: { tension: 1, atleast: false, curl: 1 } });
cases.push({ pts: [[0,0,null,90,false],[100,0,null,null,false]], closed: false, opts: { tension: 1, atleast: false, curl: 1 } });
cases.push({ pts: [[0,0,null,null,false],[100,0,-60,null,false]], closed: false, opts: { tension: 2, atleast: true, curl: 1 } });

const nm = (i) => "p" + i.toString(26).split("").map(c => String.fromCharCode(97 + parseInt(c, 26))).join("");
let mp = "";
cases.forEach((c, i) => {
  const n = c.pts.length, g = c.opts.curl;
  const join = c.opts.atleast ? `..tension atleast ${c.opts.tension}..` : `..tension ${c.opts.tension}..`;
  const parts = c.pts.map(([x, y, a, b, corner], k) => {
    let L = a !== null ? `{dir ${a}}` : (corner ? `{curl ${g}}` : "");
    let Rr = b !== null ? `{dir ${b}}` : (corner ? `{curl ${g}}` : "");
    if (!c.closed && k === 0 && b === null) Rr = `{curl ${g}}`;
    if (!c.closed && k === n - 1 && a === null) L = `{curl ${g}}`;
    if (!c.closed && k === 0) L = "";
    if (!c.closed && k === n - 1) Rr = "";
    return `${L}(${x},${y})${Rr}`;
  });
  mp += `path ${nm(i)}; ${nm(i)} := ${parts.join(join)}${c.closed ? join + "cycle" : ""};\n`;
  mp += `for k=0 upto length ${nm(i)}: show postcontrol k of ${nm(i)}, precontrol k of ${nm(i)}; endfor\n`;
});
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "metapath-"));
fs.writeFileSync(path.join(dir, "t.mp"), mp + "end\n");
try { execSync("mpost -interaction=nonstopmode t.mp", { cwd: dir, stdio: "ignore" }); } catch (e) {}
let log;
try { log = fs.readFileSync(path.join(dir, "t.log"), "utf8"); }
catch (e) { console.error("mpost did not run: is MetaPost (TeX Live) installed?"); process.exit(2); }
fs.rmSync(dir, { recursive: true, force: true });
const errs = log.split("\n").filter(l => l.startsWith("!"));
if (errs.length) console.log("MP errors:", errs.slice(0, 5));
const vals = log.split("\n").filter(l => l.startsWith(">> (")).map(l => l.slice(3).replace(/[()]/g, "").split(",").map(Number));
let idx = 0, worst = 0, bad = 0, total = 0; const badc = new Set();
cases.forEach((c, i) => {
  const nodes = c.pts.map(([x, y, a, b, corner]) => node(cx(x, y), a === null ? null : a * R, b === null ? null : b * R, corner));
  const r = metapath(nodes, c.closed, c.opts);
  const n = r.nodes.length, len = c.closed ? n : n - 1;
  for (let k = 0; k <= len; k++) {
    const kk = k % n, m1 = vals[idx++], m2 = vals[idx++];
    const e = Math.max(Math.abs(r.out[kk].re - m1[0]), Math.abs(r.out[kk].im - m1[1]),
                       Math.abs(r.inn[kk].re - m2[0]), Math.abs(r.inn[kk].im - m2[1]));
    total++; worst = Math.max(worst, e);
    const scale = Math.max(1, Math.abs(m1[0]), Math.abs(m1[1]), Math.abs(m2[0]), Math.abs(m2[1])); if (e / scale > 1e-4) { bad++; badc.add(i); if (bad < 6) console.log("case", i, JSON.stringify(c.opts), c.closed, "k", k, "ours", r.out[kk], r.inn[kk], "mp", m1, m2); }
  }
});
if (bad) console.log("bad cases", [...badc].map(i => i + ":" + JSON.stringify(cases[i].opts) + (cases[i].closed ? "C" : "O")).join(" ")); console.log(`${cases.length} cases, ${total} points, ${bad} mismatches, max diff ${worst.toExponential(2)}, mp values ${vals.length / 2}`);
if (bad || idx !== vals.length) { if (idx !== vals.length) console.log(`expected ${idx / 2} MetaPost values, got ${vals.length / 2}`); process.exit(1); }
console.log("ok");
