/*
 * metapath -- UXP panel: rebuild the selected path as a Hobby (MetaPost) curve.
 *
 * "Open path" treats every subpath as open, "Closed path" closes every
 * subpath that has at least 3 points. Handles drawn with the Pen tool are
 * kept as constraints (see hobby.jsx). The result is the path
 * "<source> metapath"; with stroke or fill on, it is also painted on a layer
 * of the same name. The source path is never changed, so a run can be
 * repeated with other options: with "Replace previous result" on, changing
 * an option re-runs the last build in place.
 */
const { app, core, action, constants } = require("photoshop");
const H = require("./hobby-core.js");

/* Same convention as hobby.jsx: the handle pointing back to the previous
   anchor is rightDirection. Set to false if curves come out looped. */
const IN_HANDLE_IS_RIGHT = true;

const SUFFIX = " metapath";
const $ = (id) => document.getElementById(id);

/* ---------- settings ---------- */

const DEFAULTS = { tension: 1, curl: 1, atleast: false, ignoreHandles: false, replace: true, stroke: false, fill: false };
let settings = Object.assign({}, DEFAULTS);
try {
  Object.assign(settings, JSON.parse(localStorage.getItem("metapath.settings") || "{}"));
} catch (e) { /* keep defaults */ }
const saveSettings = () => localStorage.setItem("metapath.settings", JSON.stringify(settings));

const status = (msg, isError) => {
  const el = $("pStatus");
  el.textContent = msg || "";
  el.className = "pstatus" + (isError ? " error" : "");
};

/* ---------- Photoshop helpers ---------- */

async function activePathIndex() {
  const r = await action.batchPlay([{
    _obj: "get",
    _target: [{ _property: "targetPathIndex" },
              { _ref: "document", _enum: "ordinal", _value: "targetEnum" }]
  }], {});
  const i = r && r[0] ? r[0].targetPathIndex : undefined;
  return (typeof i === "number") ? i : -1;
}

function pathsNamed(doc, name) {
  const out = [];
  for (let i = 0; i < doc.pathItems.length; i++)
    if (doc.pathItems[i].name === name) out.push(doc.pathItems[i]);
  return out;
}

function layersNamed(layers, name, out = []) {
  for (let i = 0; i < layers.length; i++) {
    const l = layers[i];
    if (l.name === name) out.push(l);
    if (l.layers) layersNamed(l.layers, name, out);
  }
  return out;
}

/* A copy of a path's points, so a result can be rebuilt with new options
   even after the source path is gone (Photoshop's "Work Path" is temporary). */
function snapshot(path) {
  const subs = [];
  for (let i = 0; i < path.subPathItems.length; i++) {
    const sp = path.subPathItems[i];
    const pts = [];
    for (let j = 0; j < sp.pathPoints.length; j++) {
      const pp = sp.pathPoints[j];
      pts.push({ anchor: pp.anchor.slice(0), left: pp.leftDirection.slice(0), right: pp.rightDirection.slice(0) });
    }
    subs.push({ closed: sp.closed, operation: sp.operation, pts });
  }
  return { name: path.name, subs };
}

/* With no path selected: the Work Path (almost always what was just drawn),
   else the only path. -1 if that does not settle it. */
function defaultPathIndex(doc) {
  const WORK = constants.PathKind && constants.PathKind.WORKPATH;
  for (let i = 0; i < doc.pathItems.length; i++)
    if (WORK !== undefined && doc.pathItems[i].kind === WORK) return i;
  return doc.pathItems.length === 1 ? 0 : -1;
}

/* Snapshots of the sources of the results built in this session. */
const sources = new Map();
const sourceKey = (doc, resultName) => doc.id + "|" + resultName;
const RESULT = /^(.*) metapath( \d+)?$/;

/* The points to build from: those of the selected path, or, if a result is
   selected, of the path it was built from. A result is never used as a
   source: its handles would fix the direction at every point. */
async function findSource(doc) {
  if (doc.pathItems.length === 0) throw new Error("The document has no paths.");
  let idx = await activePathIndex();
  if (idx < 0 || idx >= doc.pathItems.length) idx = defaultPathIndex(doc);
  if (idx < 0) throw new Error("Select a path in the Paths panel first.");
  const sel = doc.pathItems[idx];
  const known = sources.get(sourceKey(doc, sel.name));
  if (known) return known;
  const m = sel.name.match(RESULT);
  if (m) {
    const src = pathsNamed(doc, m[1])[0];
    if (src) return snapshot(src);
    throw new Error("“" + sel.name + "” is a metapath result. Select the path you drew.");
  }
  return snapshot(sel);
}

/* SubPathInfo[] for the Hobby version of every subpath of a snapshot. */
function buildSubpaths(snap, closedMode) {
  const opts = { tension: settings.tension, atleast: settings.atleast, curl: settings.curl };
  const xy = (a) => H.cx(a[0], a[1]);
  const pt = (c) => [c.re, c.im];
  const subs = [];
  for (const sp of snap.subs) {
    const nodes = sp.pts.map((pp) => {
      const hIn = xy(IN_HANDLE_IS_RIGHT ? pp.right : pp.left);
      const hOut = xy(IN_HANDLE_IS_RIGHT ? pp.left : pp.right);
      /* Ignore handles: every point free, e.g. for Curvature Pen paths */
      if (settings.ignoreHandles) return H.node(xy(pp.anchor), null, null, false);
      return H.nodeFromHandles(xy(pp.anchor), hIn, hOut);
    });
    const res = H.metapath(nodes, closedMode, opts);
    if (res.nodes.length === 0) continue;
    const pts = res.nodes.map((nd, j) => {
      const ppi = new app.PathPointInfo();
      ppi.kind = nd.corner ? constants.PointKind.CORNERPOINT : constants.PointKind.SMOOTHPOINT;
      ppi.anchor = pt(nd.z);
      ppi.rightDirection = pt(IN_HANDLE_IS_RIGHT ? res.inn[j] : res.out[j]);
      ppi.leftDirection = pt(IN_HANDLE_IS_RIGHT ? res.out[j] : res.inn[j]);
      return ppi;
    });
    const spi = new app.SubPathInfo();
    spi.operation = sp.operation;
    spi.closed = res.closed;
    spi.entireSubPath = pts;
    subs.push(spi);
  }
  if (subs.length === 0) throw new Error("The selected path has no points.");
  return subs;
}

/* ---------- running ---------- */

let busy = false, pending = null, lastRun = null;

async function run(closedMode, snap) {
  if (busy) { pending = { closedMode, snap }; return; }
  busy = true;
  $("panel").className = "panel busy";
  try {
    await build(closedMode, snap);
  } catch (e) {
    status(e.message || String(e), true);
  } finally {
    busy = false;
    $("panel").className = "panel";
  }
  if (pending) {
    const p = pending;
    pending = null;
    run(p.closedMode, p.snap);
  }
}

async function build(closedMode, snap) {
  const doc = app.activeDocument;
  if (!doc) throw new Error("No open document.");
  if (!snap) snap = await findSource(doc);
  const subs = buildSubpaths(snap, closedMode);
  /* stroke and fill find the path by name, so keep names unique */
  let name = snap.name + SUFFIX;
  if (!settings.replace)
    for (let n = 2; pathsNamed(doc, name).length > 0; n++) name = snap.name + SUFFIX + " " + n;
  const paint = settings.stroke || settings.fill;

  await core.executeAsModal(async (ctx) => {
    const hc = ctx.hostControl;
    const sid = await hc.suspendHistory({ documentID: doc.id, name: "metapath" });
    try {
      if (settings.replace) {
        for (const p of pathsNamed(doc, name)) await p.remove();
        for (const l of layersNamed(doc.layers, name)) await l.delete();
      }
      await doc.pathItems.add(name, subs);
      if (paint) {
        if (doc.createPixelLayer) await doc.createPixelLayer({ name });
        else await doc.createLayer({ name });
        /* the same commands Photoshop records for Fill Path / Stroke Path */
        const target = [{ _ref: "path", _name: name }];
        const cmds = [];
        if (settings.fill) cmds.push({
          _obj: "fill",
          _target: target,
          using: { _enum: "fillContents", _value: "foregroundColor" },
          opacity: { _unit: "percentUnit", _value: 100 },
          mode: { _enum: "blendMode", _value: "normal" },
          radius: { _unit: "pixelsUnit", _value: 0 },
          antiAlias: true
        });
        if (settings.stroke) cmds.push({
          _obj: "stroke",
          _target: target,
          using: { _class: "paintbrushTool" }
        });
        const res = await action.batchPlay(cmds, {});
        const err = (res || []).find((r) => r && r._obj === "error");
        if (err) throw new Error((settings.stroke ? "Stroke" : "Fill") + " failed: " + (err.message || err.result));
      }
    } finally {
      await hc.resumeHistory(sid);
    }
  }, { commandName: "metapath" });

  sources.set(sourceKey(doc, name), snap);
  lastRun = { docId: doc.id, snap, closedMode };
  status((settings.replace ? "Updated " : "Added ") + "“" + name + "”.");
}

/* Re-run the last build after an option change (only when replacing, so
   results do not pile up). */
function rerun() {
  const doc = app.activeDocument;
  if (!lastRun || !settings.replace || !doc || doc.id !== lastRun.docId) return;
  run(lastRun.closedMode, lastRun.snap);
}

async function selectPenTool() {
  try {
    /* deselect paths first, so the Pen starts a new path instead of
       adding points to the selected one (for example a result) */
    await core.executeAsModal(() => action.batchPlay([
      { _obj: "deselect", _target: [{ _ref: "path", _enum: "ordinal", _value: "targetEnum" }] },
      { _obj: "select", _target: [{ _ref: "penTool" }] }
    ], {}), { commandName: "Select Pen tool" });
    status("Pen tool: click or drag the points, then click a button.");
  } catch (e) {
    status(e.message || String(e), true);
  }
}

/* ---------- UI ---------- */

/* Each slider runs 0..1000; a scale maps that to the setting and back.
   Tension uses a logarithmic scale so 0.75..1.5, where most of the change
   happens, gets a fair share of the slider. Typed values may go past the
   slider's end (up to max). */
const SCALES = {
  tension: { min: 0.75, end: 4, max: 10, step: 0.01, digits: 2,
             toValue: p => 0.75 * Math.pow(4 / 0.75, p / 1000),
             toPos: v => 1000 * Math.log(v / 0.75) / Math.log(4 / 0.75) },
  curl:    { min: 0, end: 4, max: 10, step: 0.1, digits: 1,
             toValue: p => 4 * p / 1000,
             toPos: v => 1000 * v / 4 }
};

function bindSlider(id) {
  const sc = SCALES[id], slider = $(id), field = $(id + "Val"), label = $(id + "Lbl");
  const snap = v => Number(Math.min(sc.max, Math.max(sc.min, Math.round(v / sc.step) * sc.step)).toFixed(sc.digits));
  const show = v => {
    field.value = v.toFixed(sc.digits);
    slider.value = Math.min(1000, Math.max(0, sc.toPos(v)));
  };
  const commit = v => {
    v = snap(v);
    show(v);
    if (Math.abs(v - settings[id]) < 1e-9) return;
    settings[id] = v;
    saveSettings();
    rerun();
  };

  show(settings[id]);
  slider.addEventListener("input", () => {
    field.value = snap(sc.toValue(Number(slider.value))).toFixed(sc.digits);
  });
  slider.addEventListener("change", () => commit(sc.toValue(Number(slider.value))));
  field.addEventListener("change", () => {
    const v = parseFloat(String(field.value).replace(",", "."));
    if (isFinite(v)) commit(v); else show(settings[id]);
  });
  field.addEventListener("keydown", e => {
    if (e.key === "Enter") {
      const v = parseFloat(String(field.value).replace(",", "."));
      if (isFinite(v)) commit(v); else show(settings[id]);
      field.blur();
    } else if (e.key === "Escape") {
      show(settings[id]);
      field.blur();
    } else if (e.key === "ArrowUp" || e.key === "ArrowDown") {
      e.preventDefault();
      const d = (e.key === "ArrowUp" ? 1 : -1) * sc.step * (e.shiftKey ? 10 : 1);
      commit(settings[id] + d);
    }
  });
  label.addEventListener("dblclick", () => commit(DEFAULTS[id]));
}

function bindCheckbox(id, rerunOnChange) {
  const box = $(id);
  box.checked = !!settings[id];
  box.addEventListener("change", () => {
    settings[id] = !!box.checked;
    saveSettings();
    if (rerunOnChange) rerun();
  });
}

bindSlider("tension");
bindSlider("curl");
bindCheckbox("atleast", true);
bindCheckbox("ignoreHandles", true);
bindCheckbox("replace", false);
bindCheckbox("stroke", true);
bindCheckbox("fill", true);

$("pen").addEventListener("click", selectPenTool);
$("open").addEventListener("click", () => run(false));
$("closed").addEventListener("click", () => run(true));

try {
  $("pVersion").textContent = require("uxp").versions.plugin;
} catch (e) { /* version label is cosmetic */ }
