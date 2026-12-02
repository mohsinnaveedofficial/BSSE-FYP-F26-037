import { Suspense } from "react";
import AuthSplit from "../../../components/auth/AuthSplit";
import LoginForm from "../../../components/auth/LoginForm";

export const metadata = { title: "Sign in · OpsIntel" };

export default function LoginPage() {
  return (
    <AuthSplit
      eyebrow="sign in"
      title="Pick up where the incident left off."
      lead="Sign in to your OpsIntel account to review investigations, proposals, and approval history."
    >
      <Suspense fallback={<div className="auth-card auth-panel mt-7 h-[260px]" />}>
        <LoginForm />
      </Suspense>
    </AuthSplit>
  );
}
