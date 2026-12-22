#!/usr/bin/env python3
"""Letterform fidelity patch (Bet's heel) on top of the dot-gap fix."""
import sys
from pathlib import Path

src = Path("classroom.js").read_text(encoding="utf-8")
s = src


def rep(old: str, new: str) -> None:
    global s
    n = s.count(old)
    assert n == 1, f"expected 1, got {n}: {old[:70]!r}"
    s = s.replace(old, new, 1)


# 1) thickness map + helper right after thinning
rep(
    """  function skeletonPaths(bin, gw, gh, spacing) {
    var skel = thinZS(bin, gw, gh);
    var N = gw * gh, i, j, x, y;""",
    """  function skeletonPaths(bin, gw, gh, spacing) {
    var skel = thinZS(bin, gw, gh);
    var N = gw * gh, i, j, x, y;
    /* INK THICKNESS MAP (letterform fidelity, 2026-12-22, Serg's
       Bet catch): distance from every mask pixel to the nearest
       background pixel (chamfer 1 / 1.414), in grid units. A true
       letterform protrusion (Bet's heel, a serif foot, a final
       letter's tail) ends in solid ink — its free-end pixel sits
       inside the glyph (radius >= 2 grid px) — while a thinning hair
       from a staircase edge ends on the penumbra (radius 1-2). The
       prune rules use this to never delete a real feature. */
    var dtMap = (function () {
      var INF = 1e9, dt = new Float32Array(N), k2;
      for (k2 = 0; k2 < N; k2++) dt[k2] = bin[k2] ? INF : 0;
      for (var yy = 0; yy < gh; yy++) for (var xx = 0; xx < gw; xx++) {
        var ii = yy * gw + xx; if (!bin[ii]) continue;
        var m = dt[ii];
        if (xx > 0) m = Math.min(m, dt[ii - 1] + 1);
        if (yy > 0) m = Math.min(m, dt[ii - gw] + 1);
        if (xx > 0 && yy > 0) m = Math.min(m, dt[ii - gw - 1] + 1.414);
        if (xx < gw - 1 && yy > 0) m = Math.min(m, dt[ii - gw + 1] + 1.414);
        dt[ii] = m;
      }
      for (var yy2 = gh - 1; yy2 >= 0; yy2--) for (var xx2 = gw - 1; xx2 >= 0; xx2--) {
        var i2 = yy2 * gw + xx2; if (!bin[i2]) continue;
        var m2 = dt[i2];
        if (xx2 < gw - 1) m2 = Math.min(m2, dt[i2 + 1] + 1);
        if (yy2 < gh - 1) m2 = Math.min(m2, dt[i2 + gw] + 1);
        if (xx2 < gw - 1 && yy2 < gh - 1) m2 = Math.min(m2, dt[i2 + gw + 1] + 1.414);
        if (xx2 > 0 && yy2 < gh - 1) m2 = Math.min(m2, dt[i2 + gw - 1] + 1.414);
        dt[i2] = m2;
      }
      return dt;
    })();
    /* A real letterform protrusion ends in solid ink (>= 2 grid px
       radius at its free end); a raster hair ends on the penumbra. */
    function isLetterProtrusion(pts, freeIdx) {
      if (!pts || pts.length < 2) return false;
      var e = freeIdx === undefined ? pts[0] : freeIdx;
      return dtMap[e] >= 2.0;
    }
    var droppedBranches = [], droppedSegs = [];""",
)

# 2) branch pruning: never prune a letterform protrusion; remember what was dropped
rep(
    """        if (isSpur) for (var kp = 0; kp < pathPx.length - 1; kp++) kill.push(pathPx[kp]);""",
    """        if (isSpur && !isLetterProtrusion(pathPx, pathPx[0])) {
          droppedBranches.push(pathPx.slice());
          for (var kp = 0; kp < pathPx.length - 1; kp++) kill.push(pathPx[kp]);
        }""",
)

# 3) spur pruning: same protection; remember dropped segments
rep(
    """        if (sibling) drop[si] = 1;
      });""",
    """        if (sibling && !isLetterProtrusion(s.pts, free0 ? e0 : e1)) {
          drop[si] = 1;
          droppedSegs.push(s.pts.slice());
        }
      });""",
)

# 4) fidelity check + restore after pruning
rep(
    """    if (!segs.length) return [];
    /* Components via union-find over shared pixels. */""",
    """    if (!segs.length) return [];
    /* LETTERFORM FIDELITY CHECK (2026-12-22, Serg's Bet catch): the
       pruning above may only remove raster hairs. Every dropped
       branch is compared against the glyph's own ink: a protrusion
       whose free end is solid ink (thickness >= 2 grid px) is a true
       letterform feature (Bet's heel, a serif foot, a final letter's
       tail) and is restored to the skeleton, so it gets its dots. */
    (function restoreLetterformFeatures() {
      if (!droppedBranches.length && !droppedSegs.length) return;
      var present = new Uint8Array(N);
      segs.forEach(function (s2) { s2.pts.forEach(function (p) { present[p] = 1; }); });
      droppedBranches.concat(droppedSegs).forEach(function (pts) {
        if (!pts || pts.length < 2) return;
        var e0 = pts[0], e1 = pts[pts.length - 1];
        if (!present[e0] && !present[e1]) return; /* not attached to a kept path */
        var freeE = present[e0] ? e1 : e0;
        if (!isLetterProtrusion(pts, freeE)) return;
        segs.push({ pts: pts.slice(), loop: false });
        pts.forEach(function (p) { present[p] = 1; });
      });
    })();
    /* Components via union-find over shared pixels. */""",
)

out = Path(sys.argv[1] if len(sys.argv) > 1 else "classroom.js")
out.write_text(s, encoding="utf-8")
print("wrote", out, len(s), "bytes")
