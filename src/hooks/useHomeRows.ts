import { useMemo } from "react";
import { useInfiniteQuery } from "@tanstack/react-query";
import { fetchHomeRowsPage } from "@/services/homeService";
import { fetchSeriesCategoryRowsPage } from "@/services/seriesService";

interface UseHomeRowsOptions {
  contentType?: string;
  enabled?: boolean;
  pageSize?: number;
}

export function useHomeRows(options: UseHomeRowsOptions = {}) {
  const { contentType = "video", enabled = true, pageSize = 3 } = options;

  const query = useInfiniteQuery({
    queryKey: ["home-rows-infinite", contentType, pageSize],
    initialPageParam: 1,
    queryFn: ({ pageParam }) => contentType === "series"
      ? fetchSeriesCategoryRowsPage(pageParam, pageSize)
      : fetchHomeRowsPage({ contentType, page: pageParam, pageSize }),
    getNextPageParam: lastPage => lastPage.hasMore ? lastPage.page + 1 : undefined,
    enabled,
    staleTime: 2 * 60 * 1000,
  });
  const data = useMemo(() => {
    const seen = new Set<string>();
    return (query.data?.pages.flatMap(page => page.rows) ?? []).filter(row => {
      const key = `${row.content_type}:${row.category_id}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }, [query.data]);
  return { ...query, data };
}
