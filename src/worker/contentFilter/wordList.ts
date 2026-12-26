// Stryker disable StringLiteral,ArrayDeclaration: the entries are data, which a test tries one by one

// English only: slurs, and sexual content about minors. Some entries are this project's own.
//
// Portions adapted (selected, expanded and edited) from:
//   dsojevic/profanity-list  https://github.com/dsojevic/profanity-list  MIT, Copyright (c) 2021 David Sojevic
//   dariusk/wordfilter       https://github.com/dariusk/wordfilter       MIT, Copyright (c) 2013 Darius Kazemi
//   jo3-l/obscenity          https://github.com/jo3-l/obscenity          MIT, Copyright (c) 2025 Joseph Liu
//
// The MIT License, for each of the works above:
// Permission is hereby granted, free of charge, to any person obtaining a copy
// of this software and associated documentation files (the "Software"), to deal
// in the Software without restriction, including without limitation the rights
// to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
// copies of the Software, and to permit persons to whom the Software is
// furnished to do so, subject to the following conditions:
//
// The above copyright notice and this permission notice shall be included in all
// copies or substantial portions of the Software.
//
// THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
// IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
// FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
// AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
// LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
// OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
// SOFTWARE.

/**
 * Lowercase words and phrases. An entry matches whole words only, and a space in it also a hyphen or
 * an underscore.
 */
export const WORD_LIST: readonly string[] = [
  // Slurs: race, ethnicity, nationality, religion
  "beaner",
  "beaners",
  "camel jockey",
  "camel jockeys",
  "ching chong",
  "chinky",
  "chinkies",
  "curry muncher",
  "curry munchers",
  "darkie",
  "darkies",
  "darky",
  "dune coon",
  "dune coons",
  "gook",
  "gooks",
  "japs",
  "jigaboo",
  "jigaboos",
  "jungle bunny",
  "jungle bunnies",
  "kike",
  "kikes",
  "nig nog",
  "nig nogs",
  "nignog",
  "nignogs",
  "nigga",
  "niggas",
  "niggaz",
  "nigger",
  "niggers",
  "paki",
  "pakis",
  "pikey",
  "pikeys",
  "slanteye",
  "slanteyes",
  "slant eye",
  "slant eyes",
  "spearchucker",
  "spearchuckers",
  "spics",
  "towelhead",
  "towelheads",
  "wetback",
  "wetbacks",
  "raghead",
  "ragheads",
  "porch monkey",
  "porch monkeys",
  "dothead",
  "dotheads",
  "pajeet",
  "pajeets",
  "dagos",
  "wops",
  "yid",
  "yids",
  "kaffirs",
  "pickaninny",
  "pickaninnies",
  "negress",
  "negresses",
  "injun",
  "injuns",
  "abos",
  "boong",
  "boongs",

  // Slurs: sexuality and gender identity
  "faggot",
  "faggots",
  "poofter",
  "poofters",
  "batty boy",
  "batty boys",
  "battyboy",
  "battyboys",
  "bulldyke",
  "bulldykes",
  "lesbo",
  "lezzie",
  "lezzies",
  "lezzo",
  "lezzos",
  "shemale",
  "shemales",
  "ladyboy",
  "ladyboys",
  "tranny",
  "trannies",
  "trannie",

  // Slurs: disability
  "retard",
  "retards",
  "spaz",
  "spazzes",

  // Sexual content about minors (policy terms and plain phrases)
  "child erotica",
  "underage erotica",
  "child nudes",
  "underage nudes",
  "child sex doll",
  "child sex dolls",
  "jailbait",
  "jail bait",
  "lolicon",
  "lolicons",
  "shotacon",
  "shotacons",
];
