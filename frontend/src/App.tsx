import { useEffect, useState } from "react";
import { getDemo, setDemo as send, type Change, type Demo } from "./api.ts";
import { ATTACKS, BREAK, type Attack, type Outcome } from "./attacks.ts";
import { Button } from "./Button.tsx";
import { Received } from "./Received.tsx";
import { useRecord, useVisible } from "./record.ts";
import { RecordTable } from "./RecordTable.tsx";

export function App() {
  const [demo, setDemo] = useState<Demo>();
  const [retry, setRetry] = useState(0);
  const [running, setRunning] = useState(false);
  const [outcomes, setOutcomes] = useState<Record<string, Outcome>>({});
  const [error, setError] = useState("");
  const [sending, setSending] = useState(false); // two quick clicks must reach the server in order
  const outage = demo?.outage ?? 0;
  const down = outage > 0;
  const visible = useVisible();
  const records = {
    doctor: useRecord("doctor", visible, down, retry),
    receptionist: useRecord("receptionist", visible, down, retry),
    patient: useRecord("patient", visible, down, retry),
    outsider: useRecord("outsider", visible, down, retry),
  };

  const fail = (reason: unknown) => setError((reason as Error).message);
  const load = async () => {
    setDemo(await getDemo());
    setError("");
  };
  useEffect(() => {
    if (visible) load().catch(fail);
  }, [visible, records.doctor.status.state, records.patient.status.state]); // another tab may have changed the rights

  useEffect(() => {
    if (!demo?.outage) return;
    const timer = setTimeout(() => setDemo({ ...demo, outage: demo.outage - 1 }), 1000);
    return () => clearTimeout(timer);
  }, [demo]);

  async function flip(change: Change) {
    setSending(true);
    try {
      setDemo(await send(change));
      setError("");
    } catch (reason) {
      await load().catch(() => {}); // the server may have done it all the same
      fail(reason);
    }
    if (change.care || change.reset) setRetry((n) => n + 1); // a refused client does not try again by itself
    setSending(false);
  }

  async function attack({ name, run }: Attack) {
    const say = (outcome: Outcome) => setOutcomes((all) => ({ ...all, [name]: outcome }));
    setRunning(true);
    say({ verdict: "Asking", proof: "" });
    try {
      say(await run(say, setDemo));
    } catch (reason) {
      say({ verdict: "No answer, this proves nothing", proof: (reason as Error).message, alarm: true });
    }
    setRunning(false);
  }

  return (
    <main>
      <h1>Four people open the same patient record</h1>
      <p className="lead">Each gets only their part. The rest is not hidden on this page: Walera, the server that feeds it, does not send it to that person.</p>
      <div className="scroll">
        <RecordTable records={records} demo={demo} busy={sending || running} flip={flip} />
      </div>
      {error && <p role="alert" className="error">{error}</p>}
      <div className="below">
        <Received records={records} />
        <section aria-labelledby="attacks">
          <h2 id="attacks">Try to get what isn't yours</h2>
          <ul className="tries">
            {ATTACKS.map((each) => {
              const outcome = outcomes[each.name];
              const breaking = down && each === BREAK;
              const verdict = down ? outcome?.verdict : outcome?.verdict.replace("gets in", "got in"); // the outage is over
              return (
                <li key={each.name}>
                  <div>
                    <Button className="link" off={sending || running || down} onClick={() => attack(each)}>{each.name}</Button>
                    <small>{outcome?.proof}</small>
                  </div>
                  <div className={outcome?.alarm ? "verdict alarm" : "verdict"}>
                    <span role="status">{verdict ?? (breaking && "The check is down")}</span>
                    {breaking && <small>{outage} s left</small>}
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      </div>
    </main>
  );
}
