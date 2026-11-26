import AuthSplit from "../../components/auth/AuthSplit";
import ForgotForm from "../../components/auth/ForgotForm";

export const metadata = { title: "Reset password · OpsIntel" };

export default function ForgotPasswordPage() {
  return (
    <AuthSplit
      eyebrow="password recovery"
      title="Reset your password."
      lead="Enter the email on your account and we'll walk you through issuing a new password."
    >
      <ForgotForm />
    </AuthSplit>
  );
}