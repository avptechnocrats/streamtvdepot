"use client";

import { useQuery } from "@tanstack/react-query";
import { categoriesQueryKey, fetchCategories } from "@/lib/services/categories";

export function useCategories(type?: string, enabled = true) {
    const { data = [] } = useQuery({
        queryKey: categoriesQueryKey(type),
        queryFn: () => fetchCategories(type),
        enabled,
        staleTime: 5 * 60_000,
    });
    return data;
}
