// Who gets what, judged by the bytes that arrive and not by what the page shows of them.
import { execSync } from "node:child_process";
import { request as rawRequest } from "node:http";
import { expect, test } from "@playwright/test";
import { api, button, cell, enter, expectLive, expectRefused, listen, note, reset, sql, url } from "./clinic.js";

const received = (page) => page.getByLabel("Received text");

test.beforeEach(reset);
test.afterAll(reset);

test("secrets reach those who may see them and nobody else", async () => {
  const streams = Object.fromEntries(
    await Promise.all(["doctor", "receptionist", "patient", "outsider"].map(async (user) => [user, await listen(user)])),
  );
  expect(streams.outsider.status).toBe(403);
  // The snapshot and one live change. It comes before the writes, so whoever has those is past it too.
  await expect.poll(() => streams.doctor.text.split('"pulse"').length).toBeGreaterThan(2);
  sql("UPDATE patients SET diagnosis = 'Zebra disease' WHERE id = 1");
  sql("INSERT INTO notes (patient_id, author, text) VALUES (1, 'Dr. Maria Lindt', 'Zebra note')");
  sql("UPDATE invoices SET title = 'Zebra bill' WHERE patient_id = 1");
  sql("UPDATE patients SET room = 'R-999' WHERE id = 1");
  for (const user of ["doctor", "receptionist", "patient"]) {
    await expect.poll(() => streams[user].text, user).toContain("R-999"); // later than the other three
    streams[user].close();
  }

  const secrets = {
    "Suspected lymphoma": ["doctor"],
    "Zebra disease": ["doctor"],
    "Zebra note": ["doctor"],
    "Tell Anna in person": ["doctor"],
    "INS-4471-0923": ["receptionist", "patient"],
    "Blood tests": ["receptionist", "patient"],
    "Zebra bill": ["receptionist", "patient"],
    '"pulse"': ["doctor", "patient"],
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
  const diagnosis = cell(page, "Diagnosis", "patient");
  const closed = await listen("patient");
  await expect(diagnosis).toHaveText("not sent");

  await button(page, "Show her the diagnosis").click();
  await expect(note(page, "patient")).toHaveText("Walera checks the rights again within 6 seconds");
  await expect(button(page, "Hide the diagnosis")).toBeDisabled();
  await expect(diagnosis).toHaveText("Suspected lymphoma");
  await expect(note(page, "patient")).toBeEmpty();
  await expect.poll(() => closed.ended).toBe(true);
  expect(closed.text).toContain('{"reason":"grants_changed"}');
  expect(closed.text).not.toContain("lymphoma"); // up to its last byte
  await button(page, "Anna").click();
  await expect(received(page)).toContainText('"diagnosis": "Suspected lymphoma"');

  await button(page, "Hide the diagnosis").click();
  await expect(diagnosis).toHaveText("not sent");
  await expectLive(page, "patient");
  await button(page, "Anna").click();
  await expect(received(page)).toContainText("INS-4471-0923");
  await expect(received(page)).not.toContainText("diagnosis");
  await expect(cell(page, "Diagnosis", "doctor")).toHaveText("Suspected lymphoma");
});

test("a doctor taken off the case loses the record, and gets it back", async ({ page }) => {
  await enter(page);
  const stream = await listen("doctor");
  await button(page, "Take off the case").click();
  await expect(note(page, "doctor")).toHaveText("Walera checks the rights again within 6 seconds");
  await expectRefused(page, "doctor");
  await expect(page.locator("thead .doctor")).toContainText("no longer treats Anna");
  await expect.poll(() => stream.ended).toBe(true);
  expect(stream.text).toContain('{"reason":"auth_revoked"}');
  for (const user of ["receptionist", "patient"]) await expectLive(page, user);
  await button(page, "Dr. Lindt").click();
  await expect(received(page)).toContainText("HTTP 403: not allowed");
  await expect(received(page)).not.toContainText("lymphoma");

  await button(page, "Put back on the case").click();
  await expectLive(page, "doctor");
  await expect(cell(page, "Diagnosis", "doctor")).toHaveText("Suspected lymphoma");
});

test("off the case and back within one check", async ({ page }) => {
  await enter(page);
  // Before, around and after a check. Which of them gets as far as a refusal depends on chance.
  for (const pause of [0, 1500, 4500, 6000]) {
    await button(page, "Take off the case").click();
    await expect(button(page, "Put back on the case")).toBeVisible();
    await page.waitForTimeout(pause);
    await button(page, "Reset the demo").click();
    await page.waitForTimeout(8000); // whatever was on its way has arrived
    await expectLive(page, "doctor");
    await expect(button(page, "Take off the case")).toBeEnabled();
  }
});

test("the received text is all that came, and stands still", async ({ page }) => {
  await enter(page);
  sql("UPDATE patients SET diagnosis = 'Zebra disease' WHERE id = 1");
  sql("UPDATE patients SET room = 'R-998' WHERE id = 1");
  await expect(cell(page, "Diagnosis", "doctor")).toHaveText("Zebra disease");
  await expect(cell(page, "Room", "receptionist")).toHaveText("R-998"); // later than the diagnosis
  await button(page, "Front desk").click();
  await expect(page.getByText("Everything since the record was last sent whole, or refused.")).toBeVisible();
  const text = await received(page).textContent();
  for (const sent of ["INS-4471-0923", '"room": "204"', '"room": "R-998"']) expect(text).toContain(sent);
  for (const secret of ["diagnosis", "lymphoma", "Zebra", "pulse", "Tell Anna"]) expect(text).not.toContain(secret);

  sql("UPDATE patients SET room = 'R-999' WHERE id = 1");
  await expect(cell(page, "Room", "receptionist")).toHaveText("R-999");
  expect(await received(page).textContent()).toBe(text);
  await button(page, "Front desk").click();
  await expect(received(page)).toContainText("R-999");
  await button(page, "Close").click();
  await expect(received(page)).toHaveCount(0);
});

test("Reset brings everything back", async ({ page }) => {
  await enter(page);
  sql("UPDATE patients SET diagnosis = 'Benign cyst', room = '301 B' WHERE id = 1");
  sql("INSERT INTO notes (patient_id, author, text) VALUES (1, 'Dr. Maria Lindt', 'Slept well')");
  await button(page, "Show her the diagnosis").click();
  await expect(cell(page, "Diagnosis", "patient")).toHaveText("Benign cyst");
  await expect(cell(page, "Room", "doctor")).toHaveText("301 B");
  await expect(cell(page, "Doctor's notes", "doctor")).toContainText("Slept well");
  await button(page, "Take off the case").click();
  await expectRefused(page, "doctor");
  await button(page, "Reset the demo").click();
  await expect(cell(page, "Diagnosis", "doctor")).toHaveText("Suspected lymphoma");
  await expect(cell(page, "Room", "doctor")).toHaveText("204");
  await expect(cell(page, "Doctor's notes", "doctor")).toHaveText("Tell Anna in person, not by phone.");
  await expect(cell(page, "Diagnosis", "patient")).toHaveText("not sent");
  for (const name of ["Take off the case", "Show her the diagnosis"]) await expect(button(page, name)).toBeEnabled();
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
  await expectLive(page, "doctor");
});

test("a new signing key: everybody takes a new token", async ({ page }) => {
  await enter(page);
  const renewed = new Set();
  page.on("request", (request) => request.url().endsWith("/api/token") && renewed.add(request.postDataJSON().user));
  execSync("docker compose restart backend walera", { stdio: "pipe" });
  await expect.poll(async () => (await fetch(`${url}/api/demo`)).status, { timeout: 40_000 }).toBe(200);
  await expect.poll(() => [...renewed].sort(), { timeout: 40_000 }).toEqual(["doctor", "patient", "receptionist"]);
  for (const user of ["doctor", "receptionist", "patient"]) await expectLive(page, user, { timeout: 40_000 });
});

test("the browser cannot ask the permission check itself", async () => {
  const response = await fetch(`${url}/auth/permissions`, { method: "POST" });
  expect([404, 405]).toContain(response.status);
});

test("a website that points its own name at this machine gets nothing", async () => {
  // Not fetch: that one does not let us choose the Host.
  const status = (host) => new Promise((resolve, reject) => {
    rawRequest(`${url}/api/token`, { method: "POST", headers: { Host: host, "Content-Type": "application/json" } },
      (response) => resolve(response.resume().statusCode)).on("error", reject).end('{"user":"doctor"}');
  });
  expect(await status("localhost")).toBe(200);
  expect(await status("evil.example")).toBe(400);
});

test("the switches are shown as they are", async ({ page }) => {
  await api("demo", { care: false, consent: true });
  await page.goto("/");
  await expect(button(page, "Put back on the case")).toBeEnabled();
  await expect(button(page, "Hide the diagnosis")).toBeEnabled();
});
