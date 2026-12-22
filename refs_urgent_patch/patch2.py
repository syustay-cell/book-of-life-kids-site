import re
from pathlib import Path
def rep(s, old, new, n=1):
    c = s.count(old)
    assert c == n, f"expected {n}, got {c}: {old[:80]!r}"
    return s.replace(old, new)

# ---------------- membership.html ----------------
p = Path('membership.html'); s = p.read_text(encoding='utf-8')
s = rep(s,
  "<li><strong>Every book, open in full</strong> — and a new Parsha book every single week, at each child's own level.</li>",
  "<li><strong>Samples of every book</strong> — look inside every new Parsha book, every single week, at each child's own level.</li>")
s = rep(s,
  "<li><strong>Every movie, in full</strong> — the whole library, not just previews.</li>",
  "<li><strong>Previews of every movie</strong> — every preview in the library, not just a taste.</li>")
s = rep(s,
  "<li><strong>Unlimited listening</strong> — every read-aloud page, as many times as your children ask (and they will ask).</li>",
  "<li><strong>Read-aloud previews every week</strong> — listen to previews of every book, as many times as your children ask (and they will ask).</li>")
s = rep(s, "<p class=\"point\">Everything digital opens — for the whole family, every child included.</p>", "<p class=\"point\">Samples and previews of every book and movie — for the whole family, every child included.</p>")
s = rep(s, "No boxes at all is fine too: the membership alone opens the whole digital house.", "No boxes at all is fine too: the membership alone opens samples and previews of every book and movie.")
pat = re.compile(r'<p style="margin-top:\.7rem">\s*<a class="cta" href="https://buy\.stripe\.com/4gM8wQc6j91Y6QObcyeIw05"[\s\S]*?</p>')
assert len(pat.findall(s)) == 1, len(pat.findall(s))
s = pat.sub('<p style="margin-top:.7rem;font-weight:700;color:#6b4f26">Being connected — online sponsorship checkout is not open yet.</p>', s, count=1)
old_member = "member: { name: 'Rising Star ⭐', have: 'every book opens in full, every movie plays, and listening is unlimited — for every child in your family', next: 'Just roam the house; everything is open. Your Rising Star card above is marked “This is you.”' },"
new_member = "member: { name: 'Rising Star ⭐', have: 'samples and previews of every book and movie — for every child in your family', next: 'Look inside every new book and watch the previews. Member Plus opens the books in full and brings the printed books to your door. Your Rising Star card above is marked “This is you.”' },"
s = rep(s, old_member, new_member)
assert 'buy.stripe.com' not in s, 'membership still has stripe links'
p.write_text(s, encoding='utf-8')

# ---------------- index.html ----------------
p = Path('index.html'); s = p.read_text(encoding='utf-8')
s = rep(s, "<p>One family journey: start free, open everything digital as a Member, or receive the printed books at your door with Member Plus.</p>", "<p>One family journey: start free, open samples and previews of every book and movie as a Member, or receive the printed books at your door with Member Plus.</p>")
pat = re.compile(r'<p><strong>⭐ One membership opens the whole house</strong>[^<]*</p>')
assert len(pat.findall(s)) == 1
s = pat.sub('<p><strong>⭐ One membership for the whole family</strong> — start free, and when your family is ready, Member opens samples and previews of every book and movie, plus all the games, the classroom, and the practice room. Member Plus opens the books in full and brings the printed books to your door.</p>', s, count=1)
p.write_text(s, encoding='utf-8')

# ---------------- bolk-auth.js ----------------
p = Path('bolk-auth.js'); s = p.read_text(encoding='utf-8')
s = rep(s,
  "'Welcome to ' + name + '! Your membership is live — every book opens in full, every movie plays, and listening is unlimited, for every child in your family. It is all open now, under your name in the corner.'",
  "'Welcome to ' + name + '! Your membership is live — samples and previews of every book and movie are open now, for every child in your family. It is all open now, under your name in the corner.'")
p.write_text(s, encoding='utf-8')

# ---------------- letters-data.js ----------------
p = Path('letters-data.js'); s = p.read_text(encoding='utf-8')
old = 'נ\u05b5ש\u05b6\u05c1ר'; new = 'נ\u05b6ש\u05b6\u05c1ר'
assert s.count(old) == 1, s.count(old)
s = s.replace(old, new, 1)
assert [hex(ord(c)) for c in new] == ['0x5e0','0x5b6','0x5e9','0x5b6','0x5c1','0x5e8']
p.write_text(s, encoding='utf-8')
print('patch2 ok')
