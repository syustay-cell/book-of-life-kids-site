/* ============================================================================
   Book of Life Kids — tzedakah.js (2026-12-20)
   The sponsor layer's shared client pieces: the public meter, the
   add-to-cart bridge into the shop's cart, and the sponsored-books list
   marker. Used by index.html, membership.html, sponsor.html, shop.html.

   THE METER — data seam:
   The counts below are the true counts today: the sponsor shelf opened
   2026-12-20 and no sponsorship has been purchased yet, so every count
   is honestly zero. Counts are BOOKS, never dollars, and pooled /
   aggregate only — no family and no sponsor is ever named here.
   WHEN THE ACCOUNT WIRING LANDS, feed these numbers from the sealed
   sponsor overview instead of editing them by hand:
     - Supabase RPC `sponsor_overview` (already used by bolk-auth.js for
       sponsor accounts; it suppresses any slice smaller than the cohort
       minimum of 10, seeded in settings), or
     - the Accounts engine action `getsponsoroverview`.
   Until then this file is the one place the meter numbers live.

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
    document.addEventListener('DOMContentLoaded', renderMeters);
  } else {
    renderMeters();
  }
})();
