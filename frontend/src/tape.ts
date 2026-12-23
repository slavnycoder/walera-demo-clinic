/** Records what one person's connections receive, before anything on the page looks at it. */
import { createFrameReader, type Frame } from "./frames.ts";

const KEEP = 200;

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

const isOpening = ({ event }: Frame) => event.startsWith("HTTP ");

/** The frames since the last attempt to connect, its answer included. */
export function current(frames: readonly Printed[]): readonly Printed[] {
  return frames.slice(Math.max(0, frames.findLastIndex(isOpening)));
}

/** The newest frames, and always the opening and the snapshot of the connection they belong to. */
export function keep(frames: readonly Printed[], fresh: readonly Printed[]): readonly Printed[] {
  const all = [...frames, ...fresh];
  const newest = all.slice(-KEEP);
  const head = current(all).filter((frame) => isOpening(frame) || frame.event === "initial_data");
  return [...head.filter((frame) => !newest.includes(frame)), ...newest];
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
  // Both sides in the spelling of JSON.stringify, or "\u00e9" would hide an "é".
  const needle = JSON.stringify(text.trim()).slice(1, -1).toLowerCase();
  if (!needle) return 0;
  return current(frames).reduce((sum, { data }) => sum + respell(data).toLowerCase().split(needle).length - 1, 0);
}

function respell(data: string): string {
  try {
    return JSON.stringify(JSON.parse(data));
  } catch {
    return data;
  }
}

/** Tables of the current snapshot. One that is missing was not sent, one with no rows is empty. */
export function sentTables(frames: readonly Printed[]): Set<string> {
  const snapshot = current(frames).find(({ event }) => event === "initial_data");
  return new Set(snapshot ? Object.keys(JSON.parse(snapshot.data)) : []);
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
