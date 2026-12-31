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

  function fetchPortions(client) {
    client.from('portion_texts').select('entry,ord').order('ord', { ascending: true })
      .then(function (res) {
        if (res.error) return; // transient: leave state unset, a reload retries
        if (res.data && res.data.length) deliver(res.data);
        settle(); // answered — rows or none, open pages can settle honestly
      });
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
