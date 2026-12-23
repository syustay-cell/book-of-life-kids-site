/* ============================================================================
   Book of Life Kids — bolk-books.js — "Your Books" (delivery UI, 2026-12-22)
   The family's RELEASED personalized books, shown in the account panel.
   Loaded right after bolk-auth.js on the pages that carry the panel (index,
   books, classroom, membership). It adds a "📚 Your Books" row and section
   to the panel's dropdown — same panel, same styling classes already in
   bolk-modern.css (.bolk-dd-sec, .bolk-dd-title, .bolk-gift-row, .bolk-btn)
   — and reads the family's books through the same signed-in Supabase client
   bolk-auth.js exposes as window.BOLK.client.

   Data rules (enforced in the database; repeated in the query):
     * only the signed-in family's OWN rows, and only status = 'released'.
       RLS already hides held / generating / failed rows from a family
       client; pinning profile_id and status here also keeps an owner
       session (RLS lets the owner read all rows for support) to its own
       released books.
     * every open mints a 5-minute signed URL for the private
       'personalization' bucket — never a public link.
     * held, generating and failed books render nothing; failure reaches
       the family by the hold-with-notice email path, not the panel.
     * a membership lapse never hides a released book (staged ruling: they
       were paid for).
   Sponsor celebration (2026-12-22): a family with a released sponsored
   book waiting unacknowledged sees a congratulations card at the top of
   Your Books. The sponsor is NEVER named — "through the pool", full
   stop. Opening the book or closing the card marks the assignment seen
   through sponsor_mark_celebration_seen() (one timestamp column on
   sponsor_assignments; no client write policy is opened).
   No customer-facing internal words.
   ========================================================================== */
(function () {
  'use strict';

  var BUCKET = 'personalization';
  var SIGNED_URL_SECONDS = 300;

  function $(id) { return document.getElementById(id); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function fmtDate(ts) {
    if (!ts) return '';
    try { return new Date(ts).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }); }
    catch (e) { return ''; }
  }
  function sb() { return (window.BOLK && window.BOLK.client) || null; }

  var lastBooksById = {};
  var lastCelebrations = {};
  var CELEBRATE_STYLE_ID = 'bolk-celebrate-style';

  /* The row stores the contract path WITH the bucket prefix
     ('personalization/<profile>/<child>/<cycle>/<book>.pdf'); Storage's
     createSignedUrl wants the object key without it. */
  function bookStoragePath(b) {
    var p = (b && b.storage_path) || '';
    if (!p) return '';
    return p.indexOf(BUCKET + '/') === 0 ? p.slice(BUCKET.length + 1) : p;
  }

  /* Celebration card styling (house palette: green #2e9e5b, gold
     #b8860b, ink #6b4f26, cream #f7ecd2; kids-mode light; gentle
     star-pop entrance; still under reduced motion). */
  function ensureStyle() {
    if ($(CELEBRATE_STYLE_ID)) return;
    var st = document.createElement('style');
    st.id = CELEBRATE_STYLE_ID;
    st.textContent = ''
      + '.bolk-celebrate{position:relative;margin:.15rem 0 .75rem;padding:.9rem .95rem .85rem;border-radius:16px;'
      + 'background:linear-gradient(180deg,#fff9e8 0%,#f7ecd2 100%);border:2px solid #b8860b;'
      + 'box-shadow:0 3px 0 rgba(184,134,11,.35),0 0 0 4px rgba(184,134,11,.10);color:#6b4f26;'
      + 'animation:bolkStarPop .52s cubic-bezier(.2,1.25,.35,1) both;}'
      + '.bolk-celebrate-out{animation:bolkStarOut .26s ease-in both;}'
      + '@keyframes bolkStarPop{0%{opacity:0;transform:translateY(8px) scale(.94)}60%{opacity:1;transform:translateY(0) scale(1.03)}100%{opacity:1;transform:scale(1)}}'
      + '@keyframes bolkStarOut{to{opacity:0;transform:scale(.96)}}'
      + '.bolk-celebrate-text{margin:0 1.5rem .6rem 0;font-size:.97rem;line-height:1.45;color:#6b4f26}'
      + '.bolk-celebrate-open{background:#2e9e5b!important;box-shadow:0 3px 0 #237d47!important;color:#fff!important;width:auto;display:inline-flex;margin-top:.15rem}'
      + '.bolk-celebrate-x{position:absolute;top:.3rem;right:.4rem;border:none;background:transparent;color:#b8860b;font-size:1.2rem;line-height:1;padding:.25rem .4rem;cursor:pointer;border-radius:999px}'
      + '.bolk-celebrate-x:hover,.bolk-celebrate-x:focus{background:rgba(184,134,11,.14)}'
      + '.bolk-book-box{margin:0 0 .45rem;border:1.5px solid #eee3c6;background:linear-gradient(180deg,#fffdf6,#fbf6e7);border-radius:14px;overflow:hidden}'
      + '.bolk-book-head{display:flex;align-items:center;gap:.5rem;width:100%;text-align:left;font-family:inherit;font-size:.93rem;font-weight:800;color:#3a2a18;background:transparent;border:none;padding:.5rem .65rem;cursor:pointer}'
      + '.bolk-book-line{flex:1;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}'
      + '.bolk-book-ham{flex:0 0 auto;font-size:1.1rem;line-height:1;color:#6b4f26;border:1.5px solid #e7dcc0;border-radius:10px;padding:.12rem .4rem;background:#fffdf4}'
      + '.bolk-book-box.open .bolk-book-ham{background:#fdf0d0;border-color:#b8860b}'
      + '.bolk-book-body{display:none;padding:.15rem .65rem .65rem;border-top:1.5px solid rgba(184,134,11,.22)}'
      + '.bolk-book-box.open .bolk-book-body{display:block}'
      + '.bolk-book-facts{font-size:.85rem;font-weight:700;color:#6b4f26;margin:.45rem 0 .5rem}'
      + '@media (prefers-reduced-motion: reduce){.bolk-celebrate,.bolk-celebrate-out{animation:none}}';
    document.head.appendChild(st);
  }

  /* Smallest honest seen-marker: one timestamp on the assignment row,
     set only through the database function for the caller's own row. */
  function markSeen(client, assignmentId) {
    if (!client || !client.rpc || !assignmentId) return;
    try {
      var r = client.rpc('sponsor_mark_celebration_seen', { p_assignment_id: assignmentId });
      if (r && r.catch) r.catch(function () {});
    } catch (e) {}
  }
  function removeCard(assignmentId) {
    var card = document.querySelector('[data-celebrate="' + assignmentId + '"]');
    if (card) {
      card.classList.add('bolk-celebrate-out');
      setTimeout(function () { if (card.parentNode) card.parentNode.removeChild(card); }, 260);
    }
    delete lastCelebrations[assignmentId];
  }

  /* Add the menu row + section once the panel's dropdown menu exists
     (bolk-auth.js builds #bolk-menu-head on the first signed-in render).
     Nothing is added before login: the menu head only exists signed in. */
  function ensureUI() {
    var head = $('bolk-menu-head');
    if (!head) return false;
    if (!$('bolk-menu-books')) {
      var nav = head.querySelector('.bolk-menu');
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'bolk-menu-row';
      btn.id = 'bolk-menu-books';
      btn.innerHTML = '📚 Your Books';
      var giftsBtn = $('bolk-menu-gifts');
      if (nav && giftsBtn && giftsBtn.parentNode === nav) nav.insertBefore(btn, giftsBtn);
      else if (nav) nav.appendChild(btn);
      btn.addEventListener('click', function () {
        var t = $('bolk-books-box');
        if (t) t.scrollIntoView({ behavior: 'smooth', block: 'start' });
      });
    }
    if (!$('bolk-books-box')) {
      var box = document.createElement('div');
      box.id = 'bolk-books-box';
      box.className = 'bolk-dd-sec';
      var ref = $('bolk-ref-box');
      if (ref && ref.parentNode) ref.parentNode.insertBefore(box, ref);
      else head.appendChild(box);
    }
    return true;
  }

  function booksErrorHTML() {
    return '<div class="bolk-dd-title">📚 Your Books</div>'
      + '<p class="bolk-note" style="text-align:left">⚠️ We could not load your books just now.</p>'
      + '<button type="button" class="bolk-btn small" id="bolk-books-retry">↻ Try again</button>';
  }

  function refresh() {
    var box = $('bolk-books-box');
    var client = sb();
    if (!box || !client || !client.auth || !client.auth.getSession) return;
    client.auth.getSession().then(function (s) {
      var user = s && s.data && s.data.session && s.data.session.user;
      if (!user) {
        /* Signed out: nothing of the family's stays in the panel. */
        lastBooksById = {};
        box.innerHTML = '';
        return;
      }
      function showError() {
        box.innerHTML = booksErrorHTML();
        var rb = $('bolk-books-retry');
        if (rb) rb.addEventListener('click', refresh);
      }
      box.innerHTML = '<div class="bolk-dd-title">📚 Your Books</div>'
        + '<p class="bolk-note" style="text-align:left">Loading your books…</p>';
      var booksQ = client.from('personalized_books')
        .select('id,child_id,child_name,book_title,book_slug,page_count,storage_path,created_at')
        .eq('profile_id', user.id)
        .eq('status', 'released')
        .order('created_at', { ascending: false });
      /* Sponsored-book celebrations (2026-12-22): a released sponsored
         book waiting unacknowledged shows a congratulations card at the
         top of Your Books. The query is optional: before the seen-marker
         migration is applied the column does not exist, the query
         returns an error, and the books list works unchanged. The
         sponsor is never named. */
      var celebrateQ = client.from('sponsor_assignments')
        .select('id,book_key,child_id,released_on')
        .eq('profile_id', user.id)
        .eq('kind', 'book')
        .is('celebration_seen_at', null)
        .order('released_on', { ascending: false });
      Promise.all([
        Promise.resolve(booksQ).catch(function () { return { error: true }; }),
        Promise.resolve(celebrateQ).catch(function () { return { error: true }; })
      ]).then(function (rs) {
        var r = rs[0], cr = rs[1];
          if (r.error) { showError(); return; }
          var books = r.data || [];
          var assigns = (!cr || cr.error) ? [] : (cr.data || []);
          lastBooksById = {};
          lastCelebrations = {};
          ensureStyle();
          var h = '';
          /* Congratulations card(s) — top of Your Books. Only when the
             sponsored book is actually RELEASED in their books. */
          assigns.forEach(function (a) {
            if (!a || !a.book_key) return;
            var match = null;
            books.forEach(function (b) {
              if (!match && b.book_slug === a.book_key && (!a.child_id || !b.child_id || String(b.child_id) === String(a.child_id))) match = b;
            });
            if (!match) books.forEach(function (b) { if (!match && b.book_slug === a.book_key) match = b; });
            if (!match) return;
            lastBooksById[match.id] = match;
            lastCelebrations[a.id] = { assignment: a, book: match };
            var cTitle = match.book_title || match.book_slug || 'Your book';
            h += '<div class="bolk-celebrate" data-celebrate="' + esc(a.id) + '" role="region" aria-label="Congratulations">'
              + '<button type="button" class="bolk-celebrate-x" data-celebrate-close="' + esc(a.id) + '" aria-label="Close congratulations">×</button>'
              + '<p class="bolk-celebrate-text">🎉 Congratulations! <strong>' + esc(cTitle) + '</strong> is yours — a gift through the Book of Life Kids pool.</p>'
              + '<button type="button" class="bolk-btn small bolk-celebrate-open" data-celebrate-open="' + esc(a.id) + '" data-open-book="' + esc(match.id) + '">Open your book →</button>'
              + '</div>';
          });
          h += '<div class="bolk-dd-title">📚 Your Books</div>';
          if (!books.length) {
            h += '<p class="bolk-note" style="text-align:left">Your first personalized book will appear here.</p>';
            box.innerHTML = h;
            return;
          }
          books.forEach(function (b) {
            lastBooksById[b.id] = b;
            var title = b.book_title || b.book_slug || 'Personalized book';
            var bits = [];
            if (b.page_count) bits.push(b.page_count + (b.page_count === 1 ? ' page' : ' pages'));
            var when = fmtDate(b.created_at);
            if (when) bits.push(when);
            /* Closed sliding box (Serg, 2026-12-23 2:26 PM): one line + hamburger
               handle; tap opens, tap again shuts; one book open at a time. */
            h += '<div class="bolk-book-box" data-book-box="' + esc(b.id) + '">'
              + '<button type="button" class="bolk-book-head" data-book-toggle="' + esc(b.id) + '" aria-expanded="false">'
              + '<span class="bolk-book-line"><strong>' + esc(b.child_name) + '</strong> · ' + esc(title) + '</span>'
              + '<span class="bolk-book-ham" aria-hidden="true">☰</span></button>'
              + '<div class="bolk-book-body">'
              + '<div class="bolk-book-facts">' + (bits.length ? esc(bits.join(' · ')) : 'Personalized book') + '</div>'
              + '<button type="button" class="bolk-btn small" data-open-book="' + esc(b.id) + '"'
              + (bookStoragePath(b) ? '' : ' disabled') + '>📖 Open book</button></div></div>';
          });
          h += '<p class="bolk-note" style="text-align:left">Each book opens with a private link that works for 5 minutes.</p>'
            + '<p class="bolk-msg" id="bolk-books-msg" role="status"></p>';
          box.innerHTML = h;
        }, showError);
    }, function () {});
  }

  /* Open book: mint a short-lived signed URL for the private bucket, then
     send a tab to it. The tab opens on the tap itself so the browser's
     pop-up guard allows it. */
  function bookMsg(text) {
    var m = $('bolk-books-msg');
    if (m) { m.textContent = text; m.className = 'bolk-msg err'; }
  }
  document.addEventListener('click', function (ev) {
    var t = ev.target && ev.target.closest ? ev.target : null;
    if (!t) return;
    /* Any tap on the corner account button: the panel is opening — make
       sure the section is there and fresh (and cleared when signed out). */
    if (t.closest('.bolk-corner-btn')) {
      setTimeout(function () { if (ensureUI()) refresh(); }, 60);
      return;
    }
    /* Closing the celebration card without opening the book: the
       family acknowledged it — mark it seen and put the card away. */
    var closeCel = t.closest('[data-celebrate-close]');
    if (closeCel) {
      var closeId = closeCel.getAttribute('data-celebrate-close');
      markSeen(sb(), closeId);
      removeCard(closeId);
      return;
    }
    /* Leaving: clear the family's books from the panel at once. */
    if (t.closest('#bolk-menu-signout') || t.closest('#bolk-logout')) {
      lastBooksById = {};
      lastCelebrations = {};
      var b0 = $('bolk-books-box');
      if (b0) b0.innerHTML = '';
      return;
    }
    var bkToggle = t.closest('[data-book-toggle]');
    if (bkToggle) {
      var bkId = bkToggle.getAttribute('data-book-toggle');
      var boxes = document.querySelectorAll('.bolk-book-box');
      var wasOpen = false;
      boxes.forEach(function (bx) { if (bx.classList.contains('open') && bx.getAttribute('data-book-box') === bkId) wasOpen = true; });
      boxes.forEach(function (bx) {
        var on = !wasOpen && bx.getAttribute('data-book-box') === bkId;
        bx.classList.toggle('open', on);
        var hd = bx.querySelector('.bolk-book-head');
        if (hd) hd.setAttribute('aria-expanded', on ? 'true' : 'false');
      });
      return;
    }
    var openBtn = t.closest('[data-open-book]');
    if (!openBtn) return;
    var client = sb();
    var book = lastBooksById[openBtn.getAttribute('data-open-book')] || null;
    var path = bookStoragePath(book);
    if (!client || !path) {
      bookMsg('That book could not open just now — please try again in a moment.');
      return;
    }
    var win = null;
    try { win = window.open('', '_blank'); } catch (e) { win = null; }
    openBtn.disabled = true;
    client.storage.from(BUCKET).createSignedUrl(path, SIGNED_URL_SECONDS).then(function (r) {
      openBtn.disabled = false;
      if (r.error || !r.data || !r.data.signedUrl) {
        if (win) { try { win.close(); } catch (e) {} }
        bookMsg('That book could not open just now — please try again in a moment.');
        return;
      }
      /* Opening a celebrated book marks its assignment seen. */
      var celId = openBtn.getAttribute('data-celebrate-open');
      if (celId) { markSeen(client, celId); removeCard(celId); }
      if (win) win.location.href = r.data.signedUrl;
      else window.location.href = r.data.signedUrl;
    }, function () {
      openBtn.disabled = false;
      if (win) { try { win.close(); } catch (e) {} }
      bookMsg('That book could not open just now — please try again in a moment.');
    });
  });

  /* The menu head is created on the first signed-in account render and can
     appear after the panel opens (async profile load). Watch for it once;
     the corner-button tap above keeps the section fresh afterwards. */
  function watch() {
    if (ensureUI()) { refresh(); return; }
    if (window.MutationObserver) {
      var obs = new MutationObserver(function () {
        if (ensureUI()) { obs.disconnect(); refresh(); }
      });
      obs.observe(document.body, { childList: true, subtree: true });
      setTimeout(function () { try { obs.disconnect(); } catch (e) {} }, 20000);
    }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', watch);
  else watch();
})();
