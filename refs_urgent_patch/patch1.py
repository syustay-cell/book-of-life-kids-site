import re, sys
from pathlib import Path
def rep(s, old, new, n=1):
    c = s.count(old)
    assert c == n, f"expected {n}, got {c}: {old[:80]!r}"
    return s.replace(old, new)

NOTE = '<p class="center" style="font-weight:700;color:#6b4f26">Being connected — online checkout for this card is not open yet.</p>'
def cardnote(extra=''):
    return '<p style="margin:.6rem 0;font-weight:700;color:#6b4f26">Being connected — online checkout for this card is not open yet.' + extra + '</p>'
MEMEXTRA = ' The <a href="membership.html#calculator">membership calculator</a> is the live way to join today.'

# ---------------- shop.html ----------------
p = Path('shop.html'); s = p.read_text(encoding='utf-8')
s = rep(s,
  '<p class="price-line">Price: <s style="font-size:.82em;color:#8a6d3b">$20</s> <strong>$15</strong> — one time</p>',
  '<p class="price-line">Opening price $15 through January 21, 2027 — regular price $19.99 from January 21, 2027.</p>')
s = rep(s,
  "<li>Every book, open in full — and a new Parsha book every week, at each child's own level</li>",
  "<li><strong>Samples of every book</strong> — look inside every new Parsha book, every week, at each child's own level</li>")
s = rep(s,
  "<li>Every movie in full, and unlimited listening — every read-aloud page, as often as they ask</li>",
  "<li><strong>Previews of every movie</strong>, and a few full listens every week — read-aloud previews for every child, as often as they ask</li>")
s = rep(s, '<div class="bk-sub">Everything digital opens</div>', '<div class="bk-sub">Samples and previews</div>')
s = rep(s, '<h3>⭐ Member — Everything Digital</h3>', '<h3>⭐ Member — Samples and Previews</h3>')
s = rep(s,
  "<li>Everything Member opens is included too — every book in full on screen, every movie, unlimited listening, and the full play room</li>",
  "<li>Plus opens the books in full on screen — every book, every movie, unlimited listening, and the full play room</li>")
for key in ['monthly-box','member','member-plus','bar-mitzvah','birthday-month','sponsor-books','sponsor-bar-mitzvah']:
    pat = re.compile(r'<p class="btnrow">(?:(?!</p>).)*?data-product="' + re.escape(key) + r'"(?:(?!</p>).)*?</p>')
    assert len(pat.findall(s)) == 1, key
    s = pat.sub(cardnote(MEMEXTRA if key in ('member','member-plus','monthly-box') else ''), s, count=1)
for u in ['aFabJ20nB4LIcb8cgCeIw04','bJe4gAeer4LI6QO2G2eIw00','aFa14ofiv0vs1wufsOeIw06']:
    pat = re.compile(r' · <a href="https://buy\.stripe\.com/' + u + r'"[^>]*>Pay yearly →</a>')
    assert len(pat.findall(s)) == 1, u
    s = pat.sub('', s, count=1)
s = re.sub(r'var PRODUCT_STRIPE=\{[\s\S]*?\};', 'var PRODUCT_STRIPE={}; /* paused 2026-12-22 R5: legacy payment links off the page */', s, count=1)
s = re.sub(r'\n  var STRIPE=\{[\s\S]*?\};', "\n  var STRIPE={}; /* paused 2026-12-22 R5: legacy payment links off the page */", s, count=1)
assert 'buy.stripe.com' not in s, 'shop still has stripe links'
p.write_text(s, encoding='utf-8')

# ---------------- sponsor.html ----------------
p = Path('sponsor.html'); s = p.read_text(encoding='utf-8')
pat = re.compile(r'<p class="center">\s*<button class="cta tz-add" type="button" data-tz-add="(?:sponsor-books|sponsor-bar-mitzvah)">[\s\S]*?</p>')
assert len(pat.findall(s)) == 2, len(pat.findall(s))
s = pat.sub(NOTE, s)
pat = re.compile(r'\s*<p class="center" style="font-size:\.92rem">Pay securely with Stripe —[^<]*</p>')
assert len(pat.findall(s)) == 2, len(pat.findall(s))
s = pat.sub('', s)
assert 'buy.stripe.com' not in s, 'sponsor still has stripe links'
p.write_text(s, encoding='utf-8')
print('patch1 ok')
