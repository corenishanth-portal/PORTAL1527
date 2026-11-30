import { redirect } from "next/navigation";
import { getCachedServerSession } from "@/backend/auth/sessionCache";
import LoginGateShell from "@/frontend/components/onboarding/LoginGateShell";
import { resolveLaunchRedirect } from "@/shared/roles/roleRegistry";

interface LoginPageProps {
  searchParams: Promise<{ error?: string; reason?: string; callbackUrl?: string; next?: string }>;
}

export default async function LoginPage(props: LoginPageProps) {
  const searchParams = await props.searchParams;
  const session = await getCachedServerSession();

  const decision = resolveLaunchRedirect({
    pathname: "/login",
    isAuthenticated: Boolean(session?.user?.id),
    role: session?.user?.role,
    nextParam: searchParams.next || searchParams.callbackUrl,
    hasReasonParam: Boolean(searchParams.reason || searchParams.error),
  });

  if (decision.action === "redirect" && decision.destination) {
    redirect(decision.destination);
  }

  return (
    <LoginGateShell
      schoolName="SRT UNIVERSAL SCHOOL"
      schoolLogo="/logo/srt-logo.svg"
      initialError={searchParams.error}
      initialReason={searchParams.reason}
    />
  );
}
