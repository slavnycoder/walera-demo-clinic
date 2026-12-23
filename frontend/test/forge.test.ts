import assert from "node:assert/strict";
import { test } from "node:test";
import { forge } from "../src/forge.ts";

test("a forged token has another name and the old signature", () => {
  const payload = Buffer.from('{"user":"patient","exp":1.5,"x":"??>>"}').toString("base64url");
  const [forged, ...rest] = forge(`${payload}:1abc:signature`, "doctor").split(":");
  assert.deepEqual(rest, ["1abc", "signature"]);
  assert.match(forged!, /^[\w-]+$/);
  assert.deepEqual(JSON.parse(Buffer.from(forged!, "base64url").toString()), { user: "doctor", exp: 1.5, x: "??>>" });
});
