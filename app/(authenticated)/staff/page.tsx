
import Link from "next/link";
import { connection } from "next/server";
import { redirect } from "next/navigation";

import { getStaffProfile } from "@/lib/staff/get-staff-profile";

export const instant = false;

export default async function StaffPage() {
  await connection();

  const profile = await getStaffProfile();

  if (!profile) {
    redirect("/login");
  }

  if (profile.role !== "DIRECTOR") {
    redirect("/");
  }

  const cardStyle: React.CSSProperties = {
    display: "block",
    textDecoration: "none",
    color: "inherit",
    background: "#ffffff",
    border: "1px solid #e2e8f0",
    borderRadius: 16,
    padding: 24,
    boxShadow: "0 2px 8px rgba(0,0,0,0.04)",
  };

  const iconStyle: React.CSSProperties = {
    width: 52,
    height: 52,
    borderRadius: 12,
    background: "#eaf1fb",
    color: "#234B87",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    fontSize: 26,
    marginBottom: 20,
  };

  const linkStyle: React.CSSProperties = {
    color: "#234B87",
    fontWeight: 600,
    fontSize: 14,
    marginTop: 24,
  };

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
        <div style={{ marginBottom: 32 }}>
          <h1 style={{ fontSize: 28, fontWeight: 700 }}>
            Staff
          </h1>

          <p style={{ color: "#64748b", marginTop: 8 }}>
            Manage staff registration, transfers, demotions, login accounts
            and memo permissions.
          </p>
        </div>

        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))",
            gap: 20,
          }}
        >
          {/* Staff Registration */}
          <Link href="/team-management" style={cardStyle}>
            <div style={iconStyle}>♙</div>

            <h2 style={{ fontSize: 19, fontWeight: 700 }}>
              Staff Registration
            </h2>

            <p
              style={{
                color: "#64748b",
                fontSize: 14,
                lineHeight: 1.6,
                marginTop: 8,
              }}
            >
              Register new staff members and assign their initial reporting
              relationships within the organisation.
            </p>

            <div style={linkStyle}>
              Register Staff →
            </div>
          </Link>

          {/* Staff Transfer */}
          <Link href="/staff-transfer" style={cardStyle}>
            <div style={iconStyle}>⇄</div>

            <h2 style={{ fontSize: 19, fontWeight: 700 }}>
              Staff Transfer
            </h2>

            <p
              style={{
                color: "#64748b",
                fontSize: 14,
                lineHeight: 1.6,
                marginTop: 8,
              }}
            >
              Transfer individual Sales Consultants between AMs or move an
              entire AM group under another GAM.
            </p>

            <div style={linkStyle}>
              Manage Staff Transfers →
            </div>
          </Link>

          {/* Staff Demotion */}
          <Link href="/staff-demotion" style={cardStyle}>
            <div style={iconStyle}>↓</div>

            <h2 style={{ fontSize: 19, fontWeight: 700 }}>
              Staff Demotion
            </h2>

            <p
              style={{
                color: "#64748b",
                fontSize: 14,
                lineHeight: 1.6,
                marginTop: 8,
              }}
            >
              Change staff positions with reporting-structure validation
              before demotion.
            </p>

            <div style={linkStyle}>
              Manage Staff Demotion →
            </div>
          </Link>

          {/* Staff Login Accounts */}
          <Link href="/staff-accounts" style={cardStyle}>
            <div style={iconStyle}>⚙</div>

            <h2 style={{ fontSize: 19, fontWeight: 700 }}>
              Staff Login Accounts
            </h2>

            <p
              style={{
                color: "#64748b",
                fontSize: 14,
                lineHeight: 1.6,
                marginTop: 8,
              }}
            >
              Create login accounts for registered staff members and
              Independent Distributors.
            </p>

            <div style={linkStyle}>
              Manage Login Accounts →
            </div>
          </Link>

          {/* Memo Permissions */}
          <Link href="/memo-permissions" style={cardStyle}>
            <div style={iconStyle}>♧</div>

            <h2 style={{ fontSize: 19, fontWeight: 700 }}>
              Memo Permissions
            </h2>

            <p
              style={{
                color: "#64748b",
                fontSize: 14,
                lineHeight: 1.6,
                marginTop: 8,
              }}
            >
              Assign and manage staff permissions to create announcements,
              promotions, SOPs and training memos.
            </p>

            <div style={linkStyle}>
              Manage Memo Permissions →
            </div>
          </Link>
        </div>
      </div>
    </main>
  );
}
