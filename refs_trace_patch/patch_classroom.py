#!/usr/bin/env python3
"""Apply the trace dot-gap + tip fix to classroom.js (dot placement only)."""
import sys
from pathlib import Path

src = Path("classroom.js").read_text(encoding="utf-8")
s = src


def rep(old: str, new: str) -> None:
    global s
    n = s.count(old)
    assert n == 1, f"expected 1, got {n}: {old[:70]!r}"
    s = s.replace(old, new, 1)


# 1) run bookkeeping in flushRun
rep(
    """    var out = [], segCounter = 0;
    compList.forEach(function (comp) {""",
    """    var out = [], segCounter = 0;
    var runCounter = 0, runTips = {};
    compList.forEach(function (comp) {""",
)

rep(
    """      var run = [];
      function flushRun() {
        if (!run.length) return;
        var P = [];""",
    """      var run = [];
      function flushRun() {
        if (!run.length) return;
        var runId = runCounter++;
        var P = [];""",
)

rep(
    """        var prev = P[0], carry = 0;
        out.push({ x: prev.x, y: prev.y, seg: prev.seg, segStart: false });""",
    """        var prev = P[0], carry = 0;
        var runStart = { x: prev.x, y: prev.y, seg: prev.seg };
        out.push({ x: prev.x, y: prev.y, seg: prev.seg, segStart: false, run: runId });""",
)

rep(
    """            var qq = { x: prev.x + (p.x - prev.x) * (t / d), y: prev.y + (p.y - prev.y) * (t / d), seg: prev.seg };""",
    """            var qq = { x: prev.x + (p.x - prev.x) * (t / d), y: prev.y + (p.y - prev.y) * (t / d), seg: prev.seg, run: runId };""",
)

rep(
    """        var lastP = P[P.length - 1], lastDot = out[out.length - 1];
        if (Math.hypot(lastP.x - lastDot.x, lastP.y - lastDot.y) > spacing * 0.45) out.push({ x: lastP.x, y: lastP.y, seg: lastP.seg, segStart: false });
        run = [];""",
    """        var lastP = P[P.length - 1], lastDot = out[out.length - 1];
        if (Math.hypot(lastP.x - lastDot.x, lastP.y - lastDot.y) > spacing * 0.45) out.push({ x: lastP.x, y: lastP.y, seg: lastP.seg, segStart: false, run: runId });
        runTips[runId] = { start: runStart, end: { x: lastP.x, y: lastP.y, seg: lastP.seg } };
        run = [];""",
)

# 2) after thinning: tips + gap fill (dot placement only)
rep(
    """    var seenSeg = {};
    keptDots.forEach(function (d) { d.segStart = !seenSeg[d.seg]; seenSeg[d.seg] = 1; });
    out = keptDots;
    if (out.length) out[0].segStart = true;
    return out;
  }""",
    """    out = keptDots;
    /* DOT GAP FILL + STROKE TIPS (dot placement only, 2026-12-22,
       Serg's live catch): the culling above can leave a stretch
       wider than the dot spacing and can thin a stroke's tip away.
       Walk each stroke (a continuous sampled run, plus a run-to-run
       step the build's 1.5-spacing break rule already treats as ONE
       stroke) and: put a dot at each stroke's start and end tip,
       then insert evenly spaced dots in any stretch wider than 1.2
       spacings so no gap inside a stroke exceeds the normal
       spacing. Strokes, order, breaks and connection rules are
       untouched — only dot positions and count change. */
    (function fillDotGaps() {
      var n = out.length, i;
      if (!n) return;
      var byRun = {}, runOrder = [];
      for (i = 0; i < n; i++) {
        var d = out[i];
        if (d.run === undefined) {
          d.run = "x" + i;
          runTips[d.run] = { start: { x: d.x, y: d.y, seg: d.seg }, end: { x: d.x, y: d.y, seg: d.seg } };
        }
        if (!byRun[d.run]) { byRun[d.run] = []; runOrder.push(d.run); }
        byRun[d.run].push(d);
      }
      var eps = spacing * 0.45, eps2 = eps * eps, filled = [];
      function dd(a, b) { var dx = a.x - b.x, dy = a.y - b.y; return dx * dx + dy * dy; }
      runOrder.forEach(function (rid) {
        var arr = byRun[rid], tip = runTips[rid];
        if (!tip) { filled = filled.concat(arr); return; }
        /* Tip dots: always a dot at the run's start and end point.
           A kept dot within 0.45 spacings of the tip is moved onto
           it (no micro-step); otherwise the tip dot is added. */
        if (dd(arr[0], tip.start) > eps2) {
          arr.unshift({ x: tip.start.x, y: tip.start.y, seg: tip.start.seg, segStart: false, run: rid });
        } else if (dd(arr[0], tip.start) > 0) {
          arr[0] = { x: tip.start.x, y: tip.start.y, seg: arr[0].seg, segStart: arr[0].segStart, run: rid };
        }
        var lastA = arr[arr.length - 1];
        if (dd(lastA, tip.end) > eps2) {
          arr.push({ x: tip.end.x, y: tip.end.y, seg: tip.end.seg, segStart: false, run: rid });
        } else if (dd(lastA, tip.end) > 0) {
          arr[arr.length - 1] = { x: tip.end.x, y: tip.end.y, seg: lastA.seg, segStart: lastA.segStart, run: rid };
        }
        filled = filled.concat(arr);
      });
      /* Fill inside each build-stroke: same-run gaps of any size,
         and run-to-run steps the build still joins (<= 1.5
         spacings). A step beyond that is a stroke break — left
         alone. Insert the fewest evenly spaced dots that keep
         every gap at or under one spacing. */
      var res = [filled[0]];
      for (i = 1; i < filled.length; i++) {
        var a = res[res.length - 1], b = filled[i];
        var dist = Math.hypot(b.x - a.x, b.y - a.y);
        var sameStroke = a.run === b.run ? true : dist <= spacing * 1.5;
        if (sameStroke && dist > spacing * 1.2) {
          var parts = Math.ceil(dist / spacing);
          for (var q = 1; q < parts; q++) {
            res.push({ x: a.x + (b.x - a.x) * q / parts, y: a.y + (b.y - a.y) * q / parts, seg: a.seg, segStart: false, run: a.run });
          }
        }
        res.push(b);
      }
      out = res;
    })();
    var seenSeg = {};
    out.forEach(function (d) { d.segStart = !seenSeg[d.seg]; seenSeg[d.seg] = 1; });
    if (out.length) out[0].segStart = true;
    return out;
  }""",
)

out = Path(sys.argv[1] if len(sys.argv) > 1 else "classroom-fixed.js")
out.write_text(s, encoding="utf-8")
print("wrote", out, len(s), "bytes")
