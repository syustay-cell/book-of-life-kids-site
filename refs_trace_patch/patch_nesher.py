#!/usr/bin/env python3
"""One-line correction: Nesher word pointing -> segol under both letters (Deut 32:11)."""
from pathlib import Path

p = Path("letters-data.js")
s = p.read_text(encoding="utf-8")
wrong = '"word": "\u05e0\u05b5\u05e9\u05b6\u05c1\u05e8"'   # tsere under the Nun
right = '"word": "\u05e0\u05b6\u05e9\u05b6\u05c1\u05e8"'   # segol under both letters
assert s.count(wrong) == 1, f"expected exactly 1 wrong Nesher line, got {s.count(wrong)}"
assert s.count(right) == 0, "right form already present"
s2 = s.replace(wrong, right, 1)
assert len(s2) == len(s)
p.write_text(s2, encoding="utf-8")
# verify by codepoints
w = right.split('"')[3]
cp = [hex(ord(c)) for c in w]
assert cp == ['0x5e0', '0x5b6', '0x5e9', '0x5b6', '0x5c1', '0x5e8'], cp
assert "\u05b5" not in w
print("Nesher pointing fixed:", cp)
