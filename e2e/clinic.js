import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { expect } from "@playwright/test";

export const url = `http://localhost:${process.env.PORT ?? 8082}`;

/** Returns the status and the body, whatever they are. */
export async function api(path, body, token) {
  const response = await fetch(`${url}/api/${path}`, {
    method: body ? "POST" : "GET",
    headers: { "Content-Type": "application/json", ...(token && { Authorization: `Bearer ${token}` }) },
    body: body && JSON.stringify(body),
  });
  return { status: response.status, body: await response.json() };
}

export const issue = async (user, seconds = 600) => (await api("token", { user, seconds })).body.token;
export const write = async (user, column, value) => (await api("patients/1", { column, value }, await issue(user))).status;
export const reset = async () => expect((await api("demo", { reset: true })).status).toBe(200);

export const compose = (...args) =>
  execFileSync("docker", ["compose", ...args], { cwd: fileURLToPath(new URL("..", import.meta.url)), stdio: "pipe" });

/** Opens the chart of patient 1 as this person and keeps every byte that comes. */
export async function listen(user) {
  const hangUp = new AbortController();
  const response = await fetch(`${url}/sse/v1/patients/1`, {
    headers: { Authorization: `Bearer ${await issue(user)}` },
    signal: hangUp.signal,
  });
  const stream = { status: response.status, text: "", ended: false, close: () => hangUp.abort() };
  const decoder = new TextDecoder();
  (async () => {
    for await (const chunk of response.body) stream.text += decoder.decode(chunk, { stream: true });
  })().catch(() => {}).finally(() => (stream.ended = true));
  return stream;
}

export const panel = (page, title) => page.getByRole("region", { name: title, exact: true });
/** The chart alone: the tape below it repeats every text as JSON. */
export const chart = (page, title) => panel(page, title).locator("dl");
export const status = (page, title) => panel(page, title).locator(".status");

export const search = (page) => page.getByLabel("Find in received data");
export const matches = (page, title) => panel(page, title).locator(".matches");

export async function enter(page) {
  await page.goto("/");
  for (const title of ["Doctor", "Receptionist", "Patient"]) await expect(status(page, title)).toHaveText("live");
  await expect(status(page, "Doctor, another ward")).toHaveText("refused: 403");
}
