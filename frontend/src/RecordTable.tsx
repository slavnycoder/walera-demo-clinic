import type { ReactNode } from "react";
import type { Change, Demo, User } from "./api.ts";
import { Button } from "./Button.tsx";
import type { PatientRecord } from "./record.ts";

export const PEOPLE: { user: User; name: string }[] = [
  { user: "doctor", name: "Dr. Lindt" },
  { user: "receptionist", name: "Front desk" },
  { user: "patient", name: "Anna" },
  { user: "outsider", name: "Dr. Sommer" },
];

export type Records = Record<User, PatientRecord>;

const FIELDS = ["Room", "Diagnosis", "Pulse", "Doctor's notes", "Insurance no.", "Invoices"];

/** What stands in each of FIELDS. Undefined was not sent: told by the data, not by who is looking. */
function read({ tables, received }: PatientRecord): ReactNode[] {
  const patient = tables.patients.get("1");
  const rows = <Row,>(table: "vitals" | "notes" | "invoices", found: Iterable<Row>, show: (rows: Row[]) => ReactNode) => {
    const all = [...found];
    return received.tables.has(table) ? (all.length ? show(all) : "none") : undefined;
  };
  return [
    patient?.room,
    patient?.diagnosis,
    rows("vitals", tables.vitals.values(), ([vitals]) => `${vitals!.pulse} bpm`),
    rows("notes", tables.notes.values(), (notes) => notes.map(({ id, text }) => <p key={id}>{text}</p>)),
    patient?.insurance_no,
    rows("invoices", tables.invoices.values(), (all) => `€ ${all.reduce((sum, { amount }) => sum + Number(amount), 0).toFixed(2)}`),
  ];
}

interface Props {
  records: Records;
  demo: Demo | undefined;
  busy: boolean;
  attacking: boolean;
  flip(change: Change): void;
}

export function RecordTable({ records, demo, busy, attacking, flip }: Props) {
  const about: Record<User, string | undefined> = {
    doctor: demo && (demo.care ? "treats Anna" : "no longer treats Anna"),
    receptionist: "does the billing",
    patient: "the patient",
    outsider: "works on another ward",
  };
  const columns = PEOPLE.map(({ user, name }) => {
    const record = records[user];
    return { user, name, state: record.status.state, here: record.tables.patients.has("1"), values: read(record) };
  });
  const told = records.patient.tables.patients.get("1")?.diagnosis !== undefined;
  const common = { demo, busy, attacking, flip };
  const switches: Partial<Record<User, ReactNode>> = {
    doctor: (
      <Switch {...common} name="care" state={records.doctor.status.state} shown
        off="Take off the case" on="Put back on the case" />
    ),
    patient: (
      <Switch {...common} name="consent" state={records.patient.status.state} shown={told}
        off="Hide the diagnosis" on="Show her the diagnosis" />
    ),
  };
  return (
    <table aria-label="The record of Anna Weber, as each of the four receives it">
      <thead>
        <tr>
          <td />
          {columns.map(({ user, name, state }) => (
            <th key={user} scope="col" className={user}>
              {name}
              <small>{about[user]}</small>
              <small role="status">{state === "stale" && "Reconnecting, values are old"}</small>
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {FIELDS.map((field, row) => (
          <tr key={field}>
            <th scope="row">{field}</th>
            {columns.map(({ user, state, here, values }) => here ? (
              <td key={user} className={`${user} ${state}`}>
                {values[row] === undefined ? <div className="blocked"><b>not sent</b></div> : <div className="entry">{values[row]}</div>}
              </td>
            ) : row === 0 && (
              <td key={user} className={`${user} whole`} rowSpan={FIELDS.length}>
                {state === "stopped" ? <><b className="stamp">Refused</b><p>Nothing is sent.</p></> : "Connecting"}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
      <tfoot>
        <tr>
          <td>
            <Button className="act" off={!demo || busy || attacking} onClick={() => flip({ reset: true })}>Reset the demo</Button>
          </td>
          {columns.map(({ user }) => <td key={user} className={user}>{switches[user]}</td>)}
        </tr>
      </tfoot>
    </table>
  );
}

interface SwitchProps extends Omit<Props, "records"> {
  name: "care" | "consent";
  state: PatientRecord["status"]["state"];
  /** Whether a live column shows what this right opens. */
  shown: boolean;
  off: string;
  on: string;
}

/** Off until the column shows what was decided. */
function Switch({ demo, busy, attacking, flip, name, state, shown, off, on }: SwitchProps) {
  const down = !!demo?.outage;
  const waiting = !!demo && state !== "stopped" && !(state === "live" && shown === demo[name]);
  return (
    <>
      <Button className="act" off={!demo || busy || attacking || down || waiting}
        onClick={() => flip({ [name]: !demo![name] })}>{demo?.[name] ? off : on}</Button>
      <p role="status">
        {down ? "Not while the permission check is down"
          : waiting ? (state === "live" ? "Walera checks the rights again within 6 seconds" : "Waiting for Walera to answer")
          : attacking && <span className="late">Not while an attack is running</span>}
      </p>
    </>
  );
}
