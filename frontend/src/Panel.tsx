import { useMemo, useState, type FormEvent, type ReactNode } from "react";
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
  const matches = useMemo(() => count(frames, needle), [frames, needle]);
  return (
    <section className={`panel ${status.state}`} aria-label={person.title}>
      <header>
        <h2>{person.title}</h2>
        <span className="status">{describe(status)}</span>
        <p>{person.name}</p>
        {needle.trim() && (
          <p className={`matches ${matches ? "found" : ""}`}>{matches ? `Found ${matches} ×` : "Not in the data"}</p>
        )}
      </header>
      <ChartView chart={chart} />
      {status.state === "live" && person.writes.map(({ column, label }) => (
        <WriteForm key={column} user={person.user} column={column} label={label} />
      ))}
      <TapeView frames={frames} />
      <Curl user={person.user} />
    </section>
  );
}

function describe({ state, reason, httpStatus }: Status): string {
  if (state === "live") return "live";
  if (state === "stopped") return `refused: ${httpStatus ?? reason}`;
  const why = httpStatus ?? reason;
  return why ? `${state}: ${why}` : state;
}

function ChartView({ chart: { status, tables, frames } }: { chart: Chart }) {
  const patient = tables.patients.get("1");
  if (!patient) {
    return <p className="nothing">{status.state === "stopped" ? "Nothing was sent." : "Connecting…"}</p>;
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

function WriteForm({ user, column, label }: { user: User; column: Column; label: string }) {
  const [value, setValue] = useState("");
  const [error, setError] = useState("");
  async function save(event: FormEvent) {
    event.preventDefault();
    try {
      await write(user, column, value);
      setValue("");
      setError("");
    } catch (reason) {
      setError((reason as Error).message);
    }
  }
  return (
    <form onSubmit={save}>
      <input aria-label={label} placeholder={label} value={value} maxLength={200} required
        onChange={(event) => setValue(event.target.value)} />
      <button>Save</button>
      {error && <p role="alert">{error}</p>}
    </form>
  );
}

function TapeView({ frames }: { frames: readonly Printed[] }) {
  const received = current(frames).reduce((sum, { bytes }) => sum + bytes, 0);
  return (
    <div className="tape">
      <h3>Received <span>{size(received)}</span></h3>
      <ol>
        {frames.slice(-TAPE_LINES).reverse().map((frame) => {
          const { title, rows }: Summary = frame.event.startsWith("HTTP ") ? { title: frame.event } : summarize(frame);
          const tables = rows && Object.entries(rows).map(([table, n]) => `${table} ${n}`).join(", ");
          return (
            <li key={frame.id} className={frame.event === "error" || /^HTTP [45]/.test(frame.event) ? "refusal" : ""}>
              <details>
                <summary><b>{title}</b> <span>{tables}</span></summary>
                <pre>{readable(frame.data)}</pre>
              </details>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

/** The same request without this page, for those who do not believe it. */
function Curl({ user }: { user: User }) {
  const [command, setCommand] = useState("");
  async function make() {
    const text = `curl -N -H 'Authorization: Bearer ${await issue(user)}' ${location.origin}/sse/v1/patients/1`;
    setCommand(text);
    await navigator.clipboard?.writeText(text).catch(() => {}); // it can be copied by hand as well
  }
  return (
    <div className="curl">
      <button type="button" onClick={make}>{command ? "Copied, valid for 10 minutes" : "Copy as curl"}</button>
      {command && <input readOnly aria-label="curl command" value={command} onFocus={(event) => event.target.select()} />}
    </div>
  );
}
