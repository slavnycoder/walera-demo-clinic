// Makes the picture of the README. Needs the running demo and ffmpeg.
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium, expect } from "@playwright/test";
import { enter, reset, status, url } from "./clinic.js";

const size = { width: 1440, height: 880 };
const docs = fileURLToPath(new URL("../docs/", import.meta.url));
const films = mkdtempSync(join(tmpdir(), "films-"));
const film = join(films, "revoked.webm");
mkdirSync(docs, { recursive: true });

await reset();
const browser = await chromium.launch();
const page = await (await browser.newContext({ baseURL: url, viewport: size })).newPage();
await enter(page);
await page.screencast.start({ path: film, size });
await page.waitForTimeout(1000);
await page.getByRole("button", { name: "Diagnosis", exact: true }).click();
await page.waitForTimeout(2500);
await page.getByLabel("Doctor on the case").uncheck();
await expect(status(page, "Doctor")).toHaveText("refused: 403", { timeout: 12_000 });
await page.waitForTimeout(2500);
await page.screencast.stop();
await browser.close();
await reset();

const filter = "[0]fps=5,scale=1100:-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=64[p];[b][p]paletteuse=dither=none:diff_mode=rectangle";
execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-i", film, "-filter_complex", filter, `${docs}revoked.gif`]);
rmSync(films, { recursive: true });
