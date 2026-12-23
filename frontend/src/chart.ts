/** The chart of patient 1 as one person receives it: a Walera connection and a tape of its frames. */
import { useEffect, useState, useSyncExternalStore } from "react";
import { createStore, type Store, type StoreSnapshot } from "@walera/client";
import { issue, type User } from "./api.ts";
import { createTape, type Printed, type Tape } from "./tape.ts";

/** Optional: columns that not everybody receives. */
export interface Tables {
  patients: { id: number; name: string; room: string; diagnosis?: string; insurance_no?: string };
  vitals: { id: number; pulse: number; spo2: number; systolic: number; diastolic: number };
  prescriptions: { id: number; drug: string; dose: string; given: boolean };
  notes: { id: number; author: string; text: string };
  invoices: { id: number; title: string; amount: string; paid: boolean };
}

export type Chart = StoreSnapshot<Tables> & { frames: readonly Printed[] };

const row = { parse: { id: Number } }; // changes bring a bigint as text, the snapshot as a number
const TABLES = { patients: row, vitals: row, prescriptions: row, notes: row, invoices: row };

const NOTHING: StoreSnapshot<Tables> = {
  status: { state: "connecting" },
  tables: { patients: new Map(), vitals: new Map(), prescriptions: new Map(), notes: new Map(), invoices: new Map() },
};
const NO_FRAMES: readonly Printed[] = [];
const idle = () => () => {};

/** Holds a connection while `visible`. A new `retry` reconnects one that is not live. */
export function useChart(user: User, visible: boolean, retry: number): Chart {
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
    if (retry > 0 && open && open.store.getSnapshot().status.state !== "live") open.store.refresh();
  }, [retry]);

  const snapshot = useSyncExternalStore(open?.store.subscribe ?? idle, open?.store.getSnapshot ?? (() => NOTHING));
  const frames = useSyncExternalStore(open?.tape.subscribe ?? idle, open?.tape.getFrames ?? (() => NO_FRAMES));
  return { ...snapshot, frames };
}

const onVisibility = (listener: () => void) => {
  document.addEventListener("visibilitychange", listener);
  return () => document.removeEventListener("visibilitychange", listener);
};

/** A browser opens six connections to one address: a tab nobody looks at must not hold three. */
export const useVisible = () => useSyncExternalStore(onVisibility, () => document.visibilityState === "visible");
