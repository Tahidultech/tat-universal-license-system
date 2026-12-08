import {
  assertEmail,
  assertUuid,
  optionalString,
  readBody,
  requireAdmin,
  requireRole,
  requiredString,
  serve,
  throwIfError,
} from "../_shared/http.ts";
import { hashLicenseKey } from "../_shared/licensing.ts";

function generateLicenseKey(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  const encoded = btoa(binary).replace(/=/g, "").replace(/\+/g, "A").replace(/\//g, "B");
  return encoded.match(/.{1,5}/g)?.join("-") ?? encoded;
}

serve(async (request) => {
  const context = await requireAdmin(request);
  const body = await readBody(request);
  const action = requiredString(body, "action", 16);
  if (action === "list") {
    requireRole(context, ["admin", "operator", "viewer"]);
    let query = context.db.from("app_licenses")
      .select("id,app_code,device_uuid,username,phone,email,organisation,status,is_active,deactivate_at,activated_at,bound_at,last_verified_at,binding_version,created_at")
      .order("created_at", { ascending: false });
    if (typeof body.app_code === "string") query = query.eq("app_code", body.app_code);
    if (typeof body.status === "string") query = query.eq("status", body.status);
    const { data, error } = await query.limit(500);
    throwIfError(error);
    return data;
  }

  requireRole(context, ["admin", "operator"]);
  if (action === "create") {
    const appCode = requiredString(body, "app_code", 64);
    const { data: app, error: appError } = await context.db.from("software_apps")
      .select("security_mode")
      .eq("app_code", appCode)
      .single();
    throwIfError(appError);
    if (!app) throw new Error("NOT_FOUND");
    if (app.security_mode !== "private") throw new Error("SECURITY_MODE_MISMATCH");

    const email = optionalString(body, "email", 254);
    if (email) assertEmail(email);
    const licenseKey = generateLicenseKey();
    const { data, error } = await context.db.from("app_licenses").insert({
      app_code: appCode,
      license_key_hash: await hashLicenseKey(licenseKey),
      status: "NOT_USED",
      is_active: false,
      username: optionalString(body, "username", 160),
      phone: optionalString(body, "phone", 64),
      email: email?.toLowerCase() ?? null,
      organisation: optionalString(body, "organisation", 200),
      deactivate_at: body.no_expiry === true
        ? null
        : typeof body.deactivate_at === "string" ? body.deactivate_at : null,
    }).select("id,app_code,status,is_active,deactivate_at,created_at").single();
    throwIfError(error);
    if (!data) throw new Error("NOT_FOUND");
    const { error: logError } = await context.db.from("license_logs").insert({
      app_code: appCode,
      license_id: data.id,
      action: "PRIVATE_LICENSE_CREATED",
      performed_by: context.userId,
    });
    throwIfError(logError);
    return { license: data, license_key: licenseKey };
  }

  const licenseId = requiredString(body, "license_id", 64);
  assertUuid(licenseId, "license_id");
  if (action !== "activate" && action !== "deactivate" && action !== "revoke") {
    throw new Error("INVALID_ACTION");
  }
  const { data: current, error: currentError } = await context.db.from("app_licenses")
    .select("id,app_code,device_uuid,status,is_active,deactivate_at")
    .eq("id", licenseId)
    .single();
  throwIfError(currentError);
  if (!current) throw new Error("LICENSE_NOT_FOUND");
  if (action === "activate") {
    if (current.status !== "APPROVED" || !current.device_uuid) {
      throw new Error("LICENSE_NOT_BOUND");
    }
    if (current.deactivate_at && Date.parse(current.deactivate_at) <= Date.now()) {
      throw new Error("LICENSE_EXPIRED");
    }
  }
  if (action === "deactivate" && current.status !== "APPROVED") {
    throw new Error("LICENSE_NOT_ACTIVE");
  }
  if (action === "revoke" && current.status === "REVOKED") {
    throw new Error("LICENSE_ALREADY_REVOKED");
  }
  const updates = action === "revoke"
    ? { status: "REVOKED", is_active: false }
    : action === "deactivate"
    ? { is_active: false }
    : { status: "APPROVED", is_active: true };
  const { data, error } = await context.db.from("app_licenses")
    .update(updates)
    .eq("id", licenseId)
    .select("id,app_code,device_uuid,status,is_active,binding_version")
    .single();
  throwIfError(error);
  if (!data) throw new Error("LICENSE_NOT_FOUND");
  const { error: logError } = await context.db.from("license_logs").insert({
    app_code: data.app_code,
    license_id: data.id,
    device_uuid: data.device_uuid,
    action: `LICENSE_${action.toUpperCase()}D`,
    performed_by: context.userId,
  });
  throwIfError(logError);
  return data;
});
