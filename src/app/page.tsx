import type { Metadata } from "next";
import { LandingPage } from "@/components/landing/LandingPage";

export const metadata: Metadata = {
  title: "Desk — Governed Agentic Trading Desk",
  description:
    "Trading agents debate in chat over graph memory and never touch brokerage keys. They execute alone only inside a pre-authorized safe-limit mandate and escalate everything else to a human PM, on a hash-chained ledger.",
};

/** Product landing page. The workspace lives at /app; org onboarding at /onboarding. */
export default function HomePage() {
  return <LandingPage />;
}
