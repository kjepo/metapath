/*
 * hobby.jsx -- Hobby (MetaFont/MetaPost) curves through a path's anchor points.
 *
 * Usage (Photoshop): select a path in the Paths panel and run the script.
 * Every subpath is rebuilt as a Hobby spline through its anchor points and
 * the result is added as a new path named "<original name> hobby".
 *
 * How the drawn path is read (Pen tool):
 *   no handles (click)               free point, the curve chooses its direction
 *   smooth handles (drag)            the curve passes in the handle's direction
 *   broken handles (Alt-drag one)    corner: each handle fixes its own side
 *   only one handle                  corner: that side fixed, the other free
 *
 * Notation (Hobby 1986 / The METAFONTbook ch. 14 / mf.web part 18):
 *   d[k]     = z[k+1] - z[k],  l[k] = |d[k]|
 *   psi[k]   = arg(d[k] / d[k-1])      turning angle of the polygon at z[k]
 *   theta[k] = outgoing tangent angle at z[k], relative to d[k]
 *   phi[k]   = incoming tangent angle at z[k], relative to d[k-1]
 *              (direction is d[k-1] * e^{-i phi[k]})
 *   smooth point:  theta[k] + phi[k] + psi[k] = 0
 *
 * With tension a leaving a point and b arriving at the next (here both = T),
 * mock curvature at the two ends of a segment of length l is
 *   start:  (phi[k+1]/b - (3 - 1/b) theta[k]) / (a^2 l)
 *   end:    (theta[k]/a - (3 - 1/a) phi[k+1]) / (b^2 l)
 * Equal curvature on both sides of every free point gives, in theta,
 *   A theta[k-1] + (B + C) theta[k] + D theta[k+1] = -B psi[k] - D psi[k+1]
 *   A = 1/(a b^2 l[k-1]),  B = (3 - 1/a)/(b^2 l[k-1]),
 *   C = (3 - 1/b)/(a^2 l[k]),  D = 1/(b a^2 l[k])
 * which is tridiagonal for an open run and cyclic tridiagonal for a closed
 * path without fixed points. Ends of a run are either a fixed direction or a
 * curl condition: curvature at the end = curl * curvature at the neighbour.
 * "atleast" (MetaPost's ...) bounds the handle lengths so the curve stays
 * inside the triangle of its chord and tangents: no inflections or bulges.
 */

var TENSION = 1.0;      /* >= 0.75, as in MetaPost */
var ATLEAST = false;    /* true = MetaPost's "...": no bulges */
var CURL = 1.0;         /* end curl of open runs, >= 0 */
var IGNORE_HANDLES = false; /* true = every point free (e.g. Curvature Pen paths) */

/* Photoshop stores the handle pointing back toward the previous anchor in
   rightDirection and the one toward the next anchor in leftDirection (this is
   what polar.jsx / metapath.jsx used). Set to false if curves come out looped. */
var IN_HANDLE_IS_RIGHT = true;

var EPSILON = 1e-9;

/* ---------- complex numbers as {re, im} ---------- */

function cx(re, im) { return { re: re, im: im }; }
function cadd(a, b) { return cx(a.re + b.re, a.im + b.im); }
function csub(a, b) { return cx(a.re - b.re, a.im - b.im); }
function cabs(a) { return Math.sqrt(a.re * a.re + a.im * a.im); }
function carg(a) { return Math.atan2(a.im, a.re); }
function cpolar(r, t) { return cx(r * Math.cos(t), r * Math.sin(t)); }
/* arg(a / b) without dividing */
function cargdiv(a, b) {
  return Math.atan2(a.im * b.re - a.re * b.im, a.re * b.re + a.im * b.im);
}
/* angle wrapped to (-pi, pi] */
function wrapAngle(t) {
  while (t > Math.PI) t -= 2 * Math.PI;
  while (t <= -Math.PI) t += 2 * Math.PI;
  return t;
}

/* ---------- linear solvers ---------- */

/* Thomas algorithm. a: sub-diagonal (a[0] unused), b: diagonal,
   c: super-diagonal (c[n-1] unused), d: right-hand side. */
function solveTridiagonal(a, b, c, d) {
  var n = b.length, cp = [], dp = [], x = [], i, m;
  cp[0] = c[0] / b[0];
  dp[0] = d[0] / b[0];
  for (i = 1; i < n; i++) {
    m = b[i] - a[i] * cp[i - 1];
    cp[i] = (i < n - 1) ? c[i] / m : 0;
    dp[i] = (d[i] - a[i] * dp[i - 1]) / m;
  }
  x[n - 1] = dp[n - 1];
  for (i = n - 2; i >= 0; i--)
    x[i] = dp[i] - cp[i] * x[i + 1];
  return x;
}

/* Cyclic tridiagonal: like solveTridiagonal, but a[0] is the entry at
   row 0, column n-1 and c[n-1] the entry at row n-1, column 0.
   Sherman-Morrison; needs n >= 3. */
function solveCyclic(a, b, c, d) {
  var n = b.length, i;
  var alpha = c[n - 1], beta = a[0];
  var gamma = -b[0];
  var bb = b.slice(0);
  bb[0] = b[0] - gamma;
  bb[n - 1] = b[n - 1] - alpha * beta / gamma;
  var x = solveTridiagonal(a, bb, c, d);
  var u = [];
  for (i = 0; i < n; i++) u[i] = 0;
  u[0] = gamma;
  u[n - 1] = alpha;
  var q = solveTridiagonal(a, bb, c, u);
  var fact = (x[0] + beta * x[n - 1] / gamma) /
             (1 + q[0] + beta * q[n - 1] / gamma);
  for (i = 0; i < n; i++) x[i] -= fact * q[i];
  return x;
}

/* ---------- Hobby ---------- */

/* Hobby's velocity function: handle length / chord length, as in mf.web
   (divided by the tension, capped at 4). */
function velocity(t, p, tension) {
  var st = Math.sin(t), sp = Math.sin(p);
  var ct = Math.cos(t), cp = Math.cos(p);
  var num = 2 + Math.SQRT2 * (st - sp / 16) * (sp - st / 16) * (ct - cp);
  var den = 3 * (1 + (Math.sqrt(5) - 1) / 2 * ct + (3 - Math.sqrt(5)) / 2 * cp);
  var v = num / (den * tension);
  return (den <= 0 || v > 4) ? 4 : v;
}

/* Handle lengths (as fractions of the chord) for one segment. */
function segmentVelocities(theta, phi, opts) {
  var T = opts.tension;
  var rr = velocity(theta, phi, T), ss = velocity(phi, theta, T);
  if (opts.atleast) {
    var st = Math.sin(theta), ct = Math.cos(theta);
    var sf = Math.sin(phi), cf = Math.cos(phi);
    if ((st >= 0 && sf >= 0) || (st <= 0 && sf <= 0)) {
      var sine = (Math.abs(st) * cf + Math.abs(sf) * ct) * (1 + 1 / 65536);
      if (sine > 0) {
        if (Math.abs(sf) < rr * sine) rr = Math.abs(sf) / sine;
        if (Math.abs(st) < ss * sine) ss = Math.abs(st) / sine;
      }
    }
  }
  return { rr: rr, ss: ss };
}

/*
 * One open run P[0..m] with end conditions startDir / endDir: an absolute
 * tangent angle, or null for a curl end. Returns theta[0..m-1] and
 * phi[1..m] (phi[j+1] belongs to segment j).
 */
function solveRun(P, startDir, endDir, opts) {
  var m = P.length - 1, j, k;
  var d = [], l = [], psi = [], theta = [], phi = [];
  for (j = 0; j < m; j++) { d[j] = csub(P[j + 1], P[j]); l[j] = cabs(d[j]); }
  psi[0] = 0; psi[m] = 0;
  for (k = 1; k < m; k++) psi[k] = cargdiv(d[k], d[k - 1]);

  if (m === 1 && startDir === null && endDir === null) {
    theta[0] = 0; phi[1] = 0;       /* curl at both ends: straight line */
    return { theta: theta, phi: phi };
  }

  var a = opts.tension, b = opts.tension, g = opts.curl;
  var A = [], B = [], C = [], R = [];
  for (k = 0; k <= m; k++) { A[k] = 0; B[k] = 0; C[k] = 0; R[k] = 0; }

  /* unknowns x[0..m-1] = theta, x[m] = -phi[m] */
  if (startDir !== null) {
    B[0] = 1;
    R[0] = wrapAngle(startDir - carg(d[0]));
  } else {
    /* a^2 b^2 (start curvature - curl * end curvature) = 0 */
    var X0 = -(3 * b * b - b + g * a);
    var Y0 = b + g * (3 * a * a - a);
    B[0] = X0; C[0] = -Y0; R[0] = Y0 * psi[1];
  }
  for (k = 1; k < m; k++) {
    var aa = 1 / (a * b * b * l[k - 1]), bb = (3 - 1 / a) / (b * b * l[k - 1]);
    var cc = (3 - 1 / b) / (a * a * l[k]), dd = 1 / (b * a * a * l[k]);
    A[k] = aa; B[k] = bb + cc; C[k] = dd;
    R[k] = -bb * psi[k] - dd * psi[k + 1];
  }
  if (endDir !== null) {
    B[m] = 1;
    R[m] = -wrapAngle(carg(d[m - 1]) - endDir);
  } else {
    /* a^2 b^2 (end curvature - curl * start curvature) = 0 */
    A[m] = a + g * (3 * b * b - b);
    B[m] = 3 * a * a - a + g * b;
  }
  var x = solveTridiagonal(A, B, C, R);
  for (j = 0; j < m; j++) theta[j] = x[j];
  phi[m] = -x[m];
  for (k = 1; k < m; k++) phi[k] = -theta[k] - psi[k];
  return { theta: theta, phi: phi };
}

/* Closed path, no fixed points: theta[k], phi[k] for every point. */
function solveCycle(P, opts) {
  var n = P.length, k, d = [], l = [], psi = [];
  for (k = 0; k < n; k++) { d[k] = csub(P[(k + 1) % n], P[k]); l[k] = cabs(d[k]); }
  for (k = 0; k < n; k++) psi[k] = cargdiv(d[k], d[(k - 1 + n) % n]);
  var a = opts.tension, b = opts.tension;
  var A = [], B = [], C = [], R = [];
  for (k = 0; k < n; k++) {
    var km1 = (k - 1 + n) % n, kp1 = (k + 1) % n;
    var aa = 1 / (a * b * b * l[km1]), bb = (3 - 1 / a) / (b * b * l[km1]);
    var cc = (3 - 1 / b) / (a * a * l[k]), dd = 1 / (b * a * a * l[k]);
    A[k] = aa; B[k] = bb + cc; C[k] = dd;
    R[k] = -bb * psi[k] - dd * psi[kp1];
  }
  var theta = solveCyclic(A, B, C, R), phi = [];
  for (k = 0; k < n; k++) phi[k] = -theta[k] - psi[k];
  return { theta: theta, phi: phi };
}

/* A node: { z: cx, inDir: angle|null, outDir: angle|null, corner: bool }.
   A smooth fixed point has inDir = outDir. */
function node(z, inDir, outDir, corner) {
  return { z: z, inDir: inDir, outDir: outDir, corner: !!corner };
}

function isBreak(nd) {
  return nd.corner || nd.inDir !== null || nd.outDir !== null;
}

/* Node from a drawn anchor and its handles (handle points, not offsets). */
function nodeFromHandles(z, inHandle, outHandle) {
  var hin = csub(inHandle, z), hout = csub(outHandle, z);
  var hasIn = cabs(hin) > 0.5, hasOut = cabs(hout) > 0.5;
  if (!hasIn && !hasOut) return node(z, null, null, false);
  var inDir = hasIn ? carg(csub(z, inHandle)) : null;   /* direction of travel */
  var outDir = hasOut ? carg(hout) : null;
  if (hasIn && hasOut && Math.abs(wrapAngle(outDir - inDir)) < 0.05) {
    var dir = carg(csub(outHandle, inHandle));
    return node(z, dir, dir, false);
  }
  return node(z, inDir, outDir, true);
}

/* Drop consecutive duplicate points (and a closing duplicate). */
function dedupeNodes(nodes, closed) {
  var out = [], i, nd;
  for (i = 0; i < nodes.length; i++) {
    nd = nodes[i];
    /* as in MetaPost: a smooth point with one direction has it on both sides */
    if (!nd.corner && (nd.inDir === null) !== (nd.outDir === null))
      nd = node(nd.z, nd.inDir !== null ? nd.inDir : nd.outDir,
                nd.outDir !== null ? nd.outDir : nd.inDir, false);
    if (out.length === 0 || cabs(csub(nd.z, out[out.length - 1].z)) > EPSILON)
      out.push(nd);
  }
  if (closed)
    while (out.length > 1 && cabs(csub(out[0].z, out[out.length - 1].z)) <= EPSILON)
      out.pop();
  return out;
}

/*
 * Hobby curve through nodes. opts: { tension, atleast, curl }.
 * Returns { nodes, out, inn, closed }: out[k] is the control point leaving
 * nodes[k], inn[k] the one entering it (equal to the anchor at open ends).
 */
function metapath(nodes, closed, opts) {
  nodes = dedupeNodes(nodes, closed);
  var n = nodes.length, k, j, out = [], inn = [];
  if (n < 3) closed = false;
  for (k = 0; k < n; k++) { out[k] = nodes[k].z; inn[k] = nodes[k].z; }
  if (n < 2) return { nodes: nodes, out: out, inn: inn, closed: closed };

  var setSegment = function (i0, i1, theta, phi) {
    var z0 = nodes[i0].z, z1 = nodes[i1].z, dd = csub(z1, z0);
    var len = cabs(dd), ang = carg(dd);
    var v = segmentVelocities(theta, phi, opts);
    out[i0] = cadd(z0, cpolar(v.rr * len, ang + theta));
    inn[i1] = csub(z1, cpolar(v.ss * len, ang - phi));
  };

  /* order of node indices to walk, and where runs break */
  var order = [], first = -1;
  if (closed) {
    for (k = 0; k < n; k++) if (isBreak(nodes[k])) { first = k; break; }
    if (first < 0) {
      var P = [];
      for (k = 0; k < n; k++) P.push(nodes[k].z);
      var cyc = solveCycle(P, opts);
      for (k = 0; k < n; k++)
        setSegment(k, (k + 1) % n, cyc.theta[k], cyc.phi[(k + 1) % n]);
      return { nodes: nodes, out: out, inn: inn, closed: true };
    }
    for (k = 0; k <= n; k++) order.push((first + k) % n);
  } else {
    for (k = 0; k < n; k++) order.push(k);
  }

  var s = 0;
  while (s < order.length - 1) {
    var e = s + 1;
    while (e < order.length - 1 && !isBreak(nodes[order[e]])) e++;
    var Q = [];
    for (j = s; j <= e; j++) Q.push(nodes[order[j]].z);
    var run = solveRun(Q, nodes[order[s]].outDir, nodes[order[e]].inDir, opts);
    for (j = 0; j < e - s; j++)
      setSegment(order[s + j], order[s + j + 1], run.theta[j], run.phi[j + 1]);
    s = e;
  }
  return { nodes: nodes, out: out, inn: inn, closed: closed };
}

/* ---------- Photoshop ---------- */

function activePathIndex() {
  try {
    var ref = new ActionReference();
    ref.putEnumerated(charIDToTypeID("Dcmn"), charIDToTypeID("Ordn"),
                      charIDToTypeID("Trgt"));
    return executeActionGet(ref).getInteger(charIDToTypeID("TrgP"));
  } catch (e) {
    return -1;
  }
}

function main() {
  if (app.documents.length === 0) { alert("No open document."); return; }
  var doc = app.activeDocument;
  if (doc.pathItems.length === 0) { alert("The document has no paths."); return; }

  var idx = activePathIndex();
  if (idx < 0 || idx >= doc.pathItems.length) {
    if (doc.pathItems.length === 1) idx = 0;
    else { alert("Select a path in the Paths panel first."); return; }
  }
  var src = doc.pathItems[idx];
  var opts = { tension: TENSION, atleast: ATLEAST, curl: CURL };

  var savedUnits = app.preferences.rulerUnits;
  app.preferences.rulerUnits = Units.PIXELS;
  try {
    /* anchors read in pixels; PathPointInfo wants points */
    var s = 72 / doc.resolution;
    var pt = function (c) { return [c.re * s, c.im * s]; };
    var xy = function (a) { return cx(a[0], a[1]); };

    var subs = [], i, j;
    for (i = 0; i < src.subPathItems.length; i++) {
      var sp = src.subPathItems[i];
      var nodes = [];
      for (j = 0; j < sp.pathPoints.length; j++) {
        var pp = sp.pathPoints[j];
        var hIn = xy(IN_HANDLE_IS_RIGHT ? pp.rightDirection : pp.leftDirection);
        var hOut = xy(IN_HANDLE_IS_RIGHT ? pp.leftDirection : pp.rightDirection);
        nodes.push(IGNORE_HANDLES ? node(xy(pp.anchor), null, null, false)
                                  : nodeFromHandles(xy(pp.anchor), hIn, hOut));
      }
      var res = metapath(nodes, sp.closed, opts);
      if (res.nodes.length === 0) continue;

      var pts = [];
      for (j = 0; j < res.nodes.length; j++) {
        var ppi = new PathPointInfo();
        ppi.kind = res.nodes[j].corner ? PointKind.CORNERPOINT : PointKind.SMOOTHPOINT;
        ppi.anchor = pt(res.nodes[j].z);
        if (IN_HANDLE_IS_RIGHT) {
          ppi.rightDirection = pt(res.inn[j]);
          ppi.leftDirection = pt(res.out[j]);
        } else {
          ppi.leftDirection = pt(res.inn[j]);
          ppi.rightDirection = pt(res.out[j]);
        }
        pts.push(ppi);
      }
      var spi = new SubPathInfo();
      spi.operation = sp.operation;
      spi.closed = res.closed;
      spi.entireSubPath = pts;
      subs.push(spi);
    }
    if (subs.length === 0) { alert("The selected path has no points."); return; }
    doc.pathItems.add(src.name + " hobby", subs);
  } finally {
    app.preferences.rulerUnits = savedUnits;
  }
}

if (typeof app !== "undefined" && typeof PathPointInfo !== "undefined")
  main();
