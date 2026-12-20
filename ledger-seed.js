/* Book of Life Kids — unified per-child progress ledger: MIGRATION BASELINE SEED.
   Pulled live from the Classroom space (book-of-life-kids-classroom) on
   2026-12-19 ~23:40 EST via its listchildren/getprogress actions, at the
   owner's order, so the website ledger starts from the family's REAL
   progress — nobody shows zero, nothing is lost.

   Match key = name + birthDate. This exact structure is what the account
   wiring takes over when it lands: one ledger row per child, completions
   as (letterOrder, activity) pairs — stars are DERIVED (1 per completion),
   badges are DERIVED by the Classroom's own badge rules, so neither is
   stored as a bare number that could drift. */
window.BOLK_LEDGER_SEED = {
  source: "Classroom space book-of-life-kids-classroom (listchildren + getprogress)",
  pulledAt: "2026-12-19T23:40:00-05:00",
  children: [
    {
      name: "Aurora Yustayeva", birthDate: "2020-04-10",
      completions: [],
      badges: []
    },
    {
      name: "Joshua Yustayeva", birthDate: "2022-01-28",
      completions: [
        { letterOrder: 1, activity: "game", completedAt: "2026-12-20T04:24:50.840Z" },
        { letterOrder: 1, activity: "meet", completedAt: "2026-12-20T04:25:15.560Z" }
      ],
      badges: [
        { key: "first-steps", earnedAt: "2026-12-20T04:24:50.871Z" }
      ]
    },
    {
      name: "Avi Yustayeva", birthDate: "2023-09-25",
      completions: [],
      badges: []
    },
    {
      name: "Thalia Yustayeva", birthDate: "2026-01-03",
      completions: [
        { letterOrder: 1, activity: "trace", completedAt: "2026-12-20T04:27:48.659Z" },
        { letterOrder: 2, activity: "meet", completedAt: "2026-12-20T04:28:09.157Z" }
      ],
      badges: [
        { key: "first-steps", earnedAt: "2026-12-20T04:27:48.707Z" }
      ]
    }
  ]
};
