import { assertPackageName, serve, readBody, requiredString, serviceClient } from "../_shared/http.ts";
import { findActiveApp } from "../_shared/licensing.ts";

serve(async (request) => {
  const body = await readBody(request);
  const appCode = requiredString(body, "app_code", 64);
  const packageName = requiredString(body, "package_name", 255);
  assertPackageName(packageName);
  const app = await findActiveApp(serviceClient(), appCode);
  if (app.package_name !== packageName) throw new Error("APPLICATION_PACKAGE_MISMATCH");
  return {
    app_code: app.app_code,
    app_name: app.app_name,
    package_name: app.package_name,
    security_mode: app.security_mode,
    is_active: app.is_active,
  };
});
