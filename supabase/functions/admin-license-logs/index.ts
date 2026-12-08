import { requireAdmin, serve, throwIfError } from "../_shared/http.ts";

serve(async (request) => {
  const context = await requireAdmin(request);
  const { data, error } = await context.db.from("license_logs")
    .select("id,app_code,license_id,device_uuid,action,details,performed_by,created_at")
    .order("created_at", { ascending: false })
    .limit(500);
  throwIfError(error);
  return data;
});
