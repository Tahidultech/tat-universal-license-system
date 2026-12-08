import {
  assertEmail,
  assertPackageName,
  assertUuid,
  readBody,
  requiredString,
  requireRecord,
  optionalString,
  serviceClient,
  serve,
  throwIfError,
} from "../_shared/http.ts";
import { findActiveApp, hashDeviceId } from "../_shared/licensing.ts";
import { assertDeviceProof } from "../_shared/device_proof.ts";

serve(async (request) => {
  const body = await readBody(request);
  const appCode = requiredString(body, "app_code", 64);
  const packageName = requiredString(body, "package_name", 255);
  const app = await findActiveApp(serviceClient(), appCode);
  if (app.package_name !== packageName) throw new Error("APPLICATION_PACKAGE_MISMATCH");
  if (app.security_mode !== "request") throw new Error("SECURITY_MODE_MISMATCH");
  const username = requiredString(body, "username", 160);
  const phone = requiredString(body, "phone", 64);
  const email = requiredString(body, "email", 254).toLowerCase();
  const organisation = requiredString(body, "organisation", 200);
  assertEmail(email);
  const deviceUuid = requiredString(body, "device_uuid", 64);
  assertPackageName(packageName);
  assertUuid(deviceUuid, "device_uuid");
  const db = serviceClient();
  const devicePublicKey = await assertDeviceProof(db, {
    appCode,
    deviceUuid,
    purpose: "request-submit",
    challengeId: body.challenge_id,
    challenge: body.challenge,
    devicePublicKey: body.device_public_key,
    deviceSignature: body.device_signature,
  });
  const { data, error } = await db.rpc("submit_license_request", {
    p_app_code: appCode,
    p_device_uuid: deviceUuid,
    p_android_id_hash: await hashDeviceId(requiredString(body, "android_id", 512)),
    p_username: username,
    p_phone: phone,
    p_email: email,
    p_organisation: organisation,
    p_note: optionalString(body, "note", 2000),
    p_device_public_key: devicePublicKey,
  }).single();
  throwIfError(error);
  const submittedRequest = requireRecord(data);
  return { request_id: submittedRequest.id, status: submittedRequest.status };
});
