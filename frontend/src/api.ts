/** Calls to Django. */
import { reasonOf } from "./tape.ts";

export type User = "doctor" | "receptionist" | "patient" | "outsider";

export interface Demo {
  care: boolean;
  consent: boolean;
  /** Seconds left. */
  outage: number;
}

async function call<T>(path: string, body?: object, token?: string): Promise<T> {
  const response = await fetch(`/api/${path}`, {
    method: body ? "POST" : "GET",
    headers: { "Content-Type": "application/json", ...(token && { Authorization: `Bearer ${token}` }) },
    body: body && JSON.stringify(body),
  });
  const text = await response.text();
  if (!response.ok) throw new Error(`${response.status} ${reasonOf(text)}`.trim());
  return JSON.parse(text);
}

export const issue = async (user: User, seconds = 600) =>
  (await call<{ token: string }>("token", { user, seconds })).token;

export const getDemo = () => call<Demo>("demo");

export const setDemo = (change: { care?: boolean; consent?: boolean; outage?: true; reset?: true }) =>
  call<Demo>("demo", change);

export type Column = "patients.diagnosis" | "patients.room" | "notes.text";

export const write = async (user: User, column: Column, value: string) =>
  call("patients/1", { column, value }, await issue(user));
