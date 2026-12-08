import {
  readBody,
  requiredString,
  requireAdmin,
  requireRole,
  requireRecord,
  serve,
  throwIfError,
} from "../_shared/http.ts";
import { assertUuid } from "../_shared/http.ts";

serve(async (request) => {
  const context = await requireAdmin(request);
  const body = await readBody(request);
  if (body.action === "list") {
    requireRole(context, ["admin", "operator", "viewer"]);
    const status = typeof body.status === "string" ? body.status : null;
    let query = context.db.from("license_requests")
      .select("id,app_code,device_uuid,username,phone,email,organisation,note,status,reviewed_by,reviewed_at,created_at,license_id")
      .order("created_at", { ascending: false });
    if (status) query = query.eq("status", status);
    const { data, error } = await query.limit(500);
    throwIfError(error);
    return data;
  }
  requireRole(context, ["admin", "operator"]);
  const requestId = requiredString(body, "request_id", 64);
  assertUuid(requestId, "request_id");
  if (body.action !== "approve" && body.action !== "deny") {
    throw new Error("INVALID_ACTION");
  }
  const { data, error } = await context.db.rpc("review_license_request", {
    p_request_id: requestId,
    p_admin_id: context.userId,
    p_approve: body.action === "approve",
  }).single();
  throwIfError(error);
  const reviewedRequest = requireRecord(data);
  return {
    request_id: reviewedRequest.id,
    status: reviewedRequest.status,
    license_id: reviewedRequest.license_id,
  };
});
