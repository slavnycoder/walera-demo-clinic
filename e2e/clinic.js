import { execFileSync } from "node:child_process";
import { expect } from "@playwright/test";

export const url = `http://localhost:${process.env.PORT ?? 8082}`;

/** Posts, and returns the status and the body, whatever they are. */
export async function api(path, body) {
  const response = await fetch(`${url}/api/${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  return { status: response.status, body: await response.json() };
}

export const reset = async () => expect((await api("demo", { reset: true })).status).toBe(200);

/** A write past the page, as the README shows it. */
export const sql = (statement) => execFileSync(
  "docker", ["compose", "exec", "-T", "postgres", "psql", "-U", "app", "-d", "clinic", "-v", "ON_ERROR_STOP=1", "-c", statement],
  { stdio: "pipe" },
);

/** Opens the record of patient 1 as this person and keeps every byte that comes. */
export async function listen(user) {
  const hangUp = new AbortController();
  const { token } = (await api("token", { user })).body;
  const response = await fetch(`${url}/sse/v1/patients/1`, {
    headers: { Authorization: `Bearer ${token}` },
    signal: hangUp.signal,
  });
  const stream = { status: response.status, text: "", ended: false, close: () => hangUp.abort() };
  const decoder = new TextDecoder();
  (async () => {
    for await (const chunk of response.body) stream.text += decoder.decode(chunk, { stream: true });
  })().catch(() => {}).finally(() => (stream.ended = true));
  return stream;
}

export const cell = (page, field, user) =>
  page.getByRole("row").filter({ has: page.getByRole("rowheader", { name: field }) }).locator(`td.${user}`);
export const state = (page, user) => page.locator(`thead .${user}`).getByRole("status");
export const note = (page, user) => page.locator(`tfoot .${user}`).getByRole("status");
export const button = (page, name) => page.getByRole("button", { name, exact: true });

export const expectLive = (page, user, options) => expect(page.locator(`tbody td.${user}.live`)).toHaveCount(6, options);
export const expectRefused = (page, user) => expect(page.locator(`td.${user}.whole`)).toHaveText("RefusedNothing is sent.");

export async function enter(page) {
  await page.goto("/");
  for (const user of ["doctor", "receptionist", "patient"]) await expectLive(page, user);
  await expectRefused(page, "outsider");
}
