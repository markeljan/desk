# Two-to-three-minute Agentic Markets walkthrough

**0:00–0:25 — What is new.** “Desk started as the paper-trading prototype Siddarth and I built for the December 5 Agentic Finance Hack. The new branch is a separate extension for Agentic Markets: it adds independently sourced market and identity evidence without widening anyone’s trading permissions.” Show the earlier commit and new diff. The two events overlap; disclose both. Confirm Continuity treatment before submitting.

**0:25–1:05 — What a risk reviewer can verify.** Open `/agentic-markets`, click **Load Uniswap evidence**, and point out the block, timestamp, v3 pool and units. The spot is USDC per WETH, not a swap quote or oracle. It is a fixed WETH/USDC 0.05% Base pool resolved through the factory and sampled at a single block. Do not turn raw liquidity into a dollar figure.

**1:05–1:45 — Same policy, two outcomes.** Use the observed market reference to show an in-band paper review. Enter a price more than 1% from it to show escalation. Neither path signs, approves, creates a ticket or sends an order. With evidence missing or too old, the review is blocked.

**1:45–2:05 — Optional identity evidence.** Show the ENS reference and linked Ethereum block if resolution works. The default is a public record, not a Desk agent or a PM login. No new agent name was registered and this does not qualify the branch for an ENS prize by itself.

**2:05–2:30 — Close.** “The important thing is not that the agent gets to trade. It’s that the reviewer can see the observation and the policy, independently check both, and tell when the evidence is too old to use.”

Record at 720p or higher with narration, no music, and a total runtime of 2–4 minutes. The organizer’s cutoff is Sunday, December 6 at noon Eastern. Attach the repository and video through the official dashboard. For Uniswap Continuity, confirm eligibility, clarify the open-source license with collaborators, and separately send the developer feedback form with a link to the committed `FEEDBACK.md`. Re-submit after any entry edits. None is performed by this branch.

## Recorded cloud smoke observations

- Uniswap API: HTTP 200 on the local production build. Base 8453, block 66656404 at 2026-12-06 01:47:36 UTC, pool `0xd0b53d9277642d899df5c87a3966a349a798f224`, 1346.92 USDC/WETH. At that historical observation, hypothetical reference prices 1350.00 and 1375.00 yield 23 and 209 basis points respectively, in-band and escalated. These are not fill receipts.
- The ENS route resolved the public example `ens.eth` at Ethereum block 26567965 in a local development-server check. This is not a hosted or signed-in verification. Use a new block for a live walkthrough.
