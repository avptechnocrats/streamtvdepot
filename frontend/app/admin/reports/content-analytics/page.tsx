"use client";

import { useDeferredValue, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { CartesianGrid, Line, LineChart, XAxis, YAxis } from "recharts";
import {
  AlertCircle,
  ChevronLeft,
  ChevronRight,
  Clock3,
  Download,
  PlayCircle,
  RefreshCw,
  Search,
  Users,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from "@/components/ui/chart";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  fetchContentAnalytics,
  type AnalyticsContentType,
  type ContentAnalyticsItem,
} from "@/lib/api";

const labels: Record<Exclude<AnalyticsContentType, "all">, string> = {
  video: "Video",
  episode: "Episode",
  live_stream: "Live channel",
  ppv_event: "PPV event",
};
const chartConfig = {
  starts: { label: "Playback starts", color: "hsl(var(--primary))" },
} satisfies ChartConfig;
const hours = (seconds: number) =>
  `${(seconds / 3600).toLocaleString(undefined, { maximumFractionDigits: 1 })} h`;

function Metric({
  label,
  value,
  note,
  icon: Icon,
}: {
  label: string;
  value: string;
  note: string;
  icon: React.ElementType;
}) {
  return (
    <div className="rounded-lg border border-border bg-card p-4">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-semibold uppercase text-muted-foreground">
          {label}
        </span>
        <Icon size={17} className="text-primary" />
      </div>
      <p className="mt-3 text-2xl font-display font-700">{value}</p>
      <p className="mt-1 text-xs text-muted-foreground">{note}</p>
    </div>
  );
}

function csvCell(value: string | number): string {
  const text = String(value);
  return `"${(/^[\s]*[=+@\-\t\r]/.test(text) ? `'${text}` : text).replaceAll('"', '""')}"`;
}

export default function ContentAnalyticsPage() {
  const [days, setDays] = useState(30);
  const [contentType, setContentType] = useState<AnalyticsContentType>("all");
  const [search, setSearch] = useState("");
  const deferredSearch = useDeferredValue(search.trim());
  const [page, setPage] = useState(1);
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState(false);
  const params = {
    days,
    content_type: contentType,
    search: deferredSearch,
    page,
  };
  const { data, isLoading, isFetching, isError, refetch } = useQuery({
    queryKey: ["content-analytics", params],
    queryFn: () => fetchContentAnalytics(params),
  });

  async function exportCsv() {
    setExporting(true);
    setExportError(false);
    try {
      const items: ContentAnalyticsItem[] = [];
      let exportPage = 1;
      let total = 0;
      do {
        const result = await fetchContentAnalytics({
          ...params,
          page: exportPage,
          page_size: 500,
        });
        items.push(...result.items);
        total = result.total;
        exportPage += 1;
        if (!result.items.length) break;
      } while (items.length < total && exportPage <= 10000);
      const lines = [
        [
          "Title",
          "Type",
          "Playback starts",
          "Signed-in viewers",
          "Watch seconds",
          "Completions",
          "Error sessions",
          "Buffer events",
          "Sampled peak live sessions",
        ],
        ...items.map((item) => [
          item.title,
          labels[item.content_type],
          item.starts,
          item.viewers,
          item.watch_seconds,
          item.completions,
          item.error_sessions,
          item.buffers,
          item.peak_live_sessions ?? "",
        ]),
      ];
      const url = URL.createObjectURL(
        new Blob(
          [lines.map((line) => line.map(csvCell).join(",")).join("\r\n")],
          { type: "text/csv;charset=utf-8" },
        ),
      );
      const link = document.createElement("a");
      link.href = url;
      link.download = `content-analytics-${data?.period_start ?? "report"}.csv`;
      link.click();
      URL.revokeObjectURL(url);
    } catch {
      setExportError(true);
    } finally {
      setExporting(false);
    }
  }

  return (
    <div className="space-y-6 p-5 sm:p-8">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-display font-700">Content Analytics</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Playback performance across your catalog
          </p>
        </div>
        <div className="flex gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => refetch()}
            disabled={isFetching}
          >
            <RefreshCw size={15} className={isFetching ? "animate-spin" : ""} />
            <span className="ml-2">Refresh</span>
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={exportCsv}
            disabled={!data?.total || exporting}
          >
            <Download size={15} />
            <span className="ml-2">
              {exporting ? "Exporting..." : "Export CSV"}
            </span>
          </Button>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <Select
          value={String(days)}
          onValueChange={(value) => {
            setDays(Number(value));
            setPage(1);
          }}
        >
          <SelectTrigger className="w-[150px]" aria-label="Date range">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="7">Last 7 days</SelectItem>
            <SelectItem value="30">Last 30 days</SelectItem>
            <SelectItem value="90">Last 90 days</SelectItem>
            <SelectItem value="365">Last 365 days</SelectItem>
          </SelectContent>
        </Select>
        <Select
          value={contentType}
          onValueChange={(value) => {
            setContentType(value as AnalyticsContentType);
            setPage(1);
          }}
        >
          <SelectTrigger className="w-[170px]" aria-label="Content type">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All content</SelectItem>
            <SelectItem value="video">Videos</SelectItem>
            <SelectItem value="episode">Episodes</SelectItem>
            <SelectItem value="live_stream">Live channels</SelectItem>
            <SelectItem value="ppv_event">PPV events</SelectItem>
          </SelectContent>
        </Select>
        <div className="relative w-full sm:max-w-xs">
          <Search
            size={16}
            className="absolute left-3 top-3 text-muted-foreground"
          />
          <Input
            className="pl-9"
            aria-label="Search content"
            placeholder="Search content"
            value={search}
            maxLength={100}
            onChange={(event) => {
              setSearch(event.target.value);
              setPage(1);
            }}
          />
        </div>
      </div>
      {exportError && (
        <p role="alert" className="text-sm text-destructive">
          Export failed. Please try again.
        </p>
      )}
      {isLoading ? (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {Array.from({ length: 4 }, (_, index) => (
            <div
              key={index}
              className="h-28 animate-pulse rounded-lg border bg-card"
            />
          ))}
        </div>
      ) : isError || !data ? (
        <div
          role="alert"
          className="rounded-lg border bg-card p-6 text-sm text-muted-foreground"
        >
          Analytics are unavailable. Refresh to try again.
        </div>
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <Metric
              label="Playback starts"
              value={data.summary.starts.toLocaleString()}
              note="Sessions that started playing"
              icon={PlayCircle}
            />
            <Metric
              label="Signed-in viewers"
              value={data.summary.signed_in_viewers.toLocaleString()}
              note="Unique authenticated accounts"
              icon={Users}
            />
            <Metric
              label="Watch time"
              value={hours(data.summary.watch_seconds)}
              note={`${data.summary.starts ? Math.round(data.summary.watch_seconds / data.summary.starts / 60).toLocaleString() : 0} min average per start`}
              icon={Clock3}
            />
            <Metric
              label="Error sessions"
              value={data.summary.error_sessions.toLocaleString()}
              note={`${data.summary.startup_failures.toLocaleString()} failed before playback`}
              icon={AlertCircle}
            />
          </div>
          <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,2fr)_minmax(240px,1fr)]">
            <div className="rounded-lg border border-border bg-card p-4">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h2 className="text-sm font-semibold">Playback starts</h2>
                <span className="text-xs text-muted-foreground">
                  {data.period_start} to {data.period_end} UTC
                </span>
              </div>
              {data.daily.length ? (
                <ChartContainer
                  className="mt-4 h-[230px] w-full"
                  config={chartConfig}
                >
                  <LineChart
                    data={data.daily}
                    margin={{ left: 0, right: 12, top: 8 }}
                  >
                    <CartesianGrid vertical={false} />
                    <XAxis
                      dataKey="date"
                      tickFormatter={(value) => value.slice(5)}
                      tickLine={false}
                      axisLine={false}
                      minTickGap={24}
                    />
                    <YAxis
                      allowDecimals={false}
                      width={35}
                      tickLine={false}
                      axisLine={false}
                    />
                    <ChartTooltip content={<ChartTooltipContent />} />
                    <Line
                      type="monotone"
                      dataKey="starts"
                      stroke="var(--color-starts)"
                      strokeWidth={2}
                      dot={false}
                    />
                  </LineChart>
                </ChartContainer>
              ) : (
                <p className="py-20 text-center text-sm text-muted-foreground">
                  No playback activity in this period.
                </p>
              )}
            </div>
            <div className="rounded-lg border border-border bg-card p-4">
              <h2 className="text-sm font-semibold">Platforms</h2>
              <div className="mt-4 divide-y divide-border">
                {data.platforms.length ? (
                  data.platforms.map((platform) => (
                    <div
                      className="flex justify-between py-3 text-sm"
                      key={platform.platform}
                    >
                      <span className="capitalize text-muted-foreground">
                        {platform.platform}
                      </span>
                      <span className="font-medium">
                        {platform.starts.toLocaleString()}
                      </span>
                    </div>
                  ))
                ) : (
                  <p className="py-4 text-sm text-muted-foreground">
                    No platform data yet.
                  </p>
                )}
              </div>
              <div className="mt-5 space-y-3 border-t pt-4 text-sm">
                <div className="flex justify-between gap-3">
                  <span className="text-muted-foreground">
                    VOD completion rate
                  </span>
                  <span>
                    {data.summary.vod_starts
                      ? `${Math.round((data.summary.completions * 100) / data.summary.vod_starts)}%`
                      : "—"}
                  </span>
                </div>
                <div className="flex justify-between gap-3">
                  <span className="text-muted-foreground">Buffer events</span>
                  <span>{data.summary.buffers.toLocaleString()}</span>
                </div>
              </div>
              <div className="mt-5 border-t pt-4">
                <h3 className="text-sm font-semibold">Downloads</h3>
                <p className="mt-2 text-sm text-muted-foreground">
                  Unavailable until offline downloads are supported.
                </p>
              </div>
            </div>
          </div>
          <div className="rounded-lg border border-border bg-card">
            <div className="flex flex-wrap items-baseline justify-between gap-2 border-b p-4">
              <h2 className="text-sm font-semibold">Content performance</h2>
              <span className="text-xs text-muted-foreground">
                {data.total.toLocaleString()} titles
              </span>
            </div>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Content</TableHead>
                  <TableHead>Type</TableHead>
                  <TableHead className="text-right">Starts</TableHead>
                  <TableHead className="text-right">Viewers</TableHead>
                  <TableHead className="text-right">Watch time</TableHead>
                  <TableHead className="text-right">Completed</TableHead>
                  <TableHead className="whitespace-nowrap text-right">
                    Live peak
                  </TableHead>
                  <TableHead className="text-right">Errors</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.items.length ? (
                  data.items.map((item) => (
                    <TableRow key={`${item.content_type}-${item.content_id}`}>
                      <TableCell className="min-w-[180px] font-medium">
                        {item.title}
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-muted-foreground">
                        {labels[item.content_type]}
                      </TableCell>
                      <TableCell className="text-right">
                        {item.starts.toLocaleString()}
                      </TableCell>
                      <TableCell className="text-right">
                        {item.viewers.toLocaleString()}
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-right">
                        {hours(item.watch_seconds)}
                      </TableCell>
                      <TableCell className="text-right">
                        {item.content_type === "video" ||
                        item.content_type === "episode"
                          ? item.completions.toLocaleString()
                          : "—"}
                      </TableCell>
                      <TableCell className="text-right">
                        {item.peak_live_sessions === null
                          ? "—"
                          : item.peak_live_sessions.toLocaleString()}
                      </TableCell>
                      <TableCell className="text-right">
                        {item.error_sessions.toLocaleString()}
                      </TableCell>
                    </TableRow>
                  ))
                ) : (
                  <TableRow>
                    <TableCell
                      colSpan={8}
                      className="py-10 text-center text-muted-foreground"
                    >
                      No matching playback activity.
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
            <div className="flex items-center justify-between gap-4 border-t p-4">
              <p className="text-xs text-muted-foreground">
                Page {page} of{" "}
                {Math.max(1, Math.ceil(data.total / data.page_size))}
              </p>
              <div className="flex gap-1">
                <Button
                  variant="outline"
                  size="icon"
                  aria-label="Previous page"
                  title="Previous page"
                  disabled={page <= 1 || isFetching}
                  onClick={() => setPage(page - 1)}
                >
                  <ChevronLeft size={16} />
                </Button>
                <Button
                  variant="outline"
                  size="icon"
                  aria-label="Next page"
                  title="Next page"
                  disabled={page * data.page_size >= data.total || isFetching}
                  onClick={() => setPage(page + 1)}
                >
                  <ChevronRight size={16} />
                </Button>
              </div>
            </div>
          </div>
          <div className="rounded-lg border border-border bg-card p-4">
            <h2 className="text-sm font-semibold">Audience by country</h2>
            {data.countries.length ? (
              <div className="mt-3 flex flex-wrap gap-x-8 gap-y-2">
                {data.countries.map((country) => (
                  <div
                    key={country.country}
                    className="flex min-w-24 justify-between gap-4 text-sm"
                  >
                    <span className="text-muted-foreground">
                      {country.country}
                    </span>
                    <span className="font-medium">
                      {country.starts.toLocaleString()}
                    </span>
                  </div>
                ))}
              </div>
            ) : (
              <p className="mt-2 text-sm text-muted-foreground">
                No verified location data available.
              </p>
            )}
          </div>
          <p className="text-xs text-muted-foreground">
            Sessions are attributed to their UTC start date. Viewer counts
            exclude anonymous playback. Live peak is an estimate based on
            activity heartbeats and counts sessions, not unique people. Country
            is shown only when verified by the platform. Data begins when
            tracking is deployed.
          </p>
        </>
      )}
    </div>
  );
}
