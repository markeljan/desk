# Submission packet (draft, not filed)

**Title:** Desk: Replayable risk review for paper proposals

**Short description:** Desk checks a hypothetical WETH proposal against Uniswap v3 spot and a 30-minute pool reference on Base. Fresh evidence within policy is eligible for human review; stale or missing evidence blocks that review; a price out of band or a spot/average divergence escalates. Each decision exports a checksum and evidence fields for reconstruction at the original block. The work is read-only: no signing, swaps, approvals, broker calls, or ledger writes.

## Required before entering

- [ ] Confirm whether Continuity covers the overlapping builds. Agentic Markets opened December 3; Desk's baseline was created for the separate December 5 Agentic Finance Hack with Siddarth Rudraraju. Use the baseline [4874b8e](https://github.com/markeljan/desk/commit/4874b8eec0cd05f63869b514bf904a038ef48a3a) and the [branch comparison](https://github.com/markeljan/desk/compare/4874b8eec0cd05f63869b514bf904a038ef48a3a...dot%2Fdesk-agentic-markets). The [workshop](https://streameth.org/ethglobal/ethglobal-2026?tab=videos&v=yt-wiwOtEXkZ8c) says other-hackathon extensions can generally use Continuity; it does not answer this overlap.
- [ ] Decide licensing with the coauthor(s). Public visibility alone is not an open-source license. Do not attribute AI-generated work to a person; document what Mark and teammates actually contributed to this extension. [AI-use disclosure](AI-USAGE.md)
- [ ] Follow the [demo script](DEMO.md). Record a narrated 2–4 minute, 720p-or-higher clip, without music, and verify playback signed out. The existing public production site points to the old baseline; do not give it as evidence of the new extension.
- [ ] If eligible, choose **Continuity** and **Uniswap** in the [Hacker Dashboard](https://ethglobal.com/events/agenticmarkets/home), rather than leaving the default From Scratch. File the separate [Uniswap Developer Feedback Form](https://developers.uniswap.org/hackathon-feedback) with the committed [FEEDBACK.md](../../FEEDBACK.md) URL. The organizer’s cutoff is December 6 at noon Eastern. Click Submit again after any edits.
- [ ] Do not select ENS, Bloxchain, Hedera, or Tachi based on this branch alone.

**Suggested question Mark can send to the organizer:** “Can we enter Desk in Continuity with only the new branch judged? We built the disclosed baseline for the Dec. 5 Agentic Finance Hack after Agentic Markets opened Dec. 3. The extensions are separate commits and the comparison shows exactly what’s new.” Include the comparison link above. No organizer message has been sent.
