# Orca handoff

Start from the `dot/desk-agentic-markets` patch. Use manual agent permissions and isolated worktrees without setup scripts or `.env` files. Start only agents already authorized on the Mac, with spending limited to the user's existing subscriptions. No agent should be given a production API key, brokerage token, wallet key, or database credential. If the development server ever needs provider access, use a separate gitignored runtime checkout and dedicated Vercel Development credentials after checking they do not target production. This demo does not require them.

## Parallel jobs

- **Claude Code:** Keep working on the Uniswap adapter and provenance, including a live read-only smoke test and provider failure behavior. Own `src/lib/agentic-markets/uniswap.ts`, the Uniswap API route, and a dedicated Uniswap test file. No swaps or signatures.
- **Gemini:** Implement a separate, read-only ENSv2 identity-evidence lane on Sepolia. Use the official Universal Resolver via a supported SDK, fixed or explicitly provided public demo records, and show provenance. Do not equate a name match with PM authority. Own a separate ENS integration folder and tests. No registration, wallet, or payments. Document whether it actually meets the event's ENS judging requirements.
- **Codex:** Review and test the paper-review policy and UI on the integration branch. Focus on provenance, decimal handling, missing/stale RPC data, and ensuring nothing changes the order ledger or existing approval boundary. Use a separate review worktree; do not merge or deploy.
- **Devin:** If an existing authorized subscription is available, use only the public repo for a read-only review of hackathon eligibility and judge evidence. No repository writes, session credentials, application access, paid overages, or third-party submissions. Add any handoff suggestions locally for Mark.

Stop when the assigned checks pass, a permission/payment blocker appears, or before 8 a.m. Eastern Dec. 6, whichever comes first. Leave commits and a short report. No production changes or hackathon submission. The deadline is noon Eastern on Dec. 6; the baseline is a different event and must be disclosed as such.
