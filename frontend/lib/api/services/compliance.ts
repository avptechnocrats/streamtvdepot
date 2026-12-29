import apiClient from "../client";
import { ENDPOINTS } from "../endpoints";

const base = ENDPOINTS.superadmin.compliance;

export const complianceTenants = {
    queryKey: ["superadmin", "compliance-tenants"],
    queryFn: async () => (await apiClient.get<{ id: string; name: string }[]>(`${base}/tenants`)).data,
    retry: false,
    gcTime: 0,
};

export type ArchiveCommand = "reveal" | "export" | "history" | "hold" | "release";
export type ArchiveLookup = { client_id: string; reference: string; kind: string; purpose: string; case_number: string };
export type ArchiveSummary = {
    archive_id: string;
    deleted_at?: string;
    expires_at?: string;
    available: boolean;
    legal_hold: boolean;
};
export type ArchiveResponse = ArchiveSummary & {
    identity?: Record<string, string>;
    history?: { actor_id?: string; action: string; reason: string; created_at: string }[];
};

export async function searchArchive(lookup: ArchiveLookup) {
    return (await apiClient.post<ArchiveSummary>(`${base}/search`, lookup)).data;
}

export async function archiveAction({ client_id, purpose, case_number }: ArchiveLookup, archive_id: string, action: ArchiveCommand) {
    return (await apiClient.post<ArchiveResponse>(`${base}/action`, { client_id, purpose, case_number, archive_id, action })).data;
}