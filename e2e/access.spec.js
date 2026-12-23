// Who gets what, judged by the bytes that arrive and not by what the page shows of them.
import { execSync } from "node:child_process";
import { expect, test } from "@playwright/test";
import { api, chart, enter, listen, matches, panel, reset, search, status, url, write } from "./clinic.js";

const care = (page) => page.getByLabel("Doctor on the case");
const consent = (page) => page.getByLabel("Diagnosis open to the patient");

test.beforeEach(reset);
test.afterAll(reset);

test("secrets reach those who may see them and nobody else", async () => {
  const streams = Object.fromEntries(
    await Promise.all(["doctor", "receptionist", "patient", "outsider"].map(async (user) => [user, await listen(user)])),
  );
  expect(streams.outsider.status).toBe(403);
  // The snapshot and one live change. It comes before the writes, so whoever has those is past it too.
  await expect.poll(() => streams.doctor.text.split('"pulse"').length).toBeGreaterThan(2);
  expect(await write("doctor", "patients.diagnosis", "Zebra disease")).toBe(200);
  expect(await write("doctor", "notes.text", "Zebra note")).toBe(200);
  expect(await write("receptionist", "patients.room", "R-999")).toBe(200);
  for (const user of ["doctor", "receptionist", "patient"]) {
    await expect.poll(() => streams[user].text, user).toContain("R-999"); // later than the other two
    streams[user].close();
  }

  const secrets = {
    "Suspected lymphoma": ["doctor"],
    "Zebra disease": ["doctor"],
    "Zebra note": ["doctor"],
    "Tell Anna in person": ["doctor"],
    "INS-4471-0923": ["receptionist", "patient"],
    "Blood tests": ["receptionist", "patient"],
    '"pulse"': ["doctor", "patient"],
    Paracetamol: ["doctor", "patient"],
    updated_at: [],
    "Jonas Keller": [],
  };
  for (const [secret, allowed] of Object.entries(secrets)) {
    const got = Object.keys(streams).filter((user) => streams[user].text.includes(secret));
    expect(got, secret).toEqual(allowed);
  }
});

test("the diagnosis opens and closes on the patient's open page", async ({ page }) => {
  await enter(page);
  const patient = chart(page, "Patient");
  const closed = await listen("patient");
  await expect(patient.getByText("Suspected lymphoma")).toHaveCount(0);

  await consent(page).check();
  await expect(patient.getByText("Suspected lymphoma")).toBeVisible();
  await expect.poll(() => closed.ended).toBe(true);
  expect(closed.text).toContain('{"reason":"grants_changed"}');
  expect(closed.text).not.toContain("lymphoma"); // up to its last byte

  await consent(page).uncheck();
  await expect(patient.getByText("Suspected lymphoma")).toHaveCount(0);
  await expect(status(page, "Patient")).toHaveText("live");
  await expect(chart(page, "Doctor").getByText("Suspected lymphoma")).toBeVisible();
});

test("a doctor taken off the case loses the chart, and gets it back", async ({ page }) => {
  await enter(page);
  const tape = panel(page, "Doctor").locator(".tape");
  const secret = tape.locator("li", { hasText: "Suspected lymphoma" });
  await secret.last().locator("summary").click(); // an open frame stays on the tape
  const stream = await listen("doctor");
  await care(page).uncheck();
  await expect(status(page, "Doctor")).toHaveText("refused: 403");
  await expect(panel(page, "Doctor")).toContainText("Refused: nothing is sent.");
  await expect(chart(page, "Doctor")).toHaveCount(0);
  await expect.poll(() => stream.ended).toBe(true);
  expect(stream.text).toContain('{"reason":"auth_revoked"}');
  for (const title of ["Receptionist", "Patient"]) await expect(status(page, title)).toHaveText("live");

  await search(page).fill("Suspected lymphoma");
  await expect(matches(page, "Doctor")).toHaveText("Not in the data");
  await expect(tape.locator("h3")).toContainText("Received on an earlier connection");
  await expect(secret).not.toHaveCount(0);
  const unmarked = secret.and(tape.locator("li:not(.earlier)"));
  await expect(unmarked).toHaveCount(0);
  await tape.locator("details[open] summary").click(); // the list goes on
  await expect(tape.locator("h3")).toContainText("Received on this connection");
  await expect(unmarked).toHaveCount(0);

  await care(page).check();
  await expect(status(page, "Doctor")).toHaveText("live");
  await expect(chart(page, "Doctor").getByText("Suspected lymphoma")).toBeVisible();
});

test("off the case and back within one check", async ({ page }) => {
  await enter(page);
  // Before, around and after a check. Which of them gets as far as a refusal depends on chance.
  for (const pause of [0, 1500, 4500, 6000]) {
    await care(page).uncheck();
    await page.waitForTimeout(pause);
    await care(page).check();
    await page.waitForTimeout(8000); // whatever was on its way has arrived
    await expect(status(page, "Doctor"), `${pause} ms`).toHaveText("live");
  }
});

test("the search tells who received a secret", async ({ page }) => {
  await enter(page);
  await page.getByRole("button", { name: "Diagnosis", exact: true }).click();
  await expect(search(page)).toHaveValue("Suspected lymphoma");
  await expect(matches(page, "Doctor")).toHaveText(/^Found \d+ ×$/);
  for (const title of ["Receptionist", "Patient", "Doctor, another ward"]) {
    await expect(matches(page, title)).toHaveText("Not in the data");
  }
  await consent(page).check();
  await expect(matches(page, "Patient")).toHaveText(/^Found/);
});

test("what is written in a panel arrives in the charts", async ({ page }) => {
  await enter(page);
  await panel(page, "Receptionist").getByLabel("Move to room").fill("301 B");
  await panel(page, "Receptionist").getByRole("button", { name: "Save" }).click();
  for (const title of ["Doctor", "Receptionist", "Patient"]) await expect(chart(page, title).getByText("301 B")).toBeVisible();

  await panel(page, "Doctor").getByLabel("New note").fill("Slept well");
  await panel(page, "Doctor").getByLabel("New note").press("Enter");
  await expect(chart(page, "Doctor").getByText("Slept well")).toBeVisible();
});

test("a frame can be read while others arrive", async ({ page }) => {
  await enter(page);
  const tape = panel(page, "Doctor").locator(".tape");
  const newest = tape.locator("li").first();
  const size = tape.locator("h3 span");
  await newest.locator("summary").click();
  const [lines, before] = [await tape.locator("ol").textContent(), await size.textContent()];
  await page.waitForTimeout(3000);
  expect(await tape.locator("ol").textContent()).toBe(lines);
  await expect(size).not.toHaveText(before);
  await tape.locator("details[open] summary").click();
  await expect(tape.locator("ol")).not.toHaveText(lines);
});

test("Reset brings everything back", async ({ page }) => {
  await enter(page);
  await write("doctor", "patients.diagnosis", "Benign cyst");
  await write("doctor", "notes.text", "Slept well");
  await write("receptionist", "patients.room", "301 B");
  await consent(page).check();
  await expect(chart(page, "Patient").getByText("Benign cyst")).toBeVisible();
  for (const text of ["Slept well", "301 B"]) await expect(chart(page, "Doctor").getByText(text)).toBeVisible();
  await care(page).uncheck();
  await expect(status(page, "Doctor")).toHaveText("refused: 403");
  await page.getByRole("button", { name: "Reset" }).click();
  await expect(care(page)).toBeChecked();
  await expect(consent(page)).not.toBeChecked();
  for (const text of ["Suspected lymphoma", "204"]) await expect(chart(page, "Doctor").getByText(text)).toBeVisible();
  await expect(chart(page, "Doctor").getByText("Slept well")).toHaveCount(0);
  await expect(chart(page, "Patient").getByText("not sent")).toHaveCount(2); // the diagnosis and the notes
});

test("a hidden tab holds no streams", async ({ page }) => {
  const show = (state) => page.evaluate((value) => {
    Object.defineProperty(document, "visibilityState", { value, configurable: true });
    document.dispatchEvent(new Event("visibilitychange"));
  }, state);
  const open = new Set();
  page.on("request", (request) => request.url().includes("/sse/") && open.add(request));
  for (const end of ["requestfinished", "requestfailed"]) page.on(end, (request) => open.delete(request));
  await enter(page);
  await expect.poll(() => open.size).toBe(3);
  await show("hidden");
  await expect.poll(() => open.size).toBe(0);
  await show("visible");
  await expect.poll(() => open.size).toBe(3);
  await expect(status(page, "Doctor")).toHaveText("live");
});

test("a new signing key: every panel takes a new token", async ({ page }) => {
  await enter(page);
  const renewed = new Set();
  page.on("request", (request) => request.url().endsWith("/api/token") && renewed.add(request.postDataJSON().user));
  execSync("docker compose restart backend", { stdio: "pipe" });
  await expect.poll(async () => (await fetch(`${url}/api/demo`)).status, { timeout: 40_000 }).toBe(200);
  await expect.poll(() => [...renewed].sort(), { timeout: 40_000 }).toEqual(["doctor", "patient", "receptionist"]);
  for (const title of ["Doctor", "Receptionist", "Patient"]) {
    await expect(status(page, title)).toHaveText("live", { timeout: 40_000 });
  }
});

test("the browser cannot ask the permission check itself", async () => {
  const response = await fetch(`${url}/auth/sessions`, { method: "POST" });
  expect([404, 405]).toContain(response.status);
});

test("the switches are shown as they are", async ({ page }) => {
  await api("demo", { care: false, consent: true });
  await page.goto("/");
  await expect(care(page)).not.toBeChecked();
  await expect(consent(page)).toBeChecked();
});
