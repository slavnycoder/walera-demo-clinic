/** Records what one person's connections receive, before anything on the page looks at it. */
import { createFrameReader, readable, type Frame } from "./frames.ts";

const KEEP = 20; // enough to fill the tape on the screen

export interface Printed extends Frame {
  id: number;
}

export interface Tape {
  /** For the client's `fetch` option. */
  fetch: typeof fetch;
  subscribe(listener: () => void): () => void;
  /** The same array until something arrives. */
  getFrames(): readonly Printed[];
}

/** Where the client starts anew: until the next snapshot, or a refusal that is final, it keeps the rows it has. */
const isStart = ({ event }: Frame) => event === "initial_data" || /^HTTP 40[0134]/.test(event);

/** What this person has now. Empty before the first snapshot or refusal. */
export function current(frames: readonly Printed[]): readonly Printed[] {
  const start = frames.findLastIndex(isStart);
  return start < 0 ? [] : frames.slice(start);
}

/** Everything of the current connection, or the search would deny what did arrive. The limit is for what came before. */
export function keep(frames: readonly Printed[], fresh: readonly Printed[]): readonly Printed[] {
  const all = [...frames, ...fresh];
  return all.slice(-Math.max(KEEP, current(all).length));
}

export function createTape(): Tape {
  let frames: readonly Printed[] = [];
  let printed = 0;
  const listeners = new Set<() => void>();
  const print = (fresh: Frame[]) => {
    if (fresh.length === 0) return;
    frames = keep(frames, fresh.map((frame) => ({ ...frame, id: ++printed })));
    for (const listener of listeners) listener();
  };
  return {
    async fetch(...request) {
      const response = await fetch(...request);
      if (!response.body || !response.headers.get("content-type")?.startsWith("text/event-stream")) {
        const data = await response.clone().text();
        const reason = reasonOf(data);
        print([{ event: `HTTP ${response.status}${reason && `: ${reason}`}`, data, bytes: data.length }]);
        return response;
      }
      print([{ event: `HTTP ${response.status}`, data: "{}", bytes: 0 }]);
      const read = createFrameReader();
      // Not tee(): that would keep the connection open after the client has let go of it.
      const tap = new TransformStream<Uint8Array<ArrayBuffer>, Uint8Array<ArrayBuffer>>({
        transform(chunk, controller) {
          controller.enqueue(chunk);
          print(read(chunk));
        },
      });
      return new Response(response.body.pipeThrough(tap), response);
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    getFrames: () => frames,
  };
}

/** How often the text occurs in what the current connection received, names of columns included. */
export function count(frames: readonly Printed[], text: string): number {
  const typed = text.trim();
  if (!typed) return 0;
  // As typed for JSON copied from the tape, escaped for plain text with quotes or line breaks.
  const needles = [typed, JSON.stringify(typed).slice(1, -1)].map(fold);
  return current(frames).reduce((sum, { data }) => {
    const spellings = [respell(data), readable(data)].map(fold);
    return sum + Math.max(...spellings.flatMap((all) => needles.map((needle) => all.split(needle).length - 1)));
  }, 0);
}

const fold = (text: string) => text.normalize().toLowerCase();

/** In the spelling of JSON.stringify, or "\u00e9" would hide an "é". */
function respell(data: string): string {
  try {
    return JSON.stringify(JSON.parse(data));
  } catch {
    return data;
  }
}

/** Tables of the current snapshot. One that is missing was not sent, one with no rows is empty. */
export function sentTables(frames: readonly Printed[]): Set<string> {
  const [start] = current(frames);
  return new Set(start?.event === "initial_data" ? Object.keys(JSON.parse(start.data)) : []);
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
