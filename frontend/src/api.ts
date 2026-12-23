/** Calls to Django. */
import { reasonOf } from "./tape.ts";

export type User = "doctor" | "receptionist" | "patient" | "outsider";

export interface Demo {
  care: boolean;
  consent: boolean;
  /** Seconds left. */
  outage: number;
}

async function call<T>(path: string, body?: object): Promise<T> {
  const response = await fetch(`/api/${path}`, {
    method: body ? "POST" : "GET",
    headers: { "Content-Type": "application/json" },
    body: body && JSON.stringify(body),
  }).catch(() => {
    throw new Error("The demo does not answer. Is it still running?");
  });
  const text = await response.text();
  if (!response.ok) throw new Error(`The demo's server failed (${`${response.status} ${reasonOf(text)}`.trim()}). Try again in a moment.`);
  return JSON.parse(text);
}

export const issue = async (user: User, seconds = 600) =>
  (await call<{ token: string }>("token", { user, seconds })).token;

export const getDemo = () => call<Demo>("demo");

export type Change = { care?: boolean; consent?: boolean; outage?: true; reset?: true };
export const setDemo = (change: Change) => call<Demo>("demo", change);
