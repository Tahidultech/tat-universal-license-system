import {
  assertUuid,
  readBody,
  requireAdmin,
  requireRole,
  requiredString,
  requireRecord,
  serve,
  throwIfError,
} from "../_shared/http.ts";

serve(async (request) => {
  const context = await requireAdmin(request);
  requireRole(context, ["admin"]);
  const body = await readBody(request);
  const licenseId = requiredString(body, "license_id", 64);
  assertUuid(licenseId, "license_id");
  const { data, error } = await context.db.rpc("reset_device_binding", {
    p_license_id: licenseId,
    p_admin_id: context.userId,
  }).single();
  throwIfError(error);
  const resetLicense = requireRecord(data);
  return {
    license_id: resetLicense.id,
    status: resetLicense.status,
    binding_version: resetLicense.binding_version,
  };
});
