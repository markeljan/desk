export type EnsEvidence = {
  name: string;
  address: string | null;
  chainId: 1;
  blockNumber: string;
  blockTimestamp: string;
  state: "observed" | "match" | "mismatch" | "unresolved";
};

export function addressMatch(address: string | null, expected: string | undefined): EnsEvidence["state"] {
  if (!address || /^0x0{40}$/i.test(address)) return "unresolved";
  if (!expected) return "observed";
  if (!/^0x[\da-f]{40}$/i.test(expected) || /^0x0{40}$/i.test(expected)) throw new Error("Invalid reference address");
  return address.toLowerCase() === expected.toLowerCase() ? "match" : "mismatch";
}

// This operator-set demo reference deliberately supports ASCII .eth names only.
export function demoEnsName(value = "ens.eth"): string {
  const name = value.trim().toLowerCase();
  if (name.length > 128 || !/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+eth$/.test(name)) {
    throw new Error("Unsupported ENS reference name");
  }
  return name;
}
