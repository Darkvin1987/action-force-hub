
import { connection } from "next/server";
import { redirect } from "next/navigation";

import { getStaffProfile } from "@/lib/staff/get-staff-profile";
import CRMClient from "./CRMClient";

export const instant = false;

export default async function CRMPage() {
  // Render this page at request time.
  await connection();

  const staff = await getStaffProfile();

  if (!staff) {
    redirect("/login");
  }

  return (
    <main className="crm-page">
      <CRMClient />
    </main>
  );
}
