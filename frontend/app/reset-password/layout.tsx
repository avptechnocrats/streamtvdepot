import { AdminAuthProvider } from "@/hooks/use-admin-auth";

export default function ResetPasswordLayout({ children }: { children: React.ReactNode }) {
    return <AdminAuthProvider>{children}</AdminAuthProvider>;
}