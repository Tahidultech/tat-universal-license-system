import { assertPackageName, assertUuid, readBody, requiredString, serviceClient, serve, throwIfError } from "../_shared/http.ts";
import { findActiveApp } from "../_shared/licensing.ts";
import { assertDeviceProof } from "../_shared/device_proof.ts";

serve(async (request) => {
  const body = await readBody(request);
  const appCode = requiredString(body, "app_code", 64);
  const packageName = requiredString(body, "package_name", 255);
  const deviceUuid = requiredString(body, "device_uuid", 64);
  assertPackageName(packageName);
  assertUuid(deviceUuid, "device_uuid");
  const db = serviceClient();
  const devicePublicKey = await assertDeviceProof(db, {
    appCode,
    deviceUuid,
    purpose: "request-status",
    challengeId: body.challenge_id,
    challenge: body.challenge,
    devicePublicKey: body.device_public_key,
    deviceSignature: body.device_signature,
  });
  const app = await findActiveApp(db, appCode);
  if (app.package_name !== packageName) throw new Error("APPLICATION_PACKAGE_MISMATCH");
  if (app.security_mode !== "request") throw new Error("SECURITY_MODE_MISMATCH");
  const { data, error } = await db.from("license_requests")
    .select("id,status,license_id,device_public_key")
    .eq("app_code", appCode)
    .eq("device_uuid", deviceUuid)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  throwIfError(error);
  if (!data) throw new Error("REQUEST_NOT_FOUND");
  if (data.device_public_key !== devicePublicKey) {
    throw new Error("DEVICE_BINDING_MISMATCH");
  }
  return { request_id: data.id, status: data.status, license_id: data.license_id };
});
