
import { connection } from "next/server";
import { redirect } from "next/navigation";

import { getStaffProfile } from "@/lib/staff/get-staff-profile";
import StaffRegistrationForm from "./StaffRegistrationForm";

export const instant = false;

export default async function TeamManagementPage() {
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
          margin: "40px auto",
          padding: "24px",
          width: "100%",
        }}
      >
        <a
          href="/staff"
          style={{
            color: "#234B87",
            textDecoration: "none",
            fontWeight: 600,
            display: "inline-block",
            marginBottom: 24,
          }}
        >
          ← Back to Staff
        </a>

        <h1>Staff Management</h1>

        <p style={{ color: "#666" }}>
          Manage Action Force staff profiles, reporting relationships
          and team transfers.
        </p>

        <StaffRegistrationForm />
      </div>
    </main>
  );
}
