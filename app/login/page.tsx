import type { Metadata } from "next";
import { Suspense } from "react";
import { fetchLoginAuthConfig } from "@/lib/server/storefront";
import LoginForm from "./_components/LoginForm";

export const metadata: Metadata = {
    title: "Sign In",
    description: "Sign in to your account to start streaming.",
};

async function LoginFormWithConfig() {
    const config = await fetchLoginAuthConfig();
    return <LoginForm initialSocialAuthConfig={config} />;
}

export default function LoginPage() {
    return (
        <Suspense fallback={<div className="fixed inset-0 z-[100] flex items-center justify-center bg-background" role="status" aria-label="Loading sign in"><span className="h-6 w-6 animate-spin rounded-full border-2 border-muted-foreground border-t-transparent" aria-hidden="true" /></div>}>
            <LoginFormWithConfig />
        </Suspense>
    );
}
