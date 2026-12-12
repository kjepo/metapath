# metapath

Hobby's curve algorithm (as in MetaFont and MetaPost) for Photoshop paths.

Draw a path with the Pen tool: click for a free point, drag to fix the curve's
direction there, Alt-drag a handle for a corner. metapath builds a smooth
curve through the points, with MetaPost's tension, `...` (no bulges) and curl.

- `metapath-plugin/` - UXP panel for Photoshop 23.3+. Run `./build.sh` to
  make `metapath.ccx`, then double-click it to install.
- `hobby.jsx` - the same as an ExtendScript (File > Scripts), and the source
  of the curve maths that `build.sh` packs into the plugin.

The control points match MetaPost's (`mpost`) for open and closed paths,
tension, `tension atleast`, curl, given directions and corners.
