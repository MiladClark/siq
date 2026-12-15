import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { SuperAdminConsole } from "@siq/shared/components/admin/SuperAdminConsole";
import { getCurrentUser } from "@/lib/auth";
import { isSuperAdmin, loadSuperAdminSnapshot } from "@/lib/super-admin";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "siqord — Super Admin",
  robots: {
    index: false,
    follow: false,
  },
};

export default async function SiqAdminPage() {
  const user = await getCurrentUser();
  if (!user) {
    redirect("/login");
  }
  if (!isSuperAdmin(user)) {
    notFound();
  }

  const snapshot = await loadSuperAdminSnapshot(user);

  return <SuperAdminConsole initialData={snapshot} />;
}
