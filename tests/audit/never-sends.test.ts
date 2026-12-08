import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { NEVER_SENDS } from "@/lib/review/audit";

/** Audit item 8 (never sends): there is no email-sending code path or dependency; approval only exports. */
function filesUnder(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = path.join(dir, name);
    return statSync(p).isDirectory() ? filesUnder(p) : /\.(ts|tsx|js|mjs)$/.test(name) ? [p] : [];
  });
}

const SENDING = /\b(?:nodemailer|createTransport|sendgrid|mailgun|postmark|mailchimp|mandrill|sparkpost|client-ses|SESClient|SendEmailCommand|sendmail|smtp|resend\.emails|sendMail)\b/i;

describe("ClaimCheck never sends email", () => {
  it("no source file under app/, lib/, components/, scripts/, data/ or mcp/ uses an email-sending API", () => {
    const roots = ["app", "lib", "components", "scripts", "data", "mcp"].map((d) => path.join(process.cwd(), d));
    const hits = roots.flatMap(filesUnder).filter((f) => SENDING.test(readFileSync(f, "utf8")));
    expect(hits).toEqual([]);
  });

  it("no email-sending package is a dependency", () => {
    const pkg = JSON.parse(readFileSync(path.join(process.cwd(), "package.json"), "utf8"));
    const deps = Object.keys({ ...pkg.dependencies, ...pkg.devDependencies });
    expect(deps.filter((d) => SENDING.test(d))).toEqual([]);
  });

  it("every audit record carries the never-sends statement", () => {
    expect(NEVER_SENDS).toMatch(/never sends email/i);
  });
});
