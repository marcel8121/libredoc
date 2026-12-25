import { describe, expect, it } from "vitest";
import { addressOf, emptyForm, fromProvider, parseAddress, toInput, validAddress, withServerType } from "./ldap-form";

describe("LDAP form", () => {
  it("reads and writes server addresses", () => {
    expect(parseAddress("ldaps://dc1.example.org")).toEqual({ encryption: "ldaps", host: "dc1.example.org", port: "636" });
    expect(parseAddress("ldap://[::1]:3890/")).toEqual({ encryption: "starttls", host: "[::1]", port: "3890" });
    expect(addressOf({ encryption: "starttls", host: " dc1 ", port: "389" })).toBe("ldap://dc1:389");
  });

  it("only accepts a plain host name and a valid port", () => {
    const form = { ...emptyForm, host: "dc1.example.org" };
    expect(validAddress(form)).toBe(true);
    for (const host of ["", "ldaps://dc1", "dc1/x", "user@dc1", "dc 1"]) expect(validAddress({ ...form, host })).toBe(false);
    expect(validAddress({ ...form, port: "70000" })).toBe(false);
  });

  it("fills in the search settings for the chosen server type", () => {
    expect(emptyForm.usernameAttribute).toBe("sAMAccountName");
    expect(withServerType(emptyForm, "generic").usernameAttribute).toBe("uid");
  });

  it("always asks for encryption and leaves an unchanged password out", () => {
    const input = toInput({ ...emptyForm, host: "dc1", port: "389", encryption: "starttls" });
    expect(input).toMatchObject({ url: "ldap://dc1:389", startTls: true, name: "Active Directory" });
    expect(input).not.toHaveProperty("bindPassword");
  });

  it("keeps the values of a saved provider", () => {
    const saved = { ...toInput({ ...emptyForm, host: "dc1", baseDn: "dc=x", bindDn: "svc" }), id: "1", hasBindPassword: true } as any;
    expect(toInput(fromProvider(saved))).toEqual({ ...saved, id: undefined, hasBindPassword: undefined });
  });
});
