import { expect, test } from "@playwright/test";
import { enter, matches, reset, search, status } from "./clinic.js";

const attacks = (page) => page.getByRole("region", { name: "Try to break in" });
const log = (page) => page.getByRole("log");
const start = (page, name) => attacks(page).getByRole("button", { name }).click();

test.beforeEach(reset);
test.afterAll(reset);

for (const [name, request, answer] of [
  ["Open another patient's chart", "GET /sse/v1/patients/2", "403: not allowed"],
  ["Listen to all patients", "GET /sse/v1/patients/all", "403: not allowed"],
  ["Go around the chart", "GET /sse/v1/notes/1", "403: not allowed"],
  ["Forge a token", "GET /sse/v1/patients/1", "401: invalid or expired token"],
]) {
  test(name, async ({ page }) => {
    await enter(page);
    await start(page, name);
    await expect(log(page).locator(".answer")).toHaveText(answer);
    await expect(log(page).locator(".request")).toHaveText(request);
    await expect(log(page).locator(".alarm")).toHaveCount(0);
  });
}

test("a door left open is reported, not hidden", async ({ page }) => {
  await enter(page);
  await page.route("**/sse/v1/patients/2", (route) => route.fulfill({ status: 200, contentType: "text/event-stream", body: ":\n\n" }));
  await start(page, "Open another patient's chart");
  await expect(log(page).locator(".alarm")).toContainText("The protection failed");
});

test("Steal a token", async ({ page }) => {
  await enter(page);
  await start(page, "Steal a token");
  await expect(log(page).locator(".note").first()).toHaveText("snapshot");
  await expect(log(page).locator(".answer")).toHaveText(
    ["error: auth_revoked", "401: invalid or expired token"], { timeout: 20_000 },
  );
  await expect(log(page).locator(".alarm")).toHaveCount(0);
});

test("Break the permission check", async ({ page }) => {
  await enter(page);
  await start(page, "Break the permission check");
  await expect(log(page).locator(".answer")).toHaveText("503: no reason given"); // Walera's own answer
  await expect(attacks(page).getByRole("button").first()).toBeDisabled();
  for (const title of ["Doctor", "Receptionist", "Patient"]) {
    await expect(status(page, title)).toHaveText(/^stale: /, { timeout: 25_000 });
  }

  await page.reload(); // in the middle of the outage
  await expect(log(page)).toContainText("Permission check down");
  await expect(status(page, "Doctor")).toHaveText("connecting: 503");
  await search(page).fill("Suspected lymphoma");
  await expect(matches(page, "Doctor")).toHaveText("Nothing received yet");
  for (const title of ["Doctor", "Receptionist", "Patient"]) {
    await expect(status(page, title)).toHaveText("live", { timeout: 40_000 });
  }
  await expect(attacks(page).getByRole("button").first()).toBeEnabled();
});
