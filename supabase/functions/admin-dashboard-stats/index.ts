import { requireAdmin, serve, throwIfError } from "../_shared/http.ts";

serve(async (request) => {
  const context = await requireAdmin(request);
  const db = context.db;
  const [apps, activeApps, licenses, activeLicenses, expiredLicenses, blockedLicenses, pendingRequests, devices, recentLogs] =
    await Promise.all([
      db.from("software_apps").select("id", { count: "exact", head: true }),
      db.from("software_apps").select("id", { count: "exact", head: true }).eq("is_active", true),
      db.from("app_licenses").select("id", { count: "exact", head: true }),
      db.from("app_licenses").select("id", { count: "exact", head: true }).eq("is_active", true).or(`deactivate_at.is.null,deactivate_at.gt.${new Date().toISOString()}`),
      db.from("app_licenses").select("id", { count: "exact", head: true }).not("deactivate_at", "is", null).lt("deactivate_at", new Date().toISOString()),
      db.from("app_licenses").select("id", { count: "exact", head: true }).in("status", ["DENIED", "REVOKED"]),
      db.from("license_requests").select("id", { count: "exact", head: true }).eq("status", "PENDING"),
      db.from("app_licenses").select("id", { count: "exact", head: true }).not("device_uuid", "is", null),
      db.from("license_logs").select("id,app_code,license_id,device_uuid,action,details,performed_by,created_at").order("created_at", { ascending: false }).limit(10),
    ]);
  for (const result of [apps, activeApps, licenses, activeLicenses, expiredLicenses, blockedLicenses, pendingRequests, devices, recentLogs]) {
    throwIfError(result.error);
  }
  return {
    total_applications: apps.count ?? 0,
    active_applications: activeApps.count ?? 0,
    total_licenses: licenses.count ?? 0,
    active_licenses: activeLicenses.count ?? 0,
    expired_licenses: expiredLicenses.count ?? 0,
    blocked_licenses: blockedLicenses.count ?? 0,
    pending_requests: pendingRequests.count ?? 0,
    registered_devices: devices.count ?? 0,
    recent_activity: recentLogs.data,
  };
});
