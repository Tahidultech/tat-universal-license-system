import {
  readBody,
  assertPackageName,
  requiredString,
  assertUuid,
  requireRecord,
  serviceClient,
  serve,
  throwIfError,
} from "../_shared/http.ts";
import { findActiveApp, hashDeviceId, hashLicenseKey, issueLicenseToken } from "../_shared/licensing.ts";
import { assertDeviceProof } from "../_shared/device_proof.ts";

serve(async (request) => {
  const body = await readBody(request);
  const appCode = requiredString(body, "app_code", 64);
  const packageName = requiredString(body, "package_name", 255);
  const androidId = requiredString(body, "android_id", 512);
  const licenseKey = requiredString(body, "license_key", 256);
  const deviceUuid = requiredString(body, "device_uuid", 64);
  assertPackageName(packageName);
  assertUuid(deviceUuid, "device_uuid");
  const db = serviceClient();
  const devicePublicKey = await assertDeviceProof(db, {
    appCode,
    deviceUuid,
    purpose: "private-activation",
    challengeId: body.challenge_id,
    challenge: body.challenge,
    devicePublicKey: body.device_public_key,
    deviceSignature: body.device_signature,
  });
  const app = await findActiveApp(db, appCode);
  if (app.package_name !== packageName) throw new Error("APPLICATION_PACKAGE_MISMATCH");
  if (app.security_mode !== "private") throw new Error("SECURITY_MODE_MISMATCH");

  const { data: license, error } = await db.rpc("activate_private_license", {
    p_app_code: appCode,
    p_license_key_hash: await hashLicenseKey(licenseKey),
    p_device_uuid: deviceUuid,
    p_android_id_hash: await hashDeviceId(androidId),
    p_device_public_key: devicePublicKey,
  }).single();
  throwIfError(error);
  const activatedLicense = requireRecord(license);
  const signed = await issueLicenseToken(db, activatedLicense, app);
  return {
    license_id: activatedLicense.id,
    device_uuid: activatedLicense.device_uuid,
    app,
    ...signed,
  };
});
