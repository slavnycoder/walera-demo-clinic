/** Six attempts to get what is not yours. Plain requests to the same Walera the charts use. */
import { issue, setDemo, type Demo } from "./api.ts";
import { forge } from "./forge.ts";
import { createFrameReader, summarize } from "./frames.ts";
import { reasonOf } from "./tape.ts";

export interface Line {
  kind: "request" | "answer" | "note" | "alarm";
  text: string;
}

type Say = (kind: Line["kind"], text: string) => void;

export interface Attack {
  name: string;
  how: string;
  run(say: Say, onDemo: (demo: Demo) => void): Promise<void>;
}

const STOLEN_SECONDS = 8;
const PATIENCE_MS = 25_000; // the token's life, two checks of the rights and a reserve

function open(say: Say, path: string, token: string, signal?: AbortSignal): Promise<Response> {
  say("request", `GET /sse/v1/${path}`);
  return fetch(`/sse/v1/${path}`, { headers: { Authorization: `Bearer ${token}` }, signal, cache: "no-store" });
}

/** The verdict comes from the answer: if the door opens, it says so. */
async function knock(say: Say, path: string, token: string, expected: number): Promise<void> {
  const response = await open(say, path, token);
  if (response.ok) {
    void response.body?.cancel();
    say("alarm", `${response.status}: the stream opened. The protection failed.`);
    return;
  }
  const answer = `${response.status}: ${reasonOf(await response.text()) || "no reason given"}`;
  if (response.status === expected) say("answer", answer);
  else say("alarm", `${answer}. Expected ${expected}, so this proves nothing.`);
}

export const ATTACKS: Attack[] = [
  {
    name: "Open another patient's chart",
    how: "Anna's own valid token, but the address of patient 2.",
    run: async (say) => knock(say, "patients/2", await issue("patient"), 403),
  },
  {
    name: "Listen to all patients",
    how: "The doctor's token and the stream of the whole table.",
    run: async (say) => knock(say, "patients/all", await issue("doctor"), 403),
  },
  {
    name: "Go around the chart",
    how: "The receptionist asks for a doctor's note directly, by its table.",
    run: async (say) => knock(say, "notes/1", await issue("receptionist"), 403),
  },
  {
    name: "Forge a token",
    how: "Anna's token with the name changed to “doctor”. The signature no longer fits.",
    run: async (say) => knock(say, "patients/1", forge(await issue("patient"), "doctor"), 401),
  },
  {
    name: "Steal a token",
    how: `The doctor's real token, ${STOLEN_SECONDS} seconds before it expires. Until then it works.`,
    async run(say) {
      const token = await issue("doctor", STOLEN_SECONDS);
      const patience = AbortSignal.timeout(PATIENCE_MS);
      const response = await open(say, "patients/1", token, patience);
      if (!response.ok || !response.body) {
        say("alarm", `${response.status}: the stream did not open, so this proves nothing.`);
        return;
      }
      const read = createFrameReader();
      const reader = response.body.getReader();
      let reason = "";
      try {
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          for (const frame of read(value)) {
            if (frame.event === "error") reason = reasonOf(frame.data);
            say(frame.event === "error" ? "answer" : "note", summarize(frame).title);
          }
        }
      } catch (error) {
        if (!patience.aborted) throw error;
        say("alarm", "The stream outlived its token. The protection failed.");
        return;
      }
      if (reason !== "auth_revoked") {
        say("alarm", `The stream ended with ${reason || "no reason"}. Expected auth_revoked, so this proves nothing.`);
        return;
      }
      await knock(say, "patients/1", token, 401);
    },
  },
  {
    name: "Break the permission check",
    how: "For 30 seconds Django cannot answer who may see what. Nobody new gets in, and the open charts close.",
    async run(say, onDemo) {
      onDemo(await setDemo({ outage: true }));
      say("note", "The permission check is down.");
      await knock(say, "patients/1", await issue("patient"), 503);
      say("note", "Watch the charts above: after four failed checks Walera closes them, within 20 seconds.");
    },
  },
];
