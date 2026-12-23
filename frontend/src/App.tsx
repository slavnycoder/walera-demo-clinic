import { useEffect, useRef, useState } from "react";
import { getDemo, setDemo as send, type Demo } from "./api.ts";
import { ATTACKS, type Attack, type Line } from "./attacks.ts";
import { useChart, useVisible } from "./chart.ts";
import { Panel, type Person } from "./Panel.tsx";

const DOCTOR: Person = {
  user: "doctor", title: "Doctor", name: "Dr. Maria Lindt, treats this patient",
  writes: [{ column: "patients.diagnosis", label: "New diagnosis" }, { column: "notes.text", label: "New note" }],
};
const RECEPTIONIST: Person = {
  user: "receptionist", title: "Receptionist", name: "Paul Brandt, front desk",
  writes: [{ column: "patients.room", label: "Move to room" }],
};
const PATIENT: Person = { user: "patient", title: "Patient", name: "Anna Weber, her own chart", writes: [] };
const OUTSIDER: Person = {
  user: "outsider", title: "Doctor, another ward", name: "Dr. Erik Sommer, signed in, not on this case", writes: [],
};

export function App() {
  const [demo, setDemo] = useState<Demo>();
  const [retry, setRetry] = useState(0);
  const [needle, setNeedle] = useState("");
  const [running, setRunning] = useState<Attack>();
  const [lines, setLines] = useState<Line[]>([]);
  const [error, setError] = useState("");
  const [sending, setSending] = useState(false); // two quick clicks must reach the server in order
  const log = useRef<HTMLDivElement>(null);
  const visible = useVisible();
  const doctor = useChart("doctor", visible, retry);
  const receptionist = useChart("receptionist", visible, retry);
  const patient = useChart("patient", visible, retry);
  const outsider = useChart("outsider", visible, retry);

  const fail = (reason: unknown) => setError((reason as Error).message);
  const load = async () => {
    setDemo(await getDemo());
    setError("");
  };
  useEffect(() => {
    if (visible) load().catch(fail); // another tab may have changed it
  }, [visible]);

  const outage = demo?.outage ?? 0;
  useEffect(() => {
    if (!demo?.outage) return;
    const timer = setTimeout(() => {
      setDemo({ ...demo, outage: demo.outage - 1 });
      if (demo.outage === 1) setRetry((n) => n + 1);
    }, 1000);
    return () => clearTimeout(timer);
  }, [demo]);

  useEffect(() => {
    log.current!.scrollTop = log.current!.scrollHeight; // the verdict comes last
  }, [lines]);

  async function flip(change: Parameters<typeof send>[0]) {
    if (!demo) return;
    const { reset, outage: _, ...boxes } = change;
    setDemo({ ...demo, ...boxes }); // the box must not jump back until the answer comes
    setSending(true);
    try {
      setDemo(await send(change));
      setError("");
    } catch (reason) {
      await load().catch(() => setDemo(demo)); // the server may have done it all the same
      fail(reason);
    }
    if (change.care || reset) setRetry((n) => n + 1); // a refused client does not try again by itself
    setSending(false);
  }

  async function attack(next: Attack) {
    const say = (kind: Line["kind"], text: string) => setLines((all) => [...all, { kind, text }]);
    setRunning(next);
    setLines([]);
    try {
      await next.run(say, setDemo);
    } catch (reason) {
      say("alarm", `${(reason as Error).message}. Try again.`);
    }
    setRunning(undefined);
  }

  const secrets = [
    ["Diagnosis", doctor.tables.patients.get("1")?.diagnosis],
    ["Insurance no.", receptionist.tables.patients.get("1")?.insurance_no],
    ["Doctor's note", [...doctor.tables.notes.values()].at(-1)?.text],
  ] as const;

  return (
    <>
      <header className="desk">
        <h1>One chart, four people</h1>
        <p>Each column is a stream of its own with a token of its own. What a person may not see is not hidden here: it never arrives.</p>
        <div className="switches">
          <label>
            <input type="checkbox" checked={demo?.care ?? true} disabled={!demo || sending || outage > 0}
              onChange={(event) => flip({ care: event.target.checked })} />
            Doctor on the case
          </label>
          <label>
            <input type="checkbox" checked={demo?.consent ?? false} disabled={!demo || sending || outage > 0}
              onChange={(event) => flip({ consent: event.target.checked })} />
            Diagnosis open to the patient
          </label>
          <button type="button" disabled={!demo || sending} onClick={() => flip({ reset: true })}>Reset</button>
          {error && <span role="alert">{error}</span>}
        </div>
        <div className="search">
          <input type="search" aria-label="Find in received data" placeholder="Find in received data" value={needle}
            onChange={(event) => setNeedle(event.target.value)} />
          {secrets.map(([label, value]) => (
            <button key={label} type="button" disabled={!value} onClick={() => setNeedle(value!)}>{label}</button>
          ))}
        </div>
      </header>

      <main>
        <Panel person={DOCTOR} chart={doctor} needle={needle} />
        <Panel person={RECEPTIONIST} chart={receptionist} needle={needle} />
        <Panel person={PATIENT} chart={patient} needle={needle} />
        <Panel person={OUTSIDER} chart={outsider} needle={needle} />
      </main>

      <section className="attacks" aria-label="Try to break in">
        <h2>Try to break in</h2>
        <ol>
          {ATTACKS.map((each) => (
            <li key={each.name}>
              <button type="button" disabled={!!running || outage > 0} onClick={() => attack(each)}>{each.name}</button>
              <p>{each.how}</p>
            </li>
          ))}
        </ol>
        <div ref={log} role="log" aria-label="What happened">
          {outage > 0 && <p className="alarm">Permission check down, {outage} s left</p>}
          {lines.map(({ kind, text }, index) => <p key={index} className={kind}>{text}</p>)}
          {lines.length === 0 && !outage && <p className="note">Real requests, real answers. Pick one.</p>}
        </div>
      </section>
    </>
  );
}
