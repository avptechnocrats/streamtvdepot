import type { CategoryOut, LiveTvChannelCreate } from "@/lib/api";
import { removeUnresolvedPlayerParams, slugify } from "../../videos/_components/utils";

export interface ChannelImportRow {
    row: number;
    payload: LiveTvChannelCreate;
    errors: string[];
    warnings: string[];
    status: "ready" | "imported" | "failed";
    message?: string;
}

const aliases = {
    title: ["fastchannel", "channel", "channelname", "title", "name"],
    stream: ["hls", "m3u8", "streamurl", "hlsurl", "url"],
    epg: ["epg", "epgurl", "xmltv", "xmltvurl", "programguide", "programguideurl"],
    description: ["description"],
    language: ["language", "languages"],
    category: ["categorytag", "category", "categories", "tags"],
};

const normalize = (value: string) => value.replace(/^\uFEFF/, "").toLowerCase().replace(/[^a-z0-9]/g, "");
const split = (value: string) => value.split(/[,;|/]/).map((part) => part.trim()).filter(Boolean);
const languageNames = new Intl.DisplayNames(["en"], { type: "language", fallback: "none" });

function normalizeLanguage(value: string) {
    return /^[a-z]{2,3}$/i.test(value) ? languageNames.of(value.toLowerCase()) ?? value : value;
}

export async function readChannelFile(file: File): Promise<string[][]> {
    if (file.size > 10 * 1024 * 1024) throw new Error("File must be 10 MB or smaller.");
    if (/\.csv$/i.test(file.name)) {
        const { default: Papa } = await import("papaparse");
        const parsed = Papa.parse<string[]>(await file.text(), { skipEmptyLines: "greedy" });
        if (parsed.errors.length) throw new Error(`Invalid CSV: ${parsed.errors[0].message}`);
        return parsed.data;
    }
    if (/\.xls$/i.test(file.name)) {
        const XLSX = await import("xlsx");
        const workbook = XLSX.read(await file.arrayBuffer(), { type: "array" });
        const sheet = workbook.Sheets[workbook.SheetNames[0]];
        if (!sheet || !sheet["!ref"]) throw new Error("The workbook has no worksheets with data.");
        const range = XLSX.utils.decode_range(sheet["!ref"]);
        if (range.e.r - range.s.r > 500 || range.e.c - range.s.c > 100) throw new Error("Import up to 500 rows and 101 columns per file.");
        const rows = XLSX.utils.sheet_to_json<string[]>(sheet, { header: 1, raw: false, defval: "", blankrows: true });
        rows.forEach((row, rowIndex) => row.forEach((value, columnIndex) => {
            const cell = sheet[XLSX.utils.encode_cell({ r: range.s.r + rowIndex, c: range.s.c + columnIndex })];
            row[columnIndex] = cell?.l?.Target ?? value;
        }));
        return rows;
    }
    if (!/\.xlsx$/i.test(file.name)) throw new Error("Select a CSV or Excel (.xls or .xlsx) file.");
    const { default: ExcelJS } = await import("exceljs");
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(await file.arrayBuffer());
    const sheet = workbook.worksheets[0];
    if (!sheet) throw new Error("The workbook has no worksheets.");
    const rows: string[][] = [];
    sheet.eachRow((row) => {
        const cells: string[] = [];
        for (let column = 1; column <= sheet.columnCount; column++) {
            const cell = row.getCell(column);
            const value = cell.value;
            cells.push(value && typeof value === "object" && "hyperlink" in value ? value.hyperlink : cell.text);
        }
        rows.push(cells);
    });
    return rows;
}

export function prepareChannelImport(table: string[][], categories: CategoryOut[]): ChannelImportRow[] {
    const [headers, ...data] = table;
    if (!headers) throw new Error("The file is empty.");
    const columns = headers.map(normalize);
    const index = (field: keyof typeof aliases) => columns.findIndex((column) => aliases[field].includes(column));
    if (index("title") < 0 || index("stream") < 0) throw new Error("Required columns: FAST CHANNEL (or Title) and HLS (or Stream URL).");
    const nonempty = data.map((cells, position) => ({ cells, row: position + 2 })).filter(({ cells }) => cells.some((cell) => cell.trim()));
    if (!nonempty.length) throw new Error("The file has no channel rows.");
    if (nonempty.length > 500) throw new Error("Import up to 500 channels per file.");
    const seenSlugs = new Set<string>();
    const seenStreams = new Set<string>();
    return nonempty.map(({ cells, row }) => {
        const get = (field: keyof typeof aliases) => {
            const column = index(field);
            return column < 0 ? "" : (cells[column] ?? "").trim();
        };
        const title = get("title");
        const originalStream = get("stream");
        const stream = removeUnresolvedPlayerParams(originalStream);
        const epgValue = get("epg");
        let epgUrl: string | undefined;
        const slug = slugify(title);
        const errors: string[] = [];
        const warnings: string[] = [];
        if (!title) errors.push("Channel name is required.");
        if (!slug) errors.push("Channel name must produce a valid URL slug.");
        try {
            if (!["http:", "https:"].includes(new URL(stream).protocol)) throw new Error();
        } catch { errors.push("A valid HTTP(S) HLS URL is required."); }
        if (epgValue) {
            try {
                const parsed = new URL(epgValue);
                if (!["http:", "https:"].includes(parsed.protocol) || parsed.username || parsed.password) throw new Error();
                epgUrl = parsed.href;
            } catch { warnings.push("EPG URL is invalid; the channel will be imported without a saved guide URL."); }
        }
        if (seenSlugs.has(slug) || seenStreams.has(stream)) errors.push("Duplicate channel in this file.");
        seenSlugs.add(slug);
        seenStreams.add(stream);
        const matched: string[] = [];
        const tags: string[] = [];
        for (const name of split(get("category"))) {
            const category = categories.find((item) => normalize(item.name) === normalize(name) || normalize(item.slug) === normalize(name));
            if (category) matched.push(category.slug);
            else tags.push(name);
        }
        if (tags.length) warnings.push(`Unmatched categories saved as tags: ${tags.join(", ")}.`);
        if (stream !== originalStream) warnings.push("Unresolved player placeholder parameters will be removed from the HLS URL.");
        for (const column of ["rights", "graphicskit"]) {
            if (cells[columns.indexOf(column)]?.trim()) warnings.push(`${headers[columns.indexOf(column)]} is not supported and will not be imported.`);
        }
        return {
            row, errors, warnings, status: "ready",
            payload: {
                title, slug, source: "external", stream_url: stream,
                ...(epgUrl ? { epg_url: epgUrl } : {}),
                description: get("description") || null,
                language: [...new Set(split(get("language")).map(normalizeLanguage))], categories: [...new Set(matched)], tags: [...new Set(tags)],
                thumbnails: { banner: null, portrait: null, wide: null, square: null },
                is_active: false, is_live: false, is_featured: false,
                access_type: "free", geo_fencing: { blocked_countries: [] },
            },
        };
    });
}