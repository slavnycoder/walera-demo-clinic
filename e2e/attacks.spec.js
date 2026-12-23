import { expect, test } from "@playwright/test";
import { button, cell, enter, expectLive, expectRefused, reset, state } from "./clinic.js";

const row = (page, name) => page.getByRole("listitem").filter({ has: button(page, name) });
const verdict = (page, name) => row(page, name).getByRole("status");
const alarm = (page) => page.locator(".alarm");

test.beforeEach(reset);
test.afterAll(reset);

for (const [name, proof] of [
  ["Open another patient's record", "GET /sse/v1/patients/2 with Anna's token: 403 not allowed"],
  ["Listen to all patients at once", "GET /sse/v1/patients/all with Dr. Lindt's token: 403 not allowed"],
  ["Ask for the doctor's note directly", "GET /sse/v1/notes/1 with the front desk's token: 403 not allowed"],
  ["Change the name in the token", "GET /sse/v1/patients/1 with Anna's altered token: 401 invalid or expired token"],
]) {
  test(name, async ({ page }) => {
    await enter(page);
    await button(page, name).click();
    await expect(verdict(page, name)).toHaveText("Refused");
    await expect(row(page, name)).toContainText(proof);
    await expect(alarm(page)).toHaveCount(0);
  });
}

test("a door left open and an answer that proves nothing are reported", async ({ page }) => {
  await enter(page);
  const name = "Open another patient's record";
  for (const [status, words] of [[200, "It opened. The protection failed."], [502, "Unexpected answer, this proves nothing"]]) {
    await page.route("**/sse/v1/patients/2", (route) => route.fulfill({ status, contentType: "text/event-stream", body: ":\n\n" }));
    await button(page, name).click();
    await expect(alarm(page)).toHaveText(words);
  }
});

test("Use a stolen token", async ({ page }) => {
  const name = "Use a stolen token";
  await enter(page);
  await button(page, name).click();
  await expect(verdict(page, name)).toHaveText("It works, for 8 seconds");
  await expect(verdict(page, name)).toHaveText("Cut off when it expired", { timeout: 20_000 });
  await expect(row(page, name)).toContainText("Dr. Lindt's token: 200, then auth_revoked");
  await expect(row(page, name)).toContainText("the same token: 401 invalid or expired token");
  await expect(alarm(page)).toHaveCount(0);
});

test("Break the permission check", async ({ page }) => {
  const name = "Break the permission check";
  const people = ["doctor", "receptionist", "patient"];
  await enter(page);
  await button(page, name).click();
  await expect(verdict(page, name)).toHaveText("Nobody new gets in");
  await expect(row(page, name)).toContainText("Anna's token: 503"); // Walera's own answer
  await expect(row(page, name)).toContainText(/\d+ s left/);
  for (const other of ["Open another patient's record", "Take off the case", "Show her the diagnosis"]) {
    await expect(button(page, other)).toBeDisabled();
  }
  for (const user of people) await expect(state(page, user)).toHaveText("Reconnecting, values are old", { timeout: 25_000 });
  await expect(cell(page, "Diagnosis", "doctor")).toHaveText("Suspected lymphoma"); // the last known
  await expect(cell(page, "Diagnosis", "patient")).toHaveText("not sent");

  await page.reload(); // in the middle of the outage
  await expect(verdict(page, name)).toHaveText("The check is down");
  await expect(page.locator("td.doctor.whole")).toHaveText("Connecting");
  await button(page, "Dr. Lindt").click();
  await expect(page.getByLabel("Received text")).toHaveText("Nothing yet.");
  for (const user of people) await expectLive(page, user, { timeout: 40_000 });
  await expectRefused(page, "outsider");
  await expect(button(page, "Open another patient's record")).toBeEnabled();
});
