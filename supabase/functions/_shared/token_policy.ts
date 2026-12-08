const OFFLINE_GRACE_MS = 72 * 60 * 60 * 1000;

export function calculateTokenExpiry(now: Date, deactivateAt: string | null): Date {
  const maximumExpiry = now.getTime() + OFFLINE_GRACE_MS;
  const licenseExpiry = deactivateAt === null
    ? Number.POSITIVE_INFINITY
    : Date.parse(deactivateAt);
  if (!Number.isFinite(now.getTime()) || Number.isNaN(licenseExpiry)) {
    throw new Error("INVALID_LICENSE_EXPIRY");
  }
  if (licenseExpiry <= now.getTime()) throw new Error("LICENSE_EXPIRED");
  return new Date(Math.min(maximumExpiry, licenseExpiry));
}
