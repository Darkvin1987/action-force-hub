
import { connection } from "next/server";
import { redirect } from "next/navigation";

import { getStaffProfile } from "@/lib/staff/get-staff-profile";
import StaffDemotionClient from "./StaffDemotionClient";

export const instant = false;

export default async function StaffDemotionPage() {
  await connection();

  const profile = await getStaffProfile();

  if (!profile) {
    redirect("/login");
  }

  if (profile.role !== "DIRECTOR") {
    redirect("/");
  }

  return (
    <main className="app-shell">
      <div
        style={{
          maxWidth: 1100,
          margin: "0 auto",
          padding: "32px 24px 110px",
          width: "100%",
        }}
      >
        <div style={{ marginBottom: 28 }}>
          <a
            href="/staff"
            style={{
              color: "#234B87",
              fontSize: 14,
              fontWeight: 600,
              textDecoration: "none",
            }}
          >
            ← Back to Staff
          </a>

          <h1 style={{ fontSize: 28, fontWeight: 700, marginTop: 20 }}>
            Staff Demotion
          </h1>

          <p style={{ color: "#64748b", marginTop: 8 }}>
            Change a staff member's position after verifying their reporting
            structure.
          </p>
        </div>

        <StaffDemotionClient />
      </div>
    </main>
  );
}
