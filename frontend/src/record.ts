/** The record of patient 1 as one person receives it: a Walera connection and a tape of its frames. */
import { useEffect, useState, useSyncExternalStore } from "react";
import { createStore, type Store, type StoreSnapshot } from "@walera/client";
import { issue, type User } from "./api.ts";
import { createTape, NOTHING, type Received, type Tape } from "./tape.ts";

type Id = number | string; // changes bring a bigint as text, the snapshot as a number

/** Optional: columns that not everybody receives. */
interface Tables {
  patients: { id: Id; room: string; diagnosis?: string; insurance_no?: string };
  vitals: { id: Id; pulse: number };
  notes: { id: Id; text: string };
  invoices: { id: Id; amount: string };
}

export interface PatientRecord extends StoreSnapshot<Tables> {
  received: Received;
}

const TABLES = { patients: {}, vitals: {}, notes: {}, invoices: {} };

const CONNECTING: StoreSnapshot<Tables> = {
  status: { state: "connecting" },
  tables: { patients: new Map(), vitals: new Map(), notes: new Map(), invoices: new Map() },
};
const idle = () => () => {};

/** Holds a connection while `visible`. One that is not live tries again when `down` ends and with a new `retry`. */
export function useRecord(user: User, visible: boolean, down: boolean, retry: number): PatientRecord {
  const [open, setOpen] = useState<{ store: Store<Tables>; tape: Tape }>();

  useEffect(() => {
    if (!visible) return;
    const tape = createTape();
    const store = createStore<Tables>({
      url: location.origin, // Caddy passes /sse on to Walera
      table: "patients",
      pk: 1,
      token: () => issue(user), // a new one for every attempt
      fetch: tape.fetch,
      tables: TABLES,
    });
    setOpen({ store, tape });
    return () => store.close();
  }, [user, visible]);

  useEffect(() => {
    if (open && !down && open.store.status.state !== "live") open.store.refresh();
  }, [down, retry]);

  const snapshot = useSyncExternalStore(open?.store.subscribe ?? idle, open?.store.getSnapshot ?? (() => CONNECTING));
  const received = useSyncExternalStore(open?.tape.subscribe ?? idle, open?.tape.getReceived ?? (() => NOTHING));
  return { ...snapshot, received };
}

const onVisibility = (listener: () => void) => {
  document.addEventListener("visibilitychange", listener);
  return () => document.removeEventListener("visibilitychange", listener);
};

/** A browser opens six connections to one address: a tab nobody looks at must not hold three. */
export const useVisible = () => useSyncExternalStore(onVisibility, () => document.visibilityState === "visible");
