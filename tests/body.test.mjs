// readJson() from worker.js on its own (Node 18+): checks that an oversized body is stopped while it is being read, not after.
// The function is taken from worker.js as text so the test always checks the code that ships.  Run: node tests/body.test.mjs
import { readFileSync } from "node:fs";
const src = readFileSync(new URL("../worker.js", import.meta.url), "utf8");
const a = src.indexOf("const MAX_BODY"), b = src.indexOf("\n}\n", src.indexOf("async function readJson")) + 3;
const readJson = new Function(src.slice(a, b) + "\nreturn readJson;")();
let fails = 0;
const ok = (c, label) => { console.log((c ? "ok   " : "FAIL ") + label); if (!c) fails++; };

// a body that never ends on its own: it counts what was pulled and whether the reader cancelled it
function endless(chunk = 65536) {
  const st = { pulled: 0, cancelled: false };
  const body = new ReadableStream({
    pull(c) { const u = new Uint8Array(chunk).fill(32); st.pulled += chunk; c.enqueue(u); },
    cancel() { st.cancelled = true; },
  });
  return { st, body };
}
const req = (body, headers = {}) => new Request("http://x/api", { method: "POST", body, duplex: "half", headers: { "content-type": "application/json", ...headers } });

{ const { st, body } = endless();
  const r = await readJson(req(body));
  ok(r === null, "endless body without Content-Length is refused");
  ok(st.cancelled, "the stream was cancelled");
  ok(st.pulled <= 1200000 + 3 * 65536, "it stopped reading near the limit (read " + st.pulled + " bytes)"); }
{ const { st, body } = endless();
  const r = await readJson(req(body, { "content-length": "10" }));
  ok(r === null && st.cancelled && st.pulled <= 1200000 + 3 * 65536, "a Content-Length that lies (says 10) does not let more through"); }
ok((await readJson(req('{"a":1}')))?.a === 1, "a normal body still parses");
ok((await readJson(req("[1,2]")))?.length === 2, "an array still parses");
ok((await readJson(req('{"s":"é猫"}')))?.s === "é猫", "non-ASCII text is decoded as UTF-8");
ok((await readJson(req("{bad"))) === null, "malformed JSON gives null");
ok((await readJson(req('"text"'))) === null, "a JSON string (not an object) gives null");
ok((await readJson(req(""))) === null, "an empty body gives null");
ok((await readJson(new Request("http://x/api", { method: "POST", body: "{}", headers: { "content-type": "text/plain" } }))) === null, "a non-JSON content type gives null");
ok((await readJson(req("{}", { "content-length": "9999999" }))) === null, "a Content-Length over the limit is refused at once");
const big = '{"p":"' + "a".repeat(1200000 - 8) + '"}';
ok(big.length === 1200000 && (await readJson(req(big)))?.p.length === 1200000 - 8, "exactly 1,200,000 bytes is accepted");
ok((await readJson(req(big + " "))) === null, "1,200,001 bytes is refused");
console.log(fails ? "BODY " + fails + " FAILED" : "BODY ok"); process.exit(fails ? 1 : 0);
