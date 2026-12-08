import {
  readBody,
  assertPackageName,
  assertUuid,
  requiredString,
  requireRecord,
  serviceClient,
  serve,
  throwIfError,
} from "../_shared/http.ts";
import { findActiveApp, hashDeviceId, issueLicenseToken } from "../_shared/licensing.ts";
import { assertDeviceProof } from "../_shared/device_proof.ts";

serve(async (request) => {
  const body = await readBody(request);
  const appCode = requiredString(body, "app_code", 64);
  const packageName = requiredString(body, "package_name", 255);
  const deviceUuid = requiredString(body, "device_uuid", 64);
  const androidId = requiredString(body, "android_id", 512);
  assertPackageName(packageName);
  assertUuid(deviceUuid, "device_uuid");
  const db = serviceClient();
  const devicePublicKey = await assertDeviceProof(db, {
    appCode,
    deviceUuid,
    purpose: "open-registration",
    challengeId: body.challenge_id,
    challenge: body.challenge,
    devicePublicKey: body.device_public_key,
    deviceSignature: body.device_signature,
  });
  const app = await findActiveApp(db, appCode);
  if (app.package_name !== packageName) throw new Error("APPLICATION_PACKAGE_MISMATCH");
  if (app.security_mode !== "open") throw new Error("SECURITY_MODE_MISMATCH");

  const { data: license, error } = await db.rpc("register_open_device", {
    p_app_code: appCode,
    p_device_uuid: deviceUuid,
    p_android_id_hash: await hashDeviceId(androidId),
    p_device_public_key: devicePublicKey,
  }).single();
  throwIfError(error);
  const registeredLicense = requireRecord(license);
  const signed = await issueLicenseToken(db, registeredLicense, app);
  return { license_id: registeredLicense.id, app, ...signed };
});
