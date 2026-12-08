import {
  optionalString,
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
  if (action === "get") {
    const { data, error } = await context.db.from("admin_profiles")
      .select("id,display_name,role,created_at")
      .eq("id", context.userId)
      .single();
    throwIfError(error);
    return data;
  }
  if (action !== "update") throw new Error("INVALID_ACTION");
  requireRole(context, ["admin", "operator"]);
  const displayName = optionalString(body, "display_name", 120);
  const { data, error } = await context.db.from("admin_profiles")
    .update({ display_name: displayName })
    .eq("id", context.userId)
    .select("id,display_name,role,created_at")
    .single();
  throwIfError(error);
  const { error: logError } = await context.db.from("license_logs").insert({
    action: "ADMIN_PROFILE_UPDATED",
    performed_by: context.userId,
    details: { display_name_changed: true },
  });
  throwIfError(logError);
  return data;
});
