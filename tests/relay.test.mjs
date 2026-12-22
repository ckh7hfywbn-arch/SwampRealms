// Multiplayer relay rules (worker.js DelveRoom), run with:  node tests/relay.test.mjs
// Uses a fake Durable Object context and fake sockets, so nothing connects to Cloudflare.
import assert from "node:assert/strict";
globalThis.WebSocketRequestResponsePair = class {};
const { DelveRoom } = await import("../worker.js");

class Sock { constructor(m) { this.m = m; this.got = []; } deserializeAttachment() { return this.m; } serializeAttachment(m) { this.m = m; } send(s) { this.got.push(JSON.parse(s)); } close() {} }
const host = new Sock({ id: 1, role: "host", name: "Hosty", code: "ABCDEF" });
const g1 = new Sock({ id: 2, role: "guest", name: "Ann", code: "ABCDEF" });
const g2 = new Sock({ id: 3, role: "guest", name: "Bo", code: "ABCDEF" });
const all = [host, g1, g2];
const room = new DelveRoom({ getWebSockets: () => all, setWebSocketAutoResponse() {}, storage: { get: async () => 0, put: async () => {} } }, {});
const clear = () => all.forEach(s => (s.got = []));
const send = (from, o) => room.webSocketMessage(from, JSON.stringify(o));

// a guest can't send another guest a fake host message
clear(); await send(g1, { t: "dmg", to: 3, n: 999 }); assert.equal(g2.got.length, 0, "guest-to-guest damage must be dropped");
clear(); await send(g1, { t: "welcome", to: 3, world: "{}" }); assert.equal(g2.got.length, 0, "guest-to-guest world must be dropped");
// player-to-player kinds still work
clear(); await send(g1, { t: "pvp", to: 3, d: 5 }); assert.equal(g2.got.length, 1, "pvp hit between guests must arrive"); assert.equal(g2.got[0].from, 2);
// a guest can still message the host directly
clear(); await send(g1, { t: "chq", to: 1, k: "1,2" }); assert.equal(host.got.length, 1);
// relay-only kinds can't be faked by anyone
clear(); await send(g1, { t: "leave", id: 1 }); assert.equal(host.got.length + g2.got.length, 0, "fake leave must be dropped");
clear(); await send(host, { t: "hostleft" }); assert.equal(g1.got.length + g2.got.length, 0, "fake hostleft must be dropped");
// the sender id can't be forged
clear(); await send(g1, { t: "chat", m: "hi", from: 1 }); assert.equal(g2.got[0].from, 2);
// the host's portal message reaches every guest (it used to carry to:"malc" and went nowhere)
clear(); await send(host, { t: "dim", d: "malc" }); assert.equal(g1.got.length, 1); assert.equal(g2.got.length, 1);
// host-to-one still works
clear(); await send(host, { t: "dmg", to: 3, n: 4 }); assert.equal(g2.got.length, 1); assert.equal(g1.got.length, 0);
// junk is ignored
clear(); await room.webSocketMessage(g1, "[1,2]"); await room.webSocketMessage(g1, "not json"); await send(g1, { t: 5 }); assert.equal(host.got.length, 0);
// kinds that only exist as inherited object properties are not allowed kinds (they used to pass the plain-object lookups)
for (const t of ["constructor", "__proto__", "toString", "hasOwnProperty", "valueOf"]) {
  clear(); await send(g1, { t, m: "x" }); assert.equal(g2.got.length, 0, t + " broadcast from a guest must not reach other guests"); assert.equal(host.got.length, 1, t + " still goes to the host only");
  clear(); await send(g1, { t, to: 3 }); assert.equal(g2.got.length, 0, t + " direct from a guest to a guest must be dropped");
}
// the sender id is the relay's, even when the message names "from" twice or sets it to the host's id as a string
clear(); await room.webSocketMessage(g1, '{"t":"chat","m":"hi","from":1,"from":"1"}'); assert.equal(g2.got[0].from, 2);
// a "to" naming a player id as a string, or a missing player, goes nowhere
clear(); await send(g1, { t: "pvp", to: "3" }); await send(g1, { t: "pvp", to: 99 }); assert.equal(g2.got.length + host.got.length, 0);
// CHAT FILTER: the relay stars out bad words in chat and in names, whatever the sender's game did
clear(); await send(g1, { t: "chat", m: "you are a fucking idiot" }); assert.equal(g2.got[0].m, "you are a ******* idiot");
clear(); await send(g1, { t: "chat", m: "nice base!" }); assert.equal(g2.got[0].m, "nice base!", "clean chat passes unchanged");
clear(); await send(g1, { t: "chat", m: "   " }); assert.equal(g2.got.length, 0, "an empty chat line is dropped");
clear(); await send(g1, { t: "chat", m: "x".repeat(500) }); assert.equal(g2.got[0].m.length, 80, "chat is cut to 80 characters");
clear(); await send(g1, { t: "me", name: "sh1tlord", animal: "frog" }); assert.equal(g2.got[0].name, "********");
// REPORTS: the room tells the Worker who a player is, and never sends anyone's account id to players
host.m.uid = "u-host"; g1.m.uid = "u-ann"; g2.m.uid = "";
const who = async (b) => JSON.parse(await (await room.fetch(new Request("https://room/who", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(b) }))).text());
let w = await who({ pid: 3, me: "u-ann" }); assert.equal(w.name, "Bo"); assert.equal(w.uid, ""); assert.equal(w.meIn, true);
w = await who({ pid: 1, me: "u-stranger" }); assert.equal(w.uid, "u-host"); assert.equal(w.meIn, false, "someone not in the room is not 'in'");
w = await who({ pid: 77, me: "u-ann" }); assert.deepEqual(w, {}, "an unknown player id finds nobody");
clear(); await send(host, { t: "chat", m: "hello" }); assert.ok(!JSON.stringify(g1.got).includes("u-host"), "account ids never reach players");
console.log("relay: all checks passed");
