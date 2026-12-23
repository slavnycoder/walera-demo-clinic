// Makes the picture of the README. Needs the running demo and ffmpeg.
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium, expect } from "@playwright/test";
import { button, cell, enter, expectRefused, reset, url } from "./clinic.js";

const size = { width: 1180, height: 780 };
const gif = fileURLToPath(new URL("../docs/revoked.gif", import.meta.url));
const films = mkdtempSync(join(tmpdir(), "films-"));
const film = join(films, "revoked.webm");

await reset();
const browser = await chromium.launch();
const page = await (await browser.newContext({ baseURL: url, viewport: size })).newPage();
await enter(page);
await page.screencast.start({ path: film, size });
await page.waitForTimeout(2500);
await button(page, "Take off the case").click();
await expectRefused(page, "doctor");
await page.waitForTimeout(2000);
await button(page, "Show her the diagnosis").click();
await expect(cell(page, "Diagnosis", "patient")).toHaveText("Suspected lymphoma");
await page.waitForTimeout(3000);
await page.screencast.stop();
await browser.close();
await reset();

const filter = "[0]fps=5,split[a][b];[a]palettegen=max_colors=64[p];[b][p]paletteuse=dither=none:diff_mode=rectangle";
execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-i", film, "-filter_complex", filter, gif]);
rmSync(films, { recursive: true });
