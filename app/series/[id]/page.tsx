import type { Metadata } from "next";
import { Suspense } from "react";
import SeriesDetails from "../_components/SeriesDetails";
import { fetchSeriesMetadata } from "@/lib/server/storefront";

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
    return fetchSeriesMetadata((await params).id);
}

export default async function SeriesDetailsPage({ params }: { params: Promise<{ id: string }> }) {
    const { id } = await params;
    return <Suspense fallback={<div role="status" aria-label="Loading series" className="min-h-[65vh] animate-pulse bg-secondary/40" />}><SeriesDetails key={id} id={id} /></Suspense>;
}