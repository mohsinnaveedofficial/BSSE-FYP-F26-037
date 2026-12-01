import { Suspense } from "react";
import AuthSplit from "../../components/auth/AuthSplit";
import PasswordResetView from "../../components/auth/PasswordResetView";

export const metadata = { title: "Choose a new password · OpsIntel" };

async function ResetPasswordContent({ searchParams }) {
  const params = await searchParams;
  const email = typeof params?.email === "string" ? params.email : "";

  return <PasswordResetView initialEmail={email} />;
}

export default function ResetPasswordPage({ searchParams }) {
  return (
    <Suspense
      fallback={
        <AuthSplit
          eyebrow="password reset"
          title="Checking your reset link."
          lead="One moment while we validate the reset request in this browser."
        >
          <div className="auth-card auth-panel mt-7 p-4 text-[12px] text-[#5d6660]" role="status">
            Checking reset request…
          </div>
        </AuthSplit>
      }
    >
      <ResetPasswordContent searchParams={searchParams} />
    </Suspense>
  );
}