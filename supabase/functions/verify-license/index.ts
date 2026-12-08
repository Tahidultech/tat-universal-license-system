import {
  readBody,
  assertPackageName,
  assertUuid,
  requiredString,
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
  const licenseId = requiredString(body, "license_id", 64);
  const deviceUuid = requiredString(body, "device_uuid", 64);
  assertPackageName(packageName);
  assertUuid(licenseId, "license_id");
  assertUuid(deviceUuid, "device_uuid");
  const androidId = requiredString(body, "android_id", 512);
  const db = serviceClient();
  const devicePublicKey = await assertDeviceProof(db, {
    appCode,
    deviceUuid,
    purpose: "license-verification",
    challengeId: body.challenge_id,
    challenge: body.challenge,
    devicePublicKey: body.device_public_key,
    deviceSignature: body.device_signature,
  });
  const app = await findActiveApp(db, appCode);
  if (app.package_name !== packageName) throw new Error("APPLICATION_PACKAGE_MISMATCH");
  const { data: license, error } = await db.from("app_licenses")
    .select("id,app_code,device_uuid,android_id_hash,device_public_key,license_key_hash,status,is_active,deactivate_at,binding_version")
    .eq("id", licenseId)
    .eq("app_code", appCode)
    .maybeSingle();
  throwIfError(error);
  if (!license) throw new Error("LICENSE_NOT_FOUND");
  if (app.security_mode === "private" && !license.license_key_hash) {
    throw new Error("SECURITY_MODE_MISMATCH");
  }
  if (license.status === "NOT_USED") throw new Error("LICENSE_KEY_RESET");
  if (license.status === "REVOKED") throw new Error("LICENSE_REVOKED");
  if (!license.is_active || license.status !== "APPROVED") {
    throw new Error("LICENSE_DEACTIVATED");
  }
  if (license.device_uuid !== deviceUuid) throw new Error("LICENSE_DEVICE_MISMATCH");
  if (license.device_public_key !== devicePublicKey) {
    throw new Error("DEVICE_BINDING_MISMATCH");
  }
  const deviceHash = await hashDeviceId(androidId);
  if (license.android_id_hash && license.android_id_hash !== deviceHash) {
    throw new Error("LICENSE_DEVICE_MISMATCH");
  }
  if (license.deactivate_at && Date.parse(license.deactivate_at) <= Date.now()) {
    throw new Error("LICENSE_EXPIRED");
  }

  const signed = await issueLicenseToken(db, license, app);
  return { license_id: license.id, app, ...signed };
});
