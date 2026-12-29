import { publicApiClient } from "@/api/client";
import { useAuthStore } from "@/store/authStore";
import { ContentItem, HomeRow } from "@/types/models";
import type { HomeRowsPage } from "@/services/homeService";

export interface SeriesOut {
  id: string;
  title: string;
  description: string | null;
  rating?: number | null;
  created_at: string;
  thumbnail_url: string | null;
  total_seasons: number;
  access_type: "free" | "subscription" | "ppv" | "rental";
  trailer_url?: string | null;
  is_featured?: boolean;
  is_series_slider?: boolean;
  thumbnails?: {
    video_banner?: string | null;
    video_h_thumbnail?: string | null;
    video_w_thumbnail?: string | null;
  };
}

export interface SeriesEpisode {
  id: string;
  title: string;
  description: string | null;
  season_number: number;
  episode_number: number;
  duration_seconds: number | null;
  created_at?: string;
  thumbnail_url: string | null;
  has_media: boolean;
}

interface SeriesRowsResponse {
  rows: Array<Omit<HomeRow, "items"> & { items: SeriesOut[] }>;
  page: number;
  has_more: boolean;
}

function mapSeries(series: SeriesOut): ContentItem {
  return {
    id: series.id,
    title: series.title,
    description: series.description,
    rating: series.rating,
    created_at: series.created_at,
    content_type: "series",
    access_type: series.access_type === "ppv" ? "pay_per_view" : series.access_type,
    is_featured: series.is_featured,
    is_series_slider: series.is_series_slider,
    trailer_display_url: series.trailer_url && /\.(mp4|webm|m3u8)(?:[?#]|$)/i.test(series.trailer_url) ? series.trailer_url : null,
    thumbnails: {
      video_banner: series.thumbnails?.video_banner ?? null,
      video_h_thumbnail: series.thumbnails?.video_h_thumbnail || series.thumbnail_url,
      video_w_thumbnail: series.thumbnails?.video_w_thumbnail ?? null,
    },
  };
}

export async function fetchSeries(sort: "rating" | "latest", seriesSlider = false): Promise<ContentItem[]> {
  const { data } = await publicApiClient.get<SeriesOut[]>("/series", {
    params: { sort, page: 1, page_size: 30, ...(seriesSlider ? { series_slider: true } : {}) },
  });
  return (data ?? []).filter((series) => !seriesSlider || series.is_series_slider).map(mapSeries);
}

export async function fetchSeriesDetails(id: string): Promise<SeriesOut> {
  const { data } = await publicApiClient.get<SeriesOut>(`/series/${encodeURIComponent(id)}`);
  return data;
}

export async function fetchSeriesEpisodes(id: string): Promise<SeriesEpisode[]> {
  const { data } = await publicApiClient.get<SeriesEpisode[]>(`/series/${encodeURIComponent(id)}/episodes`);
  return data ?? [];
}

export async function authorizeSeriesEpisode(seriesId: string, episodeId: string): Promise<string> {
  const token = useAuthStore.getState().token;
  const { data } = await publicApiClient.post<{ stream_url: string }>(
    `/series/${encodeURIComponent(seriesId)}/episodes/${encodeURIComponent(episodeId)}/playback`,
    null,
    { headers: token ? { Authorization: `Bearer ${token}` } : {} },
  );
  return data.stream_url;
}

export async function fetchSeriesCategoryRowsPage(page = 1, pageSize = 3): Promise<HomeRowsPage> {
  const { data } = await publicApiClient.get<SeriesRowsResponse>("/home-contents", {
    params: { content_type: "series", page, page_size: pageSize, items_per_row: 12 },
  });
  return {
    rows: (data.rows ?? [])
      .filter((row) => row.content_type === "series")
      .map((row) => ({ ...row, items: row.items.map(mapSeries) })),
    page: data.page ?? page,
    hasMore: data.has_more === true,
  };
}

export async function fetchSeriesCategoryRows(): Promise<HomeRow[]> {
  return (await fetchSeriesCategoryRowsPage(1, 10)).rows;
}