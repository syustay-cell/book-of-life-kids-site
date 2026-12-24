/* ============================================================================
   Book of Life Kids — tzedakah.js (2026-12-20)
   The sponsor layer's shared client pieces: the public meter, the
   add-to-cart bridge into the shop's cart, and the sponsored-books list
   marker. Used by index.html, membership.html, sponsor.html, shop.html.

   THE METER — wired 2026-12-21:
   The counts are fed live by the public Supabase RPC `sponsor_meter()`
   (the sponsor backend's three pooled counts — books sponsored, books
   delivered, Bar Mitzvah tracks sponsored). Counts are BOOKS, never
   dollars, and pooled / aggregate only — no family and no sponsor is
   ever named here. The zeros below are only the pre-fetch default and
   the honest fallback if the call cannot be made: the pool is real,
   and an unfunded pool reads 0.

   THE LIST — data seam:
   Joining the sponsored-books list is recorded on this device
   (localStorage 'bolk_sponsor_list') and sent as a list-request email to
   hello@bookoflifekids.com — the same order-request pattern the shop
   uses for every purchase today. WHEN THE ACCOUNT WIRING LANDS, the
   join must ALSO write a row server-side (account email + sign-up
   timestamp = the family's place in line; children come from the
   account's child profiles, never re-asked) so the daily 8:00 AM ET
   release can walk the list in sign-up order. See the build report.
   ========================================================================== */
(function () {
  'use strict';

  var METER = {
    booksSponsored: 0,          /* books funded by sponsors, all time */
    booksDelivered: 0,          /* books that reached a family's hands */
    barMitzvahTracks: 0,        /* Bar Mitzvah practice tracks sponsored */
    updated: null               /* ISO date the counts were last reconciled */
  };

  var LIST_KEY = 'bolk_sponsor_list';
  var CART_KEY = 'bolk_cart';   /* the shop cart's own key — same format */

  function ls(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function setLs(k, v) { try { localStorage.setItem(k, v); } catch (e) {} }

  /* Fill every [data-meter="booksSponsored|booksDelivered|barMitzvahTracks"]
     element on the page with the pooled count. */
  function renderMeters() {
    var els = document.querySelectorAll('[data-meter]');
    for (var i = 0; i < els.length; i++) {
      var key = els[i].getAttribute('data-meter');
      if (Object.prototype.hasOwnProperty.call(METER, key)) {
        els[i].textContent = String(METER[key]);
      }
    }
  }

  /* Feed the meter from sponsor_meter() — the one public RPC of the
     sponsor backend (aggregate counts only, callable signed-out). */
  var SB_URL = 'https://brtflcjxriwpdgrmiflm.supabase.co';
  var SB_KEY = 'sb_publishable_YsETejfKxXPakgipzksVvQ_Mmo7ewnO';
  var METRIC_MAP = {
    books_sponsored: 'booksSponsored',
    books_delivered: 'booksDelivered',
    bar_mitzvah_tracks: 'barMitzvahTracks'
  };
  function loadMeter() {
    try {
      fetch(SB_URL + '/rest/v1/rpc/sponsor_meter', {
        method: 'POST',
        headers: {
          'apikey': SB_KEY,
          'Authorization': 'Bearer ' + SB_KEY,
          'Content-Type': 'application/json'
        },
        body: '{}'
      }).then(function (r) { return r.ok ? r.json() : null; })
        .then(function (rows) {
          if (!rows || !rows.length) return;
          for (var i = 0; i < rows.length; i++) {
            var key = METRIC_MAP[rows[i].metric];
            if (key) METER[key] = Number(rows[i].value) || 0;
          }
          METER.updated = new Date().toISOString().slice(0, 10);
          renderMeters();
        }).catch(function () {});
    } catch (e) {}
  }

  /* Add one of a shop product to the shared cart (the cart panel itself
     lives on shop.html; the cart is localStorage, so it travels). */
  function cartAdd(key) {
    var c = {};
    try { c = JSON.parse(ls(CART_KEY) || '{}') || {}; } catch (e) { c = {}; }
    if (typeof c !== 'object' || Array.isArray(c)) c = {};
    c[key] = (c[key] || 0) + 1;
    setLs(CART_KEY, JSON.stringify(c));
    return c[key];
  }

  function listState() {
    try {
      var v = JSON.parse(ls(LIST_KEY) || 'null');
      return (v && v.joinedAt) ? v : null;
    } catch (e) { return null; }
  }
  function listJoin(email) {
    var rec = { email: email || '', joinedAt: new Date().toISOString() };
    setLs(LIST_KEY, JSON.stringify(rec));
    return rec;
  }

  window.BOLK_TZEDAKAH = {
    meter: METER,
    renderMeters: renderMeters,
    cartAdd: cartAdd,
    listState: listState,
    listJoin: listJoin
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', function () { renderMeters(); loadMeter(); });
  } else {
    renderMeters();
    loadMeter();
  }
})();
