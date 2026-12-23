import assert from "node:assert/strict";
import { test } from "node:test";
import { createFrameReader } from "../src/frames.ts";

const TX = { tx_id: 757, changes: [{ op: "update", table: "notes", pk: "1", data: { id: "1", text: "38 °C ☢ 😀" } }] };
const STREAM = `retry: 15000\n\nid: 757\nevent: tx\ndata: ${JSON.stringify(TX)}\n\n:\n\nevent: error\ndata: {"reason":"grants_changed"}\n\n`;
const bytes = new TextEncoder().encode(STREAM);

test("a stream reads the same wherever it is cut, also inside a character", () => {
  const whole = [{ event: "tx", data: JSON.stringify(TX) }, { event: "error", data: '{"reason":"grants_changed"}' }];
  for (let step = 1; step <= bytes.length; step++) {
    const read = createFrameReader();
    const frames = [];
    for (let at = 0; at < bytes.length; at += step) frames.push(...read(bytes.subarray(at, at + step)));
    assert.deepEqual(frames, whole, `chunks of ${step}`);
  }
});

test("a frame comes out with its last byte, not before", () => {
  const read = createFrameReader();
  assert.equal(read(bytes.subarray(0, -1)).length, 1);
  assert.equal(read(bytes.subarray(-1)).length, 1);
});
