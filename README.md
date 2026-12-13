# metapath

Hobby's curve algorithm, the one MetaFont and MetaPost use, for Photoshop
paths. Click a few points with the Pen tool, press a button, and get a smooth
curve through them that looks the way a person would draw it.

![The metapath panel next to a closed curve it built](docs/screenshot.png)

## Contents

- [How the plugin works](#how-the-plugin-works)
  - [Install](#install)
  - [Use](#use)
  - [Options](#options)
  - [metapath and the Curvature Pen](#metapath-and-the-curvature-pen)
  - [Files](#files)
- [The mathematics](#the-mathematics)
  - [Notation](#notation)
  - [Handle lengths: the velocity function](#handle-lengths-the-velocity-function)
  - [Choosing the angles: mock curvature](#choosing-the-angles-mock-curvature)
    - [The linear system](#the-linear-system)
    - [End conditions](#end-conditions)
    - [Corners and fixed directions split the path](#corners-and-fixed-directions-split-the-path)
  - [Solving the equations](#solving-the-equations)
    - [Open runs: the Thomas algorithm](#open-runs-the-thomas-algorithm)
    - [Closed paths: Sherman–Morrison](#closed-paths-shermanmorrison)
  - [No bulges: `tension atleast` (MetaPost's `...`)](#no-bulges-tension-atleast-metaposts-)
  - [Verification](#verification)
  - [References](#references)

## How the plugin works

### Install

1. Download [`metapath.ccx`](https://github.com/kjepo/metapath/raw/main/metapath-plugin/metapath.ccx)
   (it is `metapath-plugin/metapath.ccx` in this repository).
2. Double-click it. The Creative Cloud installer adds it to Photoshop
   (2022, version 23.3, or later).
3. Open the panel from **Plugins > metapath**.

If the installer refuses the plugin because it is not from the Marketplace,
load `metapath-plugin/src/manifest.json` with Adobe's UXP Developer Tool
instead (*Add Plugin*, then *Load*).

To build the `.ccx` yourself after changing the code, run `./build.sh` in
`metapath-plugin/`; it replaces `metapath-plugin/metapath.ccx`.

### Use

1. **Draw the points.** Click the pen button in the panel (it picks the Pen
   tool and starts a new path), then click the points the curve should pass
   through. There is no need to drag handles: plain clicks are enough.
2. **Click _Open path_ or _Closed path_.** metapath uses the path you just
   drew (Photoshop's temporary *Work Path*) and adds a new path,
   *&lt;name&gt; metapath*, with the curve. Your own path is never changed, and
   each build is one undo step.

To build from an older, saved path instead, select it in the Paths panel
first. A path is only required to be selected when the document has several
paths and no Work Path.

The handles you do draw are kept as wishes for the curve:

![Pen tool input and the resulting curves](docs/pen.svg)

| Pen tool                           | metapath reads it as                     | MetaPost          |
|------------------------------------|------------------------------------------|-------------------|
| click (no handles)                 | free point: the curve picks a direction  | `..z..`           |
| drag (smooth handles)              | the curve passes in that direction       | `{dir a}z{dir a}` |
| Alt-drag a handle (broken handles) | corner, each handle fixes its own side   | `{dir a}z{dir b}` |
| one handle only                    | corner, that side fixed, the other free  | `{dir a}z{curl c}`|

### Options

| Option | What it does |
|---|---|
| **Tension** (0.75–10) | How tightly the curve hugs the straight lines between the points. 1 is MetaPost's default. |
| **End curl** (0–10) | How the free ends of an open path bend: 0 straightens them, 1 (default) makes the end segment a circular arc, higher values hook them. |
| **No bulges** | MetaPost's `...`: each segment stays inside the triangle of its chord and tangents, so no bulges or extra wiggles. |
| **Ignore handles** | Treat every point as a free point, whatever handles it has. Use it on paths drawn with the Curvature Pen (see below). |
| **Replace previous result** | Rebuild the last result in place instead of adding a new path. With this on, moving a slider or ticking a box updates the curve at once. |
| **Stroke with brush** | Stroke the result with the current brush and foreground colour, on a new layer named like the path. |
| **Fill with foreground** | Fill the result with the foreground colour, on that layer. |

For precise values, type into the box next to a slider (Enter applies it), or
use ↑/↓ there to step by 0.01 (curl: 0.1), with Shift for ten times that.
Double-click a slider's name to reset it. The tension slider is logarithmic,
so the range 0.75–1.5, where most of the change happens, gets more room.

![The same points with four tensions](docs/tension.svg)

![The same points with four end curls](docs/curl.svg)

The line at the bottom of the panel reports what happened (red for errors),
and the settings are remembered between sessions. metapath keeps a copy of the
points you drew, so it can rebuild a result with new options even after
Photoshop has thrown the temporary Work Path away.

### metapath and the Curvature Pen

Photoshop's Curvature Pen tool also draws a smooth curve through clicked
points. The two differ in what decides the shape and what you can change:

| | Curvature Pen | metapath |
|---|---|---|
| Works | live, while drawing; drag points to reshape | builds a new path from your points; options update it in place |
| Curve | Adobe's own, undocumented method | Hobby's, solved for the whole path at once; identical to MetaPost |
| Shape controls | none: only moving or adding points changes it | tension, end curl, no bulges |
| Corners | double-click a point | Alt-drag a handle, or one handle |
| Fixed direction at a point | not without converting the point | drag a handle while drawing |
| Stroke and fill | from the Paths panel | optional, on a new layer |

The Curvature Pen gives every point handles. metapath normally reads drawn
handles as fixed directions, so on a Curvature Pen path it would keep the
Curvature Pen's directions and only change the handle lengths. Tick **Ignore
handles** to let metapath choose the directions too: place and adjust the
points with the Curvature Pen, then use metapath's tension and curl on exactly
those points.

### Files

- `metapath-plugin/metapath.ccx` - the plugin, ready to install.
- `metapath-plugin/` - its source: `src/` (manifest, HTML, CSS,
  `main.js`, icons) and `build.sh`, which packs it with the curve code
  into `metapath.ccx`.
- `hobby.jsx` - the curve code, and also a stand-alone ExtendScript
  (File > Scripts > Browse...) that does the same with constants for the
  options (`TENSION`, `ATLEAST`, `CURL`, `IGNORE_HANDLES`).
- `docs/` - the screenshot and the diagrams; `node docs/diagrams.js`
  redraws the diagrams with the same curve code.
- `tests/` - `node tests/metapost.js` compares every control point with
  MetaPost's (needs `mpost`, from TeX Live or MacTeX);
  `metapath-plugin/build.sh && node tests/plugin.js` runs the panel's code
  against a fake Photoshop.

The control points match MetaPost's (`mpost`) for open and closed paths,
tension, `tension atleast`, curl, given directions and corners.

---

# The mathematics

The problem: given points $z_0, z_1, \dots, z_n$, draw a curve through them
that looks the way a person would draw it, with no further input. Photoshop
paths are cubic Bézier curves, so the curve between $z_k$ and $z_{k+1}$ is

```math
B(t) = (1-t)^3 z_k + 3(1-t)^2 t\, u_k + 3(1-t)t^2\, v_{k+1} + t^3 z_{k+1},
\qquad 0 \le t \le 1,
```

and the whole job is choosing the two control points (handles) $u_k$ and
$v_{k+1}$ of every segment. John Hobby's answer (1986), used by MetaFont and
MetaPost, splits that choice in two: first decide the **direction** of the
curve at every point by solving a linear system, then decide **how long**
each handle is with an explicit formula.

Points are treated as complex numbers $z = x + iy$ throughout, which makes
rotations simple: multiplying by $e^{i\theta}$ turns a vector by $\theta$.
The code works in Photoshop's coordinates (y down); that mirrors every
angle, which changes no equation.

## Notation

For each chord and each point:

```math
d_k = z_{k+1} - z_k, \qquad \ell_k = |d_k|, \qquad
\psi_k = \arg\frac{d_k}{d_{k-1}}
```

$\psi_k$ is how much the polygon through the points turns at $z_k$. The
unknowns are two angles per point, both measured from the chords:

- $\theta_k$: the curve leaves $z_k$ in direction $d_k  e^{i\theta_k}$,
  that is $\theta_k$ to the left of the next chord;
- $\varphi_k$: the curve arrives at $z_k$ in direction $d_{k-1}  e^{-i\varphi_k}$,
  that is $\varphi_k$ to the right of the previous chord.

![Chords, turning angle and tangent angles at a point](docs/notation.svg)

At a smooth point the incoming and outgoing directions are the same, so
$\arg(d_{k-1}) - \varphi_k = \arg(d_k) + \theta_k$:

```math
\theta_k + \varphi_k + \psi_k = 0 . \tag{1}
```

## Handle lengths: the velocity function

Given the two end angles of a segment, Hobby chose the handle lengths so that
a circular arc comes out almost exactly circular and straight lines come out
straight:

```math
u_k = z_k + \rho_k\, d_k\, e^{i\theta_k}, \qquad
v_{k+1} = z_{k+1} - \sigma_{k+1}\, d_k\, e^{-i\varphi_{k+1}},
```

![One Bézier segment and its handles](docs/bezier.svg)

```math
\rho_k = \frac{f(\theta_k, \varphi_{k+1})}{\alpha_k}, \qquad
\sigma_{k+1} = \frac{f(\varphi_{k+1}, \theta_k)}{\beta_{k+1}},
```

```math
f(\theta, \varphi) =
\frac{2 + \sqrt 2\,(\sin\theta - \tfrac1{16}\sin\varphi)
                   (\sin\varphi - \tfrac1{16}\sin\theta)
                   (\cos\theta - \cos\varphi)}
     {3\left(1 + \tfrac12(\sqrt5 - 1)\cos\theta + \tfrac12(3 - \sqrt5)\cos\varphi\right)} .
```

$\alpha_k$ is the tension leaving $z_k$ and $\beta_{k+1}$ the tension
arriving at $z_{k+1}$ (metapath uses one tension $T$ for both). Higher tension
means shorter handles and a curve that hugs the chords. As in MetaFont, the
ratio is capped at 4. Two checks: for $\theta = \varphi = 0$, $f = 1/3$, which
puts the handles at a third of a straight chord; for the four corners of a
square ($\theta = \varphi = -45^\circ$) it gives handles of $0.3905 \ell$,
exactly the standard Bézier approximation of a circle,
$\tfrac43\tan(\pi/8) R$.

This function is `velocity` in `hobby.jsx`.

## Choosing the angles: mock curvature

The angles are chosen so that the **curvature is continuous** at every free
point: the curvature at the end of one segment equals the curvature at the
start of the next. Exact Bézier curvature is non-linear in the angles, so Hobby
uses a linear approximation, the *mock curvature*. For tension 1 it is what a
cubic gives for small angles: put the chord on the x-axis, so the curve is
$y(x)$ on $[0, \ell]$ with $y'(0) = \theta$ and $y'(\ell) = -\varphi$; a cubic
with those slopes has

```math
y''(0) = \frac{2\varphi - 4\theta}{\ell}, \qquad
y''(\ell) = \frac{2\theta - 4\varphi}{\ell}.
```

With tensions $\alpha$ (leaving) and $\beta$ (arriving), and dropping the
common factor 2, the mock curvatures at the two ends of a segment are

```math
\kappa_{\text{start}} = \frac{\varphi/\beta - (3 - 1/\beta)\,\theta}{\alpha^2\,\ell},
\qquad
\kappa_{\text{end}} = \frac{\theta/\alpha - (3 - 1/\alpha)\,\varphi}{\beta^2\,\ell}.
```

For $\alpha = \beta = 1$ these are $(\varphi - 2\theta)/\ell$ and
$(\theta - 2\varphi)/\ell$. Tension appears as $1/\alpha$: getting that wrong
was the first bug the MetaPost comparison caught.

### The linear system

Equal mock curvature on the two sides of $z_k$ (end of segment $k-1$, start of
segment $k$), with (1) used to replace every $\varphi$ by $-\theta - \psi$,
gives one linear equation per free point:

```math
A_k\,\theta_{k-1} + (B_k + C_k)\,\theta_k + D_k\,\theta_{k+1}
= -B_k\,\psi_k - D_k\,\psi_{k+1}, \tag{2}
```

```math
A_k = \frac{1}{\alpha_{k-1}\beta_k^2\,\ell_{k-1}}, \quad
B_k = \frac{3 - 1/\alpha_{k-1}}{\beta_k^2\,\ell_{k-1}}, \quad
C_k = \frac{3 - 1/\beta_{k+1}}{\alpha_k^2\,\ell_k}, \quad
D_k = \frac{1}{\beta_{k+1}\alpha_k^2\,\ell_k}.
```

For tension 1, multiplied through by $\ell_{k-1}\ell_k$, this is the equation
derived by hand in `polar.jsx`, the original five-point script this project
grew from (not in this repository):

```math
\ell_k\,\theta_{k-1} + 2(\ell_{k-1} + \ell_k)\,\theta_k + \ell_{k-1}\,\theta_{k+1}
= -2\ell_k\,\psi_k - \ell_{k-1}\,\psi_{k+1}.
```

Each equation involves only three neighbouring unknowns, so the matrix is
**tridiagonal**. It is also **strictly diagonally dominant** when the tension
is more than $2/3$: $B_k > A_k$ and $C_k > D_k$ both reduce to
$3 - 1/T > 1/T$. That is why MetaPost does not allow tension below $3/4$, and
it is what makes the solvers below safe without pivoting.

### End conditions

An open run of points needs one more equation at each end.

**Curl.** With no direction given, the curvature at the end point is made
proportional to the curvature at its neighbour on the same segment, with
factor $\gamma$ (the *curl*, default 1):
$\kappa_{\text{start}} = \gamma \kappa_{\text{end}}$ on the first segment, and
the reverse on the last. Multiplied by $\alpha^2\beta^2$:

```math
\text{start:}\quad
-\bigl(3\beta^2 - \beta + \gamma\alpha\bigr)\,\theta_0
+ \bigl(\beta + \gamma(3\alpha^2 - \alpha)\bigr)\,\varphi_1 = 0,
```

```math
\text{end:}\quad
\bigl(\alpha + \gamma(3\beta^2 - \beta)\bigr)\,\theta_{n-1}
- \bigl(3\alpha^2 - \alpha + \gamma\beta\bigr)\,\varphi_n = 0 .
```

For tension 1 and curl 1 both say $\theta_0 = \varphi_1$: the end segment is
a circular arc. Curl 0 makes the ends straighter; large curl makes them curl in.
A single segment with curl at both ends is a straight line.

**Given direction.** If the drawn handle fixes the direction $\omega$ at an
end, the equation is simply $\theta_0 = \omega - \arg(d_0)$ (or
$\varphi_n = \arg(d_{n-1}) - \omega$ at the far end), wrapped into $(-\pi, \pi]$.

### Corners and fixed directions split the path

A point with a fixed direction or a corner is a **break**: the system does not
need an equation there, because the angle on each side is either given or
comes from a curl condition. metapath walks along the path and solves each run
between consecutive breaks as an open run with the end conditions above. For a
closed path that contains a break, the walk starts at the first break and goes
all the way round to it. A closed path with **no** break has an equation (2)
at every point and no ends; its matrix wraps around (next section).

Unknowns are $\theta_0, \dots, \theta_{n-1}$ and, for the last point of an open
run, one extra unknown $x_n = -\varphi_n$, so every run is a square
$(n+1) \times (n+1)$ tridiagonal system. Afterwards
$\varphi_k = -\theta_k - \psi_k$ at the free interior points.

## Solving the equations

![Shapes of the two kinds of system](docs/matrix.svg)

### Open runs: the Thomas algorithm

A tridiagonal system with sub-diagonal $a_i$, diagonal $b_i$, super-diagonal
$c_i$ and right-hand side $r_i$ is solved by Gaussian elimination that only
touches the three diagonals. A forward sweep:

```math
c'_0 = \frac{c_0}{b_0}, \quad r'_0 = \frac{r_0}{b_0}, \qquad
c'_i = \frac{c_i}{b_i - a_i c'_{i-1}}, \quad
r'_i = \frac{r_i - a_i r'_{i-1}}{b_i - a_i c'_{i-1}},
```

then back-substitution:

```math
x_{n} = r'_{n}, \qquad x_i = r'_i - c'_i\,x_{i+1}.
```

That is $O(n)$ work instead of the $O(n^3)$ of general Gaussian elimination
(as `polar.jsx` did), so a path with hundreds of points is instant. No
pivoting is needed because of the diagonal dominance above.
(`solveTridiagonal` in `hobby.jsx`; *Numerical Recipes* §2.4, `tridag`.)

### Closed paths: Sherman–Morrison

For a closed path without breaks, equation (2) at $z_0$ involves
$\theta_{n-1}$ and the one at $z_{n-1}$ involves $\theta_0$, so the matrix $M$
is tridiagonal plus two corner entries, $\beta = M_{0,n-1}$ and
$\alpha = M_{n-1,0}$. Write it as a tridiagonal matrix plus a rank-one
correction, $M = T + u v^{\mathsf T}$ with $\gamma = -b_0$ and

```math
u = (\gamma, 0, \dots, 0, \alpha)^{\mathsf T}, \qquad
v = (1, 0, \dots, 0, \beta/\gamma)^{\mathsf T},
```

where $T$ is $M$ without the corners and with two diagonal entries changed:
$b_0 - \gamma$ and $b_{n-1} - \alpha\beta/\gamma$. The Sherman–Morrison
formula then gives the solution of $Mx = r$ from two tridiagonal solves:

```math
T y = r, \qquad T q = u, \qquad
x = y - \frac{v \cdot y}{1 + v \cdot q}\; q .
```

Choosing $\gamma = -b_0$ keeps $b_0 - \gamma$ away from cancellation.
Still $O(n)$. (`solveCyclic` in `hobby.jsx`; *Numerical Recipes* §2.7, `cyclic`.)

## No bulges: `tension atleast` (MetaPost's `...`)

With θ and φ on the same side of the chord, the two tangent lines meet at a
point $P$, and the segment stays inside the triangle $z_k P z_{k+1}$ (no
bulge, no inflection) if the handles do not reach past $P$. By the law of
sines that bounds the handle ratios:

```math
\rho \le \frac{\sin\varphi}{\sin(\theta + \varphi)}, \qquad
\sigma \le \frac{\sin\theta}{\sin(\theta + \varphi)} .
```

![The triangle bound with and without No bulges](docs/nobulges.svg)

"No bulges" clips $\rho$ and $\sigma$ to these limits, exactly as MetaFont's
`set_controls` does (with the same tiny safety factor $1 + 2^{-16}$). The
angles themselves are unchanged.

## Verification

Every combination above was compared with MetaPost: the same points were
written as a MetaPost path (`..tension T..`, `..tension atleast T..`,
`{curl c}`, `{dir a}`, corners as `{dir a}z{dir b}` and `{curl c}z{curl c}`,
open and `..cycle`), `mpost` printed its `postcontrol` and `precontrol` points,
and metapath's control points were checked against them. Over 60 paths and
547 points, all agree to within $10^{-4}$ relative, which is MetaPost's own
printing precision.

## References

- John D. Hobby, *Smooth, easy to compute interpolating splines*,
  Discrete & Computational Geometry 1 (1986), 123–140.
- Donald E. Knuth, *The METAFONTbook*, chapter 14 ("Paths"), and
  *METAFONT: The Program*, the part on choosing control points.
- W. H. Press et al., *Numerical Recipes*, §2.4 (tridiagonal systems) and
  §2.7 (cyclic tridiagonal systems, Sherman–Morrison).
