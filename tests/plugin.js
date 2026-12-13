/* Runs the plugin's main.js against a fake Photoshop (no Photoshop needed).
   Run: metapath-plugin/build.sh && node tests/plugin.js
   Checks choosing the source path, rebuilding from a snapshot (never from a
   result), Ignore handles, and the slider/value-field controls.
   Exit code 1 if any check fails. */

const Module = require("module"), path = require("path");

/* ---------- fake DOM ---------- */
const els = {};
const el = (id) => els[id] || (els[id] = {
  id, value: "", checked: false, textContent: "", className: "", h: {},
  addEventListener(t, f) { this.h[t] = f; },
  fire(t, ev) { return this.h[t] && this.h[t](ev || {}); },
  blur() {}
});
global.document = { getElementById: el };
global.localStorage = { getItem: () => null, setItem() {} };

/* ---------- fake Photoshop ---------- */
let selected = -1;                       /* targetPathIndex */
const pathPoints = (pts) => pts.map(([x, y, dx = 0, dy = 0]) => ({
  anchor: [x, y], leftDirection: [x + dx, y + dy], rightDirection: [x - dx, y - dy] }));
const mkPath = (name, kind, pts) => ({ name, kind,
  subPathItems: [{ closed: false, operation: "xor", pathPoints: pathPoints(pts) }],
  async remove() { doc.pathItems.splice(doc.pathItems.indexOf(this), 1); } });
const doc = { id: 7, layers: [], pathItems: [] };
doc.pathItems.add = async (name, subs) => {
  const p = { name, kind: "normal", subPathItems: subs.map(s => ({ closed: s.closed, operation: s.operation,
    pathPoints: s.entireSubPath.map(q => ({ anchor: q.anchor, leftDirection: q.leftDirection, rightDirection: q.rightDirection })) })),
    async remove() { doc.pathItems.splice(doc.pathItems.indexOf(this), 1); } };
  doc.pathItems.push(p);
  return p;
};
const ps = {
  app: { activeDocument: doc, PathPointInfo: function () {}, SubPathInfo: function () {} },
  constants: { PointKind: { CORNERPOINT: "c", SMOOTHPOINT: "s" }, PathKind: { WORKPATH: "work", NORMALPATH: "normal" } },
  core: { executeAsModal: async (f) => f({ hostControl: { suspendHistory: async () => 1, resumeHistory: async () => {} } }) },
  action: { batchPlay: async (c) => c[0]._target && c[0]._target[0]._property === "targetPathIndex" ? [{ targetPathIndex: selected }] : [] }
};
const load = Module._load;
Module._load = function (req, ...a) {
  if (req === "photoshop") return ps;
  if (req === "uxp") return { versions: { plugin: "test" } };
  return load.call(this, req, ...a);
};
require(path.join(__dirname, "..", "metapath-plugin", "build", "main.js"));

/* ---------- helpers ---------- */
let failed = 0;
const check = (ok, what, detail) => {
  console.log((ok ? "ok    " : "FAIL  ") + what + (ok || detail === undefined ? "" : "  (" + detail + ")"));
  if (!ok) failed++;
};
const tick = () => new Promise(r => setTimeout(r, 20));
const names = () => doc.pathItems.map(p => p.name).join(", ");
const handle = (name, k) => doc.pathItems.find(p => p.name === name).subPathItems[0].pathPoints[k].leftDirection.map(v => v.toFixed(1)).join(",");
const key = (id, k, shiftKey) => els[id].fire("keydown", { key: k, shiftKey: !!shiftKey, preventDefault() {} });
const type = (id, text) => { els[id + "Val"].value = text; els[id + "Val"].fire("change"); };
const reset = (...paths) => { doc.pathItems.length = 0; doc.pathItems.push(...paths); selected = -1; };

(async () => {
  /* choosing the source */
  reset(mkPath("Saved", "normal", [[0, 0], [50, 50], [100, 0]]),
        mkPath("Work Path", "work", [[110, 330], [250, 150], [410, 290], [550, 130]]));
  els.open.fire("click"); await tick();
  check(doc.pathItems.some(p => p.name === "Work Path metapath"), "nothing selected: uses the Work Path", names());

  /* rebuilding after the source is gone uses the snapshot, not the result */
  const before = handle("Work Path metapath", 0);
  doc.pathItems.splice(1, 1);                  /* the Work Path disappears */
  selected = doc.pathItems.findIndex(p => p.name === "Work Path metapath");
  type("curl", "4"); await tick();
  check(handle("Work Path metapath", 0) !== before, "End curl changes a rebuilt result", before);
  const curled = handle("Work Path metapath", 0);
  els.open.fire("click"); await tick();        /* clicking with the result selected */
  check(handle("Work Path metapath", 0) === curled && !/metapath metapath/.test(names()),
        "a selected result is rebuilt from its source", names());
  type("curl", "1"); await tick();

  reset(mkPath("Old metapath", "normal", [[0, 0], [50, 50], [100, 0]]));
  selected = 0;                                /* a result from an earlier session */
  els.open.fire("click"); await tick();
  check(/metapath result/.test(els.pStatus.textContent) && els.pStatus.className.includes("error"),
        "a result with unknown source is refused", els.pStatus.textContent);

  reset(mkPath("A", "normal", [[0, 0], [50, 50], [100, 0]]), mkPath("B", "normal", [[0, 0], [50, -50], [100, 0]]));
  els.open.fire("click"); await tick();
  check(els.pStatus.className.includes("error"), "two saved paths, none selected: error", els.pStatus.textContent);
  doc.pathItems.splice(1, 1);
  els.open.fire("click"); await tick();
  check(doc.pathItems.some(p => p.name === "A metapath"), "one saved path, none selected: uses it", names());

  /* Ignore handles: a Curvature-Pen-like path with handles on every point */
  reset(mkPath("Curvy", "work", [[100, 300, 25, -10], [200, 150, 25, 10], [350, 250, 25, -10], [480, 120, 25, 10]]));
  els.open.fire("click"); await tick();
  const dir = () => { const q = doc.pathItems.find(p => p.name === "Curvy metapath").subPathItems[0].pathPoints[1];
                      return Math.atan2(q.leftDirection[1] - q.anchor[1], q.leftDirection[0] - q.anchor[0]); };
  const kept = dir();
  check(Math.abs(kept - Math.atan2(10, 25)) < 1e-6, "handles kept: direction is the drawn one", kept);
  els.ignoreHandles.checked = true; els.ignoreHandles.fire("change"); await tick();
  check(Math.abs(dir() - kept) > 0.05, "Ignore handles: metapath chooses the direction", dir());
  els.ignoreHandles.checked = false; els.ignoreHandles.fire("change"); await tick();

  /* slider and value field */
  const t = () => els.tensionVal.value;
  check(t() === "1.00" && Math.round(els.tension.value) === 172, "tension starts at 1 (log slider ~172/1000)", t() + " @" + els.tension.value);
  els.tension.value = 500; els.tension.fire("change");
  check(t() === "1.73", "slider middle is tension 1.73", t());
  type("tension", "1,234");
  check(t() === "1.23", "typed value with comma, rounded to 0.01", t());
  key("tensionVal", "ArrowUp");
  check(t() === "1.24", "ArrowUp steps 0.01", t());
  key("tensionVal", "ArrowUp", true);
  check(t() === "1.34", "Shift+ArrowUp steps 0.1", t());
  type("tension", "0.5");
  check(t() === "0.75", "clamped to 0.75", t());
  type("tension", "7");
  check(t() === "7.00" && Number(els.tension.value) === 1000, "typed 7 goes past the slider's end", t());
  type("tension", "abc");
  check(t() === "7.00", "invalid text keeps the old value", t());
  key("curlVal", "ArrowDown", true);
  check(els.curlVal.value === "0.0", "Shift+ArrowDown on curl steps 1", els.curlVal.value);
  els.tensionLbl.fire("dblclick"); els.curlLbl.fire("dblclick");
  check(t() === "1.00" && els.curlVal.value === "1.0", "double-click resets to defaults", t() + " " + els.curlVal.value);

  console.log(failed ? `${failed} failed` : "all passed");
  process.exit(failed ? 1 : 0);
})();
