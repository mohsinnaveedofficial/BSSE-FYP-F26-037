import { Suspense } from "react";
import AuthSplit from "../../components/auth/AuthSplit";
import VerifyEmailForm from "../../components/auth/VerifyEmailForm";

export const metadata = { title: "Verify email · OpsIntel" };

const highlights = [
  ["Scoped connections", "Verification is required before you can connect a repository."],
  ["Approval identity", "Verified accounts are the only ones eligible to approve writes."],
  ["Notification routing", "Incident and approval notices are tied to a verified address."],
];

export default function VerifyEmailPage() {
  return (
    <AuthSplit
      eyebrow="email verification"
      title="Confirm your address."
      lead="Verification keeps incident notifications and approval requests going to the right person."
      highlights={highlights}
    >
      <Suspense fallback={<div className="auth-card auth-panel mt-7 p-4 text-[12px] text-[#5d6660]">Loading verification form…</div>}>
        <VerifyEmailForm />
      </Suspense>
    </AuthSplit>
  );
}