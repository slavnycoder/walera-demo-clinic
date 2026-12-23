import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { count, createTape, current, keep, reasonOf, sentTables, type Printed } from "../src/tape.ts";

const realFetch = globalThis.fetch;
afterEach(() => void (globalThis.fetch = realFetch));

let id = 0;
const frame = (event: string, data: unknown = {}): Printed => ({ id: ++id, event, data: JSON.stringify(data), bytes: 1 });
const tx = (value: string) => frame("tx", { tx_id: 1, changes: [{ op: "insert", table: "notes", pk: "1", data: { text: value } }] });
const snapshot = () => frame("initial_data", { patients: [], notes: [] });

test("the search sees text however JSON wrote it down", () => {
  const frames = [snapshot(), tx('He said "no",\nтихо')];
  frames.push({ ...frames[1]!, data: frames[1]!.data.replace("тихо", "\\u0442\\u0438\\u0445\\u043e") });
  for (const needle of ['"no"', "тихо", "ТИХО", " he said "]) assert.equal(count(frames, needle), 2, needle);
  assert.equal(count(frames, "yes"), 0);
  assert.equal(count(frames, "  "), 0);
});

test("the search counts only the current connection, and that one begins with its snapshot", () => {
  const before = [snapshot(), tx("lymphoma"), frame("error", { reason: "grants_changed" }), frame("HTTP 200")];
  assert.equal(count(before, "lymphoma"), 1); // the client still shows it
  assert.deepEqual([...sentTables(before)], ["patients", "notes"]);
  assert.equal(count([...before, snapshot(), tx("room")], "lymphoma"), 0);
});

test("nothing is current before the first snapshot or refusal", () => {
  assert.deepEqual(current([]), []);
  assert.deepEqual(current([frame("HTTP 503"), frame("HTTP 200")]), []);
  for (const status of [400, 401, 403, 404]) assert.equal(current([snapshot(), frame(`HTTP ${status}: no`)]).length, 1);
});

test("a frame that is not JSON is searched as it is", () => {
  assert.equal(count([snapshot(), { id: 1, event: "tx", data: "{lymphoma", bytes: 1 }], "lymphoma"), 1);
});

test("text copied from the tape is found, spaced as in JSON or as printed", () => {
  const frames = [frame("HTTP 200"), frame("initial_data", { patients: [{ id: 1, diagnosis: "lymphoma" }] })];
  for (const needle of ['"diagnosis"', '"lymphoma"', '"diagnosis":"lymphoma"', '"diagnosis": "lymphoma"']) {
    assert.equal(count(frames, needle), 1, needle);
  }
});

test("an accent is found whether it is a character of its own or not", () => {
  assert.equal(count([snapshot(), tx("Rene\u0301")], "Ren\u00e9"), 1);
});

test("nothing of the current connection is forgotten", () => {
  let frames: readonly Printed[] = [snapshot(), tx("lymphoma")];
  for (let n = 1; n < 1000; n++) frames = keep(frames, [tx(`${n}`)]);
  assert.equal(count(frames, "text"), 1000);
  assert.equal(count(frames, "lymphoma"), 1);
  assert.deepEqual([...sentTables(frames)], ["patients", "notes"]);
});

test("earlier connections are kept only to fill the tape", () => {
  let frames: readonly Printed[] = [];
  for (let connection = 0; connection < 50; connection++) {
    frames = keep(frames, [snapshot()]);
    assert.equal(frames.length, connection === 0 ? 1 : 20);
    for (let n = 0; n < 30; n++) frames = keep(frames, [tx(`${n}`)]);
    assert.equal(frames.length, 31);
  }
});

test("a server that never lets us in does not fill the memory", () => {
  let frames: readonly Printed[] = [];
  for (let n = 0; n < 100; n++) frames = keep(frames, [frame("HTTP 503")]);
  assert.equal(frames.length, 20);
});

test("no tables were sent to a connection that was refused", () => {
  const frames = [frame("HTTP 200"), frame("initial_data", { patients: [] }), frame("HTTP 403")];
  assert.equal(sentTables(frames).size, 0);
});

test("a failed attempt to reconnect takes nothing back", () => {
  const frames = [snapshot(), tx("lymphoma"), frame("HTTP 503"), frame("HTTP 429")];
  assert.equal(count(frames, "lymphoma"), 1);
  assert.deepEqual([...sentTables(frames)], ["patients", "notes"]);
});

test("the tape reads along a stream and does not keep it from the client", async () => {
  const wire = 'retry: 15000\n\nevent: initial_data\ndata: {"patients":[]}\n\n';
  globalThis.fetch = async () => new Response(wire, { headers: { "content-type": "text/event-stream" } });
  const tape = createTape();
  let calls = 0;
  tape.subscribe(() => calls++);
  assert.equal(await (await tape.fetch("/")).text(), wire);
  assert.deepEqual(tape.getFrames().map(({ event }) => event), ["HTTP 200", "initial_data"]);
  assert.ok(calls >= 2);
});

test("a refusal is printed with its reason, and the client can still read it", async () => {
  const body = '{"detail":[{"msg":"not allowed","type":"security"}]}';
  globalThis.fetch = async () => new Response(body, { status: 403 });
  const tape = createTape();
  assert.equal(await (await tape.fetch("/")).text(), body);
  assert.deepEqual(tape.getFrames().map(({ event, data }) => [event, data]), [["HTTP 403: not allowed", body]]);
});

test("reasons of Django, of Walera and of nobody", () => {
  assert.equal(reasonOf('{"detail":[{"msg":"not allowed"}]}'), "not allowed");
  assert.equal(reasonOf('{"reason":"not_allowed"}'), "not_allowed");
  assert.equal(reasonOf('{"error":"invalid_channel"}'), "invalid_channel");
  for (const body of ["", "<html>", "null", "[]"]) assert.equal(reasonOf(body), "");
});
