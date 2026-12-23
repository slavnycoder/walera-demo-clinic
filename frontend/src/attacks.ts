/** Six attempts to get what is not yours. Plain requests to the same Walera the table uses. */
import { ask, issue, setDemo, type Demo } from "./api.ts";
import { forge } from "./forge.ts";
import { createFrameReader } from "./frames.ts";
import { reasonOf } from "./tape.ts";

export interface Outcome {
  verdict: string;
  /** The request and the answer. */
  proof: string;
  /** The door opened, or the answer proves nothing. */
  alarm?: true;
}

export interface Attack {
  name: string;
  run(say: (soFar: Outcome) => void, onDemo: (demo: Demo) => void): Promise<Outcome>;
}

const STOLEN_SECONDS = 8;
const PATIENCE_MS = 25_000; // the token's life, two checks of the rights and a reserve

const open = (path: string, token: string, ...signals: AbortSignal[]) =>
  ask(`/sse/v1/${path}`, { headers: { Authorization: `Bearer ${token}` }, cache: "no-store" }, ...signals);

/** The verdict comes from the answer: if the door opens, it says so. */
async function knock(path: string, whose: string, token: string, expected: number): Promise<Outcome> {
  const response = await open(path, token);
  const request = `GET /sse/v1/${path} with ${whose} token`;
  if (response.ok) {
    void response.body?.cancel();
    return { verdict: "It opened. The protection failed.", proof: `${request}: ${response.status}`, alarm: true };
  }
  const proof = `${request}: ${response.status} ${reasonOf(await response.text())}`.trim();
  if (response.status === expected) return { verdict: "Refused", proof };
  return { verdict: "Unexpected answer, this proves nothing", proof, alarm: true };
}

/** For 30 seconds Django cannot answer who may see what. */
export const BREAK: Attack = {
  name: "Break the permission check",
  async run(_, onDemo) {
    onDemo(await setDemo({ outage: true }));
    const outcome = await knock("patients/1", "Anna's", await issue("patient"), 503);
    return outcome.alarm ? outcome : { ...outcome, verdict: "Nobody new gets in" };
  },
};

export const ATTACKS: Attack[] = [
  {
    name: "Open another patient's record",
    run: async () => knock("patients/2", "Anna's", await issue("patient"), 403),
  },
  {
    name: "Listen to all patients at once",
    run: async () => knock("patients/all", "Dr. Lindt's", await issue("doctor"), 403),
  },
  {
    name: "Ask for the doctor's note directly",
    run: async () => knock("notes/1", "the front desk's", await issue("receptionist"), 403),
  },
  {
    name: "Change the name in the token",
    run: async () => knock("patients/1", "Anna's altered", forge(await issue("patient"), "doctor"), 401),
  },
  {
    name: "Use a stolen token",
    async run(say) {
      const expires = Date.now() + STOLEN_SECONDS * 1000;
      const token = await issue("doctor", STOLEN_SECONDS);
      const patience = AbortSignal.timeout(PATIENCE_MS);
      const response = await open("patients/1", token, patience);
      let proof = `GET /sse/v1/patients/1 with Dr. Lindt's token: ${response.status}`;
      if (!response.ok || !response.body) {
        proof = `${proof} ${reasonOf(await response.text())}`.trim();
        if (response.status === 403) return { verdict: "Refused. First put Dr. Lindt back on the case", proof };
        return { verdict: "Unexpected answer, this proves nothing", proof, alarm: true };
      }
      const read = createFrameReader();
      const reader = response.body.getReader();
      let reason = "";
      try {
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          for (const { event, data } of read(value)) {
            if (event === "error") reason = reasonOf(data);
            else if (Date.now() < expires) say({ verdict: `It works, for ${STOLEN_SECONDS} seconds`, proof });
            else say({ verdict: "Expired, the next check is due", proof });
          }
        }
      } catch (error) {
        if (!patience.aborted) throw error;
        return { verdict: "It outlived the token. The protection failed.", proof, alarm: true };
      }
      proof += `, then ${reason || "the end without a reason"}`;
      if (reason !== "auth_revoked") return { verdict: "Unexpected end, this proves nothing", proof, alarm: true };
      const again = await knock("patients/1", "the same", token, 401);
      proof += `\n${again.proof}`;
      return again.alarm ? { ...again, proof } : { verdict: "Cut off when it expired", proof };
    },
  },
  BREAK,
];
