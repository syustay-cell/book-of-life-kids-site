/* Book of Life Kids — Words classroom catalog (staircase step 2) for the
   website classroom. Content ported exactly from the Classroom space's own
   catalog (client/src/words.ts): the week-structured Vayechi set — 17 words
   grouped Parasha / Prayer / Home, each with full nikkud, transliteration,
   meaning, syllables and letter sequence — plus the Friday-test decode pool
   (never taught), the prior-week review words, the 5 beats and the 5 word
   badges. Letter refs are {order} / {order, sofit:true} into the Aleph-Bet
   order used by letters-data.js; whole-word clips are filenames under
   audio/classroom/. Each word also carries spokenMeaning — the short
   English translation read aloud by meaning-<id>.mp3 right after the
   Hebrew word (word-<id>.mp3, or wordClip where the site already had a
   whole-word recording: Aba, Bayit, Gamal, Delet), the same clip set the
   Classroom space plays. */
window.BOLK_WORDS_DATA = {
 "weeks": [
  {
   "weekSlug": "shemot",
   "weekLabel": "This Week — Parasha Shemot",
   "words": [
    {
     "id": "shemot",
     "hebrew": "שְׁמוֹת",
     "translit": "Shemot",
     "meaning": "Names — the name of our Parasha and our Book",
     "spokenMeaning": "Names",
     "source": "parsha",
     "syllables": [
      {
       "hebrew": "שְׁ",
       "translit": "She",
       "letters": [
        {
         "order": 21
        }
       ]
      },
      {
       "hebrew": "מוֹ",
       "translit": "mo",
       "letters": [
        {
         "order": 13
        },
        {
         "order": 6
        }
       ]
      },
      {
       "hebrew": "ת",
       "translit": "t",
       "letters": [
        {
         "order": 22
        }
       ]
      }
     ]
    },
    {
     "id": "moshe",
     "hebrew": "מֹשֶׁה",
     "translit": "Moshe",
     "meaning": "Moshe, drawn from the water",
     "spokenMeaning": "Moshe",
     "source": "parsha",
     "syllables": [
      {
       "hebrew": "מֹ",
       "translit": "Mo",
       "letters": [
        {
         "order": 13
        }
       ]
      },
      {
       "hebrew": "שֶׁה",
       "translit": "sheh",
       "letters": [
        {
         "order": 21
        },
        {
         "order": 5
        }
       ]
      }
     ]
    },
    {
     "id": "tevah",
     "hebrew": "תֵּבָה",
     "translit": "Tevah",
     "meaning": "Basket, an ark",
     "spokenMeaning": "Basket",
     "source": "parsha",
     "syllables": [
      {
       "hebrew": "תֵּ",
       "translit": "Te",
       "letters": [
        {
         "order": 22
        }
       ]
      },
      {
       "hebrew": "בָה",
       "translit": "vah",
       "letters": [
        {
         "order": 2
        },
        {
         "order": 5
        }
       ]
      }
     ]
    },
    {
     "id": "sneh",
     "hebrew": "סְנֶה",
     "translit": "Sneh",
     "meaning": "The burning bush",
     "spokenMeaning": "Burning bush",
     "source": "parsha",
     "syllables": [
      {
       "hebrew": "סְ",
       "translit": "Se",
       "letters": [
        {
         "order": 15
        }
       ]
      },
      {
       "hebrew": "נֶה",
       "translit": "neh",
       "letters": [
        {
         "order": 14
        },
        {
         "order": 5
        }
       ]
      }
     ]
    },
    {
     "id": "esh",
     "hebrew": "אֵשׁ",
     "translit": "Esh",
     "meaning": "Fire",
     "spokenMeaning": "Fire",
     "source": "parsha",
     "syllables": [
      {
       "hebrew": "אֵ",
       "translit": "E",
       "letters": [
        {
         "order": 1
        }
       ]
      },
      {
       "hebrew": "שׁ",
       "translit": "sh",
       "letters": [
        {
         "order": 21
        }
       ]
      }
     ]
    }
   ]
  },
  {
   "weekSlug": "vayechi",
   "weekLabel": "This Week — Parasha Vayechi",
   "words": [
    {
     "id": "berachah",
     "hebrew": "בְּרָכָה",
     "translit": "Berakhah",
     "meaning": "Blessing",
     "spokenMeaning": "Blessing",
     "source": "parsha",
     "syllables": [
      {
       "hebrew": "בְּ",
       "translit": "Be",
       "letters": [
        {
         "order": 2
        }
       ]
      },
      {
       "hebrew": "רָ",
       "translit": "ra",
       "letters": [
        {
         "order": 20
        }
       ]
      },
      {
       "hebrew": "כָה",
       "translit": "khah",
       "letters": [
        {
         "order": 11
        },
        {
         "order": 5
        }
       ]
      }
     ]
    },
    {
     "id": "ephraim",
     "hebrew": "אֶפְרַיִם",
     "translit": "Efrayim",
     "meaning": "Ephraim, the younger brother",
     "spokenMeaning": "Efrayim",
     "source": "parsha",
     "syllables": [
      {
       "hebrew": "אֶ",
       "translit": "E",
       "letters": [
        {
         "order": 1
        }
       ]
      },
      {
       "hebrew": "פְ",
       "translit": "Fe",
       "letters": [
        {
         "order": 17
        }
       ]
      },
      {
       "hebrew": "רַ",
       "translit": "ra",
       "letters": [
        {
         "order": 20
        }
       ]
      },
      {
       "hebrew": "יִם",
       "translit": "yim",
       "letters": [
        {
         "order": 10
        },
        {
         "order": 13,
         "sofit": true
        }
       ]
      }
     ]
    },
    {
     "id": "menasheh",
     "hebrew": "מְנַשֶּׁה",
     "translit": "Menasheh",
     "meaning": "Menasheh, the firstborn",
     "spokenMeaning": "Menasheh",
     "source": "parsha",
     "syllables": [
      {
       "hebrew": "מְ",
       "translit": "Me",
       "letters": [
        {
         "order": 13
        }
       ]
      },
      {
       "hebrew": "נַ",
       "translit": "na",
       "letters": [
        {
         "order": 14
        }
       ]
      },
      {
       "hebrew": "שֶּׁה",
       "translit": "sheh",
       "letters": [
        {
         "order": 21
        },
        {
         "order": 5
        }
       ]
      }
     ]
    },
    {
     "id": "dag",
     "hebrew": "דָּג",
     "translit": "Dag",
     "meaning": "Fish",
     "spokenMeaning": "Fish",
     "source": "parsha",
     "syllables": [
      {
       "hebrew": "דָּ",
       "translit": "Da",
       "letters": [
        {
         "order": 4
        }
       ]
      },
      {
       "hebrew": "ג",
       "translit": "g",
       "letters": [
        {
         "order": 3
        }
       ]
      }
     ]
    },
    {
     "id": "chesed",
     "hebrew": "חֶסֶד",
     "translit": "Khesed",
     "meaning": "Kindness",
     "spokenMeaning": "Kindness",
     "source": "parsha",
     "syllables": [
      {
       "hebrew": "חֶ",
       "translit": "Khe",
       "letters": [
        {
         "order": 8
        }
       ]
      },
      {
       "hebrew": "סֶד",
       "translit": "sed",
       "letters": [
        {
         "order": 15
        },
        {
         "order": 4
        }
       ]
      }
     ]
    },
    {
     "id": "shema",
     "hebrew": "שְׁמַע",
     "translit": "Shema",
     "meaning": "Hear! — Shema Yisrael",
     "spokenMeaning": "Hear",
     "source": "parsha",
     "syllables": [
      {
       "hebrew": "שְׁ",
       "translit": "She",
       "letters": [
        {
         "order": 21
        }
       ]
      },
      {
       "hebrew": "מַע",
       "translit": "ma",
       "letters": [
        {
         "order": 13
        },
        {
         "order": 16
        }
       ]
      }
     ]
    },
    {
     "id": "modeh",
     "hebrew": "מוֹדֶה",
     "translit": "Modeh",
     "meaning": "I thank — the first words of Modeh Ani",
     "spokenMeaning": "I thank",
     "source": "prayer",
     "syllables": [
      {
       "hebrew": "מוֹ",
       "translit": "Mo",
       "letters": [
        {
         "order": 13
        },
        {
         "order": 6
        }
       ]
      },
      {
       "hebrew": "דֶה",
       "translit": "deh",
       "letters": [
        {
         "order": 4
        },
        {
         "order": 5
        }
       ]
      }
     ]
    },
    {
     "id": "shalom",
     "hebrew": "שָׁלוֹם",
     "translit": "Shalom",
     "meaning": "Peace, and hello",
     "spokenMeaning": "Peace",
     "source": "prayer",
     "syllables": [
      {
       "hebrew": "שָׁ",
       "translit": "Sha",
       "letters": [
        {
         "order": 21
        }
       ]
      },
      {
       "hebrew": "לוֹם",
       "translit": "lom",
       "letters": [
        {
         "order": 12
        },
        {
         "order": 6
        },
        {
         "order": 13,
         "sofit": true
        }
       ]
      }
     ]
    },
    {
     "id": "todah",
     "hebrew": "תּוֹדָה",
     "translit": "Todah",
     "meaning": "Thank you",
     "spokenMeaning": "Thank you",
     "source": "prayer",
     "syllables": [
      {
       "hebrew": "תּוֹ",
       "translit": "To",
       "letters": [
        {
         "order": 22
        },
        {
         "order": 6
        }
       ]
      },
      {
       "hebrew": "דָה",
       "translit": "dah",
       "letters": [
        {
         "order": 4
        },
        {
         "order": 5
        }
       ]
      }
     ]
    },
    {
     "id": "amen",
     "hebrew": "אָמֵן",
     "translit": "Amen",
     "meaning": "Amen — it is true!",
     "spokenMeaning": "Amen",
     "source": "prayer",
     "syllables": [
      {
       "hebrew": "אָ",
       "translit": "A",
       "letters": [
        {
         "order": 1
        }
       ]
      },
      {
       "hebrew": "מֵן",
       "translit": "men",
       "letters": [
        {
         "order": 13
        },
        {
         "order": 14,
         "sofit": true
        }
       ]
      }
     ]
    },
    {
     "id": "shabbat",
     "hebrew": "שַׁבָּת",
     "translit": "Shabbat",
     "meaning": "Shabbat, the day of rest",
     "spokenMeaning": "Shabbat",
     "source": "prayer",
     "syllables": [
      {
       "hebrew": "שַׁ",
       "translit": "Sha",
       "letters": [
        {
         "order": 21
        }
       ]
      },
      {
       "hebrew": "בָּת",
       "translit": "bat",
       "letters": [
        {
         "order": 2
        },
        {
         "order": 22
        }
       ]
      }
     ]
    },
    {
     "id": "aba",
     "hebrew": "אַבָּא",
     "translit": "Aba",
     "meaning": "Daddy",
     "spokenMeaning": "Daddy",
     "source": "home",
     "wordClip": "01-aleph-word.mp3",
     "syllables": [
      {
       "hebrew": "אַ",
       "translit": "A",
       "letters": [
        {
         "order": 1
        }
       ]
      },
      {
       "hebrew": "בָּא",
       "translit": "ba",
       "letters": [
        {
         "order": 2
        },
        {
         "order": 1
        }
       ]
      }
     ]
    },
    {
     "id": "ima",
     "hebrew": "אִמָּא",
     "translit": "Ima",
     "meaning": "Mommy",
     "spokenMeaning": "Mommy",
     "source": "home",
     "syllables": [
      {
       "hebrew": "אִ",
       "translit": "I",
       "letters": [
        {
         "order": 1
        }
       ]
      },
      {
       "hebrew": "מָּא",
       "translit": "ma",
       "letters": [
        {
         "order": 13
        },
        {
         "order": 1
        }
       ]
      }
     ]
    },
    {
     "id": "bayit",
     "hebrew": "בַּיִת",
     "translit": "Bayit",
     "meaning": "House",
     "spokenMeaning": "House",
     "source": "home",
     "wordClip": "02-bet-word.mp3",
     "syllables": [
      {
       "hebrew": "בַּ",
       "translit": "Ba",
       "letters": [
        {
         "order": 2
        }
       ]
      },
      {
       "hebrew": "יִת",
       "translit": "yit",
       "letters": [
        {
         "order": 10
        },
        {
         "order": 22
        }
       ]
      }
     ]
    },
    {
     "id": "mayim",
     "hebrew": "מַיִם",
     "translit": "Mayim",
     "meaning": "Water",
     "spokenMeaning": "Water",
     "source": "home",
     "syllables": [
      {
       "hebrew": "מַ",
       "translit": "Ma",
       "letters": [
        {
         "order": 13
        }
       ]
      },
      {
       "hebrew": "יִם",
       "translit": "yim",
       "letters": [
        {
         "order": 10
        },
        {
         "order": 13,
         "sofit": true
        }
       ]
      }
     ]
    },
    {
     "id": "lechem",
     "hebrew": "לֶחֶם",
     "translit": "Lekhem",
     "meaning": "Bread",
     "spokenMeaning": "Bread",
     "source": "home",
     "syllables": [
      {
       "hebrew": "לֶ",
       "translit": "Le",
       "letters": [
        {
         "order": 12
        }
       ]
      },
      {
       "hebrew": "חֶם",
       "translit": "khem",
       "letters": [
        {
         "order": 8
        },
        {
         "order": 13,
         "sofit": true
        }
       ]
      }
     ]
    },
    {
     "id": "or",
     "hebrew": "אוֹר",
     "translit": "Or",
     "meaning": "Light",
     "spokenMeaning": "Light",
     "source": "home",
     "syllables": [
      {
       "hebrew": "אוֹר",
       "translit": "Or",
       "letters": [
        {
         "order": 1
        },
        {
         "order": 6
        },
        {
         "order": 20
        }
       ]
      }
     ]
    }
   ]
  }
 ],
 "decodePool": [
  {
   "id": "decode-bat",
   "hebrew": "בַּת",
   "translit": "Bat",
   "meaning": "A girl, a daughter",
   "spokenMeaning": "Daughter",
   "source": "home",
   "syllables": [
    {
     "hebrew": "בַּ",
     "translit": "Ba",
     "letters": [
      {
       "order": 2
      }
     ]
    },
    {
     "hebrew": "ת",
     "translit": "t",
     "letters": [
      {
       "order": 22
      }
     ]
    }
   ]
  },
  {
   "id": "decode-rav",
   "hebrew": "רַב",
   "translit": "Rav",
   "meaning": "A teacher",
   "spokenMeaning": "Teacher",
   "source": "home",
   "syllables": [
    {
     "hebrew": "רַ",
     "translit": "Ra",
     "letters": [
      {
       "order": 20
      }
     ]
    },
    {
     "hebrew": "ב",
     "translit": "v",
     "letters": [
      {
       "order": 2
      }
     ]
    }
   ]
  },
  {
   "id": "decode-sham",
   "hebrew": "שָׁם",
   "translit": "Sham",
   "meaning": "There",
   "spokenMeaning": "There",
   "source": "home",
   "syllables": [
    {
     "hebrew": "שָׁ",
     "translit": "Sha",
     "letters": [
      {
       "order": 21
      }
     ]
    },
    {
     "hebrew": "ם",
     "translit": "m",
     "letters": [
      {
       "order": 13,
       "sofit": true
      }
     ]
    }
   ]
  },
  {
   "id": "decode-melech",
   "hebrew": "מֶלֶךְ",
   "translit": "Melekh",
   "meaning": "A king",
   "spokenMeaning": "King",
   "source": "home",
   "syllables": [
    {
     "hebrew": "מֶ",
     "translit": "Me",
     "letters": [
      {
       "order": 13
      }
     ]
    },
    {
     "hebrew": "לֶךְ",
     "translit": "lekh",
     "letters": [
      {
       "order": 12
      },
      {
       "order": 11,
       "sofit": true
      }
     ]
    }
   ]
  },
  {
   "id": "decode-gan",
   "hebrew": "גַּן",
   "translit": "Gan",
   "meaning": "A garden",
   "spokenMeaning": "Garden",
   "source": "home",
   "syllables": [
    {
     "hebrew": "גַּ",
     "translit": "Ga",
     "letters": [
      {
       "order": 3
      }
     ]
    },
    {
     "hebrew": "ן",
     "translit": "n",
     "letters": [
      {
       "order": 14,
       "sofit": true
      }
     ]
    }
   ]
  }
 ],
 "reviewWords": [
  {
   "id": "review-gamal",
   "hebrew": "גָּמָל",
   "translit": "Gamal",
   "meaning": "Camel",
   "spokenMeaning": "Camel",
   "wordClip": "03-gimel-word.mp3",
   "source": "parsha",
   "syllables": [
    {
     "hebrew": "גָּ",
     "translit": "Ga",
     "letters": [
      {
       "order": 3
      }
     ]
    },
    {
     "hebrew": "מָל",
     "translit": "mal",
     "letters": [
      {
       "order": 13
      },
      {
       "order": 12
      }
     ]
    }
   ]
  },
  {
   "id": "review-delet",
   "hebrew": "דֶּלֶת",
   "translit": "Delet",
   "meaning": "Door",
   "spokenMeaning": "Door",
   "wordClip": "04-dalet-word.mp3",
   "source": "parsha",
   "syllables": [
    {
     "hebrew": "דֶּ",
     "translit": "De",
     "letters": [
      {
       "order": 4
      }
     ]
    },
    {
     "hebrew": "לֶת",
     "translit": "let",
     "letters": [
      {
       "order": 12
      },
      {
       "order": 22
      }
     ]
    }
   ]
  }
 ],
 "beats": [
  {
   "key": "meet",
   "label": "Meet",
   "icon": "👋"
  },
  {
   "key": "hear",
   "label": "Hear",
   "icon": "🔊"
  },
  {
   "key": "build",
   "label": "Build",
   "icon": "🧩"
  },
  {
   "key": "read",
   "label": "Read",
   "icon": "📖"
  },
  {
   "key": "play",
   "label": "Play",
   "icon": "🎲"
  }
 ],
 "badges": {
  "first-word": {
   "name": "First Word",
   "icon": "🌱",
   "blurb": "Finished a first word lesson"
  },
  "word-builder": {
   "name": "Word Builder",
   "icon": "🧩",
   "blurb": "Built 5 words in Build"
  },
  "two-day-master": {
   "name": "Two-Day Master",
   "icon": "📅",
   "blurb": "Mastered a word on two different days"
  },
  "friday-finisher": {
   "name": "Friday Finisher",
   "icon": "🕯️",
   "blurb": "Finished a Friday Test"
  },
  "word-collector": {
   "name": "Word Collector",
   "icon": "📚",
   "blurb": "Finished all 17 Week 1 word lessons"
  }
 },
 "stagedWeeks": [
   {
    "weekSlug": "vaera",
    "weekLabel": "This Week — Parasha Va'era",
    "words": [
     {
      "id": "vaera",
      "hebrew": "וָאֵרָא",
      "translit": "Va'era",
      "meaning": "I appeared — the name of our Parasha",
      "spokenMeaning": "I appeared",
      "source": "parsha",
      "syllables": [
       {
        "hebrew": "וָאֵ",
        "translit": "Va'e",
        "letters": [
         {
          "order": 6
         },
         {
          "order": 1
         }
        ]
       },
       {
        "hebrew": "רָא",
        "translit": "ra",
        "letters": [
         {
          "order": 20
         },
         {
          "order": 1
         }
        ]
       }
      ]
     },
     {
      "id": "gealti",
      "hebrew": "וְגָאַלְתִּי",
      "translit": "Ge'alti",
      "meaning": "I will redeem — Hashem's promise to take us out of Egypt",
      "spokenMeaning": "I will redeem",
      "source": "parsha",
      "syllables": [
       {
        "hebrew": "וְ",
        "translit": "Ve",
        "letters": [
         {
          "order": 6
         }
        ]
       },
       {
        "hebrew": "גָ",
        "translit": "ga",
        "letters": [
         {
          "order": 3
         }
        ]
       },
       {
        "hebrew": "אַלְ",
        "translit": "al",
        "letters": [
         {
          "order": 1
         },
         {
          "order": 12
         }
        ]
       },
       {
        "hebrew": "תִּי",
        "translit": "ti",
        "letters": [
         {
          "order": 22
         },
         {
          "order": 10
         }
        ]
       }
      ]
     },
     {
      "id": "dam",
      "hebrew": "דָם",
      "translit": "Dam",
      "meaning": "Blood",
      "spokenMeaning": "Blood",
      "source": "parsha",
      "syllables": [
       {
        "hebrew": "דָ",
        "translit": "Da",
        "letters": [
         {
          "order": 4
         }
        ]
       },
       {
        "hebrew": "ם",
        "translit": "m",
        "letters": [
         {
          "order": 13,
          "sofit": true
         }
        ]
       }
      ]
     },
     {
      "id": "tzefardea",
      "hebrew": "צְפַרְדֵּעַ",
      "translit": "Tzefardea",
      "meaning": "Frog",
      "spokenMeaning": "Frog",
      "source": "parsha",
      "syllables": [
       {
        "hebrew": "צְ",
        "translit": "Tze",
        "letters": [
         {
          "order": 18
         }
        ]
       },
       {
        "hebrew": "פַרְ",
        "translit": "far",
        "letters": [
         {
          "order": 17
         },
         {
          "order": 20
         }
        ]
       },
       {
        "hebrew": "דֵּעַ",
        "translit": "de'a",
        "letters": [
         {
          "order": 4
         },
         {
          "order": 16
         }
        ]
       }
      ]
     },
     {
      "id": "kinim",
      "hebrew": "כִּנִּים",
      "translit": "Kinim",
      "meaning": "Lice",
      "spokenMeaning": "Lice",
      "source": "parsha",
      "syllables": [
       {
        "hebrew": "כִּ",
        "translit": "Ki",
        "letters": [
         {
          "order": 11
         }
        ]
       },
       {
        "hebrew": "נִּים",
        "translit": "nim",
        "letters": [
         {
          "order": 14
         },
         {
          "order": 10
         },
         {
          "order": 13,
          "sofit": true
         }
        ]
       }
      ]
     },
     {
      "id": "arov",
      "hebrew": "עָרֹב",
      "translit": "Arov",
      "meaning": "Swarm — the wild beasts that filled Egypt",
      "spokenMeaning": "Swarm",
      "source": "parsha",
      "syllables": [
       {
        "hebrew": "עָ",
        "translit": "A",
        "letters": [
         {
          "order": 16
         }
        ]
       },
       {
        "hebrew": "רֹב",
        "translit": "rov",
        "letters": [
         {
          "order": 20
         },
         {
          "order": 2
         }
        ]
       }
      ]
     },
     {
      "id": "dever",
      "hebrew": "דֶּבֶר",
      "translit": "Dever",
      "meaning": "Pestilence",
      "spokenMeaning": "Pestilence",
      "source": "parsha",
      "syllables": [
       {
        "hebrew": "דֶּ",
        "translit": "De",
        "letters": [
         {
          "order": 4
         }
        ]
       },
       {
        "hebrew": "בֶר",
        "translit": "ver",
        "letters": [
         {
          "order": 2
         },
         {
          "order": 20
         }
        ]
       }
      ]
     },
     {
      "id": "shekhin",
      "hebrew": "שְׁחִין",
      "translit": "Shekhin",
      "meaning": "Boils",
      "spokenMeaning": "Boils",
      "source": "parsha",
      "syllables": [
       {
        "hebrew": "שְׁ",
        "translit": "She",
        "letters": [
         {
          "order": 21
         }
        ]
       },
       {
        "hebrew": "חִין",
        "translit": "khin",
        "letters": [
         {
          "order": 8
         },
         {
          "order": 10
         },
         {
          "order": 14,
          "sofit": true
         }
        ]
       }
      ]
     },
     {
      "id": "barad",
      "hebrew": "בָּרָד",
      "translit": "Barad",
      "meaning": "Hail",
      "spokenMeaning": "Hail",
      "source": "parsha",
      "syllables": [
       {
        "hebrew": "בָּ",
        "translit": "Ba",
        "letters": [
         {
          "order": 2
         }
        ]
       },
       {
        "hebrew": "רָד",
        "translit": "rad",
        "letters": [
         {
          "order": 20
         },
         {
          "order": 4
         }
        ]
       }
      ]
     },
     {
      "id": "magefah",
      "hebrew": "מַגֵּפָה",
      "translit": "Magefah",
      "meaning": "Plague",
      "spokenMeaning": "Plague",
      "source": "parsha",
      "syllables": [
       {
        "hebrew": "מַ",
        "translit": "Ma",
        "letters": [
         {
          "order": 13
         }
        ]
       },
       {
        "hebrew": "גֵּ",
        "translit": "ge",
        "letters": [
         {
          "order": 3
         }
        ]
       },
       {
        "hebrew": "פָה",
        "translit": "fah",
        "letters": [
         {
          "order": 17
         },
         {
          "order": 5
         }
        ]
       }
      ]
     }
    ]
   }
 ],
 "sources": {
  "parsha": {
   "label": "Parasha",
   "icon": "📜"
  },
  "prayer": {
   "label": "Prayer",
   "icon": "🙏"
  },
  "home": {
   "label": "Home",
   "icon": "🏠"
  }
 }
};
