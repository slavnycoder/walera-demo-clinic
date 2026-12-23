import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import type { Frame } from "../src/frames.ts";
import { createTape, current, reasonOf } from "../src/tape.ts";

const realFetch = globalThis.fetch;
afterEach(() => void (globalThis.fetch = realFetch));

const frame = (event: string, data: unknown = {}): Frame => ({ event, data: JSON.stringify(data) });
const tx = (text: string) => frame("tx", { tx_id: 1, changes: [{ op: "insert", table: "notes", pk: "1", data: { text } }] });
const snapshot = (tables: object = { patients: [], notes: [] }) => frame("initial_data", tables);
const refusal = (status: number) => frame(`HTTP ${status}`);

const wire = (frames: Frame[]) => frames.map(({ event, data }) => `event: ${event}\ndata: ${data}\n\n`).join("");
const stream = (...frames: Frame[]) => new Response(wire(frames), { headers: { "content-type": "text/event-stream" } });
/** A tape that has seen these answers, each read to its end as the client does. */
async function tapeOf(...answers: Response[]) {
  const tape = createTape();
  for (const answer of answers) {
    globalThis.fetch = async () => answer;
    await (await tape.fetch("/")).text();
  }
  return tape.getReceived();
}

test("before the first snapshot or refusal there are only the answers", () => {
  assert.deepEqual(current([]), []);
  assert.deepEqual(current([refusal(503), refusal(502)]), [refusal(503), refusal(502)]);
  assert.deepEqual(current([refusal(503), snapshot()]), [snapshot()]);
});

test("a connection begins with its snapshot, and until then the last one counts", () => {
  const first = [snapshot(), tx("lymphoma"), frame("error", { reason: "grants_changed" })];
  assert.deepEqual(current(first), first); // the client still shows it
  const second = [snapshot(), tx("room")];
  assert.deepEqual(current([...first, ...second]), second);
});

test("a final refusal takes everything back, a failed attempt nothing", () => {
  const live = [snapshot(), tx("lymphoma")];
  for (const status of [400, 401, 403, 404]) assert.deepEqual(current([...live, refusal(status)]), [refusal(status)]);
  for (const status of [429, 502, 503]) assert.equal(current([...live, refusal(status)]).length, 3, `${status}`);
});

test("the tape reads along a stream and does not keep it from the client", async () => {
  const frames = [snapshot(), tx("lymphoma")];
  globalThis.fetch = async () => stream(...frames);
  const tape = createTape();
  let calls = 0;
  tape.subscribe(() => calls++);
  assert.equal(await (await tape.fetch("/")).text(), wire(frames));
  assert.deepEqual(tape.getReceived().frames, frames);
  assert.ok(calls > 0);
});

test("nothing of the current connection is forgotten", async () => {
  const frames = [snapshot(), ...Array.from({ length: 1000 }, (_, n) => tx(`${n}`))];
  assert.deepEqual((await tapeOf(stream(snapshot(), tx("earlier")), stream(...frames))).frames, frames);
});

test("a refusal is recorded with its reason, and the client can still read it", async () => {
  const body = '{"detail":[{"msg":"not allowed","type":"security"}]}';
  globalThis.fetch = async () => new Response(body, { status: 403 });
  const tape = createTape();
  assert.equal(await (await tape.fetch("/")).text(), body);
  assert.deepEqual(tape.getReceived().frames, [{ event: "HTTP 403: not allowed", data: body }]);
});

test("the tables are those of the last snapshot, one without rows included", async () => {
  const { tables } = await tapeOf(stream(snapshot()), stream(snapshot({ patients: [{ id: 1 }], invoices: [] }), tx("x")));
  assert.deepEqual([...tables], ["patients", "invoices"]);
});

test("a token refused once, then an outage: the rows still shown were sent all the same", async () => {
  // The client asks again after one 401, and keeps its rows when that ends in a 503.
  const { tables } = await tapeOf(stream(snapshot()), new Response("", { status: 401 }), new Response("", { status: 503 }));
  assert.deepEqual([...tables], ["patients", "notes"]);
});

test("reasons of Django, of Walera and of nobody", () => {
  assert.equal(reasonOf('{"detail":[{"msg":"not allowed"}]}'), "not allowed");
  assert.equal(reasonOf('{"reason":"not_allowed"}'), "not_allowed");
  assert.equal(reasonOf('{"error":"invalid_channel"}'), "invalid_channel");
  for (const body of ["", "<html>", "null", "[]"]) assert.equal(reasonOf(body), "");
});
