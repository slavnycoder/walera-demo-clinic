import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from "react";
import type { Status } from "@walera/client";
import { issue, write, type Column, type User } from "./api.ts";
import type { Chart } from "./chart.ts";
import { readable, size, summarize, type Summary } from "./frames.ts";
import { count, current, sentTables, type Printed } from "./tape.ts";

const TAPE_LINES = 7;

export interface Person {
  user: User;
  title: string;
  name: string;
  writes: { column: Column; label: string }[];
}

export function Panel({ person, chart, needle }: { person: Person; chart: Chart; needle: string }) {
  const { status, frames } = chart;
  const received = current(frames);
  const matches = useMemo(() => count(frames, needle), [frames, needle]);
  return (
    <section className={`panel ${status.state}`} aria-label={person.title}>
      <header>
        <h2>{person.title}</h2>
        <span className="status">{describe(status)}</span>
        <p>{person.name}</p>
        {needle.trim() && (
          <p className={`matches ${matches ? "found" : ""}`}>
            {matches ? `Found ${matches} ×` : received.length ? "Not in the data" : "Nothing received yet"}
          </p>
        )}
      </header>
      <ChartView chart={chart} />
      {status.state !== "stopped" && person.writes.map(({ column, label }) => (
        <WriteForm key={column} user={person.user} column={column} label={label} live={status.state === "live"} />
      ))}
      <TapeView frames={frames} received={received} />
      <Curl user={person.user} />
    </section>
  );
}

function describe({ state, reason, httpStatus }: Status): string {
  if (state === "stopped") return `refused: ${httpStatus ?? reason}`;
  const why = httpStatus ?? reason;
  return why ? `${state}: ${why}` : state;
}

function ChartView({ chart: { status, tables, frames } }: { chart: Chart }) {
  const patient = tables.patients.get("1");
  if (!patient) {
    return <p className="nothing">{status.state === "stopped" ? "Refused: nothing is sent." : "Connecting…"}</p>;
  }
  // A table that was not sent is told by the data, not by who is looking.
  const sent = sentTables(frames);
  const [vitals] = tables.vitals.values();
  const list = (table: "prescriptions" | "notes" | "invoices", rows: ReactNode[]) =>
    !sent.has(table) ? <NotSent /> : rows.length ? <ul>{rows}</ul> : "none";
  return (
    <dl>
      <Field label="Name">{patient.name}</Field>
      <Field label="Room">{patient.room}</Field>
      <Field label="Diagnosis">{patient.diagnosis ?? <NotSent />}</Field>
      <Field label="Insurance no.">{patient.insurance_no ?? <NotSent />}</Field>
      <Field label="Monitor">
        {sent.has("vitals") && vitals
          ? <span className="vitals"><b>{vitals.pulse}</b> bpm <b>{vitals.spo2}</b> % <b>{vitals.systolic}/{vitals.diastolic}</b></span>
          : <NotSent />}
      </Field>
      <Field label="Prescriptions">
        {list("prescriptions", [...tables.prescriptions.values()].map(({ id, drug, dose, given }) => (
          <li key={id}>{drug}, {dose}{given && ", given"}</li>
        )))}
      </Field>
      <Field label="Doctors' notes">
        {list("notes", [...tables.notes.values()].map(({ id, author, text }) => <li key={id}>{text} <i>{author}</i></li>))}
      </Field>
      <Field label="Invoices">
        {list("invoices", [...tables.invoices.values()].map(({ id, title, amount, paid }) => (
          <li key={id}>{title}: € {amount}, {paid ? "paid" : "open"}</li>
        )))}
      </Field>
    </dl>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return <div><dt>{label}</dt><dd>{children}</dd></div>;
}

const NotSent = () => <span className="not-sent">not sent</span>;

/** Stays on the page while the chart reconnects, or half a note would be lost. */
function WriteForm({ user, column, label, live }: { user: User; column: Column; label: string; live: boolean }) {
  const [value, setValue] = useState("");
  const [error, setError] = useState("");
  const [sending, setSending] = useState(false);
  async function save(event: FormEvent) {
    event.preventDefault();
    setSending(true);
    try {
      await write(user, column, value);
      setValue("");
      setError("");
    } catch (reason) {
      setError((reason as Error).message);
    }
    setSending(false);
  }
  return (
    <form onSubmit={save}>
      <input aria-label={label} placeholder={label} value={value} maxLength={200} required disabled={!live}
        onChange={(event) => setValue(event.target.value)} />
      <button disabled={!live || sending}>Save</button>
      {error && <p role="alert">{error}</p>}
    </form>
  );
}

function TapeView({ frames, received }: { frames: readonly Printed[]; received: readonly Printed[] }) {
  const [held, setHeld] = useState<{ id: number; lines: readonly Printed[] }>();
  if (held && !frames.length) setHeld(undefined); // a new tape: the tab was hidden

  const [start] = received;
  const lines = held?.lines
    ?? (received.length > TAPE_LINES ? [start!, ...frames.slice(1 - TAPE_LINES)] : frames.slice(-TAPE_LINES));
  // The answer that opened the stream stands before the snapshot and belongs to it.
  const answer = frames.at(-received.length - 1);
  const since = (answer?.event === "HTTP 200" ? answer : start)?.id ?? 0;
  const past = held && held.id < since;
  return (
    <div className="tape">
      <h3>
        Received on {past ? "an earlier" : "this"} connection {held && <em>list held</em>}
        {!past && <span>{size(received.reduce((sum, { bytes }) => sum + bytes, 0))}</span>}
      </h3>
      <ol>
        {lines.toReversed().map((frame) => {
          const { title, rows }: Summary = frame.event.startsWith("HTTP ") ? { title: frame.event } : summarize(frame);
          const tables = rows && Object.entries(rows).map(([table, n]) => `${table} ${n}`).join(", ");
          const refusal = frame.event === "error" || /^HTTP [45]/.test(frame.event);
          return (
            <li key={frame.id} className={`${refusal ? "refusal" : ""} ${frame.id < since ? "earlier" : ""}`}>
              <details open={held?.id === frame.id} onToggle={({ currentTarget: details }) => {
                if (details.open) details.closest("ol")!.scrollTop = details.offsetTop;
              }}>
                <summary onClick={(event) => {
                  event.preventDefault(); // React opens it, one at a time
                  setHeld(held?.id === frame.id ? undefined : { id: frame.id, lines });
                }}><b>{title}</b> <span>{tables}</span></summary>
                <pre>{readable(frame.data)}</pre>
              </details>
            </li>
          );
        })}
      </ol>
    </div>
  );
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
    <div className="curl">
      <button type="button" onClick={make}>{made?.label ?? "Copy as curl"}</button>
      {made && <input readOnly aria-label="curl command" value={made.command} onFocus={(event) => event.target.select()} />}
      {error && <p role="alert">{error}</p>}
    </div>
  );
}
