
"use client";

import { useEffect, useMemo, useState } from "react";

type Staff = {
  id: string;
  member_code: string;
  full_name: string;
  role: string;
  organization_type: string;
  manager_id: string | null;
  status: string;
  user_id?: string | null;
};

type ApiResponse = {
  staff?: Staff[];
  error?: string;
  message?: string;
  success?: boolean;
};

type TransferAction = "TRANSFER_SC" | "TRANSFER_AM_GROUP";

export default function StaffTransferClient() {
  const [staff, setStaff] = useState<Staff[]>([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  const [action, setAction] = useState<TransferAction>("TRANSFER_SC");
  const [staffId, setStaffId] = useState("");
  const [newManagerId, setNewManagerId] = useState("");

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
        throw new Error(
          result.error || "Unable to load staff profiles."
        );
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

  const activeStaff = useMemo(
    () => staff.filter((person) => person.status === "ACTIVE"),
    [staff]
  );

  const selectableStaff = useMemo(() => {
    const role = action === "TRANSFER_SC" ? "SC" : "AM";

    return activeStaff.filter(
      (person) =>
        person.role === role &&
        person.organization_type === "ACTION_FORCE"
    );
  }, [activeStaff, action]);

  const selectedStaff = activeStaff.find(
    (person) => person.id === staffId
  );

  const currentManager = selectedStaff
    ? staff.find((person) => person.id === selectedStaff.manager_id)
    : undefined;

  const availableManagers = useMemo(() => {
    return activeStaff.filter((person) => {
      if (person.organization_type !== "ACTION_FORCE") {
        return false;
      }

      if (action === "TRANSFER_SC") {
        return ["GAM", "AM"].includes(person.role);
      }

      return person.role === "GAM";
    });
  }, [activeStaff, action]);

  useEffect(() => {
    setStaffId("");
    setNewManagerId("");
    setError("");
    setSuccess("");
  }, [action]);

  async function handleTransfer() {
    setError("");
    setSuccess("");

    if (!staffId || !newManagerId) {
      setError(
        "Please select the staff member and new reporting manager."
      );
      return;
    }

    if (!selectedStaff) {
      setError("The selected staff member could not be found.");
      return;
    }

    const newManager = availableManagers.find(
      (person) => person.id === newManagerId
    );

    if (!newManager) {
      setError("The selected new reporting manager is invalid.");
      return;
    }

    const actionDescription =
      action === "TRANSFER_SC"
        ? "transfer this SC to the selected reporting manager"
        : "transfer this AM group to the selected GAM";

    const confirmed = window.confirm(
      `Are you sure you want to ${actionDescription}?\n\n` +
        `Staff: ${selectedStaff.full_name}\n` +
        `Current Manager: ${currentManager?.full_name ?? "Not found"}\n` +
        `New Manager: ${newManager.full_name} (${newManager.role})\n\n` +
        "This will update the reporting relationship."
    );

    if (!confirmed) return;

    setSubmitting(true);

    try {
      const response = await fetch("/api/staff-transfer", {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          action,
          staff_id: staffId,
          new_manager_id: newManagerId,
        }),
      });

      const result = (await response.json()) as ApiResponse;

      if (!response.ok) {
        throw new Error(
          result.error || "Unable to complete the transfer."
        );
      }

      setSuccess(
        result.message || "Transfer completed successfully."
      );

      setStaffId("");
      setNewManagerId("");

      await loadStaff();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Unable to complete the transfer."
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
    return (
      <p style={{ color: "#64748b" }}>
        Loading staff profiles...
      </p>
    );
  }

  return (
    <div style={{ display: "grid", gap: 20 }}>
      <section style={cardStyle}>
        <h2 style={{ fontSize: 19, fontWeight: 700 }}>
          Transfer Type
        </h2>

        <p
          style={{
            color: "#64748b",
            fontSize: 14,
            marginTop: 8,
          }}
        >
          Select the type of reporting relationship you want to change.
        </p>

        <div style={{ display: "grid", gap: 12, marginTop: 20 }}>
          <label
            style={{
              display: "flex",
              gap: 10,
              alignItems: "flex-start",
              cursor: "pointer",
            }}
          >
            <input
              type="radio"
              name="transferType"
              checked={action === "TRANSFER_SC"}
              onChange={() => setAction("TRANSFER_SC")}
            />

            <span>
              <strong>Individual SC Transfer</strong>

              <span
                style={{
                  display: "block",
                  color: "#64748b",
                  fontSize: 13,
                  marginTop: 4,
                }}
              >
                Transfer one Sales Consultant from their current GAM or AM
                to another active GAM or AM.
              </span>
            </span>
          </label>

          <label
            style={{
              display: "flex",
              gap: 10,
              alignItems: "flex-start",
              cursor: "pointer",
            }}
          >
            <input
              type="radio"
              name="transferType"
              checked={action === "TRANSFER_AM_GROUP"}
              onChange={() => setAction("TRANSFER_AM_GROUP")}
            />

            <span>
              <strong>AM Group Transfer</strong>

              <span
                style={{
                  display: "block",
                  color: "#64748b",
                  fontSize: 13,
                  marginTop: 4,
                }}
              >
                Transfer an AM from their current GAM to another GAM.
                Their SCs will remain under the same AM.
              </span>
            </span>
          </label>
        </div>
      </section>

      <section style={cardStyle}>
        <h2 style={{ fontSize: 19, fontWeight: 700 }}>
          Transfer Details
        </h2>

        <div style={{ display: "grid", gap: 18, marginTop: 20 }}>
          <div>
            <label style={labelStyle}>
              {action === "TRANSFER_SC" ? "Select SC" : "Select AM"}
            </label>

            <select
              value={staffId}
              onChange={(event) => {
                setStaffId(event.target.value);
                setNewManagerId("");
                setError("");
                setSuccess("");
              }}
              style={fieldStyle}
            >
              <option value="">Select staff member</option>

              {selectableStaff.map((person) => (
                <option key={person.id} value={person.id}>
                  {person.full_name} ({person.member_code})
                </option>
              ))}
            </select>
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
              <div
                style={{
                  color: "#64748b",
                  marginBottom: 5,
                }}
              >
                Current Reporting Manager
              </div>

              <strong>
                {currentManager
                  ? `${currentManager.full_name} (${currentManager.role})`
                  : "No current manager found"}
              </strong>
            </div>
          )}

          <div>
            <label style={labelStyle}>
              {action === "TRANSFER_SC"
                ? "New Reporting Manager (GAM / AM)"
                : "New GAM"}
            </label>

            <select
              value={newManagerId}
              onChange={(event) => {
                setNewManagerId(event.target.value);
                setError("");
                setSuccess("");
              }}
              style={fieldStyle}
              disabled={!staffId}
            >
              <option value="">Select new reporting manager</option>

              {availableManagers
                .filter((person) => person.id !== staffId)
                .map((person) => (
                  <option key={person.id} value={person.id}>
                    {person.full_name} ({person.member_code}) - {person.role}
                  </option>
                ))}
            </select>
          </div>

          {action === "TRANSFER_SC" && (
            <div
              style={{
                background: "#f0f9ff",
                border: "1px solid #bae6fd",
                borderRadius: 10,
                padding: 14,
                fontSize: 13,
                lineHeight: 1.6,
                color: "#075985",
              }}
            >
              An SC can be transferred directly to any active Action Force
              GAM or AM. The SC's current manager's role or status will
              not restrict the transfer.
            </div>
          )}

          {action === "TRANSFER_AM_GROUP" && selectedStaff && (
            <div
              style={{
                background: "#eff6ff",
                border: "1px solid #bfdbfe",
                borderRadius: 10,
                padding: 14,
                fontSize: 13,
                lineHeight: 1.6,
                color: "#1e40af",
              }}
            >
              Only the selected AM's reporting manager will be changed.
              Existing SC reporting relationships under this AM will
              remain unchanged.
            </div>
          )}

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
            onClick={handleTransfer}
            disabled={submitting || !staffId || !newManagerId}
            style={{
              border: "none",
              borderRadius: 10,
              padding: "13px 18px",
              background:
                submitting || !staffId || !newManagerId
                  ? "#94a3b8"
                  : "#234B87",
              color: "#ffffff",
              fontWeight: 600,
              cursor:
                submitting || !staffId || !newManagerId
                  ? "not-allowed"
                  : "pointer",
            }}
          >
            {submitting
              ? "Processing Transfer..."
              : "Confirm Transfer"}
          </button>
        </div>
      </section>
    </div>
  );
}
