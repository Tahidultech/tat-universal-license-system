import { calculateTokenExpiry } from "./token_policy.ts";

Deno.test("token expiry never exceeds the 72-hour offline window", () => {
  const now = new Date("2026-12-08T00:00:00.000Z");
  const expiry = calculateTokenExpiry(now, null);
  if (expiry.toISOString() !== "2026-12-11T00:00:00.000Z") {
    throw new Error(`Unexpected offline expiry: ${expiry.toISOString()}`);
  }
});

Deno.test("license expiry caps the offline token lifetime", () => {
  const now = new Date("2026-12-08T00:00:00.000Z");
  const expiry = calculateTokenExpiry(now, "2026-12-08T01:00:00.000Z");
  if (expiry.toISOString() !== "2026-12-08T01:00:00.000Z") {
    throw new Error(`Token outlived license expiry: ${expiry.toISOString()}`);
  }
});

Deno.test("expired licenses cannot receive verification tokens", () => {
  try {
    calculateTokenExpiry(new Date("2026-12-08T00:00:00.000Z"), "2026-12-07T23:59:59.000Z");
  } catch (error) {
    if (error instanceof Error && error.message === "LICENSE_EXPIRED") return;
    throw error;
  }
  throw new Error("An expired license received a token.");
});
