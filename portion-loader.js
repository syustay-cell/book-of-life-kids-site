/* Book of Life Kids — portion-loader.js
   The scroll text lives behind the member lock (plan: SHOMER-SHABBAT
   access gate, Serg's ruling 2026-12-24: "It's not kosher" outside the
   lock). The portion entries sit in the portion_texts table; the
   database only answers a session with digital access (member, owner,
   or granted) — logged-out and free accounts get zero rows, and
   window.PORTIONS simply stays empty, which is exactly what the
   pages' own member-lock paths already handle.
   Replaces the old public static file content/portion-data.js.
   On arrival the loader sets window.PORTIONS (in reading order) and
   fires the "bolk:portions" event so pages can re-render what they
   first painted without it. */
(function () {
  window.PORTIONS = window.PORTIONS || [];
  var SUPABASE_URL = 'https://brtflcjxriwpdgrmiflm.supabase.co';
  var SUPABASE_KEY = 'sb_publishable_YsETejfKxXPakgipzksVvQ_Mmo7ewnO';

  function loadScript(src, cb) {
    var s = document.createElement('script');
    s.src = src; s.onload = cb; s.onerror = function () { cb(new Error('sdk')); };
    document.head.appendChild(s);
  }

  function deliver(rows) {
    if (!rows || !rows.length) return; // no access: PORTIONS stays empty
    var entries = rows.map(function (r) { return r.entry; });
    window.PORTIONS = entries;
    try { document.dispatchEvent(new CustomEvent('bolk:portions')); } catch (e) {}
  }

  function settle() {
    window.BOLK_PORTIONS_STATE = 'ready';
    try { document.dispatchEvent(new CustomEvent('bolk:portions')); } catch (e) {}
  }

  /* 2026-12-31 fix: a failed request used to abandon the load with the
     state unset, so the scroll sat on "being prepared" forever (found by
     a cold free-account walk: one errored portion_texts request — e.g.
     an expired token — stranded the dialog with no retry and no honest
     message). Now a failure retries twice (a fresh token usually lands
     by then), and if it still fails the loader marks the error and
     settles, so every page lands on a truthful message. */
  function fetchPortions(client, attempt) {
    attempt = attempt || 0;
    client.from('portion_texts').select('entry,ord').order('ord', { ascending: true })
      .then(function (res) {
        if (res.error) { retry(client, attempt); return; }
        window.BOLK_PORTIONS_ERROR = false;
        if (res.data && res.data.length) deliver(res.data);
        settle(); // answered — rows or none, open pages can settle honestly
      })
      .catch(function () { retry(client, attempt); });
  }

  function retry(client, attempt) {
    if (attempt >= 2) {
      window.BOLK_PORTIONS_ERROR = true;
      settle(); // never leave a page spinning on "being prepared"
      return;
    }
    setTimeout(function () { fetchPortions(client, attempt + 1); }, attempt === 0 ? 2500 : 6000);
  }

  function start() {
    if (!window.supabase || !window.supabase.createClient) return;
    var client = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY);
    client.auth.getSession().then(function (res) {
      var session = res && res.data ? res.data.session : null;
      if (session) fetchPortions(client);
      else settle(); // no session: no rows will come — say so
    });
    /* A family may sign in after the page loads (the corner login):
       fetch then, so the scroll opens without a reload. */
    client.auth.onAuthStateChange(function (event, session) {
      if (session && (event === 'SIGNED_IN' || event === 'INITIAL_SESSION')) {
        window.BOLK_PORTIONS_STATE = 'loading';
        fetchPortions(client);
      }
    });
  }

  if (window.supabase && window.supabase.createClient) start();
  else loadScript('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/dist/umd/supabase.min.js', function () { start(); });
})();
