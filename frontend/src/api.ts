/** Calls to Django. */
import { reasonOf } from "./tape.ts";

export type User = "doctor" | "receptionist" | "patient" | "outsider";

export interface Demo {
  care: boolean;
  consent: boolean;
  /** Seconds left. */
  outage: number;
}

const ANSWER_MS = 5_000;

/** Gives up when no answer comes: beyond six connections a browser lets a request wait without a word. */
export async function ask(url: string, init: RequestInit, ...signals: AbortSignal[]): Promise<Response> {
  const hangUp = new AbortController();
  const timer = setTimeout(() => hangUp.abort(), ANSWER_MS);
  try {
    return await fetch(url, { ...init, signal: AbortSignal.any([hangUp.signal, ...signals]) });
  } catch {
    throw new Error("The demo does not answer. Is it still running, or open in more than one window?");
  } finally {
    clearTimeout(timer); // the stream goes on
  }
}

async function call<T>(path: string, body?: object): Promise<T> {
  const response = await ask(`/api/${path}`, {
    method: body ? "POST" : "GET",
    headers: { "Content-Type": "application/json" },
    body: body && JSON.stringify(body),
  });
  const text = await response.text();
  if (!response.ok) throw new Error(`The demo's server failed (${`${response.status} ${reasonOf(text)}`.trim()}). Try again in a moment.`);
  return JSON.parse(text);
}

export const issue = async (user: User, seconds?: number) =>
  (await call<{ token: string }>("token", { user, seconds })).token;

export const getDemo = () => call<Demo>("demo");

export type Change = { care?: boolean; consent?: boolean; outage?: true; reset?: true };
export const setDemo = (change: Change) => call<Demo>("demo", change);
