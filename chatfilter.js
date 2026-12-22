// ===== CHAT FILTER (Dec 2026) =====
// One word filter shared by the game (sandbox.html loads this file) and the server (worker.js imports it), so a changed copy of the
// game can't slip words past it: the multiplayer relay cleans every chat line and name again before passing it on.
// SVFilter.clean(text) -> the same text with bad words replaced by stars (same length, so the sentence still reads naturally).
// SVFilter.bad(text)   -> true if the text has anything the filter would star out.
// How it matches: each word is lowercased and "decoded" (0->o, 1->i, 3->e, 4->a, 5->s, 7->t, @->a, $->s, ! -> i, repeated letters
// squeezed: "fuuuck" -> "fuck"), then checked against WORDS (whole words, also with -s / -er / -ing endings) and PARTS (anywhere inside a
// word, only for words that are never part of an innocent one). Single letters typed with spaces ("f u c k") are joined and checked too.
// To add a word: put its plain lowercase spelling in WORDS (or PARTS if it can never appear inside a normal word).
(function (root) {
  var WORDS = ("ass arse asshole arsehole bastard bitch bollocks boner boob boobs bullshit butthole cock cocks cum cumming cunt dick dickhead dildo douche "
    + "fag faggot felch fuck fucker fucking horny jizz kike kys milf motherfucker nazi negro nigga nigger nude nudes penis piss pissed porn porno prick pube "
    + "pussy queef rape raped rapist retard retarded scrotum semen sex sexy shit shitty slut smegma spic spunk tit tits titty tranny twat vagina wank wanker "
    + "whore wetback chink gook beaner coon dyke paki raghead towelhead thot incel stfu wtf").split(" ");
  var PARTS = ["fuck", "fuk", "shit", "cunt", "nigg", "bitch", "whore", "slut", "faggot", "motherf", "dildo", "jizz", "pussy", "porn", "wank"];
  var PHRASES = [/k+i+l+l+\s*(y+o+u+r+|u+r+|ur+)\s*s+e+l+f+/gi, /g+o+\s+d+i+e+/gi, /n+e+c+k+\s+y+o+u+r+s+e+l+f+/gi];
  // ordinary words that happen to contain one of the PARTS
  var ALLOW = ("scunthorpe shitake shiitake therapist therapists pussycat pussycats pussywillow cockatoo cocktail hancock peacock shuttlecock cumin spicy spices spiced cocky "
    + "dickens cumulus cumbersome document documents circumstance scrapes grapes skyscraper title titled titles titan titanic "
    + "assassin assassins assist assistant classic bass grass glass passage sextant sussex essex hoedown hoeing shoe shoes analysis").split(" ");
  var OK = {}; ALLOW.forEach(function (w) { OK[w] = 1; });
  var SET = {}; WORDS.forEach(function (w) { SET[w] = 1; });
  var LEET = { "0": "o", "1": "i", "3": "e", "4": "a", "5": "s", "7": "t", "@": "a", "$": "s", "!": "i", "|": "i", "+": "t" };
  function decode(w) {
    var s = String(w).toLowerCase().replace(/[013457@$!|+]/g, function (c) { return LEET[c]; }).replace(/[^a-z]/g, "");
    return s.replace(/(.)\1+/g, "$1$1");   // keep doubled letters (ass, kill) but squeeze longer runs
  }
  function squeeze(s) { return s.replace(/(.)\1+/g, "$1"); }
  function isBad(w) {
    var d = decode(w); if (d.length < 2 || OK[d] || OK[String(w).toLowerCase()]) return false;
    var forms = [d, squeeze(d)];
    for (var f = 0; f < forms.length; f++) {
      var x = forms[f]; if (SET[x]) return true;
      var stem = x.replace(/(ing|in|ers|er|ed|es|s|z|y)$/, ""); if (stem.length >= 3 && SET[stem]) return true;
      for (var i = 0; i < PARTS.length; i++) if (x.indexOf(PARTS[i]) > -1) return true;
    }
    return false;
  }
  function stars(s) { return s.replace(/[^\s]/g, "*"); }
  function clean(text) {
    var t = String(text == null ? "" : text);
    PHRASES.forEach(function (re) { t = t.replace(re, stars); });
    // whole tokens (letters, digits and the look-alike symbols)
    t = t.replace(/[A-Za-z0-9@$!|+]+/g, function (tok) { return isBad(tok) ? stars(tok) : tok; });
    // letters spaced out one by one: "f u c k" or "f.u.c.k"
    t = t.replace(/\b(?:[A-Za-z0-9@$][\s.\-_*]){2,}[A-Za-z0-9@$]\b/g, function (run) { return isBad(run.replace(/[\s.\-_*]/g, "")) ? stars(run) : run; });
    return t;
  }
  function bad(text) { return clean(text) !== String(text == null ? "" : text); }
  root.SVFilter = { clean: clean, bad: bad, isBad: isBad };
})(typeof globalThis !== "undefined" ? globalThis : typeof window !== "undefined" ? window : this);
