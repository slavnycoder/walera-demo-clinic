import { useEffect, useState } from "react";
import { issue, type User } from "./api.ts";
import type { Frame } from "./frames.ts";
import { PEOPLE, type Records } from "./RecordTable.tsx";
import { isStart } from "./tape.ts";

/** What one of them received, as text that stands still. */
export function Received({ records }: { records: Records }) {
  const [view, setView] = useState<{ user: User; title: string; begun: boolean; text: string }>();
  function show(user: User, name: string) {
    const { frames } = records[user].received;
    const title = `${name}, as of ${new Date().toLocaleTimeString("en-GB")}`;
    setView({ user, title, begun: frames.some(isStart), text: print(frames) });
  }
  return (
    <section aria-labelledby="trust">
      <h2 id="trust">Don't trust the page?</h2>
      <p>Look at the data that one of them received.</p>
      <div className="names">
        {PEOPLE.map(({ user, name }) => (
          <button key={user} type="button" className="link" onClick={() => show(user, name)}>{name}</button>
        ))}
      </div>
      {view && (
        <>
          <h3>{view.title}</h3>
          {view.begun && <p>Everything since the record was last sent whole, or refused.</p>}
          <pre tabIndex={0} aria-label="Received text">{view.text}</pre>
          <div className="names">
            <Curl key={view.user} user={view.user} />
            <button type="button" className="link" onClick={() => setView(undefined)}>Close</button>
          </div>
        </>
      )}
    </section>
  );
}

function print(frames: readonly Frame[]): string {
  const text = frames.map(({ event, data }) => `${event}\n${indent(data)}`).join("\n\n");
  if (frames[0]?.event === "initial_data") return text;
  return text ? `No data came. The server answered:\n\n${text}` : "No data and no answer yet.";
}

function indent(data: string): string {
  try {
    return JSON.stringify(JSON.parse(data), null, 2);
  } catch {
    return data;
  }
}

const TOKEN_MINUTES = 10;

/** The same request without this page, for those who do not believe it. */
function Curl({ user }: { user: User }) {
  const [made, setMade] = useState<{ command: string; label: string }>();
  const [error, setError] = useState("");
  useEffect(() => {
    if (!made) return;
    const timer = setTimeout(() => setMade(undefined), TOKEN_MINUTES * 60_000);
    return () => clearTimeout(timer);
  }, [made]);

  async function make() {
    try {
      const token = await issue(user, TOKEN_MINUTES * 60);
      const command = `curl -N -H 'Authorization: Bearer ${token}' ${location.origin}/sse/v1/patients/1`;
      const label = await navigator.clipboard.writeText(command)
        .then(() => `Copied, valid for ${TOKEN_MINUTES} minutes`, () => "Copy it from the field");
      setMade({ command, label });
      setError("");
    } catch (reason) {
      setError((reason as Error).message);
    }
  }
  return (
    <>
      <button type="button" className="link" onClick={make}>{made?.label ?? "Copy as curl"}</button>
      {made && <input readOnly aria-label="curl command" value={made.command} onFocus={(event) => event.target.select()} />}
      {error && <p role="alert">{error}</p>}
    </>
  );
}
