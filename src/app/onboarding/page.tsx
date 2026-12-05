import type { Metadata } from "next";
import { OnboardingFlow } from "@/components/onboarding/OnboardingFlow";

export const metadata: Metadata = {
  title: "Onboard your organization — Desk",
  description:
    "Connect Apex Ridge Trading from zero: attach each data source, see what it changes in graph memory and governance, then launch the team chat.",
};

export default function OnboardingPage() {
  return <OnboardingFlow />;
}
