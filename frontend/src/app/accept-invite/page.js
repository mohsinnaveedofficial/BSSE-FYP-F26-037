import { Suspense } from "react";
import AuthSplit from "../../components/auth/AuthSplit";
import AcceptInviteForm from "../../components/auth/AcceptInviteForm";

export const metadata = { title: "Join your team · OpsIntel" };

export default function AcceptInvitePage() {
  return (
    <AuthSplit
      eyebrow="team invitation"
      title="Join your team on OpsIntel."
      lead="Set a password to activate your account. You'll be signed in straight away."
    >
      <Suspense fallback={<div className="auth-card auth-panel mt-7 h-[280px]" />}>
        <AcceptInviteForm />
      </Suspense>
    </AuthSplit>
  );
}
