import { resolveCorsHeaders, roleAllowed } from "./http.ts";

Deno.test("CORS permits only exact configured origins", () => {
  const allowed = resolveCorsHeaders(
    "https://admin.example.test",
    "https://admin.example.test,https://admin-preview.example.test",
  );
  if (allowed?.["Access-Control-Allow-Origin"] !== "https://admin.example.test") {
    throw new Error("Configured origin was rejected.");
  }

  if (resolveCorsHeaders("https://admin.example.test.attacker.test", "https://admin.example.test")) {
    throw new Error("A suffix-matching origin was accepted.");
  }
  if (resolveCorsHeaders("https://admin.example.test", "*")) {
    throw new Error("Wildcard CORS was accepted.");
  }
  if (resolveCorsHeaders("https://admin.example.test", "https://admin.example.test/path")) {
    throw new Error("A non-origin CORS value was accepted.");
  }
  if (resolveCorsHeaders("https://admin.example.test", null)) {
    throw new Error("Origin was allowed without configuration.");
  }
  if (resolveCorsHeaders(null, null)?.["Access-Control-Allow-Origin"]) {
    throw new Error("A native request received a browser origin grant.");
  }
});

Deno.test("admin role policy separates readers from binding administrators", () => {
  const mutationRoles = ["admin", "operator"];
  const readRoles = ["admin", "operator", "viewer"];
  if (!roleAllowed("viewer", readRoles) || roleAllowed("viewer", mutationRoles)) {
    throw new Error("Viewer role permissions are incorrect.");
  }
  if (!roleAllowed("admin", mutationRoles) || roleAllowed("unknown", readRoles)) {
    throw new Error("Administrative role permissions are incorrect.");
  }
});
