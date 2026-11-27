// ===== SwampRealms: Delve - cave floor generator (top-down caves, Stage 1) =====
// Pure data + generation, no DOM. Global: SbxCave (also module.exports so it can be tested in Node).
// Load AFTER sandbox-world.js. Every floor is built from (seed, floor number, biome), so the same inputs always give the same floor.
// A floor is a 44 x 32 grid seen from above (like the Stardew Valley mines):
//   wall[i]  = 1 for solid cave wall (cannot be broken in Stage 1)
//   node[i]  = tile id of a breakable rock or ore sitting on that floor cell (0 = nothing). Uses the SAME tile ids as the surface
//              (STONE, CLAY, SPORE, BASALT, CINDER, FROSTROCK, CRYSTAL), so hardness, pick tier and drops come from sandbox-world.js.
//   torch[i] = 1 where the player placed a torch
//   up, down = the ladder cells ({x,y}); spawn = where you stand when you arrive from above
//   lamps    = a few glowing plants/crystals beside the walls, so even a dark cave has some light
(function (root) {
  "use strict";
  var SW = root.SbxWorld || (typeof require !== "undefined" ? require("./sandbox-world.js") : null);
  var T = SW.T, TILES = SW.TILES, CW = 44, CH = 32, ISLE_W = 76, ISLE_H = 54;   // (raid islands are built on a bigger grid: CW / CH are swapped to ISLE_W / ISLE_H while one is made)

  // Look of each cave type, indexed like the world's biomes: 0 swamp, 1 ember, 2 frost.
  var THEMES = [
    { n: "Mudhollow", sub: "Mossy tunnels and glowing spores", floor: "#4b4a3c", floor2: "#5f5d4a", top: "#1b2219", topHi: "#2a3424", face: "#3d4b3a", faceHi: "#62775a", faceLo: "#1f2a20", tint: [4, 12, 10], lamp: T.GLOWCAP, glow: "80,240,190" },
    { n: "Cinder Hollow", sub: "Hot basalt tunnels and embers", floor: "#4d3a35", floor2: "#654a42", top: "#1d1315", topHi: "#33201f", face: "#5b3b36", faceHi: "#8c5a4a", faceLo: "#2b1a1a", tint: [14, 5, 4], lamp: T.BLOOM, glow: "255,120,50" },
    { n: "Frostvault", sub: "Frozen tunnels and ice crystals", floor: "#5d7186", floor2: "#7690a8", top: "#18232e", topHi: "#2a3d4f", face: "#6d8aa3", faceHi: "#b5d3e6", faceLo: "#2c4054", tint: [4, 9, 20], lamp: T.SPIKE, glow: "130,225,255" }
  ];

  // What grows on each floor. Entries are { tile id: weight }; the first band whose floor number is reached the latest is used.
  // Stone and Clay need the Reed Pick, Glowspore the Reed Pick, Basalt/Cinder the Glowspore Pick, Frostrock/Crystal the Cinder Pick,
  // so deeper floors give you a reason to keep upgrading.
  var BANDS = [
    { f: 1, w: [[T.STONE, 6], [T.CLAY, 1.5], [T.SPORE, 2]] },
    { f: 5, w: [[T.STONE, 5], [T.SPORE, 3], [T.CLAY, 1], [T.BASALT, 2]] },
    { f: 9, w: [[T.STONE, 3], [T.SPORE, 2], [T.BASALT, 4], [T.CINDER, 2]] },
    { f: 14, w: [[T.STONE, 1], [T.BASALT, 4], [T.CINDER, 3], [T.FROSTROCK, 3], [T.CRYSTAL, 1.5]] },
    { f: 20, w: [[T.BASALT, 2], [T.CINDER, 3], [T.FROSTROCK, 4], [T.CRYSTAL, 3]] }
  ];
  // each cave type leans toward its own ore (and shows a pinch of it from floor 3, so you can see what the next pick unlocks)
  var LEAN = [
    [[T.SPORE, 1.6], [T.CLAY, 1.5]],
    [[T.CINDER, 2.4], [T.BASALT, 1.6]],
    [[T.CRYSTAL, 2.4], [T.FROSTROCK, 1.6]]
  ];
  var SPECIAL = [[[T.SPORE, 1]], [[T.CINDER, 1.1], [T.BASALT, 1.2]], [[T.FROSTROCK, 1.1], [T.CRYSTAL, 0.5]]];

  function mulberry(a) { return function () { a |= 0; a = (a + 0x6D2B79F5) | 0; var t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

  function weights(floor, biome) {
    var band = BANDS[0]; BANDS.forEach(function (b) { if (floor >= b.f) band = b; });
    var m = {}; band.w.forEach(function (e) { m[e[0]] = (m[e[0]] || 0) + e[1]; });
    LEAN[biome].forEach(function (e) { if (m[e[0]]) m[e[0]] *= e[1]; });
    if (floor >= 3) SPECIAL[biome].forEach(function (e) { m[e[0]] = (m[e[0]] || 0) + e[1]; });
    return Object.keys(m).map(function (k) { return [+k, m[k]]; });
  }
  function pick(ws, r) { var tot = 0, i; for (i = 0; i < ws.length; i++) tot += ws[i][1]; r *= tot; for (i = 0; i < ws.length; i++) { r -= ws[i][1]; if (r <= 0) return ws[i][0]; } return ws[0][0]; }

  // 4-connected flood fill over floor cells. Returns { reg: region id per cell (0 = wall), sizes }.
  function regions(wall) {
    var n = CW * CH, reg = new Int16Array(n), sizes = [0], id = 0, stack = [], i, c;
    for (i = 0; i < n; i++) {
      if (wall[i] || reg[i]) continue;
      id++; sizes[id] = 0; stack.length = 0; stack.push(i); reg[i] = id;
      while (stack.length) {
        c = stack.pop(); sizes[id]++;
        var x = c % CW, y = (c / CW) | 0, nb = [x > 0 ? c - 1 : -1, x < CW - 1 ? c + 1 : -1, y > 0 ? c - CW : -1, y < CH - 1 ? c + CW : -1];
        for (var k = 0; k < 4; k++) { var q = nb[k]; if (q >= 0 && !wall[q] && !reg[q]) { reg[q] = id; stack.push(q); } }
      }
    }
    return { reg: reg, sizes: sizes, count: id };
  }

  // breadth-first distances from a cell over cells for which free(i) is true. dist -1 = unreachable. par = the cell we came from.
  function bfs(start, free) {
    var n = CW * CH, dist = new Int16Array(n).fill(-1), par = new Int32Array(n).fill(-1), q = [start], h = 0; dist[start] = 0;
    while (h < q.length) {
      var c = q[h++], x = c % CW, y = (c / CW) | 0, nb = [x > 0 ? c - 1 : -1, x < CW - 1 ? c + 1 : -1, y > 0 ? c - CW : -1, y < CH - 1 ? c + CW : -1];
      for (var k = 0; k < 4; k++) { var o = nb[k]; if (o >= 0 && dist[o] < 0 && free(o)) { dist[o] = dist[c] + 1; par[o] = c; q.push(o); } }
    }
    return { dist: dist, par: par };
  }

  function gen(seed, floor, biome) {
    biome = biome === 1 || biome === 2 ? biome : 0; floor = Math.max(1, floor | 0);
    var rnd = mulberry((seed ^ Math.imul(floor, 0x9E3779B1) ^ Math.imul(biome + 1, 0x85EBCA6B)) | 0), n = CW * CH, wall, i, x, y, tries = 0, rg, best;
    // 1. cellular-automata cave: random walls, then a few rounds of "become like your neighbours"
    do {
      wall = new Uint8Array(n);
      for (i = 0; i < n; i++) { x = i % CW; y = (i / CW) | 0; wall[i] = (x === 0 || y === 0 || x === CW - 1 || y === CH - 1 || rnd() < 0.455) ? 1 : 0; }
      for (var it = 0; it < 5; it++) {
        var nw = new Uint8Array(n);
        for (i = 0; i < n; i++) {
          x = i % CW; y = (i / CW) | 0; if (x === 0 || y === 0 || x === CW - 1 || y === CH - 1) { nw[i] = 1; continue; }
          var c = 0; for (var dy = -1; dy <= 1; dy++) for (var dx = -1; dx <= 1; dx++) if ((dx || dy) && wall[i + dy * CW + dx]) c++;
          nw[i] = c >= 5 ? 1 : c <= 3 ? 0 : wall[i];
        }
        wall = nw;
      }
      rg = regions(wall); best = 1; for (i = 2; i <= rg.count; i++) if (rg.sizes[i] > rg.sizes[best]) best = i;
    } while ((!rg.count || rg.sizes[best] < n * 0.3) && ++tries < 14);
    if (!rg.count || rg.sizes[best] < n * 0.3) {   // very unlucky seed: carve a plain open hall instead
      wall.fill(1); for (y = 4; y < CH - 4; y++) for (x = 4; x < CW - 4; x++) wall[y * CW + x] = 0; rg = regions(wall); best = 1;
    }
    for (i = 0; i < n; i++) if (!wall[i] && rg.reg[i] !== best) wall[i] = 1;   // only the biggest cave stays: everything else is solid, so every floor is one connected space

    // 2. the way up: a floor cell with a wall to its north and open ground all around it, low on the map
    var free = function (j) { return !wall[j]; }, cand = [];
    for (y = 6; y < CH - 3; y++) for (x = 3; x < CW - 3; x++) {
      i = y * CW + x;
      if (!wall[i] && wall[i - CW] && !wall[i - 1] && !wall[i + 1] && !wall[i + CW] && !wall[i + CW - 1] && !wall[i + CW + 1] && !wall[i + CW * 2]) cand.push([y, i]);
    }
    cand.sort(function (a, b) { return b[0] - a[0]; });
    var upI;
    if (cand.length) upI = cand[Math.floor(rnd() * Math.min(cand.length, 18))][1];
    else { for (i = n - 1; i >= 0; i--) if (!wall[i] && !wall[i + CW] && i + CW < n) { upI = i; break; } }   // fallback: any floor cell with floor below it
    var up = { x: upI % CW, y: (upI / CW) | 0 };
    // keep the entrance roomy: make sure the 3x3 below the ladder is open
    for (y = up.y + 1; y <= Math.min(CH - 2, up.y + 2); y++) for (x = up.x - 1; x <= up.x + 1; x++) if (x > 0 && x < CW - 1) wall[y * CW + x] = 0;
    var spawn = { x: up.x + 0.5, y: up.y + 1.55 }, spI = (up.y + 1) * CW + up.x;

    // 3. the way down: far from the entrance (by walking distance)
    var d0 = bfs(spI, free), maxD = 0; for (i = 0; i < n; i++) if (d0.dist[i] > maxD) maxD = d0.dist[i];
    var far = []; for (i = 0; i < n; i++) if (d0.dist[i] >= Math.max(14, maxD * 0.72) && Math.abs((i % CW) - up.x) + Math.abs(((i / CW) | 0) - up.y) > 10) far.push(i);
    if (!far.length) for (i = 0; i < n; i++) if (d0.dist[i] >= Math.max(3, maxD * 0.5)) far.push(i);
    var dnI = far[Math.floor(rnd() * far.length)] || spI, down = { x: dnI % CW, y: (dnI / CW) | 0 };

    // 4. rocks and ore, grown in veins around a few seed points
    var ws = weights(floor, biome), node = new Uint16Array(n), veins = [], nv = 7 + Math.floor(rnd() * 4), fl = [];
    for (i = 0; i < n; i++) if (!wall[i]) fl.push(i);
    for (var v = 0; v < nv; v++) { var vi = fl[Math.floor(rnd() * fl.length)]; veins.push({ x: vi % CW, y: (vi / CW) | 0, k: pick(ws, rnd()) }); }
    for (var f2 = 0; f2 < fl.length; f2++) {
      i = fl[f2]; x = i % CW; y = (i / CW) | 0;
      if (Math.abs(x - up.x) <= 2 && y >= up.y && y <= up.y + 3) continue;   // keep the arrival area clear
      if (Math.abs(x - down.x) <= 1 && Math.abs(y - down.y) <= 1) continue;
      var pr = 0.025, near = null;
      for (var q = 0; q < veins.length; q++) { var ddx = x - veins[q].x, ddy = y - veins[q].y, dd = ddx * ddx + ddy * ddy; pr += Math.exp(-dd / 7) * 0.62; if (!near || dd < near.d) near = { d: dd, k: veins[q].k }; }
      pr = Math.min(0.65, pr);
      if (rnd() < pr) node[i] = near && near.d < 7 && rnd() < 0.72 ? near.k : pick(ws, rnd());
    }
    // the way from the ladder to the ladder is never blocked: clear any rock on the shortest path
    for (var c2 = dnI; c2 >= 0 && c2 !== spI; c2 = d0.par[c2]) node[c2] = 0;
    node[dnI] = 0;

    // 5. glowing lamp plants beside walls (decoration that gives light; walking through them is fine)
    var lamps = [], lc = [];
    for (i = 0; i < n; i++) if (!wall[i] && !node[i] && wall[i - CW] && i !== upI && i !== dnI) lc.push(i);
    for (var l = 0; l < 9 && lc.length; l++) { var li = lc.splice(Math.floor(rnd() * lc.length), 1)[0]; lamps.push({ x: li % CW, y: (li / CW) | 0 }); }

    var rocks = 0; for (i = 0; i < n; i++) if (node[i]) rocks++;
    // 6. treasure (needs the content pack): a Cave Chest tucked into a nook on most floors (more likely deeper), and a few Cave Pots along the walls.
    //    Both are rock-like nodes: hold your pick on them to pry the chest open or smash the pot. Never placed on the ladder-to-ladder path.
    if (T.X_lootchest && T.X_lootpot) {
      var tr = SW.mulberry((seed * 31 + floor * 977 + biome * 7) | 0), onPath = {}, lampAt = {}, nooks = [], edges = [];
      for (var c3 = dnI; c3 >= 0 && c3 !== spI; c3 = d0.par[c3]) onPath[c3] = 1; onPath[spI] = onPath[dnI] = onPath[upI] = 1;
      lamps.forEach(function (L) { lampAt[L.y * CW + L.x] = 1; });
      for (i = CW; i < n - CW; i++) {
        if (wall[i] || node[i] || onPath[i] || lampAt[i]) continue; x = i % CW; y = (i / CW) | 0;
        if ((Math.abs(x - up.x) <= 2 && y >= up.y - 1 && y <= up.y + 3) || (Math.abs(x - down.x) <= 1 && Math.abs(y - down.y) <= 1)) continue;
        var wn = wall[i - 1] + wall[i + 1] + wall[i - CW] + wall[i + CW]; if (wn >= 3) continue;   // dead-end pockets stay reachable
        if (wn === 2) nooks.push(i); else if (wn === 1) edges.push(i);
      }
      if (nooks.length && tr() < Math.min(0.85, 0.5 + floor * 0.025)) node[nooks[Math.floor(tr() * nooks.length)]] = T.X_lootchest;
      for (var pq = 2 + Math.floor(tr() * 4); pq > 0 && edges.length; pq--) { var ei = edges.splice(Math.floor(tr() * edges.length), 1)[0]; if (!node[ei]) node[ei] = T.X_lootpot; }
    }
    return { w: CW, h: CH, floor: floor, biome: biome, seed: seed, theme: THEMES[biome], wall: wall, node: node, torch: new Uint8Array(n), up: up, down: down, spawn: spawn, lamps: lamps, rocks: rocks };
  }

  // is the cell blocked for walking? (walls and rocks are; anything outside the grid is)
  function solid(F, x, y) { var w = F.w || CW, h = F.h || CH; if (x < 0 || y < 0 || x >= w || y >= h) return true; var i = y * w + x; return !!(F.wall[i] || F.node[i] || (F.sol && F.sol[i])); }

  // ---------- building interiors (Delve structures, see buildStructures in sandbox-world.js) ----------
  // A room seen from above, in the same format as a cave floor so the cave engine runs it unchanged. Extras on the floor object:
  //   bld = true, bi = index into THEMES (the wall and floor look), amb = base light (0..1), sol = solid furniture cells,
  //   deco = [{x, y, id, solid, flat, wall}] (id = a surface tile id, drawn with that tile's art; flat = lies on the floor, wall = hangs on the back wall)
  //   up = the exit door (a cell in the bottom wall). There is no way down.
  THEMES.push(
    { n: "Reed Cabin", sub: "Warm, quiet and smells of old tea", plank: 1, floor: "#8c6238", floor2: "#a37446", top: "#241810", topHi: "#3a2a1a", face: "#7a4f2c", faceHi: "#a8703c", faceLo: "#46301a", tint: [10, 6, 2], lamp: T.GLOWCAP, glow: "255,190,110" },
    { n: "Old Watchtower", sub: "Cold stone and a long view", floor: "#676b6f", floor2: "#7a8085", top: "#1a1c20", topHi: "#2b2f35", face: "#59616a", faceHi: "#8793a0", faceLo: "#2f353b", tint: [4, 6, 10], lamp: T.GLOWCAP, glow: "255,210,150" },
    { n: "Cinder Forge", sub: "Hot air and the smell of iron", floor: "#4a3d42", floor2: "#5f4d52", top: "#1b1214", topHi: "#2f1f1e", face: "#5a3a36", faceHi: "#8c5a4a", faceLo: "#2a1a1a", tint: [16, 5, 3], lamp: T.BLOOM, glow: "255,120,50" },
    { n: "Ashen Keep", sub: "Banners hang still in the dark", floor: "#443a42", floor2: "#594b57", top: "#161014", topHi: "#2a1c24", face: "#4f3340", faceHi: "#84566a", faceLo: "#25151d", tint: [14, 4, 8], lamp: T.BLOOM, glow: "255,110,70" },
    { n: "Frost Lodge", sub: "A fire crackles behind frosted glass", plank: 1, floor: "#9db4c8", floor2: "#b7ccdd", top: "#18232e", topHi: "#2a3d4f", face: "#7f9fba", faceHi: "#c4dff0", faceLo: "#36506a", tint: [4, 9, 18], lamp: T.SPIKE, glow: "190,230,255" },
    { n: "Frozen Shrine", sub: "Something old sleeps in the ice", floor: "#8aa3bb", floor2: "#a5bed4", top: "#141e29", topHi: "#25384a", face: "#6d8aa3", faceHi: "#b5d3e6", faceLo: "#2c4054", tint: [3, 8, 20], lamp: T.SPIKE, glow: "130,225,255" },
    { n: "Swamp Farmstead", sub: "Hay, harvest sacks and a pot on the boil", plank: 1, floor: "#94683c", floor2: "#ab7a4a", top: "#241810", topHi: "#3a2a1a", face: "#8a4a2c", faceHi: "#b8643c", faceLo: "#4a2416", tint: [10, 6, 2], lamp: T.GLOWCAP, glow: "255,190,110" },
    { n: "Witch Hut", sub: "Something bubbles in the cauldron", plank: 1, floor: "#4a3a2c", floor2: "#5a4636", top: "#160e14", topHi: "#2a1a26", face: "#4a3048", faceHi: "#6a4a6a", faceLo: "#22142a", tint: [10, 4, 14], lamp: T.GLOWCAP, glow: "190,120,255" }
  );
  // Each kind: size, theme (index into THEMES), light, and a furniture list built by items(add). add(x, y, id, opt) with opt: "s" solid, "f" flat on the floor, "w" hangs on the back wall.
  function X(nm) { return T["X_" + nm]; }   // a Content Pack piece (or undefined when the pack is missing)
  function ax(a, x, y, nm, o) { if (X(nm) !== undefined) a(x, y, X(nm), o); }
  var KINDS = {
    cabin: { th: 3, w: 13, h: 10, amb: 0.7, items: function (a) {
      ax(a, 2, 5, "desk", "s"); ax(a, 10, 5, "sofa", "s"); ax(a, 3, 8, "crate", "s"); ax(a, 8, 1, "clock", "w"); ax(a, 4, 1, "mirror", "w"); ax(a, 9, 8, "cookpot", "s");
      a(2, 2, T.BED, "s"); a(4, 2, T.BOOKSHELF, "s"); a(5, 2, T.BOOKSHELF, "s"); a(9, 2, T.HEARTH, "s"); a(11, 2, T.WARDROBE, "s");
      a(7, 1, T.PAINTING, "w"); a(3, 1, T.TORCH, "w"); a(10, 1, T.TORCH, "w");
      a(5, 5, T.RUG, "f"); a(6, 5, T.RUG, "f"); a(7, 5, T.RUG, "f"); a(6, 5, T.TABLE, "s"); a(5, 5, T.CHAIR); a(7, 5, T.CHAIR_L);
      a(1, 7, T.BARREL, "s"); a(1, 8, T.BARREL, "s"); a(11, 8, T.POT, "s"); a(11, 7, T.FLOWERPOT, "s"); a(9, 7, T.GLOWPOT, "s");
    } },
    tower: { th: 4, w: 9, h: 13, amb: 0.62, items: function (a) {
      ax(a, 7, 5, "globe", "s"); ax(a, 1, 5, "telescope", "s"); ax(a, 2, 1, "worldmap", "w"); ax(a, 6, 10, "weaponrack", "s"); ax(a, 3, 8, "candelabra", "s");
      a(2, 2, T.BOOKSHELF, "s"); a(3, 2, T.BOOKSHELF, "s"); a(5, 2, T.BOOKSHELF, "s"); a(6, 2, T.WARDROBE, "s");
      a(4, 1, T.BANNER, "w"); a(1, 1, T.TORCH, "w"); a(7, 1, T.TORCH, "w");
      a(3, 5, T.RUG, "f"); a(4, 5, T.RUG, "f"); a(5, 5, T.RUG, "f"); a(4, 5, T.TABLE, "s"); a(3, 5, T.CHAIR); a(5, 5, T.CHAIR_L);
      a(4, 8, T.CAULDRON, "s"); a(1, 7, T.BARREL, "s"); a(7, 7, T.BARREL, "s"); a(1, 10, T.BUCKET, "s"); a(7, 10, T.BUGTROPHY, "s"); a(2, 10, T.BARREL, "s");
    } },
    forge: { th: 5, w: 14, h: 10, amb: 0.55, items: function (a) {
      ax(a, 4, 5, "furnace", "s"); ax(a, 1, 4, "weaponrack", "s"); ax(a, 12, 4, "armorstand", "s"); ax(a, 3, 7, "crate", "s"); ax(a, 10, 8, "crate", "s"); ax(a, 7, 1, "crossedswords", "w"); ax(a, 11, 7, "lavalamp", "s");
      a(6, 2, T.HEARTH, "s"); a(7, 2, T.HEARTH, "s"); a(2, 2, T.BRAZIER, "s"); a(11, 2, T.BRAZIER, "s");
      a(4, 1, T.EMBERBANNER, "w"); a(9, 1, T.EMBERBANNER, "w"); a(1, 1, T.TORCH, "w"); a(12, 1, T.TORCH, "w");
      a(3, 5, T.ANVIL, "s"); a(10, 5, T.TABLE, "s"); a(9, 5, T.CHAIR); a(11, 5, T.CHAIR_L);
      a(5, 4, T.RUG, "f"); a(6, 4, T.RUG, "f"); a(7, 4, T.RUG, "f"); a(8, 4, T.RUG, "f");
      a(1, 7, T.BARREL, "s"); a(2, 7, T.BARREL, "s"); a(12, 7, T.URN, "s"); a(12, 8, T.POT, "s"); a(7, 7, T.CINDERLAMP, "s");
    } },
    keep: { th: 6, w: 11, h: 13, amb: 0.5, items: function (a) {
      ax(a, 5, 1, "tapestry_ember", "w"); ax(a, 2, 1, "shield", "w"); ax(a, 8, 1, "shield", "w"); ax(a, 1, 6, "armorstand", "s"); ax(a, 9, 6, "armorstand", "s"); ax(a, 4, 2, "candelabra", "s"); ax(a, 6, 2, "candelabra", "s");
      a(5, 2, T.THRONE, "s"); a(3, 1, T.EMBERBANNER, "w"); a(7, 1, T.EMBERBANNER, "w"); a(1, 1, T.TORCH, "w"); a(9, 1, T.TORCH, "w");
      for (var y = 3; y <= 9; y++) a(5, y, T.RUG, "f");
      a(2, 4, T.BRAZIER, "s"); a(8, 4, T.BRAZIER, "s"); a(2, 7, T.GUARDIAN, "s"); a(8, 7, T.GUARDIAN, "s");
      a(1, 10, T.BARREL, "s"); a(9, 10, T.URN, "s"); a(2, 10, T.BARREL, "s"); a(8, 10, T.EMBERLANTERN, "s");
    } },
    lodge: { th: 7, w: 14, h: 10, amb: 0.66, items: function (a) {
      ax(a, 2, 5, "sofa", "s"); ax(a, 11, 5, "dresser", "s"); ax(a, 12, 1, "antlers", "w"); ax(a, 1, 1, "wolftrophy", "w"); ax(a, 10, 7, "cookpot", "s"); ax(a, 5, 8, "sack", "s");
      a(6, 2, T.HEARTH, "s"); a(2, 2, T.BED, "s"); a(3, 2, T.WARDROBE, "s"); a(10, 2, T.BOOKSHELF, "s"); a(11, 2, T.BOOKSHELF, "s");
      a(4, 1, T.FROSTBANNER, "w"); a(9, 1, T.FROSTBANNER, "w"); a(7, 1, T.TORCH, "w");
      a(5, 5, T.RUG, "f"); a(6, 5, T.RUG, "f"); a(7, 5, T.RUG, "f"); a(8, 5, T.RUG, "f"); a(6, 5, T.TABLE, "s"); a(5, 5, T.CHAIR); a(8, 5, T.CHAIR_L);
      a(1, 7, T.FROSTLANTERN, "s"); a(12, 7, T.ICESCULPT, "s"); a(12, 8, T.BARREL, "s"); a(2, 8, T.BARREL, "s");
    } },
    farm: { th: 9, w: 14, h: 10, amb: 0.72, items: function (a) {   // the Swamp Farmstead: a barn with hay, sacks of harvest, a kitchen corner and tools
      a(1, 2, T.BALE, "s"); a(2, 2, T.BALE, "s"); a(1, 3, T.BALE, "s"); a(12, 2, T.BARREL, "s"); a(11, 2, T.BARREL, "s");
      a(5, 1, T.PAINTING, "w"); a(3, 1, T.TORCH, "w"); a(10, 1, T.TORCH, "w");
      a(6, 4, T.RUG, "f"); a(7, 4, T.RUG, "f"); a(6, 4, T.TABLE, "s"); a(5, 4, T.CHAIR); a(8, 4, T.CHAIR_L);
      a(1, 7, T.BUCKET, "s"); a(12, 7, T.POT, "s"); a(12, 8, T.FLOWERPOT, "s");
      ax(a, 4, 2, "cookpot", "s"); ax(a, 8, 2, "sack", "s"); ax(a, 9, 2, "sack", "s"); ax(a, 10, 7, "crate", "s"); ax(a, 11, 7, "crate", "s"); ax(a, 2, 7, "scarecrow", "s"); ax(a, 8, 1, "wreath", "w");
    } },
    shrine: { th: 8, w: 11, h: 9, amb: 0.5, items: function (a) {
      ax(a, 5, 1, "tapestry_frost", "w"); ax(a, 1, 6, "obelisk", "s"); ax(a, 9, 6, "obelisk", "s");
      a(5, 2, T.FROGSTATUE, "s"); a(3, 1, T.FROSTBANNER, "w"); a(7, 1, T.FROSTBANNER, "w");
      a(3, 3, T.FROSTLANTERN, "s"); a(7, 3, T.FROSTLANTERN, "s");
      for (var y = 3; y <= 6; y++) a(5, y, T.RUG, "f");
      a(2, 6, T.ICESCULPT, "s"); a(8, 6, T.ICESCULPT, "s"); a(1, 3, T.CRYSTALLAMP, "s"); a(9, 3, T.CRYSTALLAMP, "s");
    } }
  };
  // ---------- building interiors, redesigned: hand-drawn floor plans ----------
  // Each map row is one row of cells. Row 0 = wall, row 1 = the back wall (its letters are things hung on it, "w" = a window that lets daylight in),
  // the last row = the bottom wall (the exit door is put in its centre). Floors: "floors" lists patterned floor zones [x0, y0, x1, y1, block].
  // Floor-row letters: "." floor, "#" inner wall, "r" rug, "~" lava trough, "=" still water, anything else = a piece of furniture from ILEG.
  var IMAP = {"witchhut":{"th":10,"amb":0.5,"win":"GLASS","map":["#############","#tSw.gtg.wSt#","#KK.5...5.bb#","#K...rrr...b#","#cT..rVr..TC#","###+#rrr....#","#B4.#.....dx#","#B..#l...p.x#","#d..#......q#","#############"],"floors":[[1,2,11,8,"mudbrick"],[1,6,3,8,"woodpanel"]],"tops":{"2,1":"F","10,1":"B","4,2":"Y","8,2":"S","2,4":"b","10,4":"c","2,6":"j"},"flip":["10,6","11,8"],"rot":{"1,3":270,"11,3":90}},"cabin":{"th":3,"amb":0.68,"win":"GLASS","map":["###################","#tw.St#tP.wt#tSw.t#","#B4.K.#.HHH.#1231.#","#B....#..r..#.....#","#f....+.rrr.#cTC.b#","#W...k#.S6S.#.....#","#.....#..r..+....1#","###+###.....#..g.3#","#D....#.rrr.#....1#","#c....+.rTC.#..X..#","#s...5#.rrr.#b...X#","#bb.a.#.....#u...b#","###################"],"floors":[[1,2,5,6,"oakplanks"],[1,8,5,11,"birchplanks"],[7,2,11,11,"basketweave"],[13,2,17,11,"tealtile"]],"tops":{"4,1":"B","14,1":"n","2,2":"o","13,2":"f","15,2":"p","16,2":"k","14,4":"c","9,5":"b","1,8":"q","5,10":"j","9,9":"v","17,6":"P","17,7":"p"},"flip":["4,11"],"rot":{"8,5":270,"10,5":90,"17,6":90,"17,7":90,"17,8":90}},"tower":{"th":4,"amb":0.6,"win":"GLASS","map":["###############","#tSw.c#M#c.wSt#","###K.K.^.K.K###","##l...5.5...G##","#e...rcTCr...l#","#....rrrrr....#","#######+#######","#R..Dc.......M#","#b...V.....s.X#","#b.f.........X#","##u.........b##","##ax........x##","###.........###","###############"],"floors":[[1,2,13,5,"woodpanel"],[1,7,13,12,"slatetile"]],"tops":{"2,1":"x","12,1":"B","6,3":"o","8,3":"B","7,4":"g","4,7":"q"},"flip":["13,4"],"rot":{"1,7":270,"13,7":90}},"farm":{"th":9,"amb":0.7,"win":"GLASS","map":["###################","#t.w.W.t.P#tS..wgt#","#nnn|nn...#1231.xx#","#n..|...r.#..cTC..#","#n..|..rrr+.......#","#||.|...r.#....b..#","#.......z.#......X#","#nn|nn....###+#####","#n..|.....#....4B.#","#n..|....r#.5....f#","#...|...r.#..cTC..#","#bb.......#.P..u.g#","###################"],"floors":[[11,2,17,6,"terracotta"],[11,8,17,11,"herringbone"]],"tops":{"12,1":"P","11,2":"f","13,2":"p","14,2":"k","14,3":"c","15,8":"o","12,9":"v","14,10":"s"},"rot":{"16,8":90}},"forge":{"th":5,"amb":0.52,"win":"BARS","map":["###################","#t.e.tSx.w.xSt.e.t#","#Y.F.F..HHH..F.F.Y#","#.................#","#R..~~~~...~~~~..M#","#R..~~~~...~~~~..M#","#...A........######","#.5..........#.5..#","#X.X..m.rrr.m#.X.X#","#X......cTC..+...X#","#b.......r...#...b#","#bb..........#.bU.#","###################"],"floors":[[1,2,17,11,"basalttile"],[7,3,11,11,"crackedbrick"],[14,7,17,11,"steelplate"]],"tops":{"6,1":"l","12,1":"J","2,7":"p","15,7":"o","9,9":"C"},"rot":{"1,4":270,"1,5":270,"17,4":90,"17,5":90}},"keep":{"th":6,"amb":0.48,"win":"GLASSR","map":["###################","#t.e.T.e.w.e.T.e.t#","#Y.#...lrNrl...#.Y#","#..#.....r.....#..#","#M.#.....r.....#.M#","#..#..Q..r..Q..#..#","#..+.cTTC.cTTC.+..#","#M.#.....r.....#.M#","#..#..Q..r..Q..#..#","#..+.cTTC.cTTC.+..#","#E.#.....r.....#.E#","#b.#.....r.....#.b#","#X.#.....r.....#.X#","###################"],"floors":[[1,2,17,12,"blackmarble"],[6,2,12,12,"checker"]],"tops":{"6,6":"k","7,6":"C","11,6":"f","12,6":"c","6,9":"s","7,9":"v","11,9":"C","12,9":"p"},"flip":["12,5","12,8"],"rot":{"1,4":270,"1,7":270,"17,4":90,"17,7":90}},"lodge":{"th":7,"amb":0.64,"win":"GLASSB","map":["###################","#t.wSt#h.T.f.wSh.t#","#B4W..#...HHH....K#","#B....#..r.r.r...K#","#Z....+...rrr.....#","#.....#S.rr6rr..S.#","#DC...#...rrr.....#","###+###....r......#","#L...q#.....#+#####","#5....+.cTC.#.1231#","#I...s#..r..#....b#","#bb...#.....#..O.x#","###################"],"floors":[[1,2,5,6,"woodpanel"],[1,8,5,11,"oakplanks"],[7,2,17,11,"pineplanks"],[13,9,17,11,"slatetile"]],"tops":{"4,1":"B","14,1":"j","2,2":"o","1,4":"n","11,5":"b","2,6":"q","1,9":"o","9,9":"C","14,9":"f","16,9":"p","17,9":"k"},"rot":{"7,5":270,"16,5":90}},"shrine":{"th":8,"amb":0.5,"win":"GLASSB","map":["#################","#tSf.w.T.w.fSt..#","#j.#...rJr...#.j#","#..#L..rrr..L#..#","#..#..=====..#..#","#..#..=====..#..#","#..+..r.o.r..+..#","#..#....r....#..#","#..#I...r...I#..#","#5.+....r....+.5#","#yo#....r....#oy#","#L.#....r....#.L#","#################"],"floors":[[1,2,15,11,"frostcobble"],[6,6,10,11,"moonbrick"]],"tops":{"2,1":"y","12,1":"c","1,9":"c","15,9":"y"},"flip":["15,10"]}};
  var ILEG = { B: "BED", K: "BOOKSHELF", H: "HEARTH", W: "WARDROBE", T: "TABLE", c: "CHAIR", C: "CHAIR_L", b: "BARREL", u: "BUCKET", p: "POT", P: "FLOWERPOT", g: "GLOWPOT", V: "CAULDRON",
    Y: "BRAZIER", U: "URN", Q: "GUARDIAN", N: "THRONE", I: "ICESCULPT", J: "FROGSTATUE", L: "FROSTLANTERN", E: "EMBERLANTERN", A: "ANVIL", n: "BALE", i: "CINDERLAMP", j: "CRYSTALLAMP", "^": "LADDER", "|": "FENCE",
    F: "X_furnace", D: "X_desk", S: "X_sofa", k: "X_clock", Z: "X_dresser", O: "X_cookpot", R: "X_weaponrack", M: "X_armorstand", X: "X_crate", x: "X_sack", G: "X_globe", e: "X_telescope",
    l: "X_candelabra", m: "X_lavalamp", z: "X_scarecrow", o: "X_obelisk",
    // interior pack furniture and pieces that stand on the floor
    "1": "X_counter", "2": "X_countersink", "3": "X_counterstove", "4": "X_nightstand", "5": "X_sidetable", "6": "X_coffeetable",
    a: "X_gramophone", d: "X_bonepile", f: "X_pottedfern", q: "X_cattailvase", h: "X_harp", s: "X_stackedbooks", y: "X_crystalcluster", "9": "X_frogidol", "8": "X_glowjar" };
  // "tops": pieces standing ON the furniture (or wall shelf) in that cell, { "x,y": letter }; drawn sitting on its surface (TILES[id].top)
  var TLEG = { c: "X_tablecandle", o: "X_oillamp", f: "X_fruitbowl", b: "X_openbook", q: "X_inkquill", n: "X_bonsai", v: "X_lilyvase", k: "X_cakestand", p: "X_teapot", s: "X_teaset",
    B: "X_stackedbooks", j: "X_glowjar", g: "X_globe", l: "X_lavalamp", S: "X_skullcandle", x: "X_shipbottle", F: "X_fireflyjar", P: "FLOWERPOT", C: "X_candelabra", y: "X_crystalcluster", Y: "X_slimejar", J: "X_goldfrog", w: "GLOWPOT", r: "X_frogidol" };
  var IWALL = { t: "TORCH", P: "PAINTING", n: "BANNER", e: "EMBERBANNER", f: "FROSTBANNER", M: "X_worldmap", m: "X_mirror", W: "X_wreath", a: "X_antlers", h: "X_wolftrophy", x: "X_crossedswords",
    S: "X_wallshelf", c: "X_starchart", g: "X_hangingherbs", k: "X_birdcage", C: "X_windchime", F: "X_fishtrophy", b: "X_battrophy", G: "X_gatortrophy" };
  // ---------- the SwampRealms: the floating island at the heart of the SwampRealms Dimension (reached through an awakened Realm Gate) ----------
  // Not a building: a floating island under a galaxy sky. The map is made here (void = "#", ground = "."), the rest is drawn by sandbox.js
  // (see NEXUS there): the island, its cliffs, the sky, the three portals under construction on the north rim, the props and Zaruk.
  // "leg" letters: y crystal cluster. Rows 0-4 are open sky above the north rim, so the tall portals there have room.
  var NEXUS_TH = THEMES.length, NX_W = 33, NX_H = 27;
  THEMES.push({ n: "The SwampRealms", sub: "Where every world begins", floor: "#2a2440", floor2: "#352e52", top: "#0a0816", topHi: "#1a1530", face: "#3a2f5e", faceHi: "#5a4a90", faceLo: "#1a1430", tint: [8, 4, 22], lamp: T.CRYSTAL, glow: "160,130,255" });
  THEMES.push(   // (pushed after the SwampRealms theme, so NEXUS_TH stays put)
    { n: "The Soggy Log Tavern", sub: "Warm cider, loud frogs and a crackling fire", plank: 1, floor: "#8a5a32", floor2: "#9e6a3e", top: "#241810", topHi: "#3a2a1a", face: "#7a4a2a", faceHi: "#a86a3a", faceLo: "#42281a", tint: [12, 6, 2], lamp: T.GLOWCAP, glow: "255,180,100" },
    { n: "Snow Igloo", sub: "Snug inside, whatever the wind is doing", floor: "#c8dcea", floor2: "#dceaf4", top: "#2a3a4a", topHi: "#4a6070", face: "#b8d0e2", faceHi: "#eef8ff", faceLo: "#6a8aa2", tint: [4, 8, 16], lamp: T.SPIKE, glow: "190,230,255" },
    { n: "Blossom Tea House", sub: "Steam, petals and quiet cups of tea", plank: 1, floor: "#b88a5a", floor2: "#c89a6a", top: "#2a1418", topHi: "#4a2430", face: "#d87aa0", faceHi: "#ffb0cc", faceLo: "#6a2a44", tint: [14, 6, 10], lamp: T.GLOWCAP, glow: "255,170,200" },
    { n: "Village Hall", sub: "The Heron Elder keeps the village records here", plank: 1, floor: "#9a7048", floor2: "#ac8256", top: "#1e1a24", topHi: "#34303e", face: "#d8d0bc", faceHi: "#f4eedc", faceLo: "#6a6250", tint: [6, 8, 12], lamp: T.GLOWCAP, glow: "255,220,160" },
    { n: "Turtle Smithy", sub: "The anvil rings all day long", floor: "#4a4044", floor2: "#5c5056", top: "#1b1214", topHi: "#2f1f1e", face: "#8a4a36", faceHi: "#b8644a", faceLo: "#3a1c14", tint: [16, 6, 3], lamp: T.BLOOM, glow: "255,140,70" },
    { n: "Toad Dwarf Hold", sub: "Stone halls, warm braziers and a ladder down to the deep", floor: "#5e6266", floor2: "#70757a", top: "#16181c", topHi: "#262a30", face: "#6a7068", faceHi: "#98a094", faceLo: "#2c302c", tint: [6, 8, 6], lamp: T.GLOWCAP, glow: "255,190,110" },
    { n: "Beaver Lumber Mill", sub: "Sawdust, fresh-cut pine and a lot of chewing", plank: 1, floor: "#b08a5a", floor2: "#c09a68", top: "#241810", topHi: "#3a2a1a", face: "#8a6238", faceHi: "#b8844a", faceLo: "#46301a", tint: [10, 7, 2], lamp: T.GLOWCAP, glow: "255,200,120" },
    { n: "Sun Temple", sub: "Hot sand, old gold and something guarding it", floor: "#c8a46a", floor2: "#d8b47a", top: "#3a2a14", topHi: "#5a4422", face: "#b8904e", faceHi: "#ecc888", faceLo: "#5a4020", tint: [16, 10, 2], lamp: T.BLOOM, glow: "255,190,90" }
  );
  function nexusMap() {
    var w = NX_W, h = NX_H, rows = [], x, y, cx = (w - 1) / 2;
    var hs = function (a, b2) { var n = Math.sin(a * 127.1 + b2 * 311.7) * 43758.5453; return n - Math.floor(n); };
    for (y = 0; y < h; y++) {
      var r = "";
      for (x = 0; x < w; x++) {
        var on = false;
        if (y >= 5 && y <= h - 2 && x >= 1 && x <= w - 2) {
          var ex = (x - cx) / 14.6, ey = (y + 0.5 - 14.8) / 9.6, wob = (hs(x >> 1, y >> 1) - 0.5) * 0.24 + Math.sin(x * 0.9 + y * 0.4) * 0.05;
          on = ex * ex + ey * ey + wob < 1;
          if (y <= 8 && x >= 4 && x <= w - 5) on = true;   // the terrace along the north rim, where the portals stand
          if (y >= h - 6 && Math.abs(x - cx) <= 1 + (y < h - 3 ? 1 : 0)) on = true;   // the south tip, where the way home is
        }
        r += on ? "." : "#";
      }
      rows.push(r);
    }
    // holes inside the island (void not joined to the edge of the map) are filled in
    var seen = {}, st = [], k2, isV = function (xx, yy) { return rows[yy].charAt(xx) === "#"; };
    for (x = 0; x < w; x++) { st.push([x, 0]); st.push([x, h - 1]); } for (y = 0; y < h; y++) { st.push([0, y]); st.push([w - 1, y]); }
    while (st.length) { var q = st.pop(), qx = q[0], qy = q[1]; if (qx < 0 || qy < 0 || qx >= w || qy >= h || seen[qx + "," + qy] || !isV(qx, qy)) continue; seen[qx + "," + qy] = 1; st.push([qx + 1, qy], [qx - 1, qy], [qx, qy + 1], [qx, qy - 1]); }
    for (y = 2; y < h - 1; y++) for (x = 1; x < w - 1; x++) if (isV(x, y) && !seen[x + "," + y]) rows[y] = rows[y].slice(0, x) + "." + rows[y].slice(x + 1);
    var put = function (px, py, ch) { if (rows[py].charAt(px) === ".") rows[py] = rows[py].slice(0, px) + ch + rows[py].slice(px + 1); };
    [[6, 11], [26, 11], [4, 15], [28, 15], [9, 20], [23, 20]].forEach(function (q) { put(q[0], q[1], "y"); });
    return rows;
  }
  // ---------- NEW BUILDINGS (see sandbox-world.js STRUCT_KINDS nw): the Soggy Log Tavern, the Snow Igloo, the Blossom Tea House, the Sun Temple ----------
  var NEWTH = NEXUS_TH + 1;   // (their themes come right after the SwampRealms theme)
  IMAP.tavern = {"amb": 0.66, "win": "GLASS", "floors": [[1, 2, 17, 10, "oakplanks"], [1, 2, 8, 2, "herringbone"]], "tops": {"2,2": "p", "3,2": "k", "5,2": "f", "7,2": "o", "5,4": "c", "13,4": "s", "3,6": "f", "13,6": "c", "5,8": "o", "12,8": "p"}, "map": ["###################", "#tS.F.tw.T.wt.F.St#", "#b111111..HH....bb#", "#b...............X#", "#...cTC.....cTC...#", "#................a#", "#.cTC.......cTC..f#", "#.................#", "#b..cTC....cTC...h#", "#bb.............bx#", "#X..f.........f.xx#", "###################"]}; IMAP.tavern.th = NEWTH + 0;
  IMAP.igloo = {"amb": 0.6, "win": "GLASSB", "floors": [[1, 2, 9, 7, "frostcobble"]], "tops": {"2,2": "c", "9,5": "p"}, "map": ["###########", "#t.w.T.w.t#", "#B4..H..Lj#", "#B.......x#", "#........X#", "#I......cT#", "#f.......b#", "#.u.....x.#", "###########"]}; IMAP.igloo.th = NEWTH + 1;
  IMAP.teahouse = {"amb": 0.7, "win": "GLASSR", "floors": [[1, 2, 13, 9, "basketweave"], [1, 8, 4, 9, "terracotta"], [10, 8, 13, 9, "terracotta"]], "tops": {"4,2": "n", "10,2": "o", "3,3": "s", "11,3": "p", "3,6": "v", "11,6": "s", "2,8": "p", "12,8": "k"}, "map": ["###############", "#tg.w.T.T.w.gt#", "#f..5.....5..f#", "#.c6C.....c6C.#", "#.............#", "#f..h........f#", "#.c6C.....c6C.#", "#............a#", "#13.........31#", "#y...........y#", "###############"]}; IMAP.teahouse.th = NEWTH + 2;
  IMAP.suntemple = {"amb": 0.5, "win": "GLASSR", "floors": [[1, 2, 15, 11, "sandbrick"], [7, 3, 9, 11, "checker"]], "tops": {}, "map": ["#################", "#t.T.t.TTT.t.T.t#", "#Y.U..o...o..U.Y#", "#...............#", "#.==..Q...Q..==.#", "#.==.........==.#", "#U.............U#", "#..o.........o..#", "#.==.........==.#", "#.==..Q...Q..==.#", "#Y.............Y#", "#U.x...d.d...x.U#", "#################"]}; IMAP.suntemple.th = NEWTH + 7;
  // ---------- SKY VILLAGE houses (sandbox-world.js gen step 9) ----------
  IMAP.skyhall = {"amb": 0.72, "win": "GLASSB", "floors": [[1, 2, 15, 9, "herringbone"], [3, 3, 13, 6, "checker"]], "tops": {"5,4": "c", "7,4": "f", "9,4": "k", "11,4": "o"}, "map": ["#################", "#tn.M.w.T.w.c.nt#", "#K.K....N....e.K#", "#...............#", "#..cTTTTTTTTTC..#", "#...c.c.c.c.c...#", "#...............#", "#f.Q.........Q.f#", "#s.............s#", "#b.X.........X.b#", "#################"]}; IMAP.skyhall.th = NEWTH + 3;
  IMAP.smithy = {"amb": 0.56, "win": "BARS", "floors": [[1, 2, 11, 7, "basalttile"], [4, 2, 8, 3, "crackedbrick"]], "tops": {"5,4": "o", "6,4": "B"}, "map": ["#############", "#t.x..h..x.t#", "#FF..A.A..RM#", "#...........#", "#b...TT...X.#", "#u...cC...X.#", "#...........#", "#bb.......xx#", "#############"]}; IMAP.smithy.th = NEWTH + 4;
  IMAP.dwarfhold = {"amb": 0.5, "win": "BARS", "floors": [[1, 2, 13, 9, "slatetile"], [5, 3, 9, 6, "crackedbrick"]], "tops": {"6,4": "j", "7,4": "C", "8,4": "f"}, "leg": {"v": "X_minecart"}, "map": ["###############", "#t.e.t.T.t.e.t#", "#B4.Y..^..Y.vv#", "#B...........X#", "#....cTTTC....#", "#y...........y#", "#A...........X#", "#O..........xx#", "#b...........b#", "#yy.........yy#", "###############"]}; IMAP.dwarfhold.th = NEWTH + 5;
  IMAP.sawmill = {"amb": 0.7, "win": "GLASS", "floors": [[1, 2, 11, 7, "pineplanks"]], "tops": {"6,4": "o", "7,4": "p"}, "map": ["#############", "#t.a.w.w.a.t#", "#bb.X.X.X.bb#", "#...........#", "#|.|..TT..|.#", "#...........#", "#XX.......bb#", "#Xb.......Xx#", "#############"]}; IMAP.sawmill.th = NEWTH + 6;
  IMAP.nexus = { th: NEXUS_TH, amb: 1, win: "STAR", map: nexusMap(), floors: [], leg: { y: "X_crystalcluster" } };
  // GARAGE (placed by the player, see sandbox.js GARAGE): a workshop with the motorcycle on a stand in the middle (drawn by sandbox.js, cells 6-8 x 4-5)
  IMAP.garage = { "amb": 0.62, "win": "GLASS", "floors": [[1, 2, 13, 7, "slatetile"], [5, 3, 9, 6, "basalttile"]], "tops": { "2,2": "o", "12,2": "c" }, "map": ["###############", "#t.S.w.M.w.S.t#", "#1A..........D#", "#X...........R#", "#x...........b#", "#u...........X#", "#b...........x#", "#XX.........bb#", "###############"] };
  THEMES.push({ n: "Your Garage", sub: "Oil stains, old tools and a motorcycle in pieces", floor: "#5a5c60", floor2: "#6a6c70", top: "#18191c", topHi: "#2a2c30", face: "#6a6058", faceHi: "#948a7e", faceLo: "#2e2a26", tint: [8, 8, 9], lamp: T.GLOWCAP, glow: "255,214,150" });
  IMAP.garage.th = THEMES.length - 1;
  var IWIN = { GLASS: "GLASS", BARS: "X_ironbars", GLASSR: "X_stainedred", GLASSB: "X_stainedblue", STAR: "X_starglass" }, ITAP = { keep: "X_tapestry_ember", lodge: "X_tapestry_frost", shrine: "X_tapestry_frost" };
  ITAP.igloo = "X_tapestry_frost"; ITAP.suntemple = "X_tapestry_ember";
  // ---------- INTERIOR UNIQUES: furniture made for one kind of building (sandbox-extra.js 7s) ----------
  // Placed when the room is built: wall pieces on bare stretches of the back wall, floor pieces in free spots against the walls,
  // spread out across the room, never in the way of the door, inner doorways or the chests (keep).
  var UNIQ = {
    cabin: { floor: ["spinningwheel", "rockingchair"], wall: ["cuckooclock"] },
    tower: { floor: ["maptable", "arrowbarrel"], wall: ["signalhorn"] },
    farm: { floor: ["churn", "seedsacks", "milkpail"], wall: ["pitchfork"] },
    forge: { floor: ["grindstone", "bellows", "ingotpile"], wall: ["tongsrack"] },
    keep: { floor: ["knightstatue", "warchest", "knightstatue"], wall: ["shieldwall", "shieldwall"] },
    lodge: { floor: ["furrug", "stovekettle"], wall: ["snowshoes"] },
    shrine: { floor: ["offering", "prayerbell"], wall: ["moonmirror"] },
    witchhut: { floor: ["broom", "potionshelf"], wall: ["spellscroll"], keep: [[10, 8]] },
    tavern: { floor: ["aletap", "mugstack", "aletap"], wall: ["dartboard"], keep: [[16, 3]] },
    igloo: { floor: ["icehole", "furpile"], wall: ["snowshoes"], keep: [[9, 7]] },
    teahouse: { floor: ["cushion", "screen", "cushion"], wall: ["fanart", "fanart"], keep: [[7, 2]] },
    suntemple: { floor: ["goldidol", "sarcophagus"], wall: ["sundisc"], keep: [[8, 3]] },
    skyhall: { floor: ["hallbell", "scrollshelf"], wall: ["elderportrait"] },
    smithy: { floor: ["grindstone", "bellows", "ingotpile"], wall: ["tongsrack"] },
    dwarfhold: { floor: ["gemcase", "mushcrate", "ingotpile"], wall: ["dwarfaxes"] },
    sawmill: { floor: ["sawbench", "logpile", "logpile"], wall: ["axerack"] }
  };
  // LOOT PACK: each kind of building also gets containers that fit it (sandbox-extra.js 7t); sandbox.js lets you search them for loot
  var UCONT = {
    cabin: { floor: ["pantry", "hutch"], wall: ["spicerack"] }, tower: { floor: ["ammocrate", "footlocker"], wall: ["medcabinet"] }, farm: { floor: ["producecrate", "seedchest", "breadbin"] },
    forge: { floor: ["toolchest", "nailkeg", "orebin"] }, keep: { floor: ["strongbox", "ammocrate"] }, lodge: { floor: ["icebox", "trunk", "laundry"] }, shrine: { floor: ["offeringbowl", "scrollcase"] },
    witchhut: { floor: ["apothecary"], wall: ["medcabinet"] }, tavern: { floor: ["alekeg", "ciderrack", "icebox"] }, igloo: { floor: ["icechest", "tacklebox"] }, teahouse: { floor: ["cupboard", "cookiejar", "jewelbox"], wall: ["spicerack"] },
    suntemple: { floor: ["coffer", "offeringbowl"] }, skyhall: { floor: ["recordcab", "mailbox", "lockbox"] }, smithy: { floor: ["toolbox", "toolchest"] }, dwarfhold: { floor: ["gemcrate", "ironsafe", "orebin"] },
    sawmill: { floor: ["supplycrate", "toolbox", "sewingbasket"] }
  };
  UCONT.garage = { floor: ["toolbox", "toolchest", "nailkeg"] }; UNIQ.garage = { wall: ["tongsrack"] };
  Object.keys(UCONT).forEach(function (k) { var U = UNIQ[k] || (UNIQ[k] = {}); ["floor", "wall"].forEach(function (f) { if (UCONT[k][f]) U[f] = (U[f] || []).concat(UCONT[k][f]); }); });
  function placeUniques(kind, D, m, w, h, dx, wall, deco, add) {
    var U = UNIQ[kind]; if (!U) return;
    var occ = {}, x, y; deco.forEach(function (e) { if (!e.flat || e.wall) occ[e.y * w + e.x] = 1; }); (U.keep || []).forEach(function (q) { occ[q[1] * w + q[0]] = 1; });
    var wc = []; for (x = 2; x < w - 2; x++) if (m[1].charAt(x) === "." && !occ[w + x]) wc.push(x);
    (U.wall || []).forEach(function (k, n) { var tid = T["X_" + k]; if (tid === undefined || !wc.length) return; var cx = wc.splice(Math.min(wc.length - 1, Math.floor((n + 0.5) / U.wall.length * wc.length)), 1)[0]; add(cx, 1, tid, false, false, true); occ[w + cx] = 1; });
    var near = function (i) { return wall[i - 1] || wall[i + 1] || wall[i - w]; }, fc = [];
    for (y = 2; y < h - 1; y++) for (x = 1; x < w - 1; x++) {
      var i = y * w + x, ch = m[y].charAt(x); if (ch !== "." || wall[i] || occ[i] || Math.abs(x - dx) < 2 || !near(i)) continue;
      if (/\+/.test(m[y].charAt(x - 1) + m[y].charAt(x + 1) + (m[y - 1] || "").charAt(x) + (m[y + 1] || "").charAt(x))) continue;   // not in front of an inner doorway
      fc.push(i);
    }
    var cuts = function (cell) {   // would a solid piece here cut off any floor? (flood from the exit, with it in place)
      var N = w * h, blk = new Uint8Array(N); deco.forEach(function (e) { if (e.solid && !e.flat) blk[e.y * w + e.x] = 1; }); blk[cell] = 1;
      var r = new Uint8Array(N), st = [(h - 2) * w + dx]; while (st.length) { var c = st.pop(); if (c < 0 || c >= N || r[c] || wall[c] || blk[c]) continue; r[c] = 1; st.push(c + 1, c - 1, c + w, c - w); }
      for (var q = 2 * w; q < N - w; q++) if (!wall[q] && !blk[q] && !r[q]) return true; return false;
    };
    (U.floor || []).forEach(function (k, n) {
      var tid = T["X_" + k]; if (tid === undefined || !fc.length) return;
      var at = Math.min(fc.length - 1, Math.floor((n + 0.5) / U.floor.length * fc.length)), tries = 0;
      while (tries < fc.length && cuts(fc[(at + tries) % fc.length])) tries++;   // never where it would seal off a corner of the room
      if (tries >= fc.length) return; at = (at + tries) % fc.length;
      var i = fc[at], px = i % w, py = (i / w) | 0;
      fc = fc.filter(function (j) { return Math.abs((j % w) - px) + Math.abs(((j / w) | 0) - py) > 1; });   // keep the pieces apart
      if (TILES[tid] && TILES[tid].rugish) add(px, py, tid, false, true); else add(px, py, tid, true, false);
    });
  }
  // TIDY ROOMS: furniture never stands in a doorway (the cells either side of an inner door, and the two cells in front of the exit),
  // and never seals off part of a room. A piece in the way is moved to a free spot against a wall (or left out if there is none).
  // Returns { "old x,y": "new x,y" } so the things that sit on a moved piece (and its flip / turn) move with it.
  function tidyRoom(m, w, h, dx, wall, sol, deco) {
    var n = w * h, pass = new Uint8Array(n), moved = {}, x, y, i;
    var mark = function (px, py) { if (px > 0 && py > 1 && px < w - 1 && py < h - 1) pass[py * w + px] = 1; };
    for (y = 2; y < h - 1; y++) for (x = 1; x < w - 1; x++) if (m[y].charAt(x) === "+") { if (wall[(y - 1) * w + x] && wall[(y + 1) * w + x]) { mark(x - 1, y); mark(x + 1, y); } else { mark(x, y - 1); mark(x, y + 1); } }
    mark(dx, h - 2); mark(dx, h - 3);
    var stands = function (e) { return !e.flat && !e.wall && e.top === undefined; };
    var pool = new Uint8Array(n); deco.forEach(function (e) { if (e.flat && sol[e.y * w + e.x]) pool[e.y * w + e.x] = 1; });   // water and lava troughs stay as they are
    var taken = function () { var t = new Uint8Array(n); deco.forEach(function (e) { if (stands(e)) t[e.y * w + e.x] = 1; }); return t; };
    var reach = function () { var r = new Uint8Array(n), st = [(h - 2) * w + dx]; while (st.length) { var c = st.pop(); if (c < 0 || c >= n || r[c] || wall[c] || sol[c]) continue; r[c] = 1; st.push(c + 1, c - 1, c + w, c - w); } return r; };
    var spotFor = function (avoid) {   // a free, reachable floor cell against a wall, away from doors and the exit
      var r = reach(), t = taken(), best = -1, bd = 1e9;
      for (var yy = 2; yy < h - 1; yy++) for (var xx = 1; xx < w - 1; xx++) { var c = yy * w + xx; if (!r[c] || t[c] || pass[c] || pool[c] || m[yy].charAt(xx) === "+" || Math.abs(xx - dx) < 2 && yy >= h - 4) continue;
        if (!(wall[c - 1] || wall[c + 1] || wall[c - w])) continue; var nearPass = pass[c - 1] || pass[c + 1] || pass[c - w] || pass[c + w]; if (nearPass) continue;
        var dd = Math.abs(xx - avoid[0]) + Math.abs(yy - avoid[1]); if (dd < bd) { bd = dd; best = c; } }
      return best;
    };
    var move = function (e) {   // take it out of the way; put it back somewhere it does not block anything
      var i0 = e.y * w + e.x; sol[i0] = 0; e.solid0 = e.solid; e.solid = false; var c = spotFor([e.x, e.y]);
      if (c >= 0) { var nx = c % w, ny = (c / w) | 0; if (e.solid0) sol[c] = 1; var r0 = reach(), ok = true;
        for (var k = 0; k < n && ok; k++) if (!wall[k] && !sol[k] && !pool[k] && (k / w | 0) >= 2 && !r0[k] && reachAll[k]) ok = false;
        if (ok) { moved[e.x + "," + e.y] = nx + "," + ny; deco.forEach(function (q) { if (q !== e && q.top !== undefined && q.x === e.x && q.y === e.y) { q.x = nx; q.y = ny; } }); e.x = nx; e.y = ny; e.solid = !!e.solid0; delete e.solid0; return; }
        sol[c] = 0; }
      e.gone = 1; deco.forEach(function (q) { if (q.top !== undefined && q.x === e.x && q.y === e.y) q.gone = 1; });
    };
    var reachAll = new Uint8Array(n); for (i = 0; i < n; i++) reachAll[i] = 1;   // (filled in below once the doorways are clear)
    deco.slice().forEach(function (e) { if (stands(e) && pass[e.y * w + e.x]) move(e); });
    // anything still sealing off a pocket of floor: move the piece that sits between the pocket and the open room
    for (var guard = 0; guard < 12; guard++) {
      var r = reach(), cut = -1;
      for (i = w * 2; i < n - w; i++) if (!wall[i] && !sol[i] && !pool[i] && !r[i]) { cut = i; break; }
      if (cut < 0) break;
      var region = new Uint8Array(n), st = [cut]; while (st.length) { var c2 = st.pop(); if (region[c2] || wall[c2] || sol[c2]) continue; region[c2] = 1; st.push(c2 + 1, c2 - 1, c2 + w, c2 - w); }
      var cands = []; deco.forEach(function (e) { if (!stands(e) || !e.solid || e.gone) return; var c3 = e.y * w + e.x, nb = [c3 + 1, c3 - 1, c3 + w, c3 - w];
        if (nb.some(function (b) { return region[b]; }) && nb.some(function (b) { return r[b]; })) cands.push(e); });
      var sitting = function (e) { return e.id === T.CHAIR || e.id === T.CHAIR_L || e.id === T.TABLE || e.id === T.X_desk || e.id === T.X_coffeetable || e.id === T.X_sidetable; };   // a table and its chairs stay together
      cands.reverse(); var blocker = cands.filter(function (e) { return !sitting(e); })[0] || cands[0] || null;   // the newest piece (the extras placed last) moves first
      if (!blocker) { for (i = 0; i < n; i++) if (region[i]) pool[i] = 1; continue; }   // nothing to move (a sealed nook in the plan itself): leave it
      reachAll = new Uint8Array(n); var rr = reach(); for (i = 0; i < n; i++) reachAll[i] = rr[i] | region[i];
      sol[blocker.y * w + blocker.x] = 0; var rn = reach(); for (i = 0; i < n; i++) reachAll[i] = rn[i];
      sol[blocker.y * w + blocker.x] = 1; move(blocker);
    }
    for (i = deco.length - 1; i >= 0; i--) if (deco[i].gone) { if (deco[i].solid) sol[deco[i].y * w + deco[i].x] = 0; deco.splice(i, 1); }
    return moved;
  }
  // FACE THE ROOM: a piece with a front (doors, drawers, shelves, a dial) standing against a side wall is turned to face into the room
  // (e.side, drawn on an angle by sandbox.js) instead of facing the camera as if it stood on the back wall. Tall pieces that a map turned
  // 90 / 270 stand sideways the same way rather than being spun flat. A chair right below a desk or table is pushed in at it (e.back),
  // and a chair beside a desk faces the desk.
  var FACE_IDS = ["WARDROBE", "BOOKSHELF", "X_dresser", "X_desk", "X_nightstand", "X_clock", "X_furnace", "X_stovekettle", "X_icebox", "X_hutch", "X_cupboard",
    "X_apothecary", "X_potionshelf", "X_recordcab", "X_weaponrack", "X_armorstand", "X_ciderrack", "X_aletap", "X_toolchest", "X_ironsafe", "X_strongbox",
    "X_warchest", "X_mailbox", "X_scrollcase", "X_breadbin", "X_bellows", "X_gramophone", "X_trunk", "X_footlocker", "X_seedchest", "X_icechest", "X_coffer"], FACE = null;
  function faceRoom(w, wall, deco) {
    if (!FACE) { FACE = {}; FACE_IDS.forEach(function (nm) { if (T[nm] !== undefined) FACE[T[nm]] = 1; }); }
    var at = {}; deco.forEach(function (e) { if (!e.flat && !e.wall && e.top === undefined) at[e.y * w + e.x] = e; });
    deco.forEach(function (e) {
      if (e.flat || e.wall || e.top !== undefined || !FACE[e.id]) return;
      var i = e.y * w + e.x, L = wall[i - 1], R = wall[i + 1], U = wall[i - w];
      if (e.rot === 90 || e.rot === 270) { e.side = e.rot === 270 ? 1 : -1; e.rot = 0; return; }
      if (!U && (L || R) && !(L && R)) e.side = L ? 1 : -1;
    });
    deco.forEach(function (e) {   // pieces drawn from the side (they face right): against a right-hand wall they turn round to face the room
      if (e.flat || e.wall || e.top !== undefined || e.id !== T.X_rockingchair) return;
      var i = e.y * w + e.x; if (wall[i + 1] && !wall[i - 1]) e.flip = 1; else if (wall[i - 1]) e.flip = 0;
    });
    deco.forEach(function (e) {
      if (e.top !== undefined || (e.id !== T.CHAIR && e.id !== T.CHAIR_L)) return;
      var up = at[(e.y - 1) * w + e.x], lf = at[e.y * w + e.x - 1], rt = at[e.y * w + e.x + 1], desk = function (q) { return q && (q.id === T.X_desk || q.id === T.TABLE) && !q.rot; };
      if (desk(up) && !desk(lf) && !desk(rt)) { e.back = 1; return; }
      if (lf && lf.id === T.X_desk) e.id = T.CHAIR_L; else if (rt && rt.id === T.X_desk) e.id = T.CHAIR;
    });
  }
  function mapInterior(kind, biome, id) {
    var D = IMAP[kind], m = D.map, w = m[0].length, h = m.length, n = w * h, wall = new Uint8Array(n), sol = new Uint8Array(n), deco = [], dr = [], wins = [], x, y, dx = Math.floor(w / 2), doors = [];
    for (y = 0; y < h; y++) for (x = 0; x < w; x++) if (y <= 1 || y === h - 1 || x === 0 || x === w - 1 || m[y].charAt(x) === "#") wall[y * w + x] = 1;
    function add(px, py, key, solid, flat, onWall, win) {
      var tid = typeof key === "number" ? key : T[key]; if (tid === undefined) return;
      var e = { x: px, y: py, id: tid, solid: !!solid, flat: !!flat, wall: !!onWall }; deco.push(e); if (solid) sol[py * w + px] = 1; if (win) wins.push(e);
    }
    (D.floors || []).forEach(function (z) { var fk = "X_" + z[4]; if (T[fk] === undefined) return; for (var yy = z[1]; yy <= z[3]; yy++) for (var xx = z[0]; xx <= z[2]; xx++) if (!wall[yy * w + xx]) add(xx, yy, fk, false, true); });
    for (x = 1; x < w - 1; x++) {   // the back wall
      var c1 = m[1].charAt(x);
      if (c1 === "w") add(x, 1, IWIN[D.win] || "GLASS", false, false, true, true);
      else if (c1 === "T") add(x, 1, ITAP[kind] || "X_tapestry_swamp", false, false, true);
      else if (IWALL[c1]) add(x, 1, IWALL[c1], false, false, true);
    }
    for (y = 2; y < h - 1; y++) for (x = 1; x < w - 1; x++) {
      var ch = m[y].charAt(x);
      if (ch === "r") add(x, y, "RUG", false, true); else if (ch === "~") add(x, y, "LAVA", true, true); else if (ch === "=") add(x, y, "WATER", true, true);
      else if ((D.leg && D.leg[ch]) || ILEG[ch]) add(x, y, (D.leg && D.leg[ch]) || ILEG[ch], true, false);
    }
    placeUniques(kind, D, m, w, h, dx, wall, deco, add);   // INTERIOR UNIQUES: the pieces only this kind of building has
    var moved = tidyRoom(m, w, h, dx, wall, sol, deco);   // nothing in a doorway or in front of the exit, and every part of the room can be walked to
    var mv = function (k) { return moved[k] || k; };
    // ROOMS: inner walls ("#" away from the outer walls) stand up tall and fade down while you are in a room they border; "+" is a door in one
    var iw = new Uint8Array(n), room = new Int16Array(n), isDoor = new Uint8Array(n), nroom = 0, i, q2;
    for (y = 2; y < h - 1; y++) for (x = 1; x < w - 1; x++) { i = y * w + x; if (wall[i]) iw[i] = 1; if (m[y].charAt(x) === "+") { isDoor[i] = 1; doors.push({ x: x, y: y, vert: !!(wall[i - w] && wall[i + w]) }); } }
    var dfl = new Uint16Array(n), dvert = new Uint8Array(n);   // a door takes the patterned floor of the room it opens into (so the doorway matches), and knows which way its wall runs
    doors.forEach(function (d) {
      var di = d.y * w + d.x; dvert[di] = d.vert ? 1 : 0;
      var nb = d.vert ? [di + 1, di - 1] : [di + w, di - w];
      for (var q3 = 0; q3 < nb.length && !dfl[di]; q3++) deco.forEach(function (e) { if (!dfl[di] && e.flat && e.y * w + e.x === nb[q3] && TILES[e.id] && TILES[e.id].kind !== "rug" && e.id !== T.WATER && e.id !== T.LAVA) dfl[di] = e.id; });
      if (dfl[di]) deco.push({ x: d.x, y: d.y, id: dfl[di], solid: false, flat: true, wall: false });
    });
    for (i = 0; i < n; i++) room[i] = -1;
    for (y = 2; y < h - 1; y++) for (x = 1; x < w - 1; x++) {
      i = y * w + x; if (wall[i] || isDoor[i] || room[i] >= 0) continue;
      var st = [i]; room[i] = nroom;
      while (st.length) { q2 = st.pop(); [q2 - 1, q2 + 1, q2 - w, q2 + w].forEach(function (b) { if (b >= 0 && b < n && !wall[b] && !isDoor[b] && room[b] < 0) { room[b] = nroom; st.push(b); } }); }
      nroom++;
    }
    var wrm = new Uint32Array(n);   // for each inner wall / door cell: the rooms (bits) right next to it
    for (y = 2; y < h - 1; y++) for (x = 1; x < w - 1; x++) { i = y * w + x; if (!iw[i] && !isDoor[i]) continue;
      for (var oy2 = -1; oy2 <= 1; oy2++) for (var ox2 = -1; ox2 <= 1; ox2++) { var r2 = room[(y + oy2) * w + x + ox2]; if (r2 >= 0 && r2 < 32) wrm[i] |= 1 << r2; } }
    (D.flip || []).forEach(function (k) { var q = mv(k).split(","), fx = +q[0], fy = +q[1]; deco.forEach(function (e) { if (e.x === fx && e.y === fy && !e.flat) e.flip = 1; }); });   // mirrored pieces
    Object.keys(D.rot || {}).forEach(function (k) { var q = mv(k).split(","), fx = +q[0], fy = +q[1]; deco.forEach(function (e) { if (e.x === fx && e.y === fy && e.top === undefined && !e.flat) e.rot = D.rot[k]; }); });   // turned pieces: 90 / 180 / 270 degrees
    faceRoom(w, wall, deco);
    Object.keys(D.tops || {}).forEach(function (k) {   // pieces standing on furniture or a wall shelf
      var q = mv(k).split(","), tx = +q[0], ty = +q[1], tk = TLEG[D.tops[k]], tid = tk && T[tk]; if (tid === undefined) return;
      var base = deco.filter(function (e) { return e.x === tx && e.y === ty && !e.flat && TILES[e.id] && TILES[e.id].top !== undefined; })[0]; if (!base) return;
      deco.push({ x: tx, y: ty, id: tid, solid: false, flat: false, wall: base.wall, top: TILES[base.id].top, rb: base.rot || 0, onSide: !!(base.rot && (base.rot === 90 || base.rot === 270) && /^counter/.test(TILES[base.id].kind)), flip: (D.flip || []).indexOf(k + "t") > -1 ? 1 : 0 });
    });
    for (y = 0; y < h; y++) dr[y] = [];
    deco.forEach(function (e) { if (!e.flat && e.top === undefined) dr[e.y].push(e); });
    deco.forEach(function (e) { if (e.top !== undefined) dr[e.y].push(e); });   // after the furniture they stand on
    return { w: w, h: h, floor: 1, biome: biome, seed: id, theme: THEMES[D.th], wall: wall, node: new Uint16Array(n), torch: new Uint8Array(n), sol: sol,
      up: { x: dx, y: h - 1 }, down: { x: -60, y: -60 }, spawn: { x: dx + 0.5, y: h - 1.25 }, lamps: [], rocks: 0,
      bld: true, bi: D.th, amb: D.amb, deco: deco, dr: dr, flat: deco.filter(function (e) { return e.flat; }), wins: wins,
      iw: iw, room: room, nroom: nroom, wrm: wrm, doors: doors, isDoor: isDoor, dfl: dfl, dvert: dvert, wf: new Float32Array(n).fill(1), dop: new Float32Array(n) };
  }
  function interior(kind, biome, id, run) {
    if (IMAP[kind]) return mapInterior(kind, biome, id);
    var K = KINDS[kind] || KINDS.cabin, w = K.w, h = K.h, n = w * h, wall = new Uint8Array(n), sol = new Uint8Array(n), deco = [], x, y, dr = [];
    for (y = 0; y < h; y++) for (x = 0; x < w; x++) wall[y * w + x] = (y <= 1 || y === h - 1 || x === 0 || x === w - 1) ? 1 : 0;
    var dx = Math.floor(w / 2);
    K.items(function (px, py, tid, o) {
      if (px < 1 || px > w - 2 || py < 1 || py > h - 2) return;
      var e = { x: px, y: py, id: tid, solid: o === "s", flat: o === "f", wall: o === "w" };
      deco.push(e); if (e.solid) sol[py * w + px] = 1;
    });
    deco.forEach(function (e) { if (e.x === dx && e.y >= h - 3) { e.solid = false; sol[e.y * w + e.x] = 0; } });   // never block the way to the door
    for (y = 0; y < h; y++) dr[y] = [];
    deco.forEach(function (e) { if (!e.flat) dr[e.y].push(e); });
    return { w: w, h: h, floor: 1, biome: biome, seed: id, theme: THEMES[K.th], wall: wall, node: new Uint16Array(n), torch: new Uint8Array(n), sol: sol,
      up: { x: dx, y: h - 1 }, down: { x: -60, y: -60 }, spawn: { x: dx + 0.5, y: h - 1.25 }, lamps: [], rocks: 0,
      bld: true, bi: K.th, amb: K.amb, deco: deco, dr: dr, flat: deco.filter(function (e) { return e.flat; }) };
  }


  // ---- THE OLD VOLCANO (entered through the vent in an Ember Bog crater): cooled lava tubes, glowing magma cracks you must not step on, deep-floor ores ----
  var VOLC_TH = THEMES.length;
  THEMES.push({ n: "The Old Volcano", sub: "Cooled lava tubes, still warm underfoot", floor: "#3b2724", floor2: "#5a3326", top: "#120807", topHi: "#2a120c", face: "#4a2620", faceHi: "#8a4630", faceLo: "#1c0c0a", tint: [18, 5, 2], lamp: T.BLOOM, glow: "255,110,40" });
  function genVolcano(seed, floor) {
    floor = Math.max(1, floor | 0); var F = gen((seed ^ 0x5e7c0) | 0, floor + 7, 1), n = F.w * F.h, rnd = mulberry((seed * 131 + floor * 7919) | 0), i, k;
    F.bi = VOLC_TH; F.theme = THEMES[VOLC_TH]; F.volc = 1; F.lava = new Uint8Array(n); F.amb = 0.1;
    var free = function (j) { return !F.wall[j]; }, spI = Math.floor(F.spawn.y) * F.w + Math.floor(F.spawn.x), dnI = F.down.y * F.w + F.down.x, d0 = bfs(spI, free), keep = {};
    for (var c = dnI; c >= 0 && c !== spI; c = d0.par[c]) { keep[c] = 1; keep[c - 1] = keep[c + 1] = 1; } keep[spI] = 1;
    var near = function (j, p, r) { var x = j % F.w, y = (j / F.w) | 0; return Math.abs(x - p.x) <= r && Math.abs(y - p.y) <= r; };
    var streaks = 3 + Math.min(4, Math.floor(floor / 2)), fl = []; for (i = 0; i < n; i++) if (!F.wall[i]) fl.push(i);
    for (k = 0; k < streaks && fl.length; k++) {
      var j = fl[Math.floor(rnd() * fl.length)], len = 6 + Math.floor(rnd() * 10), dir = [1, -1, F.w, -F.w][Math.floor(rnd() * 4)];
      for (var s2 = 0; s2 < len; s2++) {
        if (j <= F.w || j >= n - F.w || F.wall[j]) break;
        if (!keep[j] && !near(j, F.up, 2) && !near(j, F.down, 1)) { F.lava[j] = 1; F.node[j] = 0; }
        if (rnd() < 0.35) dir = [1, -1, F.w, -F.w][Math.floor(rnd() * 4)]; j += dir;
      }
    }
    return F;
  }
  // ---- THE GLOW MARSH (#91): a night-only marsh under the swamp. Pools of glowing water you cannot walk through, Lumen Ore and Moonblooms ----
  var GLOW_TH = THEMES.length;
  THEMES.push({ n: "The Glow Marsh", sub: "It only opens at night", floor: "#1e3a3a", floor2: "#24464a", top: "#06121a", topHi: "#103040", face: "#173a44", faceHi: "#2e7a7a", faceLo: "#071a20", tint: [0, 10, 24], lamp: T.GLOWCAP, glow: "120,255,220" });
  function genGlow(seed) {
    var F = gen((seed ^ 0x61a55) | 0, 4, 0), n = F.w * F.h, rnd = mulberry((seed * 911 + 17) | 0), i, k;
    F.bi = GLOW_TH; F.theme = THEMES[GLOW_TH]; F.glowm = 1; F.amb = 0.12; F.pool = new Uint8Array(n); F.down = { x: -60, y: -60 };
    var free = function (j) { return !F.wall[j]; }, spI = Math.floor(F.spawn.y) * F.w + Math.floor(F.spawn.x), d0 = bfs(spI, free), keep = {}, far = 0, fi = spI;
    for (i = 0; i < n; i++) if (d0.dist[i] > far && d0.dist[i] < 1e8) { far = d0.dist[i]; fi = i; }
    for (var c = fi; c >= 0 && c !== spI; c = d0.par[c]) { keep[c] = keep[c - 1] = keep[c + 1] = keep[c - F.w] = keep[c + F.w] = 1; } keep[spI] = 1;
    var fl = []; for (i = 0; i < n; i++) if (!F.wall[i] && !F.node[i]) fl.push(i);
    for (k = 0; k < 9 && fl.length; k++) {   // round glowing pools, never across the main path
      var j = fl[Math.floor(rnd() * fl.length)], cx = j % F.w, cy = (j / F.w) | 0, r = 1.4 + rnd() * 2.2;
      for (var y = cy - 4; y <= cy + 4; y++) for (var x = cx - 5; x <= cx + 5; x++) { var q = y * F.w + x; if (x < 1 || y < 1 || x >= F.w - 1 || y >= F.h - 1 || F.wall[q] || keep[q]) continue; if (Math.hypot(x - cx, (y - cy) * 1.3) < r && Math.abs(x - F.up.x) + Math.abs(y - F.up.y) > 3) { F.pool[q] = 1; F.node[q] = 0; } }
    }
    for (i = 0; i < n; i++) { if (F.wall[i] || F.pool[i] || F.node[i] || keep[i]) continue; var wn = F.wall[i - 1] + F.wall[i + 1] + F.wall[i - F.w] + F.wall[i + F.w];
      if (wn && T.LUMENORE && rnd() < 0.07) F.node[i] = T.LUMENORE; else if (!wn && T.MOONBLOOM && rnd() < 0.025) F.node[i] = T.MOONBLOOM; }
    F.sol = new Uint8Array(F.pool); F.rocks = 0; for (i = 0; i < n; i++) if (F.node[i]) F.rocks++;
    F.lamps = F.lamps.concat(F.lamps.map(function (L) { return { x: L.x, y: L.y }; })).slice(0, 14);
    F.prize = { x: fi % F.w, y: (fi / F.w) | 0 };   // the Moon Pool at the far end: a gift once a night
    return F;
  }
  // ---- THE MANGROVE MAZE (#92): a maze of mangrove roots and black water. Its paths regrow every night (seed = the day). The treasure waits at the far end ----
  var MAZE_TH = THEMES.length;
  THEMES.push({ n: "The Mangrove Maze", sub: "Its paths change every night", floor: "#25453a", floor2: "#2e5546", top: "#163a1f", topHi: "#2f6e33", face: "#4a3220", faceHi: "#6e4c2e", faceLo: "#24170c", tint: [3, 14, 11], lamp: T.LANTERN || T.TORCH, glow: "255,220,140" });
  function genMaze(seed) {
    var w = CW, h = CH, n = w * h, wall = new Uint8Array(n).fill(1), pool = new Uint8Array(n), node = new Uint16Array(n), rnd = mulberry((seed ^ 0x3a2e) | 0), i, x, y;
    var MX = Math.floor((w - 3) / 3), MY = Math.floor((h - 4) / 3), vis = new Uint8Array(MX * MY), cell = function (cx, cy) { return { x: 2 + cx * 3, y: 2 + cy * 3 }; };
    var carve = function (x0, y0, x1, y1) { for (var yy = Math.min(y0, y1); yy <= Math.max(y0, y1) + 1; yy++) for (var xx = Math.min(x0, x1); xx <= Math.max(x0, x1) + 1; xx++) wall[yy * w + xx] = 0; };
    var st = [[Math.floor(MX / 2), MY - 1]]; vis[(MY - 1) * MX + Math.floor(MX / 2)] = 1;
    while (st.length) { var cur = st[st.length - 1], nb = [[1, 0], [-1, 0], [0, 1], [0, -1]].map(function (d) { return [cur[0] + d[0], cur[1] + d[1]]; }).filter(function (q) { return q[0] >= 0 && q[1] >= 0 && q[0] < MX && q[1] < MY && !vis[q[1] * MX + q[0]]; });
      if (!nb.length) { st.pop(); continue; } var nx = nb[Math.floor(rnd() * nb.length)]; vis[nx[1] * MX + nx[0]] = 1; var a = cell(cur[0], cur[1]), b = cell(nx[0], nx[1]); carve(a.x, a.y, b.x, b.y); st.push(nx); }
    for (var lp = 0; lp < 7; lp++) { var rx = 1 + Math.floor(rnd() * (MX - 2)), ry = 1 + Math.floor(rnd() * (MY - 2)), A2 = cell(rx, ry), B2 = cell(rx + 1, ry); carve(A2.x, A2.y, B2.x, B2.y); }   // a few loops, so it is not one long corridor
    for (i = 0; i < n; i++) { x = i % w; y = (i / w) | 0; if (!wall[i] && rnd() < 0.05 && x > 3 && y > 3) pool[i] = 0; }
    var s0 = cell(Math.floor(MX / 2), MY - 1), up = { x: s0.x, y: s0.y + 1 }; wall[up.y * w + up.x] = 0; wall[(up.y + 1) * w + up.x] = 0;
    var spawn = { x: s0.x + 0.5, y: s0.y + 0.9 }, spI = s0.y * w + s0.x, d0 = bfs(spI, function (j) { return !wall[j]; }), far = 0, fi = spI;
    for (i = 0; i < n; i++) if (d0.dist[i] > far && d0.dist[i] < 1e8) { far = d0.dist[i]; fi = i; }
    var onPath = {}; for (var c = fi; c >= 0 && c !== spI; c = d0.par[c]) onPath[c] = 1;
    for (i = 0; i < n; i++) { if (wall[i] || onPath[i] || i === spI) continue; x = i % w; y = (i / w) | 0; var wn = wall[i - 1] + wall[i + 1] + wall[i - w] + wall[i + w]; if (wn === 3 && rnd() < 0.5) pool[i] = 1; }   // dead ends flood with black water
    if (T.X_lootchest) node[fi] = T.X_lootchest; if (T.X_lootpot) for (var pq = 0; pq < 6; pq++) { var pi = Math.floor(rnd() * n); if (!wall[pi] && !pool[pi] && !onPath[pi] && pi !== spI && !node[pi]) node[pi] = T.X_lootpot; }
    var lamps = [], lc = []; for (i = w; i < n - w; i++) if (!wall[i] && !pool[i] && !node[i] && wall[i - w]) lc.push(i);
    for (var l = 0; l < 10 && lc.length; l++) { var li = lc.splice(Math.floor(rnd() * lc.length), 1)[0]; lamps.push({ x: li % w, y: (li / w) | 0 }); }
    var rocks = 0; for (i = 0; i < n; i++) if (node[i]) rocks++;
    return { w: w, h: h, floor: 1, biome: 0, bi: MAZE_TH, seed: seed, theme: THEMES[MAZE_TH], wall: wall, node: node, torch: new Uint8Array(n), up: up, down: { x: -60, y: -60 }, spawn: spawn, lamps: lamps, rocks: rocks,
      sol: new Uint8Array(pool), pool: pool, maze: 1, amb: 0.16, prize: { x: fi % w, y: (fi / w) | 0 } };
  }
  // ---------- THE SUNKEN HOLLOW (Mine floor 25) ----------
  // A secret swamp buried under the Mine: one big cavern with a black-water lake, mangrove-root pillars, glowcaps and the wreck of a
  // pirate ship moored on the far shore. It is Captain Saltjaw's hideout (the boss lives in sandbox.js). The same layout every visit
  // (built from the world seed), so once you beat him it can be your base. Extras on the floor object:
  //   lair = 1, sol / pool = the water cells (not walkable), ship = { x, y } (the wreck's middle, drawn over the water),
  //   boss = { x, y } where the Captain stands, pads = three rig pads on the west shore (the automated mining bay), dock = the gangplank cell.
  var LAIR_TH = THEMES.length, LAIR_F = 25;
  THEMES.push({ n: "The Sunken Hollow", sub: "A secret swamp under the Mine", floor: "#3d4a36", floor2: "#4c5c40", top: "#0f1a14", topHi: "#1f2e22", face: "#2f4436", faceHi: "#4f6e54", faceLo: "#142019", tint: [2, 12, 12], lamp: T.GLOWCAP, glow: "90,240,200" });
  function genLair(seed) {
    var n = CW * CH, rnd = mulberry((seed ^ 0x2a11c0) | 0), wall = new Uint8Array(n).fill(1), pool = new Uint8Array(n), node = new Uint16Array(n), x, y, i;
    var cx = 22, cy = 17;
    for (y = 1; y < CH - 1; y++) for (x = 1; x < CW - 1; x++) {   // the cavern: a wobbly oval
      var a = Math.atan2(y - cy, x - cx), rr = 1 + 0.08 * Math.sin(a * 5 + seed % 7) + 0.05 * Math.sin(a * 9 + 1.3);
      var dx = (x - cx) / (19.5 * rr), dy = (y - cy) / (13.2 * rr); if (dx * dx + dy * dy < 1) wall[y * CW + x] = 0;
    }
    for (y = 2; y <= 6; y++) for (x = 20; x <= 24; x++) wall[y * CW + x] = 0;   // the lift shaft comes down at the top
    wall[3 * CW + 22] = 0; wall[2 * CW + 22] = 1; var up = { x: 22, y: 3 };
    for (x = 19; x <= 25; x++) wall[2 * CW + x] = 1;
    for (y = 22; y < 29; y++) for (x = 10; x < 35; x++) {   // the lake, low in the cavern
      var lx = (x - 22.5) / 10.5, ly = (y - 25.5) / 3.6, wob = 0.12 * Math.sin(x * 0.9 + seed % 5) + 0.08 * Math.sin(y * 1.7);
      if (lx * lx + ly * ly < 1 + wob && !wall[y * CW + x]) pool[y * CW + x] = 1;
    }
    [[7, 11, 2.1], [36, 12, 1.8]].forEach(function (q) {   // two little side ponds
      for (y = q[1] - 3; y <= q[1] + 3; y++) for (x = q[0] - 3; x <= q[0] + 3; x++) { var d = Math.hypot(x - q[0], (y - q[1]) * 1.3); if (d < q[2] && !wall[y * CW + x]) pool[y * CW + x] = 1; }
    });
    [[15, 16], [35, 18], [14, 8], [30, 8], [39, 21]].forEach(function (q, k) {   // mangrove-root pillars
      var r2 = k < 4 ? 1 : 0; for (y = q[1]; y <= q[1] + r2; y++) for (x = q[0]; x <= q[0] + r2; x++) { wall[y * CW + x] = 1; pool[y * CW + x] = 0; }
    });
    var spawn = { x: up.x + 0.5, y: up.y + 1.55 };
    var down = { x: 38, y: 25 }; for (y = 23; y <= 27; y++) for (x = 36; x <= 40; x++) { wall[y * CW + x] = 0; pool[y * CW + x] = 0; }   // the way on down, round the east shore
    for (y = 19; y <= 28; y++) for (x = 3; x <= 12; x++) { var ry = y < 21 || y > 27 || x < 4 || x > 11; if (!(ry && Math.hypot(x - 7.5, y - 23.5) > 5.6)) { wall[y * CW + x] = 0; pool[y * CW + x] = 0; } }   // the rig bay: a big flat shelf on the west shore
    var pads = [{ x: 4, y: 20 }, { x: 10, y: 20 }, { x: 7, y: 27 }].map(function (q) { for (var yy = q.y - 1; yy <= q.y; yy++) for (var xx = q.x; xx <= q.x + 1; xx++) { wall[yy * CW + xx] = 0; pool[yy * CW + xx] = 0; } return q; });
    for (i = 0; i < n; i++) if (wall[i]) pool[i] = 0;
    var dock = { x: 22, y: 21 };
    for (x = 20; x <= 24; x++) for (y = 19; y <= 21; y++) pool[y * CW + x] = 0;
    // a scatter of boulders and Frostrock / Crystal in the corners, never on the open fighting ground
    for (i = 0; i < n; i++) {
      if (wall[i] || pool[i]) continue; x = i % CW; y = (i / CW) | 0;
      if (y < 8 || (x > 12 && x < 32 && y < 22) || (x <= 13 && y >= 18) || (x >= 35 && y >= 22)) continue;
      var edge = wall[i - 1] + wall[i + 1] + wall[i - CW] + wall[i + CW]; if (edge && rnd() < 0.3) node[i] = rnd() < 0.25 ? T.CRYSTAL : rnd() < 0.5 ? T.FROSTROCK : T.STONE;
    }
    var lamps = [], lc = []; for (i = CW; i < n - CW; i++) if (!wall[i] && !pool[i] && !node[i] && wall[i - CW]) lc.push(i);
    for (var l = 0; l < 14 && lc.length; l++) { var li = lc.splice(Math.floor(rnd() * lc.length), 1)[0]; lamps.push({ x: li % CW, y: (li / CW) | 0 }); }
    var rocks = 0; for (i = 0; i < n; i++) if (node[i]) rocks++;
    var sol = new Uint8Array(pool); sol[pads[2].y * CW + pads[2].x + 3] = 1; sol[pads[2].y * CW + pads[2].x - 2] = 1;   // the bay console and the crate stack
    return { w: CW, h: CH, floor: LAIR_F, biome: 0, bi: LAIR_TH, seed: seed, theme: THEMES[LAIR_TH], wall: wall, node: node, torch: new Uint8Array(n), up: up, down: down, spawn: spawn, lamps: lamps, rocks: rocks,
      sol: sol, pool: pool, cons: { x: 1 + pads[2].x + 2, y: pads[2].y }, stack: { x: pads[2].x - 2, y: pads[2].y }, lair: 1, ship: { x: 22.5, y: 25.6 }, boss: { x: 22.5, y: 15 }, pads: pads, dock: dock, amb: 0.5, belt: 23.5 };
  }

  // ---------- ISLANDS OF THE BRINEBOG SEA (raids) and DRIFTWOOD HAVEN (the trading port) ----------
  // An island is a top-down floor like a cave, but open to the sky: a sandy island in the sea. pool / sol = the sea (not walkable), wall =
  // palm clumps, ruins and huts (rk says which: 1 palm, 2 ruin, 3 hut, 4 market stall), node = Cave Chests (sealed treasure) and Cave Pots
  // (crates and barrels). up = the beach where your boat is moored (the way back), spawn just above it. waves = cells where enemy waves
  // land. tier 1-4 sets how much treasure there is and how many ruins stand. fresh = 0 for an island already picked clean (no treasure).
  var ISLE_TH = THEMES.length;
  THEMES.push({ n: "Island", sub: "The Brinebog Sea", floor: "#e2cc8e", floor2: "#d8c07e", top: "#2f7a35", topHi: "#4a9a44", face: "#6a4a2a", faceHi: "#8a6a3a", faceLo: "#3a2814", tint: [10, 16, 44], lamp: T.TORCH, glow: "255,190,110" });
  function isleShape(rnd, rx, ry, sd) {   // the island: a wobbly oval, the sea all round it
    var n = CW * CH, pool = new Uint8Array(n), cx = Math.floor(CW / 2), cy = CH * 0.45, i;
    for (i = 0; i < n; i++) { var x = i % CW, y = (i / CW) | 0, a = Math.atan2(y - cy, x - cx), rr = 1 + 0.1 * Math.sin(a * 3 + sd % 7) + 0.07 * Math.sin(a * 5 + sd % 11) + 0.05 * Math.sin(a * 9 + 2);
      var dx = (x - cx) / (rx * rr), dy = (y - cy) / (ry * rr); pool[i] = dx * dx + dy * dy < 1 && x > 1 && y > 1 && x < CW - 2 && y < CH - 3 ? 0 : 1; }
    var rg = regions(new Uint8Array(pool)), best = 1; for (i = 2; i <= rg.count; i++) if (rg.sizes[i] > rg.sizes[best]) best = i;
    for (i = 0; i < n; i++) if (!pool[i] && rg.reg[i] !== best) pool[i] = 1;   // one island, no stray sandbars
    return pool;
  }
  function isleBase(seed, rx, ry) {
    var rnd = mulberry(seed | 0), n = CW * CH, pool = isleShape(rnd, rx, ry, seed >>> 0), wall = new Uint8Array(n), node = new Uint16Array(n), rk = new Uint8Array(n), i, x, y;
    var mid = Math.floor(CW / 2), up = null; for (y = CH - 2; y > 2 && !up; y--) for (var dx2 = 0; dx2 <= 10 && !up; dx2++) [mid - dx2, mid + dx2].forEach(function (x2) { if (!up && !pool[y * CW + x2] && !pool[(y - 1) * CW + x2] && !pool[y * CW + x2 - 1] && !pool[y * CW + x2 + 1]) up = { x: x2, y: y }; });
    var spawn = { x: up.x + 0.5, y: up.y - 0.2 }, land = [];
    for (i = 0; i < n; i++) if (!pool[i]) land.push(i);
    var dist = function (j, p) { return Math.hypot(j % CW + 0.5 - p.x, ((j / CW) | 0) + 0.5 - p.y); };
    var shoreD = new Uint8Array(n); for (i = 0; i < n; i++) { if (pool[i]) continue; var d = 4; x = i % CW; y = (i / CW) | 0; for (var r = 1; r <= 3 && d === 4; r++) for (var oy = -r; oy <= r; oy++) for (var ox = -r; ox <= r; ox++) { var j = (y + oy) * CW + x + ox; if (j < 0 || j >= n || pool[j]) { d = Math.min(d, r); } } shoreD[i] = d; }
    return { rnd: rnd, pool: pool, wall: wall, node: node, rk: rk, up: up, spawn: spawn, land: land, dist: dist, shoreD: shoreD, n: n };
  }
  function isleFree(B, i, pad) {   // a land cell with land (and nothing built) all round it
    var x = i % CW, y = (i / CW) | 0; for (var oy = -pad; oy <= pad; oy++) for (var ox = -pad; ox <= pad; ox++) { var j = (y + oy) * CW + x + ox; if (j < 0 || j >= B.n || B.pool[j] || B.wall[j] || B.node[j]) return false; } return true;
  }
  function isleFinish(B, seed, extra) {
    var n = B.n, sol = new Uint8Array(B.pool), i; for (i = 0; i < n; i++) if (B.wall[i]) sol[i] = 0;
    var rocks = 0; for (i = 0; i < n; i++) if (B.node[i]) rocks++;
    var F = { w: CW, h: CH, floor: 1, biome: 0, bi: ISLE_TH, seed: seed, theme: THEMES[ISLE_TH], wall: B.wall, node: B.node, torch: new Uint8Array(n), up: B.up, down: { x: -20, y: -20 }, spawn: B.spawn, lamps: B.lamps || [], rocks: rocks,
      sol: sol, pool: B.pool, rk: B.rk, shoreD: B.shoreD, isle: 1, amb: 0.9, deco: [], flat: [] };
    for (var k in extra) F[k] = extra[k];
    return F;
  }
  // BIGGER ISLANDS (Nov 2026): a raid island is about three times the size it was (a 76 x 54 grid instead of 44 x 32) and has much more
  // to explore: grassy hills and rocky ridges to walk round (plain walls: the cave painter draws them as green-topped cliffs), boulders
  // (rk 6), shipwrecks run aground on the beach (rk 8, each with a crate beside it), an abandoned hut or two (rk 3), little tide pools,
  // more palms, ruins, torches and treasure. Every piece is checked as it goes in: nothing may cut off part of the island.
  function genIsle(seed, tier, kind, fresh) {
    var oW = CW, oH = CH; CW = ISLE_W; CH = ISLE_H;
    try { return genIsle0(seed, tier, kind, fresh); } finally { CW = oW; CH = oH; }
  }
  function genIsle0(seed, tier, kind, fresh) {
    tier = Math.max(1, Math.min(4, tier | 0)); var B = isleBase(seed, 27 + tier * 1.6 + (seed % 3), 17 + tier * 0.7), rnd = B.rnd, i, k, x, y, L = B.land.slice();
    var pick = function (minD, pad, minShore) { for (var t = 0; t < 300; t++) { var j = L[Math.floor(rnd() * L.length)]; if (B.dist(j, B.spawn) >= minD && isleFree(B, j, pad) && (!minShore || B.shoreD[j] >= minShore) && B.rk[j + CW] !== 7) return j; } return -1; };   // (never right above a hill: its raised top would hide it)
    var free = function (j) { return !B.pool[j] && !B.wall[j]; };
    var cut = function () { var st = B.up.y * CW + B.up.x, d0 = bfs(st, free), c = 0; for (var q = 0; q < B.n; q++) if (free(q) && d0.dist[q] < 0) c++; return c; };
    var put = function (cells, rkv, wallv) {   // place a piece; undo it if it would cut the island in two
      var keep = []; cells.forEach(function (j) { if (j < 0 || j >= B.n || B.pool[j] || B.wall[j] || B.node[j] || B.dist(j, B.spawn) < 4) return; keep.push(j); B.wall[j] = wallv === undefined ? 1 : wallv; B.rk[j] = rkv; });
      if (keep.length && cut() > 0) { keep.forEach(function (j) { B.wall[j] = 0; B.rk[j] = 0; }); return false; } return keep.length > 0;
    };
    // hills and rocky ridges: a few lumpy blobs strung along a line, standing well inland
    for (k = 0; k < 2 + tier; k++) {
      var hc = pick(12, 2, 4); if (hc < 0) continue; var hx = hc % CW, hy = (hc / CW) | 0, ang = rnd() * Math.PI, segs = 1 + Math.floor(rnd() * 3), cells = [];
      for (var sg = 0; sg < segs; sg++) { var bx = hx + Math.cos(ang) * sg * 4, by = hy + Math.sin(ang) * sg * 2.6, rr = 2.2 + rnd() * 2.3;
        for (y = Math.floor(by - rr); y <= Math.ceil(by + rr); y++) for (x = Math.floor(bx - rr * 1.3); x <= Math.ceil(bx + rr * 1.3); x++) { if (x < 1 || y < 1 || x >= CW - 1 || y >= CH - 1) continue; var j0 = y * CW + x, dd = Math.hypot((x - bx) / 1.3, y - by) + (rnd() - 0.5) * 0.7; if (dd < rr && B.shoreD[j0] >= 3) cells.push(j0); } }
      put(cells, 7);
    }
    // little tide pools near the shore
    for (k = 0; k < 3 + tier; k++) { var tp = pick(9, 1, 2); if (tp < 0) continue; var tps = [tp]; if (rnd() < 0.6) tps.push(tp + 1); if (rnd() < 0.4) tps.push(tp + CW); var okp = true; tps.forEach(function (j) { if (B.pool[j] || B.wall[j] || B.node[j]) okp = false; }); if (!okp) continue; tps.forEach(function (j) { B.pool[j] = 1; }); if (cut() > 0) tps.forEach(function (j) { B.pool[j] = 0; }); }
    // shipwrecks aground on the beach, a crate beside each
    var wrecks = 0; for (var tw = 0; tw < 80 && wrecks < 1 + (tier >= 3 ? 1 : 0) + (rnd() < 0.5 ? 1 : 0); tw++) {
      var wj = L[Math.floor(rnd() * L.length)]; if (B.shoreD[wj] !== 1 || B.dist(wj, B.spawn) < 12) continue; var wx = wj % CW, wy = (wj / CW) | 0, wc = [];
      for (var q = 0; q < 4; q++) wc.push(wy * CW + wx + q); for (q = 0; q < 4; q++) wc.push((wy + 1) * CW + wx + q);
      if (wc.some(function (j) { return B.wall[j] || B.node[j] || B.pool[j]; })) continue;
      if (put(wc, 8)) { wrecks++; var cr = [wy * CW + wx - 1, (wy - 1) * CW + wx + 1, wy * CW + wx + 4].filter(function (j) { return free(j) && !B.node[j] && B.rk[j + CW] !== 7; })[0]; if (cr !== undefined && fresh !== false) B.node[cr] = rnd() < 0.35 ? (T.X_lootchest || T.STONE) : (T.X_lootpot || T.STONE); }
    }
    // an abandoned hut or two (3 x 2), with a crate by the door
    for (k = 0; k < 1 + (tier >= 2 ? 1 : 0); k++) { var hj = pick(10, 2, 3); if (hj < 0) continue; var hx2 = hj % CW, hy2 = (hj / CW) | 0, hc2 = [];
      for (y = hy2; y < hy2 + 2; y++) for (x = hx2; x < hx2 + 3; x++) hc2.push(y * CW + x);
      if (hc2.some(function (j) { return B.wall[j] || B.pool[j] || B.node[j]; })) continue;
      if (put(hc2, 3)) { var dj = (hy2 + 2) * CW + hx2 + 3; if (free(dj) && !B.node[dj] && B.rk[dj + CW] !== 7 && fresh !== false) B.node[dj] = T.X_lootpot || T.STONE; } }
    // boulders, single and in pairs
    for (k = 0; k < 10 + tier * 3; k++) { var bj = pick(5, 1); if (bj < 0) continue; var bc = [bj]; if (rnd() < 0.4) bc.push(bj + 1); put(bc, 6); }
    // palm clumps
    for (k = 0; k < (7 + tier) * 3; k++) { var pj = pick(4, 1); if (pj < 0) continue; var pc = [pj]; if (rnd() < 0.45 && !B.pool[pj + 1] && isleFree(B, pj + 1, 0)) pc.push(pj + 1); put(pc, 1); }
    // ruins: broken walls of old stone (harder islands have more)
    for (k = 0; k < tier * 4; k++) {
      var rj = pick(8, 1); if (rj < 0) continue; var dir = rnd() < 0.5 ? 1 : CW, len = 3 + Math.floor(rnd() * 4), rc = [];
      for (var s2 = 0; s2 < len; s2++) { var c = rj + dir * s2; if (c < 0 || c >= B.n || B.pool[c] || (s2 && rnd() < 0.22)) continue; rc.push(c); }
      put(rc, 2);
    }
    if (fresh !== false) {
      var chests = ([1, 1, 2, 2, 3][tier] + (rnd() < 0.5 ? 1 : 0)) * 2;
      for (k = 0; k < chests; k++) { var cj = pick(12, 1); if (cj >= 0) B.node[cj] = T.X_lootchest || T.STONE; }
      for (k = 0; k < (6 + tier * 2) * 2; k++) { var pj2 = pick(4, 0); if (pj2 >= 0) B.node[pj2] = T.X_lootpot || T.STONE; }
    }
    var waves = []; for (i = 0; i < B.land.length; i++) { var wv = B.land[i]; if (!B.wall[wv] && !B.node[wv] && !B.pool[wv] && B.dist(wv, B.spawn) > 8 && B.dist(wv, B.spawn) < 22) waves.push(wv); }   // the crew lands near your boat, so the fights stay close
    B.lamps = []; for (k = 0; k < (4 + tier) * 2; k++) { var lj = pick(5, 1); if (lj >= 0 && put([lj], 5)) B.lamps.push({ x: lj % CW, y: (lj / CW) | 0 }); }   // tiki torches
    // the shore distance changed where tide pools went in: work it out again
    for (i = 0; i < B.n; i++) { if (B.pool[i]) { B.shoreD[i] = 0; continue; } var d = 4; x = i % CW; y = (i / CW) | 0; for (var r = 1; r <= 3 && d === 4; r++) for (var oy = -r; oy <= r; oy++) for (var ox = -r; ox <= r; ox++) { var j2 = (y + oy) * CW + x + ox; if (j2 < 0 || j2 >= B.n || B.pool[j2]) d = Math.min(d, r); } B.shoreD[i] = d; }
    return isleFinish(B, seed, { tier: tier, kind: kind | 0, waves: waves, fresh: fresh !== false, big: 1 });
  }
  var PORT_STALLS = [{ id: "gild", x: 10, y: 11 }, { id: "bone", x: 17, y: 8 }, { id: "trade", x: 27, y: 8 }, { id: "ship", x: 34, y: 11 }];
  function genPort(seed) {
    var B = isleBase(seed, 19.5, 12.2), rnd = B.rnd, i, x, y;
    PORT_STALLS.forEach(function (st) { for (x = st.x - 1; x <= st.x + 1; x++) { var j = st.y * CW + x; B.pool[j] = 0; B.wall[j] = 1; B.rk[j] = 4; } for (y = st.y - 2; y <= st.y + 3; y++) for (x = st.x - 2; x <= st.x + 2; x++) if (y !== st.y) B.pool[y * CW + x] = 0; });
    [[6, 16, 3], [38, 16, 3], [21, 4, 4]].forEach(function (h) { for (x = h[0]; x < h[0] + h[2]; x++) for (y = h[1]; y < h[1] + 2; y++) { var j = y * CW + x; if (!B.pool[j]) { B.wall[j] = 1; B.rk[j] = 3; } } });   // huts
    B.lamps = []; [[8, 13], [15, 11], [20, 11], [25, 11], [30, 11], [36, 13], [14, 20], [30, 20], [22, 16]].forEach(function (q) { var j = q[1] * CW + q[0]; if (!B.pool[j] && !B.wall[j]) { B.wall[j] = 1; B.rk[j] = 5; B.lamps.push({ x: q[0], y: q[1] }); } });
    for (var k = 0; k < 10; k++) { var j2 = B.land[Math.floor(rnd() * B.land.length)]; if (B.dist(j2, B.spawn) > 5 && isleFree(B, j2, 1) && (j2 / CW | 0) > 13) { B.wall[j2] = 1; B.rk[j2] = 1; } }
    return isleFinish(B, seed, { port: 1, stalls: PORT_STALLS, tier: 0, waves: [], fresh: false });
  }
  // ROOM CHECK: every building interior, built for a few seeds, checked for the mistakes that are easy to make by hand and hard to
  // spot: furniture in a doorway or in front of the exit, part of a room cut off, a chest you cannot reach, a tall piece (wardrobe,
  // shelf, dresser, clock...) standing out in the middle of the floor, a piece with a front that stands against a side wall but still
  // faces the camera, or that is spun flat, and chairs with no table next to them or facing away from it. Returns a list of problems
  // ([] when everything is fine). Run it from the browser console (SbxCave.checkRooms()) or with node (the GitHub check does).
  function checkRooms(seeds) {
    var out = [], kinds = Object.keys(IMAP).filter(function (k) { return k !== "nexus"; });
    if (!FACE) { FACE = {}; FACE_IDS.forEach(function (nm) { if (T[nm] !== undefined) FACE[T[nm]] = 1; }); }
    var TABLEISH = {}; ["TABLE", "X_desk", "X_coffeetable", "X_counter", "X_countersink", "X_counterstove", "X_sidetable"].forEach(function (nm) { if (T[nm] !== undefined) TABLEISH[T[nm]] = 1; });
    kinds.forEach(function (k) { (seeds || [7919, 15838, 23757]).forEach(function (seed) {
      var F = interior(k, 0, seed), w = F.w, h = F.h, n = w * h, m = IMAP[k].map, say = function (msg) { var s2 = k + ": " + msg; if (out.indexOf(s2) < 0) out.push(s2); };
      var nm = function (e) { return TILES[e.id] ? TILES[e.id].n : String(e.id); };
      var blk = function (x, y) { if (x < 0 || y < 0 || x >= w || y >= h) return true; var i = y * w + x; return !!(F.wall[i] || F.sol[i]); };
      var at = {}; F.deco.forEach(function (e) { if (!e.flat && !e.wall && e.top === undefined) at[e.y * w + e.x] = e; });
      // doorways and the exit
      for (var y = 2; y < h - 1; y++) for (var x = 1; x < w - 1; x++) if (m[y] && m[y].charAt(x) === "+") {
        var vert = F.wall[(y - 1) * w + x] && F.wall[(y + 1) * w + x], nb = vert ? [[x - 1, y], [x + 1, y]] : [[x, y - 1], [x, y + 1]];
        nb.forEach(function (q) { var e = at[q[1] * w + q[0]]; if (e) say(nm(e) + " blocks the doorway at " + x + "," + y); }); }
      [[F.up.x, F.up.y - 1], [F.up.x, F.up.y - 2]].forEach(function (q) { var e = at[q[1] * w + q[0]]; if (e) say(nm(e) + " stands in front of the exit"); });
      // every floor cell reachable
      var seen = new Uint8Array(n), st = [[F.up.x, F.up.y - 1]]; while (st.length) { var q = st.pop(), i = q[1] * w + q[0]; if (q[0] < 0 || q[1] < 0 || q[0] >= w || q[1] >= h || seen[i] || blk(q[0], q[1])) continue; seen[i] = 1; st.push([q[0] + 1, q[1]], [q[0] - 1, q[1]], [q[0], q[1] + 1], [q[0], q[1] - 1]); }
      var cut = 0; for (var i2 = 0; i2 < n; i2++) if (!F.wall[i2] && !F.sol[i2] && !seen[i2] && (i2 / w | 0) >= 2) cut++; if (cut) say(cut + " floor cells are cut off");
      F.deco.forEach(function (e) {
        if (e.flat || e.wall || e.top !== undefined) return; var i = e.y * w + e.x, L = F.wall[i - 1], R = F.wall[i + 1], U = F.wall[i - w], D = F.wall[i + w], td = TILES[e.id] || {};
        if ((td.cont || /chest|loot/.test(td.kind || "")) && ![[1, 0], [-1, 0], [0, 1], [0, -1]].some(function (d) { return seen[(e.y + d[1]) * w + e.x + d[0]]; })) {   // you can open things up to about 2 tiles away
          var bd = 99; for (var yy = 0; yy < h; yy++) for (var xx = 0; xx < w; xx++) if (seen[yy * w + xx]) { var ddx = e.x - xx, ddy = e.y + 0.5 - (yy + 0.5), dd = Math.sqrt(ddx * ddx + ddy * ddy); if (dd < bd) bd = dd; }
          if (bd > 2.05) say("can't reach the " + nm(e) + " at " + e.x + "," + e.y); }
        if (FACE[e.id]) {
          if (!L && !R && !U && !D) say(nm(e) + " stands in the middle of the room at " + e.x + "," + e.y);
          if (!U && (L || R) && !(L && R) && !e.side) say(nm(e) + " on a side wall at " + e.x + "," + e.y + " faces the camera instead of the room");
          if (e.rot === 90 || e.rot === 270) say(nm(e) + " at " + e.x + "," + e.y + " is spun flat");
        }
        if (e.id === T.CHAIR || e.id === T.CHAIR_L) {
          var tl = at[i - 1], tr = at[i + 1], tu = at[i - w], tb = function (q2) { return q2 && TABLEISH[q2.id]; };
          if (e.back) { if (!tb(tu)) say("the chair at " + e.x + "," + e.y + " is pushed in at nothing"); return; }
          if (!tb(tl) && !tb(tr)) say("the chair at " + e.x + "," + e.y + " has no table beside it");
          else if (e.id === T.CHAIR && !tb(tr)) say("the chair at " + e.x + "," + e.y + " faces away from its table");
          else if (e.id === T.CHAIR_L && !tb(tl)) say("the chair at " + e.x + "," + e.y + " faces away from its table");
        }
      });
    }); });
    return out;
  }
  // THE MINE: which cave type a floor of the Mine is (the one cave system now changes as you go down). sandbox.js uses this too.
  function mineBio(f) { return f >= 14 ? 2 : f >= 9 ? 1 : 0; }

  // GAME CHECK: builds whole worlds and the Mine's floors and lists anything that would leave a player stuck or confused. Run by the
  // GitHub check next to checkRooms. Returns a list of plain-English problems (empty when all is well).
  //   worlds: the Mine exists (exactly one), sits on solid ground with room above it and is a short walk from the spawn; the spawn is not
  //           inside a block; every building has ground under its door and an open cell outside it; buildings do not overlap.
  //   Mine:   on floors 1..floors, the arrival spot is open, the ladder down can be reached without digging through walls, and every
  //           treasure chest can be reached the same way. The same for the Old Volcano's floors (avoiding lava).
  //   items:  every placeable item points at a real block.
  function checkGame(seeds, floors) {
    var out = [], T = SW.T, TL = SW.TILES; seeds = seeds || [777, 12345]; floors = floors || 30;
    function say(m) { if (out.length < 200) out.push(m); }
    seeds.forEach(function (sd) {
      var w = SW.gen(sd), W = w.W, grid = w.t, t = { g: function (i) { return grid.g ? grid.g(i) : grid[i]; }, length: grid.length }, solidAt = function (x, y) { if (x < 0 || x >= W || y < 0 || y >= w.H) return true; var id = t.g(y * W + x), d = TL[id]; return !!(d && d.solid) && id !== T.LOG && id !== T.LEAVES; };   // trees the world grew are scenery you walk through
      var tag = "world " + sd + ": ";
      if (!w.holes || w.holes.length !== 1) say(tag + "there should be exactly one Mine, found " + (w.holes ? w.holes.length : 0));
      var hc = 0; for (var i = 0; i < t.length; i++) if (t.g(i) === T.HOLE) hc++; if (hc !== (w.holes ? w.holes.length : 0)) say(tag + hc + " Mine Shaft blocks in the ground but " + (w.holes ? w.holes.length : 0) + " listed");
      (w.holes || []).forEach(function (h) {
        if (t.g(h.y * W + h.x) !== T.HOLE) say(tag + "the Mine at " + h.x + " is not a Mine Shaft block");
        if (!solidAt(h.x, h.y + 1)) say(tag + "the Mine at " + h.x + " is not on solid ground");
        if (solidAt(h.x, h.y - 1) || solidAt(h.x, h.y - 2)) say(tag + "the Mine at " + h.x + " has a block right on top of it");
        if (Math.abs(h.x - w.spawn.x) > 60) say(tag + "the Mine is " + Math.round(Math.abs(h.x - w.spawn.x)) + " tiles from the spawn (should be a short walk)");
      });
      var sx = Math.floor(w.spawn.x), sy = Math.floor(w.spawn.y); if (solidAt(sx, sy - 1) || solidAt(sx, sy - 2)) say(tag + "the spawn point is inside a block");
      var S2 = w.structs || [];
      S2.forEach(function (q, n) {
        var nm = q.name || q.kind, dy = q.doorY !== undefined ? q.doorY : q.gy - 1;
        if (!solidAt(q.dx, dy + 1)) say(tag + nm + " at " + q.dx + " has no ground under its door");
        var ex = q.mx0 !== undefined ? (q.outX >= q.dx ? q.mx1 + 1 : q.mx0 - 1) : q.outX;   // the first cell past the building's picture (its own blocks become a picture in the game)
        if (ex !== undefined && solidAt(ex, dy) && solidAt(ex, dy - 1)) say(tag + nm + " at " + q.dx + " has its door walled in from outside");
        for (var m = n + 1; m < S2.length; m++) { var o = S2[m]; if (q.x0 <= o.x1 && o.x0 <= q.x1 && Math.abs(q.gy - o.gy) < 12) say(tag + nm + " overlaps " + (o.name || o.kind) + " at " + q.x0); }
      });
    });
    function floorCheck(F, tag, avoidLava) {
      var free = function (j) { return !F.wall[j] && !(avoidLava && F.lava && F.lava[j]); };
      var spI = Math.floor(F.spawn.y) * F.w + Math.floor(F.spawn.x);
      if (!free(spI)) { say(tag + "you arrive inside a wall"); return; }
      if (F.node[spI]) say(tag + "a rock sits on the arrival spot");
      var d = bfs(spI, free).dist;
      if (F.down.x >= 0 && d[F.down.y * F.w + F.down.x] < 0) say(tag + "the ladder down can't be reached");
      if (d[F.up.y * F.w + F.up.x] < 0 && d[(F.up.y + 1) * F.w + F.up.x] < 0) say(tag + "the way up can't be reached");
      if (T.X_lootchest !== undefined) for (var i = 0; i < F.node.length; i++) if (F.node[i] === T.X_lootchest) {
        var x = i % F.w, y = (i / F.w) | 0, ok = false; [[1, 0], [-1, 0], [0, 1], [0, -1]].forEach(function (o) { var j = (y + o[1]) * F.w + x + o[0]; if (x + o[0] >= 0 && x + o[0] < F.w && j >= 0 && j < d.length && d[j] >= 0) ok = true; });
        if (!ok) say(tag + "the treasure chest at " + x + "," + y + " can't be reached");
      }
    }
    [11, 4242].forEach(function (run) {
      for (var f = 1; f <= floors; f++) floorCheck(f === LAIR_F ? genLair(run) : gen(run, f, mineBio(f)), "Mine floor " + f + " (run " + run + "): ", false);
      var LF = genLair(run), lfree = function (j) { return !LF.wall[j] && !LF.pool[j]; }, ld = bfs(Math.floor(LF.spawn.y) * LF.w + Math.floor(LF.spawn.x), lfree).dist;
      [["the Captain's spot", LF.boss], ["the gangplank", LF.dock]].concat(LF.pads.map(function (q, k) { return ["rig pad " + (k + 1), q]; })).forEach(function (e) { if (ld[Math.floor(e[1].y) * LF.w + Math.floor(e[1].x)] < 0) say("Sunken Hollow (run " + run + "): " + e[0] + " can't be reached"); });
      for (var v = 1; v <= 8; v++) floorCheck(genVolcano(run, v), "Old Volcano floor " + v + " (run " + run + "): ", true);
    });
    Object.keys(SW.ITEMS).forEach(function (k) { var it = SW.ITEMS[k]; if (it && it.tile !== undefined && !TL[it.tile]) say("the item " + k + " places a block that doesn't exist (" + it.tile + ")"); });
    return out;
  }
  var api = { genGlow: genGlow, genMaze: genMaze, GLOW_TH: GLOW_TH, MAZE_TH: MAZE_TH, genIsle: genIsle, genPort: genPort, ISLE_TH: ISLE_TH, PORT_STALLS: PORT_STALLS, genLair: genLair, LAIR_F: LAIR_F, LAIR_TH: LAIR_TH, checkGame: checkGame, mineBio: mineBio, checkRooms: checkRooms, VOLC_TH: VOLC_TH, genVolcano: genVolcano, NEXUS_TH: NEXUS_TH, IMAP: IMAP, ILEG: ILEG, TLEG: TLEG, IWALL: IWALL, W: CW, H: CH, THEMES: THEMES, BANDS: BANDS, gen: gen, interior: interior, KINDS: KINDS, solid: solid, weights: weights, regions: regions, bfs: bfs, mulberry: mulberry };
  if (typeof module !== "undefined" && module.exports) module.exports = api; else root.SbxCave = api;
})(typeof window !== "undefined" ? window : this);
