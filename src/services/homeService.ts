import { publicApiClient } from "@/api/client";
import { HomeRow } from "@/types/models";

interface HomeResponse {
  rows: HomeRow[];
  page: number;
  has_more: boolean;
}

export interface HomeRowsPage {
  rows: HomeRow[];
  page: number;
  hasMore: boolean;
}

interface FetchHomeRowsParams {
  contentType?: string;
  page?: number;
  pageSize?: number;
  itemsPerRow?: number;
}

export async function fetchHomeRowsPage(params: FetchHomeRowsParams = {}): Promise<HomeRowsPage> {
  const {
    contentType = "video",
    page = 1,
    pageSize = 6,
    itemsPerRow = 12,
  } = params;

  const { data } = await publicApiClient.get<HomeResponse>("/home-contents", {
    params: {
      content_type: contentType === "movie" ? "video" : contentType,
      ...(contentType === "movie" ? { content_classification: "Movie" } : {}),
      page,
      page_size: pageSize,
      items_per_row: itemsPerRow,
    },
  });

  return { rows: data.rows ?? [], page: data.page ?? page, hasMore: data.has_more === true };
}

export async function fetchHomeRows(params: FetchHomeRowsParams = {}): Promise<HomeRow[]> {
  return (await fetchHomeRowsPage(params)).rows;
}
