import { afterEach, describe, expect, it } from "vitest";
import { computeAccessCookie, readCredentials } from "@/lib/auth/access";
import { GET as smePack } from "@/app/api/sme-pack/route";

const headers = (h: Record<string, string>) => new Headers(h);

describe("readCredentials (S2: one parser for the key and both cookies)", () => {
  it("reads a Bearer key, an X-API-Key, and both signed cookies", () => {
    expect(readCredentials(headers({ authorization: "Bearer  abc " }))).toEqual({ key: "abc", accessCookie: null, sessionCookie: null });
    expect(readCredentials(headers({ "x-api-key": " xyz " })).key).toBe("xyz");
    expect(readCredentials(headers({ authorization: "Bearer one", "x-api-key": "two" })).key).toBe("one");
    const c = readCredentials(headers({ cookie: "other=1; cc_access=a%2Fb; cc_session=s1" }));
    expect(c).toEqual({ key: null, accessCookie: "a/b", sessionCookie: "s1" });
  });

  it("ignores a non-Bearer authorization scheme and tolerates a malformed escape", () => {
    expect(readCredentials(headers({ authorization: "Basic abc" })).key).toBeNull();
    expect(readCredentials(headers({ cookie: "cc_access=%E0%A4%A" })).accessCookie).toBe("%E0%A4%A");
  });
});

describe("B1: /api/sme-pack has the export-route guard", () => {
  afterEach(() => {
    delete process.env.CLAIMCHECK_API_KEY;
    delete process.env.CLAIMCHECK_ACCESS_CODE;
  });

  it("refuses a request with no key or cookie when an API key is configured", async () => {
    process.env.CLAIMCHECK_API_KEY = "configured-key";
    const res = await smePack(new Request("http://test/api/sme-pack"));
    expect(res.status).toBe(401);
  });

  it("serves the pack with the right key, or with a valid access cookie in a hosted demo", async () => {
    process.env.CLAIMCHECK_API_KEY = "configured-key";
    process.env.CLAIMCHECK_ACCESS_CODE = "hosted-code";
    const withKey = await smePack(new Request("http://test/api/sme-pack?format=csv", { headers: { "x-api-key": "configured-key" } }));
    expect(withKey.status).toBe(200);
    const withCookie = await smePack(new Request("http://test/api/sme-pack", { headers: { cookie: `cc_access=${computeAccessCookie()}` } }));
    expect(withCookie.status).toBe(200);
    const wrongKey = await smePack(new Request("http://test/api/sme-pack", { headers: { authorization: "Bearer wrong" } }));
    expect(wrongKey.status).toBe(401);
  });
});
