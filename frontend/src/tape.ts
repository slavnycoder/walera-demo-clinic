/** Records what one person's connections receive, before anything on the page looks at it. */
import { createFrameReader, type Frame } from "./frames.ts";

export interface Received {
  /** Everything of the current connection. */
  frames: readonly Frame[];
  /** Tables of the last snapshot. One that is missing was not sent, one with no rows is empty. */
  tables: ReadonlySet<string>;
}

export interface Tape {
  /** For the client's `fetch` option. */
  fetch: typeof fetch;
  subscribe(listener: () => void): () => void;
  /** The same object until something arrives. */
  getReceived(): Received;
}

export const NOTHING: Received = { frames: [], tables: new Set() };

/** Where the client starts anew: until the next snapshot, or a refusal that is final, it keeps the rows it has. */
const isStart = ({ event }: Frame) => event === "initial_data" || /^HTTP 40[0134]/.test(event);

/** What this person has now. Empty before the first snapshot or refusal. */
export function current(frames: readonly Frame[]): readonly Frame[] {
  const start = frames.findLastIndex(isStart);
  return start < 0 ? [] : frames.slice(start);
}

export function createTape(): Tape {
  let received = NOTHING;
  const listeners = new Set<() => void>();
  const record = (fresh: Frame[]) => {
    if (fresh.length === 0) return;
    const snapshot = fresh.findLast(({ event }) => event === "initial_data");
    received = {
      frames: current([...received.frames, ...fresh]),
      tables: snapshot ? new Set(Object.keys(JSON.parse(snapshot.data))) : received.tables,
    };
    for (const listener of listeners) listener();
  };
  return {
    async fetch(...request) {
      const response = await fetch(...request);
      if (!response.body || !response.headers.get("content-type")?.startsWith("text/event-stream")) {
        const data = await response.clone().text();
        const reason = reasonOf(data);
        record([{ event: `HTTP ${response.status}${reason && `: ${reason}`}`, data }]);
        return response;
      }
      const read = createFrameReader();
      // Not tee(): that would keep the connection open after the client has let go of it.
      const tap = new TransformStream<Uint8Array<ArrayBuffer>, Uint8Array<ArrayBuffer>>({
        transform(chunk, controller) {
          controller.enqueue(chunk);
          record(read(chunk));
        },
      });
      return new Response(response.body.pipeThrough(tap), response);
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    getReceived: () => received,
  };
}

/** Why a request was refused, in the words of Django or Walera. */
export function reasonOf(body: string): string {
  try {
    const { detail, reason, error } = JSON.parse(body);
    return detail?.[0]?.msg ?? reason ?? error ?? "";
  } catch {
    return "";
  }
}
