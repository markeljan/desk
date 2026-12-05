import { afterEach, describe, expect, it, vi } from "vitest";
import { resolveAccess, runWithAccess, withDeskAccess } from "@/lib/auth/access";
import { SESSION_COOKIE, decodeSession, encodeSession } from "@/lib/auth/session";
import { getEnv } from "@/lib/env";
import { getCollections } from "@/lib/db/mongo";
import { getAutonomyMandate, updateAutonomyMandate, resetAutonomyMandate } from "@/lib/ledger/autonomy";

function cookieFor(login: string) {
  return new Headers({ cookie: `${SESSION_COOKIE}=${encodeURIComponent(encodeSession({ login, name: null, avatarUrl: null }))}` });
}

describe("GitHub-gated live demo access", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("signs and verifies sessions, rejecting tampering", () => {
    const token = encodeSession({ login: "markeljan", name: "M", avatarUrl: null });
    expect(decodeSession(token)?.login).toBe("markeljan");
    const [body, sig] = token.split(".");
    const forged = Buffer.from(JSON.stringify({ login: "siddarth17", exp: 9e9 })).toString("base64url");
    expect(decodeSession(`${forged}.${sig}`)).toBeNull();
    expect(decodeSession(`${body}.x${sig}`)).toBeNull();
  });

  it("only allowlisted GitHub logins get live mode once login is enforced", () => {
    vi.stubEnv("DESK_REQUIRE_LOGIN", "true");
    expect(resolveAccess(cookieFor("markeljan")).mode).toBe("live");
    expect(resolveAccess(cookieFor("SidDarth17")).mode).toBe("live");
    expect(resolveAccess(cookieFor("someone-else")).mode).toBe("guest");
    expect(resolveAccess(new Headers()).mode).toBe("guest");
    vi.stubEnv("DESK_LIVE_GITHUB_LOGINS", "someone-else");
    expect(resolveAccess(cookieFor("someone-else")).mode).toBe("live");
    expect(resolveAccess(cookieFor("markeljan")).mode).toBe("guest");
  });

  it("guests get blanked credentials, an isolated memory store and their own mandate", async () => {
    vi.stubEnv("DESK_REQUIRE_LOGIN", "true");
    vi.stubEnv("ANTHROPIC_API_KEY", "sk-ant-live-key");
    vi.stubEnv("MONGODB_URI", "mongodb+srv://u:p@cluster.example.net");
    vi.stubEnv("BROKERAGE_ADAPTER", "robinhood_mcp");
    const guest = resolveAccess(new Headers());
    const live = resolveAccess(cookieFor("markeljan"));

    runWithAccess(guest, () => {
      const env = getEnv();
      expect(env.guestMode).toBe(true);
      expect(env.anthropicApiKey).toBe("");
      expect(env.hasAnthropic).toBe(false);
      expect(env.hasMongoDb).toBe(false);
      expect(env.hasCognee).toBe(false);
      expect(env.hasCoder).toBe(false);
      expect(env.hasYou).toBe(false);
      expect(env.brokerageAdapter).toBe("paper_deterministic");
    });
    runWithAccess(live, () => {
      expect(getEnv().guestMode).toBe(false);
      expect(getEnv().hasAnthropic).toBe(true);
    });
    expect(await runWithAccess(guest, () => getCollections())).toHaveProperty("mode", "memory_fallback");

    runWithAccess(live, () => resetAutonomyMandate());
    runWithAccess(guest, () => updateAutonomyMandate({ maxAutoNotionalUsd: 150_000 }));
    expect(runWithAccess(live, () => getAutonomyMandate().maxAutoNotionalUsd)).toBe(100_000);
    expect(runWithAccess(guest, () => getAutonomyMandate().maxAutoNotionalUsd)).toBe(150_000);
  });

  it("fails closed outside a request scope when login is enforced", () => {
    vi.stubEnv("DESK_REQUIRE_LOGIN", "true");
    vi.stubEnv("ANTHROPIC_API_KEY", "sk-ant-live-key");
    expect(getEnv().guestMode).toBe(true);
  });

  it("withDeskAccess scopes route handlers to the caller", async () => {
    vi.stubEnv("DESK_REQUIRE_LOGIN", "true");
    const handler = withDeskAccess(async (_request: Request) => getEnv().guestMode);
    expect(await handler(new Request("http://x/api", { headers: cookieFor("markeljan") }))).toBe(false);
    expect(await handler(new Request("http://x/api"))).toBe(true);
  });
});
