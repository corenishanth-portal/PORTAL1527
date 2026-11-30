"use client";

import React, { useState, useCallback } from "react";
import OnboardingGate from "./OnboardingGate";
import ModernLoginForm from "@/frontend/components/ModernLoginForm";

interface LoginGateShellProps {
  schoolName?: string;
  schoolLogo?: string | null;
  defaultRole?: string | null;
  initialError?: string | null;
  initialReason?: string | null;
}

export default function LoginGateShell({
  schoolName = "SRT UNIVERSAL SCHOOL",
  schoolLogo = "/logo/srt-logo.svg",
  defaultRole = null,
  initialError = null,
  initialReason = null,
}: LoginGateShellProps) {
  const [readyForLogin, setReadyForLogin] = useState(false);

  const handleOnboardingComplete = useCallback(() => {
    setReadyForLogin(true);
  }, []);

  if (!readyForLogin) {
    return <OnboardingGate onComplete={handleOnboardingComplete} />;
  }

  return (
    <ModernLoginForm
      schoolName={schoolName}
      schoolLogo={schoolLogo}
      defaultRole={defaultRole}
      initialError={initialError}
      initialReason={initialReason}
    />
  );
}
