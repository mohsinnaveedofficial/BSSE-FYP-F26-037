import AuthSplit from "../../../components/auth/AuthSplit";
import SignupForm from "../../../components/auth/SignupForm";

export const metadata = { title: "Create account · OpsIntel" };

export default function SignupPage() {
  return (
    <AuthSplit
      eyebrow="create account"
      title="Start with a read-only connection."
      lead="Create your OpsIntel account. Nothing is written to your infrastructure until you enable remediation and approve an action."
    >
      <SignupForm />
    </AuthSplit>
  );
}