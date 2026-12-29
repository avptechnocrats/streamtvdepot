import apiClient from "../client";
import { ENDPOINTS } from "../endpoints";

export interface DisputeLookup {
    ticket: string;
    reason: string;
    kind: string;
    reference: string;
}

export interface DisputeResult {
    deleted_at: string;
    contact: { name: string | null; email: string | null; phone: string | null };
    payments: { id: string; gateway_transaction_id: string | null; reference_type: string | null; reference_id: string | null; amount: number; currency: string; status: string; paid_at: string | null; created_at: string; refunded_at: string | null }[];
    invoices: { invoice_number: string; payment_id: string; issued_at: string; amount: number; currency: string }[];
    subscriptions: { id: string; plan_id: string; status: string; started_at: string; expires_at: string | null; cancelled_at: string | null; content_id: string | null; payment_id: string | null }[];
    rentals: { id: string; rental_id: string; amount_paid: number; rented_at: string; expires_at: string }[];
    more: boolean;
}

export async function lookupDeletedAccount(lookup: DisputeLookup, page: number) {
    const response = await apiClient.post<DisputeResult>(`${ENDPOINTS.admin.users}/deleted-accounts/lookup`, { ...lookup, page });
    return response.data;
}

// ─── Types ────────────────────────────────────────────────────────────────────

export interface EndUserOut {
    id: string;
    client_id: string;
    email: string;
    full_name: string;
    phone: string | null;
    avatar_asset_id: string | null;
    avatar_url: string | null;
    country: string | null;
    is_active: boolean;
    is_email_verified: boolean;
    is_phone_verified?: boolean;
    created_at: string;
}

export interface EndUserCreate {
    email: string;
    password: string;
    full_name: string;
    phone?: string | null;
    country?: string | null;
}

export interface EndUserUpdate {
    full_name?: string | null;
    phone?: string | null;
    avatar_asset_id?: string | null;
    country?: string | null;
    is_active?: boolean | null;
}

export interface UserListResponse {
    items: EndUserOut[];
    total: number;
    page: number;
    page_size: number;
    counts: { all: number; active: number; inactive: number };
}

// ─── Service functions ────────────────────────────────────────────────────────

export async function listUsers(
    params?: { page?: number; page_size?: number; search?: string; is_active?: boolean },
): Promise<UserListResponse> {
    const res = await apiClient.get<UserListResponse>(ENDPOINTS.admin.users, { params });
    return res.data;
}

export async function getUser(id: string): Promise<EndUserOut> {
    const res = await apiClient.get<EndUserOut>(ENDPOINTS.admin.user(id));
    return res.data;
}

export async function createUser(data: EndUserCreate): Promise<EndUserOut> {
    const res = await apiClient.post<EndUserOut>(ENDPOINTS.admin.users, data);
    return res.data;
}

export async function updateUser(id: string, data: EndUserUpdate): Promise<EndUserOut> {
    const res = await apiClient.patch<EndUserOut>(ENDPOINTS.admin.user(id), data);
    return res.data;
}

export async function deleteUser(id: string): Promise<void> {
    await apiClient.delete(ENDPOINTS.admin.user(id));
}
