import {
  assertAppCode,
  assertPackageName,
  readBody,
  requireAdmin,
  requireRole,
  requiredString,
  serve,
  throwIfError,
} from "../_shared/http.ts";

serve(async (request) => {
  const context = await requireAdmin(request);
  const body = await readBody(request);
  const action = requiredString(body, "action", 16);
  if (action === "list") {
    requireRole(context, ["admin", "operator", "viewer"]);
    const { data, error } = await context.db.from("software_apps")
      .select("id,app_code,app_name,package_name,description,is_active,security_mode,created_at,updated_at")
      .order("created_at", { ascending: false });
    throwIfError(error);
    return data;
  }

  requireRole(context, ["admin", "operator"]);
  const appCode = requiredString(body, "app_code", 64);
  assertAppCode(appCode);
  if (action === "create" || action === "update") {
    const packageName = requiredString(body, "package_name", 255);
    assertPackageName(packageName);
    const payload = {
      app_code: appCode,
      app_name: requiredString(body, "app_name", 160),
      package_name: packageName,
      description: typeof body.description === "string" ? body.description.slice(0, 4000) : null,
      is_active: typeof body.is_active === "boolean" ? body.is_active : true,
      security_mode: requiredString(body, "security_mode", 16).toLowerCase(),
    };
    if (!["open", "request", "private"].includes(payload.security_mode)) {
      throw new Error("INVALID_SECURITY_MODE");
    }
    const query = action === "create"
      ? context.db.from("software_apps").insert(payload)
      : context.db.from("software_apps").update(payload).eq("app_code", appCode);
    const { data, error } = await query.select("id,app_code,app_name,package_name,description,is_active,security_mode").single();
    throwIfError(error);
    const { error: logError } = await context.db.from("license_logs").insert({
      app_code: appCode,
      action: `APPLICATION_${action.toUpperCase()}D`,
      performed_by: context.userId,
      details: { is_active: payload.is_active, security_mode: payload.security_mode },
    });
    throwIfError(logError);
    return data;
  }
  if (action === "archive") {
    const { data, error } = await context.db.from("software_apps")
      .update({ is_active: false })
      .eq("app_code", appCode)
      .select("id,app_code,is_active")
      .single();
    throwIfError(error);
    const { error: logError } = await context.db.from("license_logs").insert({
      app_code: appCode,
      action: "APPLICATION_ARCHIVED",
      performed_by: context.userId,
    });
    throwIfError(logError);
    return data;
  }
  throw new Error("INVALID_ACTION");
});
