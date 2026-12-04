
"use client";

import { useEffect, useMemo, useState } from "react";

type StaffRole = "DIRECTOR" | "GAM" | "AM" | "SC" | "ID";

type Staff = {
  id: string;
  member_code: string;
  full_name: string;
  role: StaffRole;
  organization_type: string;
  manager_id: string | null;
  status: string;
};

type ApiResponse = {
  staff?: Staff[];
  error?: string;
  message?: string;
  blocked?: boolean;
  subordinates?: {
    id: string;
    full_name: string;
    member_code: string;
    role: string;
  }[];
};

const demotionOptions: Record<string, StaffRole[]> = {
  GAM: ["AM", "SC"],
  AM: ["SC"],
};

const roleLabels: Record<string, string> = {
  DIRECTOR: "Director",
  GAM: "Group Agency Manager (GAM)",
  AM: "Agency Manager (AM)",
  SC: "Sales Consultant (SC)",
  ID: "Independent Distributor (ID)",
};

export default function StaffDemotionClient() {
  const [staff, setStaff] = useState<Staff[]>([]);
  const [staffId, setStaffId] = useState("");
  const [newRole, setNewRole] = useState("");
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [blockedMessage, setBlockedMessage] = useState("");

  async function loadStaff() {
    setLoading(true);
    setError("");

    try {
      const response = await fetch("/api/staff-management", {
        method: "GET",
        cache: "no-store",
      });

      const result = (await response.json()) as ApiResponse;
      
      if (!response.ok) {
        throw new Error(result.error || "Unable to load staff profiles.");
      }
      setStaff(result.staff ?? []);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Unable to load staff profiles."
      );
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadStaff();
  }, []);

  const eligibleStaff = useMemo(
    () =>
      staff.filter(
        (person) =>
          person.status === "ACTIVE" &&
          person.organization_type === "ACTION_FORCE" &&
          (person.role === "GAM" || person.role === "AM")
      ),
    [staff]
  );

  const selectedStaff = eligibleStaff.find(
    (person) => person.id === staffId
  );

  const availableRoles = selectedStaff
    ? demotionOptions[selectedStaff.role] ?? []
    : [];

  useEffect(() => {
    setNewRole("");
  }, [staffId]);

  async function handleDemotion() {
    setError("");
    setSuccess("");
    setBlockedMessage("");

    if (!staffId || !newRole) {
      setError("Please select a staff member and a new position.");
      return;
    }

    const selected = eligibleStaff.find(
      (person) => person.id === staffId
    );

    if (!selected) {
      setError("The selected staff member is invalid.");
      return;
    }

    const confirmed = window.confirm(
      `Are you sure you want to demote ${selected.full_name}?\n\n` +
      `Current Position: ${roleLabels[selected.role]}\n` +
      `New Position: ${roleLabels[newRole]}\n\n` +
      "This action will update the staff member's role."
    );

    if (!confirmed) return;

    setSubmitting(true);

    try {
      const response = await fetch("/api/staff-demotion", {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          staff_id: staffId,
          new_role: newRole,
        }),
      });

      const result = (await response.json()) as ApiResponse;

      if (result.blocked) {
        setBlockedMessage(
          result.message ||
            "This staff member still has active subordinates. Please complete the staff transfer first."
        );
        return;
      }

      if (!response.ok) {
        throw new Error(result.error || "Unable to complete demotion.");
      }

      setSuccess(result.message || "Staff demotion completed successfully.");
      setStaffId("");
      setNewRole("");

      await loadStaff();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Unable to complete staff demotion."
      );
    } finally {
      setSubmitting(false);
    }
  }

  const fieldStyle: React.CSSProperties = {
    width: "100%",
    padding: "12px 14px",
    border: "1px solid #cbd5e1",
    borderRadius: 10,
    background: "#ffffff",
    fontSize: 14,
    color: "#0f172a",
  };

  const labelStyle: React.CSSProperties = {
    display: "block",
    fontSize: 14,
    fontWeight: 600,
    marginBottom: 8,
    color: "#334155",
  };

  const cardStyle: React.CSSProperties = {
    background: "#ffffff",
    border: "1px solid #e2e8f0",
    borderRadius: 16,
    padding: 24,
    boxShadow: "0 2px 8px rgba(0,0,0,0.04)",
  };

  if (loading) {
    return <p style={{ color: "#64748b" }}>Loading staff profiles...</p>;
  }

  return (
    <>
      <div style={{ display: "grid", gap: 20 }}>
        <section style={cardStyle}>
          <h2 style={{ fontSize: 19, fontWeight: 700 }}>
            Demotion Details
          </h2>

          <p
            style={{
              color: "#64748b",
              fontSize: 14,
              lineHeight: 1.6,
              marginTop: 8,
            }}
          >
            Select an eligible staff member and choose their new position.
            The system will verify their reporting structure before making
            any changes.
          </p>

          <div style={{ display: "grid", gap: 18, marginTop: 22 }}>
            <div>
              <label style={labelStyle}>
                Select Staff Member
              </label>

              <select
                value={staffId}
                onChange={(event) => {
                  setStaffId(event.target.value);
                  setError("");
                  setSuccess("");
                }}
                style={fieldStyle}
              >
                <option value="">Select staff member</option>

                {eligibleStaff.map((person) => (
                  <option key={person.id} value={person.id}>
                    {person.full_name} ({person.member_code}) - {person.role}
                  </option>
                ))}
              </select>

              {eligibleStaff.length === 0 && (
                <small style={{ color: "#b45309" }}>
                  No eligible active GAM or AM found.
                </small>
              )}
            </div>

            {selectedStaff && (
              <div
                style={{
                  background: "#f8fafc",
                  borderRadius: 10,
                  padding: 14,
                  fontSize: 14,
                }}
              >
                <div style={{ color: "#64748b", marginBottom: 5 }}>
                  Current Position
                </div>

                <strong>{roleLabels[selectedStaff.role]}</strong>
              </div>
            )}

            <div>
              <label style={labelStyle}>
                Demote To
              </label>

              <select
                value={newRole}
                onChange={(event) => setNewRole(event.target.value)}
                style={fieldStyle}
                disabled={!selectedStaff}
              >
                <option value="">Select new position</option>

                {availableRoles.map((role) => (
                  <option key={role} value={role}>
                    {roleLabels[role]}
                  </option>
                ))}
              </select>
            </div>

            <div
              style={{
                padding: 14,
                background: "#fff8e6",
                border: "1px solid #f2d28b",
                borderRadius: 10,
                color: "#805b12",
                fontSize: 13,
                lineHeight: 1.7,
              }}
            >
              <strong>Important:</strong>
              <ul style={{ paddingLeft: 20, marginTop: 8 }}>
                <li>
                  GAM demotion requires all active AMs and SCs under the GAM
                  to be transferred first.
                </li>
                <li>
                  AM demotion requires all active SCs under the AM to be
                  transferred first.
                </li>
                <li>
                  Director and ID are excluded from demotion.
                </li>
              </ul>
            </div>

            {error && (
              <div
                role="alert"
                style={{
                  padding: 12,
                  borderRadius: 8,
                  background: "#fef2f2",
                  color: "#b91c1c",
                  fontSize: 14,
                }}
              >
                {error}
              </div>
            )}

            {success && (
              <div
                role="status"
                style={{
                  padding: 12,
                  borderRadius: 8,
                  background: "#f0fdf4",
                  color: "#166534",
                  fontSize: 14,
                }}
              >
                {success}
              </div>
            )}

            <button
              type="button"
              onClick={handleDemotion}
              disabled={submitting || !staffId || !newRole}
              style={{
                border: "none",
                borderRadius: 10,
                padding: "13px 18px",
                background:
                  submitting || !staffId || !newRole
                    ? "#94a3b8"
                    : "#234B87",
                color: "#ffffff",
                fontWeight: 600,
                cursor:
                  submitting || !staffId || !newRole
                    ? "not-allowed"
                    : "pointer",
              }}
            >
              {submitting ? "Checking and Processing..." : "Confirm Demotion"}
            </button>
          </div>
        </section>
      </div>

      {/* BLOCKED DEMOTION DIALOG */}
      {blockedMessage && (
        <div
          role="presentation"
          style={{
            position: "fixed",
            inset: 0,
            background: "rgba(15, 23, 42, 0.55)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            padding: 20,
            zIndex: 1000,
          }}
        >
          <div
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="demotion-blocked-title"
            aria-describedby="demotion-blocked-description"
            style={{
              width: "100%",
              maxWidth: 440,
              background: "#ffffff",
              borderRadius: 14,
              padding: 24,
              boxShadow: "0 12px 40px rgba(0,0,0,0.2)",
            }}
          >
            <div
              style={{
                fontSize: 18,
                fontWeight: 700,
                color: "#b91c1c",
                marginBottom: 12,
              }}
              id="demotion-blocked-title"
            >
              Demotion Not Allowed
            </div>

            <p
              id="demotion-blocked-description"
              style={{
                color: "#475569",
                fontSize: 14,
                lineHeight: 1.7,
                margin: 0,
              }}
            >
              {blockedMessage}
            </p>

            <p
              style={{
                color: "#475569",
                fontSize: 14,
                lineHeight: 1.7,
                marginTop: 12,
              }}
            >
              Please complete the necessary staff transfers first, then
              return to this page to proceed with the demotion.
            </p>

            <div style={{ display: "flex", justifyContent: "flex-end", marginTop: 24 }}>
              <button
                type="button"
                onClick={() => setBlockedMessage("")}
                style={{
                  border: 0,
                  borderRadius: 8,
                  padding: "10px 24px",
                  background: "#234B87",
                  color: "#ffffff",
                  fontWeight: 600,
                  cursor: "pointer",
                }}
              >
                OK
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
