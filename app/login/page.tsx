import { redirect } from "next/navigation";
import { isAccessCodeConfigured, sanitizeNextPath } from "@/lib/auth/access";
import { StatusPage } from "@/components/status-page";
import { LoginForm } from "./form";

export const dynamic = "force-dynamic";

interface LoginPageProps {
  searchParams: Promise<{ next?: string }>;
}

export default async function LoginPage({ searchParams }: LoginPageProps) {
  if (!isAccessCodeConfigured()) {
    redirect("/");
  }

  const params = await searchParams;
  const nextPath = sanitizeNextPath(params?.next);

  return (
    <StatusPage title="ClaimCheck Access" description="This demo is protected by an access code. Enter the code below to proceed.">
      <div className="max-w-md">
        <LoginForm nextPath={nextPath} />
      </div>
    </StatusPage>
  );
}
