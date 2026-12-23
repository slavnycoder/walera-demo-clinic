import { defineConfig } from "@playwright/test";

export default defineConfig({
  workers: 1, // one clinic for all tests
  timeout: 90_000,
  expect: { timeout: 12_000 }, // a change of rights takes up to 8 s
  use: {
    baseURL: `http://localhost:${process.env.PORT ?? 8082}`,
    viewport: { width: 1280, height: 800 },
    trace: "retain-on-failure",
  },
});
