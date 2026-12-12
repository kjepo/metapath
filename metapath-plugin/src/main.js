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

const DEFAULTS = { tension: 1, curl: 1, atleast: false, replace: true, stroke: false, fill: false };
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

/* The path to build from: the selected one, or, if a result is selected,
   the source it was built from. */
async function findSource(doc, srcName) {
  if (srcName) return pathsNamed(doc, srcName)[0] || null;
  if (doc.pathItems.length === 0) throw new Error("The document has no paths.");
  let idx = await activePathIndex();
  if (idx < 0 || idx >= doc.pathItems.length) {
    if (doc.pathItems.length === 1) idx = 0;
    else throw new Error("Select a path in the Paths panel first.");
  }
  const sel = doc.pathItems[idx];
  const m = sel.name.match(/^(.*) metapath( \d+)?$/);
  if (m) {
    const src = pathsNamed(doc, m[1])[0];
    if (src) return src;
  }
  return sel;
}

/* SubPathInfo[] for the Hobby version of every subpath of src. */
function buildSubpaths(src, closedMode) {
  const opts = { tension: settings.tension, atleast: settings.atleast, curl: settings.curl };
  const xy = (a) => H.cx(a[0], a[1]);
  const pt = (c) => [c.re, c.im];
  const subs = [];
  for (let i = 0; i < src.subPathItems.length; i++) {
    const sp = src.subPathItems[i];
    const nodes = [];
    for (let j = 0; j < sp.pathPoints.length; j++) {
      const pp = sp.pathPoints[j];
      const hIn = xy(IN_HANDLE_IS_RIGHT ? pp.rightDirection : pp.leftDirection);
      const hOut = xy(IN_HANDLE_IS_RIGHT ? pp.leftDirection : pp.rightDirection);
      nodes.push(H.nodeFromHandles(xy(pp.anchor), hIn, hOut));
    }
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

async function run(closedMode, srcName) {
  if (busy) { pending = { closedMode, srcName }; return; }
  busy = true;
  $("panel").className = "panel busy";
  try {
    await build(closedMode, srcName);
  } catch (e) {
    status(e.message || String(e), true);
  } finally {
    busy = false;
    $("panel").className = "panel";
  }
  if (pending) {
    const p = pending;
    pending = null;
    run(p.closedMode, p.srcName);
  }
}

async function build(closedMode, srcName) {
  const doc = app.activeDocument;
  if (!doc) throw new Error("No open document.");
  const src = await findSource(doc, srcName);
  if (!src) throw new Error("The source path “" + srcName + "” is gone.");
  const subs = buildSubpaths(src, closedMode);
  /* stroke and fill find the path by name, so keep names unique */
  let name = src.name + SUFFIX;
  if (!settings.replace)
    for (let n = 2; pathsNamed(doc, name).length > 0; n++) name = src.name + SUFFIX + " " + n;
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

  lastRun = { docId: doc.id, srcName: src.name, closedMode };
  status((settings.replace ? "Updated " : "Added ") + "“" + name + "”.");
}

/* Re-run the last build after an option change (only when replacing, so
   results do not pile up). */
function rerun() {
  const doc = app.activeDocument;
  if (!lastRun || !settings.replace || !doc || doc.id !== lastRun.docId) return;
  run(lastRun.closedMode, lastRun.srcName);
}

async function selectPenTool() {
  try {
    await core.executeAsModal(() => action.batchPlay([{
      _obj: "select",
      _target: [{ _ref: "penTool" }]
    }], {}), { commandName: "Select Pen tool" });
    status("Pen tool: click or drag the points, then click a button.");
  } catch (e) {
    status(e.message || String(e), true);
  }
}

/* ---------- UI ---------- */

function bindSlider(id, digits) {
  const input = $(id), label = $(id + "Val");
  input.value = settings[id];
  label.textContent = Number(settings[id]).toFixed(digits);
  input.addEventListener("input", () => {
    label.textContent = Number(input.value).toFixed(digits);
  });
  input.addEventListener("change", () => {
    settings[id] = Number(input.value);
    label.textContent = settings[id].toFixed(digits);
    saveSettings();
    rerun();
  });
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

bindSlider("tension", 2);
bindSlider("curl", 1);
bindCheckbox("atleast", true);
bindCheckbox("replace", false);
bindCheckbox("stroke", true);
bindCheckbox("fill", true);

$("pen").addEventListener("click", selectPenTool);
$("open").addEventListener("click", () => run(false));
$("closed").addEventListener("click", () => run(true));

try {
  $("pVersion").textContent = require("uxp").versions.plugin;
} catch (e) { /* version label is cosmetic */ }
