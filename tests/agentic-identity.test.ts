import { describe, expect, it } from "vitest";
import { addressMatch, demoEnsName } from "../src/lib/agentic-markets/identity";

describe("ENS reference evidence", () => {
  const address = `0x${"ab".repeat(20)}`;
  const other = `0x${"cd".repeat(20)}`;
  it("distinguishes discovery from a configured reference match", () => {
    expect(addressMatch(address, undefined)).toBe("observed");
    expect(addressMatch(address, `0x${"AB".repeat(20)}`)).toBe("match");
    expect(addressMatch(address, other)).toBe("mismatch");
  });
  it("accepts only bounded ASCII .eth names", () => {
    expect(demoEnsName()).toBe("ens.eth");
    expect(demoEnsName(" Sub.ENS.ETH ")).toBe("sub.ens.eth");
    expect(() => demoEnsName("https://ens.eth")).toThrow();
    expect(() => demoEnsName("é.eth")).toThrow();
    expect(() => demoEnsName("ens..eth")).toThrow();
  });
  it("does not treat missing or zero values as matches", () => {
    const zero = `0x${"00".repeat(20)}`;
    expect(addressMatch(null, address)).toBe("unresolved");
    expect(addressMatch(zero, zero)).toBe("unresolved");
    expect(() => addressMatch(address, "invalid")).toThrow();
  });
});
