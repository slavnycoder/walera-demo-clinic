/** Reads the event stream of Walera. No DOM, no clock. */

export interface Frame {
  event: string;
  data: string;
}

/** Give it the chunks as they come, wherever they are cut; it returns the frames they complete. */
export function createFrameReader(): (chunk: Uint8Array) => Frame[] {
  const decoder = new TextDecoder(); // keeps half a character until the rest comes
  let line = "";
  let frame: Frame = { event: "", data: "" };
  return (chunk) => {
    const complete: Frame[] = [];
    const lines = decoder.decode(chunk, { stream: true }).split("\n");
    lines[0] = line + lines[0];
    line = lines.pop()!;
    for (const text of lines) {
      if (text.startsWith("event: ")) frame.event = text.slice(7);
      else if (text.startsWith("data: ")) frame.data = text.slice(6);
      else if (text === "") {
        if (frame.event) complete.push(frame); // not a heartbeat, not "retry"
        frame = { event: "", data: "" };
      }
    }
    return complete;
  };
}
