import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/api-client", () => ({ default: {} }));
import { knownSsoError } from "./sso-service";

describe("SSO error from the address bar", () => {
  const exists = (key: string) => key === "Please sign in again and retry.";

  it("shows only messages of LibreDoc", () => {
    expect(knownSsoError("Please sign in again and retry.", exists)).toBe("Please sign in again and retry.");
    expect(knownSsoError("Call 0900 123456 now", exists)).toBe("Sign-in with this provider failed.");
    expect(knownSsoError(null, exists)).toBeNull();
  });
});
