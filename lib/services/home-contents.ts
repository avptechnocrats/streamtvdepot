import axios from "axios";
import publicApiClient from "./public-client";
import type { ThumbnailView } from "./categories";

export const HOME_CONTENT_ITEMS_PER_ROW = 12;

interface HomeVideoItemThumbnails {
    video_title_image?: string | null;
    video_banner: string | null;
    video_h_thumbnail: string | null;
    video_w_thumbnail: string | null;
}

export interface HomeVideoItem {
    id: string;
    title: string;
    categories?: string[];
    age_rating?: string | null;
    duration?: number | null;
    content_classification?: string | null;
    short_description?: string | null;
    description?: string | null;
    access_type?: string | null;
    subscription_plan_ids?: string[];
    video_display_url?: string | null;
    hls_url?: string | null;
    hls_display_url?: string | null;
    trailer_display_url?: string | null;
    trailer_hls_url?: string | null;
    rating: number | null;
    publish_at: string | null;
    created_at: string;
    thumbnails: HomeVideoItemThumbnails;
}

export interface HomeCategoryRow {
    category_id: string;
    category_name: string;
    category_slug: string;
    content_type: string;
    thumbnail_view?: ThumbnailView;
    items: HomeVideoItem[];
}

interface HomeContentsResponse {
    rows: HomeCategoryRow[];
    page: number;
    page_size: number;
    has_more: boolean;
}

interface FetchHomeContentRowsParams {
    page?: number;
    pageSize?: number;
    itemsPerRow?: number;
    categoryId?: string;
    contentType?: string;
    contentClassification?: string;
}

function isTenantlessLocalRequest(): boolean {
    if (typeof window === "undefined") return false;

    const hostname = window.location.hostname.toLowerCase();
    const hasConfiguredClient = Boolean(process.env.NEXT_PUBLIC_CLIENT_SLUG);

    return ["localhost", "127.0.0.1", "0.0.0.0"].includes(hostname) && !hasConfiguredClient;
}

export async function fetchHomeVideoRows({
    page = 1,
    pageSize = 3,
    itemsPerRow = HOME_CONTENT_ITEMS_PER_ROW,
    categoryId,
    contentType = "video",
    contentClassification,
}: FetchHomeContentRowsParams = {}): Promise<HomeContentsResponse> {
    if (isTenantlessLocalRequest()) {
        return {
            rows: [],
            page,
            page_size: pageSize,
            has_more: false,
        };
    }

    try {
        const { data } = await publicApiClient.get<HomeContentsResponse>("/home-contents", {
            params: {
                content_type: contentType,
                page,
                page_size: pageSize,
                items_per_row: itemsPerRow,
                ...(contentClassification ? { content_classification: contentClassification } : {}),
                ...(categoryId ? { category_id: categoryId } : {}),
            },
        });

        return data;
    } catch (error) {
        if (axios.isAxiosError(error) && [404, 500].includes(error.response?.status ?? 0)) {
            return {
                rows: [],
                page,
                page_size: pageSize,
                has_more: false,
            };
        }

        throw error;
    }
}

export function homeVideoRowsQueryOptions(page: number) {
    return {
        queryKey: ["home-video-rows", page] as const,
        queryFn: () => fetchHomeVideoRows({ page }),
        staleTime: 60_000,
        retry: false as const,
    };
}

// Infinite scroll: UI should call fetchHomeVideoRows({ page, ... }) as needed.
// Remove fetchAllHomeVideoRows; paging is now UI-driven.