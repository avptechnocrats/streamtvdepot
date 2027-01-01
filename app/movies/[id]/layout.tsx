import type { Metadata } from "next";
import { fetchVideoMetadata } from "@/lib/server/storefront";

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
    return fetchVideoMetadata((await params).id);
}

export default function MovieDetailsLayout({ children }: { children: React.ReactNode }) {
    return children;
}
