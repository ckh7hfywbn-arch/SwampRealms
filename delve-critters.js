// DELVE PIXEL CREATURES: every creature drawn as pixel art on the world's own grid (16 pixels a block, the grid of the blocks and the item icons),
// with a one-pixel dark outline, the same look as the item icons. Each frame is a picture in text: one letter a pixel, "." for empty.
// DelveCrit.frame(kind, frame, opts) -> a canvas (outline included, feet on the bottom row, facing right), cached.
//   opts: { alt: "hot" (a named recolour, e.g. eyes going red before an attack), pal: { letter: colour } (a variant), pk: cache key of pal, flash: true (white) }
(function (root) {
  "use strict";
  var S = {
    slime: {
      p: {"g": "#5ad04a", "l": "#a6f57e", "w": "#f4ffe8", "G": "#3a9e38", "d": "#226c26", "e": "#10260e", "m": "#1f4a1a", "c": "#8fe86a"}, o: "#0f2a12",
      f: {
        idle: [
          "................",
          ".....llgggg.....",
          "....llwggggg....",
          "...lwwggggggg...",
          "..lwwggggggggG..",
          "..llgggggggggG..",
          ".lllgggggeggeGG.",
          ".llggggggeggeGG.",
          ".llgggggcggGGcG.",
          ".lggggggggmmGGG.",
          ".gggggggggGGGGG.",
          "lggggggggGGGGGGd",
          ".dddddddddddddd."
        ],
        squash: [
          "................",
          "................",
          "................",
          "....llgggggg....",
          "...lllwgggggg...",
          "..llwwgggggggg..",
          ".llwwgggggggggG.",
          ".llggggggggggGG.",
          "llgggggggeggeGGG",
          "llgggggggegGeGGG",
          "lgggggggcgGGGcGG",
          "ggggggggggmmGGGG",
          ".dddddddddddddd."
        ]
      }
    },
    bug: {
      p: {"s": "#5a2d62", "S": "#3e1f48", "D": "#26112e", "h": "#7c4a8c", "H": "#a676bc", "r": "#1e0c24", "t": "#f1e5d0", "T": "#b8a488", "w": "#fffaf0", "k": "#3a1d42", "K": "#5e3468", "e": "#ffb0a0", "p": "#2a0d18", "b": "#2a0d18"}, o: "#12060f",
      f: {
        walk0: [
          "........t............",
          ".....w..t..w.........",
          ".....t..tT.t.........",
          ".....tThhhhtT........",
          "..w.HHhhhhsss.w......",
          "..tHHhhhSssssst......",
          "..HhhSShssDDssSKKKK..",
          ".HhhShssssssDSKbbKKb.",
          ".hhShssssssSSKKeekeek",
          "hhhSssssssSSSKkepkepk",
          "hhSssssssSSSSkkkkkkkk",
          "rrrrrrrrrrrrrrkkkkkk.",
          "ssssssSSSSSSSDDkkkk..",
          "....k...k.....k......",
          "....k..k......k......"
        ],
        walk1: [
          "........t............",
          ".....w..t..w.........",
          ".....t..tT.t.........",
          ".....tThhhhtT........",
          "..w.HHhhhhsss.w......",
          "..tHHhhhSssssst......",
          "..HhhSShssDDssSKKKK..",
          ".HhhShssssssDSKbbKKb.",
          ".hhShssssssSSKKeekeek",
          "hhhSssssssSSSKkepkepk",
          "hhSssssssSSSSkkkkkkkk",
          "rrrrrrrrrrrrrrkkkkkk.",
          "ssssssSSSSSSSDDkkkk..",
          "...k....k....k.......",
          "...k....k....k......."
        ],
        walk2: [
          "........t............",
          ".....w..t..w.........",
          ".....t..tT.t.........",
          ".....tThhhhtT........",
          "..w.HHhhhhsss.w......",
          "..tHHhhhSssssst......",
          "..HhhSShssDDssSKKKK..",
          ".HhhShssssssDSKbbKKb.",
          ".hhShssssssSSKKeekeek",
          "hhhSssssssSSSKkepkepk",
          "hhSssssssSSSSkkkkkkkk",
          "rrrrrrrrrrrrrrkkkkkk.",
          "ssssssSSSSSSSDDkkkk..",
          "..k.....k...k........",
          "..k......k..k........"
        ],
        walk3: [
          "........t............",
          ".....w..t..w.........",
          ".....t..tT.t.........",
          ".....tThhhhtT........",
          "..w.HHhhhhsss.w......",
          "..tHHhhhSssssst......",
          "..HhhSShssDDssSKKKK..",
          ".HhhShssssssDSKbbKKb.",
          ".hhShssssssSSKKeekeek",
          "hhhSssssssSSSKkepkepk",
          "hhSssssssSSSSkkkkkkkk",
          "rrrrrrrrrrrrrrkkkkkk.",
          "ssssssSSSSSSSDDkkkk..",
          "...k....k....k.......",
          "...k....k....k......."
        ]
      }
    },
    frog: {
      p: {"l": "#a6f08a", "g": "#5cc85a", "G": "#3a9a48", "d": "#246a36", "b": "#d8f0a0", "y": "#ffe27a", "k": "#142a10", "w": "#fffbe0", "W": "#ffffff", "m": "#1a4a22"}, o: "#0e2614",
      f: {
        sit: [
          "...........glg.glg..",
          "..........gWwkgWwkg.",
          "..........gwwkgwwkg.",
          ".....llllllgggggggg.",
          "...lllggggggggggggm.",
          "..llggggggggggmmmm..",
          "..lgggGGGGggbbbbbg..",
          ".lggGgggggGgbbbbbG..",
          ".lgGgggggggGbbbbbG..",
          ".gGggggggggGGbbbGG..",
          "..GddGGGGddd.GddGGd."
        ],
        crouch: [
          "....................",
          "...........glg.glg..",
          "..........gWwkgWwkg.",
          "....lllllllwwkgwwkg.",
          "..llggggggggggggggm.",
          ".lgggggggggggggmmm..",
          ".lgGgggggGgggbbbbG..",
          ".gGgggggggGGbbbbbG..",
          "GGGddGGGGdddGGddGGGd"
        ],
        leap: [
          "............glg.glg.",
          "...........gWwkgWwkg",
          ".......llllgwwkgwwkg",
          "....llllgggggggggggm",
          "..lllggggggggggmmmm.",
          "GlggGGGgggggGbbbbbG.",
          "GGgGgggggGGbbbbbGd..",
          "..GGGGGGGGdbbbdd.Gd.",
          "..........Gd.....GGd"
        ]
      }
    },
    bat: {
      p: {"W": "#6a46a8", "w": "#3d2466", "v": "#7b5ab0", "f": "#4a2e70", "F": "#2a1744", "k": "#1c0e30", "e": "#ffd84a", "t": "#f4ead8"}, o: "#12061a", alt: {"hot": {"e": "#ff3a5a", "w": "#5a3494", "W": "#9a6ae0"}},
      f: {
        up: [
          "...........................",
          "WW.........F....F........WW",
          "wwWW.......FFf.FF......WWww",
          "wwwwWWW....fFFFF....WWWwwww",
          "wwwwvwwWW..FFFFF..WWwwvwwww",
          ".wwwvwwwvWWFeFkeWWvwwwvwww.",
          "..wwvwwwvwwFkkkkwwvwwwvww..",
          "..w...wwvwFFFttFkwvww...w..",
          "......wwvwFFFFkkkwvww......",
          ".......wv.wFFkkkw.vw.......",
          "..........wFkkkkw..........",
          "...........w.k.w...........",
          "..........................."
        ],
        mid: [
          "...........................",
          "...........F....F..........",
          "...........FFf.FF..........",
          "...........fFFFF...........",
          "...........FFFFF...........",
          "WWWWWWWW...FeFke...WWWWWWWW",
          "wwwwvwwwWWWFkkkkWWWwwwvwwww",
          "wwwwvwwwvwFFFttFkwvwwwvwwww",
          "wwwwvwwwvwFFFFkkkwvwwwvwwww",
          ".www..wwvwwFFkkkwwvww..www.",
          "..w...wwv.wFkkkkw.vww...w..",
          ".......w...w.k.w...w.......",
          "..........................."
        ],
        down: [
          "...........................",
          "...........F....F..........",
          "...........FFf.FF..........",
          "...........fFFFF...........",
          "...........FFFFF...........",
          "...........FeFke...........",
          ".........WWFkkkkWW.........",
          ".....WWWWwFFFttFkwWWWW.....",
          "..WWWwwwvwFFFFkkkwvwwwWWW..",
          "WWwwvwwwvwwFFkkkwwvwwwvwwWW",
          "wwwwvwwwvwwFkkkkwwvwwwvwwww",
          "wwwwvwwwv..w.k.w..vwwwvwwww",
          "wwww...w...........w...wwww"
        ]
      }
    },
    wolf: {
      p: {"L": "#e6eef4", "f": "#93a3b3", "F": "#5e6f82", "D": "#3e4c5c", "n": "#1e252e", "e": "#bff4ff", "i": "#c98b98", "w": "#f4f8fb", "c": "#c9ecff", "S": "#7a8a9c"}, o: "#1a2129", alt: {"hot": {"e": "#ff5a4a"}},
      f: {
        walk0: [
          "..............................",
          "....................F.f.......",
          "....................FFfi......",
          "...................LFFffff....",
          "...................Lffffff....",
          ".....ff...........ffffffenF...",
          "....ffff.SSSSSSLLLfffFFFffffn.",
          "...fffLLSLSSSSfSccfFFFFFFFFF..",
          "...ffLffffffffffffffDwDDDDDD..",
          "..fffffffffffffffFFFww........",
          ".fffffffffFFFFFFFFFFww........",
          ".fFF..fFFFFFFFFFFDfFwD........",
          "FLF..fF.FDDDDDDDDDDfF.........",
          ".LL..fF...DD.......fF.........",
          "....fF.....DD.....DDfF........",
          "....FFF....DDD....DDFFF......."
        ],
        walk1: [
          "..............................",
          "....................F.f.......",
          "....................FFfi......",
          "...................LFFffff....",
          "...................Lffffff....",
          ".....ff...........ffffffenF...",
          "....ffff.SSSSSSLLLfffFFFffffn.",
          "...fffLLSLSSSSfSccfFFFFFFFFF..",
          "...ffLffffffffffffffDwDDDDDD..",
          "..fffffffffffffffFFFww........",
          ".fffffffffFFFFFFFFFFww........",
          ".fFF..fFFFFFFFFFFDfFwD........",
          "FLF...fFFDDDDDDDDDfFDD........",
          ".LL..fF...DD.......fF.........",
          ".....fF...DD.......fF.........",
          ".....FFF..DDD......FFF........"
        ],
        walk2: [
          "..............................",
          "....................F.f.......",
          "....................FFfi......",
          "...................LFFffff....",
          "...................Lffffff....",
          ".....ff...........ffffffenF...",
          "....ffff.SSSSSSLLLfffFFFffffn.",
          "...fffLLSLSSSSfSccfFFFFFFFFF..",
          "...ffLffffffffffffffDwDDDDDD..",
          "..fffffffffffffffFFFww........",
          ".fffffffffFFFFFFFFFFww........",
          ".fFF..fFFFFFFFFFFDfFwD........",
          "FLF....fFDDDDDDDDfF..DD.......",
          ".LL....fFD.......fF..DD.......",
          ".......DfF......fF....DD......",
          ".......DFFF.....FFF...DDD....."
        ],
        walk3: [
          "..............................",
          "....................F.f.......",
          "....................FFfi......",
          "...................LFFffff....",
          "...................Lffffff....",
          ".....ff...........ffffffenF...",
          "....ffff.SSSSSSLLLfffFFFffffn.",
          "...fffLLSLSSSSfSccfFFFFFFFFF..",
          "...ffLffffffffffffffDwDDDDDD..",
          "..fffffffffffffffFFFww........",
          ".fffffffffFFFFFFFFFFww........",
          ".fFF..fFFFFFFFFFFDfFwD........",
          "FLF...fFFDDDDDDDDDfFDD........",
          ".LL....fFD.......fF..DD.......",
          ".......fFD.......fF..DD.......",
          ".......FFFD......FFF.DDD......"
        ],
        crouch: [
          "..............................",
          "..............................",
          "..............................",
          "....................F.f.......",
          "....................FFfi......",
          "...................LFFffff....",
          ".....ff............Lffffff....",
          "....ffff.SSSSSSLLLffffffenF...",
          "...fffLLSLSSSSfSccfffFFFffffn.",
          "...ffLfffffffffffffFFwFFFFFF..",
          "..fffffffffffffffFFFwwDDDDDD..",
          ".fffffffffFFFFFFFFFFww........",
          ".fFF..fFFFFFFFFFFDfFwD........",
          "FLF...fFFDDDDDDDDDfFDD........",
          ".LL...fF.DD.......fFDD........",
          "......FFFDDD......FFFDD......."
        ],
        lunge: [
          "..............................",
          "....................F.f.......",
          "....................FFfi......",
          "...................LFFffff....",
          "...................Lffffff....",
          ".....ff...........ffffffenF...",
          "....ffff.SSSSSSLLLfffFFFffffn.",
          "...fffLLSLSSSSfSccfFFFFFFFFF..",
          "...ffLffffffffffffffDwDDDDDD..",
          "..fffffffffffffffFFFww........",
          ".fffffffffFFFFFFFFFFww........",
          ".fFF..fFFFFFFFFFFDfFwD........",
          "FLF..fF.FDDDDDDDDDDfF.........",
          ".LL.fF.....DD.....DDfF........",
          "...fF.......DD...DD..fF.......",
          "...FFF......DDD..DDD.FFF......"
        ]
      }
    },
    gator: {
      p: {"l": "#8ab85e", "g": "#5a8a40", "G": "#3e6a2c", "d": "#28461c", "S": "#2c4a1e", "b": "#c9c98a", "y": "#ffd84a", "k": "#141a0a", "t": "#fffbe8", "r": "#a83a3a"}, o: "#121a0c", alt: {"hot": {"y": "#ff5a4a"}},
      f: {
        walk0: [
          "....................................",
          "....................................",
          "....................................",
          "....................................",
          "..........................Gyk.......",
          ".........GSGlSllSllSllS..lggG.......",
          "...GGGGSGlllllllgggggggglggggg.....G",
          "GGGgSggggggggggggggggggggggglllllllg",
          "ggggggggggggggggggGGGGGGGGGGgggggggg",
          "ddddddgggGGGGGGGGGGGGGGddGddGtGtGtG.",
          "......dddbbbbbbbbbbbbbb.....dddddd..",
          "......gGd.......gG...dd.............",
          "......GGGd......GGG..ddd............"
        ],
        walk1: [
          "....................................",
          "....................................",
          "....................................",
          "....................................",
          "..........................Gyk.......",
          ".........GSGlSllSllSllS..lggG.......",
          "...GGGGSGlllllllgggggggglggggg.....G",
          "GGGgSggggggggggggggggggggggglllllllg",
          "ggggggggggggggggggGGGGGGGGGGgggggggg",
          "ddddddgggGGGGGGGGGGGGGGddGddGtGtGtG.",
          "......dddbbbbbbbbbbbbbb.....dddddd..",
          ".....gG.dd.......gG.dd..............",
          ".....GGGddd......GGGddd............."
        ],
        walk2: [
          "....................................",
          "....................................",
          "....................................",
          "....................................",
          "..........................Gyk.......",
          ".........GSGlSllSllSllS..lggG.......",
          "...GGGGSGlllllllgggggggglggggg.....G",
          "GGGgSggggggggggggggggggggggglllllllg",
          "ggggggggggggggggggGGGGGGGGGGgggggggg",
          "ddddddgggGGGGGGGGGGGGGGddGddGtGtGtG.",
          "......dddbbbbbbbbbbbbbb.....dddddd..",
          "....gG...dd.......gGd...............",
          "....GGG..ddd......GGGd.............."
        ],
        walk3: [
          "....................................",
          "....................................",
          "....................................",
          "....................................",
          "..........................Gyk.......",
          ".........GSGlSllSllSllS..lggG.......",
          "...GGGGSGlllllllgggggggglggggg.....G",
          "GGGgSggggggggggggggggggggggglllllllg",
          "ggggggggggggggggggGGGGGGGGGGgggggggg",
          "ddddddgggGGGGGGGGGGGGGGddGddGtGtGtG.",
          "......dddbbbbbbbbbbbbbb.....dddddd..",
          ".....gG.dd.......gG.dd..............",
          ".....GGGddd......GGGddd............."
        ],
        snap: [
          "....................................",
          "...................................G",
          "...................................g",
          ".................................llg",
          "..........................Gyk...lgg.",
          ".........GSGlSllSllSllS..lggG.llgrt.",
          "...GGGGSGlllllllgggggggglgggllggtrr.",
          "GGGgSgggggggggggggggggggggggggtrrrr.",
          "ggggggggggggggggggGGGGGGGGGGtrtrtrt.",
          "ddddddgggGGGGGGGGGGGGGGddGddGGGGGGG.",
          "......dddbbbbbbbbbbbbbb.....dddddd..",
          "......gGd.......gG...dd.............",
          "......GGGd......GGG..ddd............"
        ]
      }
    },
    wasp: {
      p: {"l": "#fff0a0", "y": "#ffd23a", "Y": "#e0a020", "k": "#1a1006", "K": "#3a2a10", "w": "#e8f6ffb8", "e": "#3a1a08", "s": "#2a1a08"}, o: "#140c04", alt: {"hot": {"y": "#ffa040", "l": "#ffd0a0", "Y": "#e05a1a", "e": "#ff3a1a"}},
      f: {
        up: [
          ".......ww.........",
          "......wwwwww......",
          "......wwwwwwwk...k",
          ".......ww.ww..k.k.",
          "..........yy.lll..",
          "..lkllkl.yyYlllee.",
          ".llkyykyyYYYyyyek.",
          ".yykyykyyYKKyYYYY.",
          "ssykYYkYYKKkkYkk..",
          "s.YkYYkkk.k.k.....",
          "....kk...kkkk.....",
          ".........k.k......",
          ".................."
        ],
        down: [
          "..................",
          "..................",
          ".............k...k",
          "...www......wwk.k.",
          "..wkwwk...yywlll..",
          "..lkllkl.yyYlllee.",
          ".llkyykyyYYYyyyek.",
          ".yykyykyyYKKyYYYY.",
          "ssykYYkYYKKkkYkk..",
          "s.YkYYkkk.k.k.....",
          "....kk...kkkk.....",
          ".........k.k......",
          ".................."
        ]
      }
    },
    spider: {
      p: {"h": "#9a8ea6", "b": "#3a3242", "B": "#28212e", "k": "#140e18", "L": "#7a6e86", "D": "#2a2430", "m": "#6fd06a", "e": "#ff4a6a", "f": "#e8e0d0"}, o: "#08050a",
      f: {
        walk0: [
          ".........h.....h..........",
          ".........L.....L..........",
          "...hL....LL...L.L...Lh....",
          "...L.LL.L.L...L.L.LL.L....",
          "..L...hhhhbb..L.LL....L...",
          "..L..hbbmmbbbhhhL.....L...",
          "..L.bbbbbmBBbbbeeL.....L..",
          ".L...bBBmmBBbBBBeL.....L..",
          ".L...BBBBBkkkBkk.f......L.",
          ".L....kkkkk.......L.....L.",
          "L......L..........L......L",
          "L......L..........L......L"
        ],
        walk1: [
          ".......h.........h........",
          ".......LL.......LL........",
          ".....h.LL.......L.Lh......",
          ".....LLL.L.....L.LLL......",
          "....L.hhhhbb..L.L.L.L.....",
          "....Lhbbmmbbbhhh..L.L.....",
          "....bbbbbmBBbbbee.LL.L....",
          "...L.bBBmmBBbBBBe..L.L....",
          "...L.BBBBBkkkBkk.f.L..L...",
          "...L.Lkkkkk.........L.L...",
          "..L..L..............L..L..",
          "..L..L..............L..L.."
        ],
        crouch: [
          "..........................",
          ".........h.....h..........",
          ".........L.....L..........",
          "...hL....LL...L.L...Lh....",
          "...L.LL.L.L...L.L.LL.L....",
          "..L...hhhhbb..L.LL....L...",
          "..L..hbbmmbbbhhhLL....L...",
          ".LL.bbbbbmBBbbbeeL.....L..",
          ".L...bBBmmBBbBBBeL......L.",
          ".L...BBBBBkkkBkk.f......L.",
          "L.....kkkkk.......L......L",
          "L......L..........L......L"
        ]
      }
    }
  };
  var CACHE = {};
  function build(k, f, o) {
    var s = S[k], rows = s.f[f]; if (!rows) return null;
    var pal = {}, key, c, g, w = rows[0].length, h = rows.length, x, y, ch;
    for (key in s.p) pal[key] = s.p[key];
    if (o.alt && s.alt && s.alt[o.alt]) for (key in s.alt[o.alt]) pal[key] = s.alt[o.alt][key];
    if (o.pal) for (key in o.pal) pal[key] = o.pal[key];
    c = document.createElement("canvas"); c.width = w + 2; c.height = h + 2; g = c.getContext("2d");
    g.fillStyle = o.flash ? "#ffffff" : (o.pal && o.pal.$o) || s.o;   // the outline: every empty pixel that touches the body
    for (y = 0; y < h; y++) for (x = 0; x < w; x++) if (rows[y][x] !== ".") g.fillRect(x, y + 1, 3, 1), g.fillRect(x + 1, y, 1, 3);
    for (y = 0; y < h; y++) for (x = 0; x < w; x++) { ch = rows[y][x]; if (ch === ".") continue; g.clearRect(x + 1, y + 1, 1, 1); g.fillStyle = o.flash ? "#ffffff" : pal[ch] || "#ff00ff"; g.fillRect(x + 1, y + 1, 1, 1); }
    return c;
  }
  root.DelveCrit = {
    has: function (k) { return !!S[k]; },
    frames: function (k) { return S[k] ? Object.keys(S[k].f) : []; },
    size: function (k, f) { var r = S[k] && S[k].f[f]; return r ? [r[0].length, r.length] : [0, 0]; },
    frame: function (k, f, o) { o = o || {}; var id = k + "|" + f + "|" + (o.alt || "") + "|" + (o.pk || "") + (o.flash ? "|w" : ""); if (!(id in CACHE)) CACHE[id] = S[k] ? build(k, f, o) : null; return CACHE[id]; }
  };
})(window);
