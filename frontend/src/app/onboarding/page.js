import { Suspense } from "react";
import BrandLoader from "@/components/brand/BrandLoader";
import OnboardingFlow from "@/components/onboarding/OnboardingFlow";

export const metadata = { title: "Set up your team · OpsIntel" };

export default function OnboardingPage() {
  return (
    <Suspense fallback={<BrandLoader label="Preparing your workspace" />}>
      <OnboardingFlow />
    </Suspense>
  );
}
