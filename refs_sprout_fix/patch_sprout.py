from pathlib import Path
p = Path('bolk-auth.js')
s = p.read_text(encoding='utf-8')
old = """    if (!t) return;
    e.preventDefault();
    if (state.user) { route(); } else { show('signup'); }
"""
new = """    if (!t) return;
    e.preventDefault();
    /* Keep this same tap from reaching the click-outside-to-close
       listener below (it would close the dialog in the same tap). */
    if (e.stopImmediatePropagation) e.stopImmediatePropagation();
    if (state.user) { route(); } else { show('signup'); }
"""
assert s.count(old) == 1, s.count(old)
s = s.replace(old, new, 1)
assert '.bolk-signup-open' in s
p.write_text(s, encoding='utf-8')
print('patch_sprout ok')
