"use client";

import { useEffect } from "react";
import { RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";

export default function ErrorPage({ error, retry }: { error: Error & { digest?: string }; retry: () => void }) {
    useEffect(() => { console.error(error); }, [error]);

    return (
        <main role="alert" className="flex min-h-[70vh] flex-col items-center justify-center gap-4 px-6 pt-16 text-center">
            <h1 className="text-2xl font-semibold text-foreground">Something went wrong</h1>
            <p className="max-w-sm text-sm text-muted-foreground">This page could not be displayed. Please try again.</p>
            <Button onClick={() => retry()} className="gap-2"><RotateCcw size={15} aria-hidden="true" /> Try Again</Button>
        </main>
    );
}
