import assert from "node:assert/strict";
import { it } from "node:test";
import { httpApi } from "./httpApi.ts";

it("requests a code and signs in with cookies, preserving leading zeros", async (t) => {
  const login = "viewer@example.org";
  const requests: unknown[] = [];
  t.mock.method(globalThis, "fetch", async (path: string, init: RequestInit) => {
    requests.push([path, init.method, init.credentials, JSON.parse(String(init.body))]);
    return Response.json(path.endsWith("/code") ? { sent: true, resend_after_secs: 60 } : { user: { email: login } });
  });
  assert.equal((await httpApi.requestCode(login)).resend_after_secs, 60);
  assert.equal((await httpApi.signIn(login, "012345")).user.email, login);
  assert.deepEqual(requests, [
    ["/api/auth/code", "POST", "same-origin", { login }],
    ["/api/auth/login", "POST", "same-origin", { login, code: "012345" }],
  ]);
});

it("admin creates an account with email and can update that email", async (t) => {
  const requests: unknown[] = [];
  t.mock.method(globalThis, "fetch", async (path: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body));
    requests.push([path, init.method, body]);
    return Response.json({ id: 1, ...body });
  });
  const user = await httpApi.createUser("viewer", "a@example.org");
  await httpApi.setUserEmail(user.id, "b@example.org");
  assert.deepEqual(requests, [
    ["/api/admin/users", "POST", { name: "viewer", email: "a@example.org" }],
    ["/api/admin/users/1/email", "PUT", { email: "b@example.org" }],
  ]);
});
