import { useCallback, useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { Search, ShieldCheck } from "lucide-react";
import DashboardLayout from "../../../components/Layout/DashboardLayout";
import { authService } from "../../../services/auth.service";
import { apiUrl } from "../../../services/api";
import "../../../styles/registrar-manual-payment-verification.css";

type Transaction = {
  ticket_id: number;
  ticket_number: string;

  student: {
    student_number: string;
    student_name: string;
  };

  transaction: {
    transaction_code: string;
    transaction_name: string;
  };

  payment: {
    amount_paid: number;
    payment_method: string | null;
    payment_status: string;
    paid_at: string | null;
  };
};

const API = apiUrl("/api/registrar/finance-history");

// Pending verifications are separate from the read-only paid transaction history.
type ManualVerification = {
  verification_id: number;
  ticket_id: number;
  ticket_number: string;
  student: Transaction["student"];
  transaction: Transaction["transaction"];
  amount_due: number | null;
  amount_paid: number;
  payment_status: string;
  payment_method: string | null;
  receipt_number: string | null;
  paid_at: string | null;
  assessment_id: number | null;
  assessment_method: string | null;
  assessed_amount: number | null;
  verification_status: string;
  verification_validation?: {
    blocking_code: string | null;
    blocking_message: string | null;
  };
  permissions?: { can_verify: boolean };
};

type VerificationResponse = {
  success?: boolean;
  message?: string;
  verifications?: ManualVerification[];
  verification?: ManualVerification;
};

const VERIFICATIONS_API = apiUrl("/api/manual-payment-verifications");

function money(value: number | null | undefined) {
  return value == null || !Number.isFinite(Number(value))
    ? "Not recorded"
    : new Intl.NumberFormat("en-PH", {
        style: "currency",
        currency: "PHP",
      }).format(Number(value));
}

function canVerify(item: ManualVerification) {
  return (
    item.permissions?.can_verify === true &&
    item.verification_validation?.blocking_code === null &&
    item.verification_status === "Pending" &&
    item.payment_status === "Paid"
  );
}

function PendingManualVerifications() {
  const navigate = useNavigate();
  const [items, setItems] = useState<ManualVerification[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [actionError, setActionError] = useState("");
  const [success, setSuccess] = useState("");
  const [search, setSearch] = useState("");
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [remarks, setRemarks] = useState("");
  const [saving, setSaving] = useState(false);
  const actionLock = useRef(false);
  const requestVersion = useRef(0);

  const load = useCallback(async () => {
    const version = ++requestVersion.current;
    setLoading(true);
    setLoadError("");
    setItems([]);
    try {
      const response = await authService.authFetch(
        `${VERIFICATIONS_API}/registrar`,
        {
          method: "GET",
          headers: { Accept: "application/json" },
        },
      );
      if (version !== requestVersion.current) return;
      if (response.status === 401) {
        authService.logout();
        navigate("/login", { replace: true });
        return;
      }
      const data = (await response.json()) as VerificationResponse;
      if (!response.ok || !data.success || !Array.isArray(data.verifications)) {
        throw new Error(
          data.message || "Unable to load pending verifications.",
        );
      }
      if (version !== requestVersion.current) return;
      setItems(data.verifications);
      setSelectedId((current) =>
        data.verifications!.some((item) => item.verification_id === current)
          ? current
          : null,
      );
    } catch (err) {
      if (version === requestVersion.current) {
        setLoadError(
          err instanceof Error
            ? err.message
            : "Unable to load pending verifications.",
        );
        setSelectedId(null);
      }
    } finally {
      if (version === requestVersion.current) setLoading(false);
    }
  }, [navigate]);

  useEffect(() => {
    void load();
    return () => {
      requestVersion.current += 1;
    };
  }, [load]);

  const query = search.trim().toLowerCase();
  const filtered = items.filter((item) =>
    [
      item.ticket_number,
      item.student.student_name,
      item.student.student_number,
      item.transaction.transaction_name,
      item.transaction.transaction_code,
      item.receipt_number,
    ].some((value) =>
      String(value ?? "")
        .toLowerCase()
        .includes(query),
    ),
  );
  const selected = items.find((item) => item.verification_id === selectedId);
  const eligibleCount = items.filter(canVerify).length;

  const verify = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (
      !selected ||
      !canVerify(selected) ||
      loading ||
      loadError ||
      actionLock.current
    )
      return;
    if (remarks.trim().length > 500) {
      setActionError("Remarks must not exceed 500 characters.");
      return;
    }
    if (
      !window.confirm(
        `Verify payment of ${money(selected.amount_paid)} for ${selected.ticket_number}? This will complete Registrar verification.`,
      )
    )
      return;
    actionLock.current = true;
    setSaving(true);
    setActionError("");
    setSuccess("");
    try {
      const response = await authService.authFetch(
        `${VERIFICATIONS_API}/${encodeURIComponent(selected.ticket_number)}/verify`,
        {
          method: "PATCH",
          headers: {
            "Content-Type": "application/json",
            Accept: "application/json",
          },
          body: JSON.stringify({ remarks: remarks.trim() }),
        },
      );
      if (response.status === 401) {
        authService.logout();
        navigate("/login", { replace: true });
        return;
      }
      const data = (await response.json()) as VerificationResponse;
      if (!response.ok || !data.success) {
        throw new Error(data.message || "Unable to verify payment.");
      }
      setSuccess(data.message || "Manual payment verified successfully.");
      setSelectedId(null);
      setRemarks("");
      // Reload the authoritative queue instead of assuming a local status change.
      await load();
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : "Unable to verify payment.",
      );
      // A conflicting or uncertain response may mean another user completed it.
      await load();
    } finally {
      actionLock.current = false;
      setSaving(false);
    }
  };

  return (
    <section className="registrar-manual-payment__panel rmp-verification-queue">
      <h2>Pending Payment Verification ({items.length})</h2>
      <div className="rmp-verification-content">
        <p className="rmp-verification-muted">
          Review eligible Finance-created payments.{" "}
          {loading || loadError
            ? ""
            : `${eligibleCount} ready · ${items.length - eligibleCount} require review.`}
        </p>
        {loadError && (
          <div role="alert" className="registrar-manual-payment__error">
            {loadError}{" "}
            <button type="button" onClick={() => void load()} disabled={saving}>
              Try Again
            </button>
          </div>
        )}
        {actionError && (
          <p role="alert" className="registrar-manual-payment__error">
            {actionError}
          </p>
        )}
        {success && (
          <p role="status" className="rmp-verification-success">
            {success}
          </p>
        )}
        <div className="registrar-manual-payment__toolbar">
          <Search size={17} aria-hidden="true" />
          <input
            type="search"
            aria-label="Search pending verifications"
            placeholder="Search pending ticket, student or receipt..."
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
        </div>
        {loading ? (
          <p role="status">Loading pending verifications...</p>
        ) : loadError ? null : filtered.length === 0 ? (
          <p>
            {items.length
              ? "No pending verifications match your search."
              : "No manual payments awaiting Registrar verification."}
          </p>
        ) : (
          <div className="registrar-manual-payment__table">
            <table>
              <thead>
                <tr>
                  <th>Ticket / Receipt</th>
                  <th>Student</th>
                  <th>Transaction</th>
                  <th>Assessed / Paid</th>
                  <th>Validation</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((item) => (
                  <tr key={item.verification_id}>
                    <td>
                      {item.ticket_number}
                      <small>
                        {item.receipt_number || "No receipt recorded"}
                      </small>
                    </td>
                    <td>
                      {item.student.student_name}
                      <small>{item.student.student_number}</small>
                    </td>
                    <td>
                      {item.transaction.transaction_name}
                      <small>
                        {item.assessment_method === "MANUAL"
                          ? "Manual assessment"
                          : item.assessment_method || "Assessment unavailable"}
                      </small>
                    </td>
                    <td>
                      {money(item.assessed_amount)}
                      <small>Paid: {money(item.amount_paid)}</small>
                    </td>
                    <td>
                      <span
                        className={
                          canVerify(item)
                            ? "rmp-verification-ready"
                            : "rmp-verification-blocked"
                        }
                      >
                        {canVerify(item)
                          ? "Ready to verify"
                          : "Requires review"}
                      </span>
                    </td>
                    <td>
                      <button
                        type="button"
                        className="rmp-verification-button"
                        disabled={saving}
                        onClick={() => {
                          setSelectedId(item.verification_id);
                          setRemarks("");
                          setActionError("");
                          setSuccess("");
                        }}
                      >
                        {canVerify(item) ? "Review" : "View Details"}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {selected && !loading && !loadError && (
          <form className="rmp-verification-detail" onSubmit={verify}>
            <h3>
              <ShieldCheck size={18} aria-hidden="true" /> Review Manual Payment
            </h3>
            <dl className="rmp-verification-grid">
              <div>
                <dt>Finance Ticket</dt>
                <dd>{selected.ticket_number}</dd>
              </div>
              <div>
                <dt>Student</dt>
                <dd>
                  {selected.student.student_name} ·{" "}
                  {selected.student.student_number}
                </dd>
              </div>
              <div>
                <dt>Transaction</dt>
                <dd>{selected.transaction.transaction_name}</dd>
              </div>
              <div>
                <dt>Assessment ID</dt>
                <dd>{selected.assessment_id ?? "Not recorded"}</dd>
              </div>
              <div>
                <dt>Assessment Method</dt>
                <dd>{selected.assessment_method || "Not recorded"}</dd>
              </div>
              <div>
                <dt>Assessed Amount</dt>
                <dd>{money(selected.assessed_amount)}</dd>
              </div>
              <div>
                <dt>Amount Due</dt>
                <dd>{money(selected.amount_due)}</dd>
              </div>
              <div>
                <dt>Amount Paid</dt>
                <dd>{money(selected.amount_paid)}</dd>
              </div>
              <div>
                <dt>Receipt Number</dt>
                <dd>{selected.receipt_number || "Not recorded"}</dd>
              </div>
              <div>
                <dt>Payment Method</dt>
                <dd>{selected.payment_method || "Not recorded"}</dd>
              </div>
              <div>
                <dt>Payment Status</dt>
                <dd>{selected.payment_status}</dd>
              </div>
              <div>
                <dt>Verification Status</dt>
                <dd>{selected.verification_status}</dd>
              </div>
            </dl>
            {canVerify(selected) ? (
              <label className="rmp-verification-label">
                Registrar Remarks (optional)
                <textarea
                  rows={3}
                  maxLength={500}
                  value={remarks}
                  disabled={saving}
                  onChange={(event) => setRemarks(event.target.value)}
                  placeholder="Optional verification remarks..."
                />
              </label>
            ) : (
              <p role="alert" className="registrar-manual-payment__error">
                {selected.verification_validation?.blocking_message ||
                  "Verification unavailable. This transaction requires Finance review."}
              </p>
            )}
            <div className="rmp-verification-actions">
              <button
                type="button"
                className="rmp-verification-button rmp-verification-secondary"
                disabled={saving}
                onClick={() => {
                  setSelectedId(null);
                  setRemarks("");
                }}
              >
                Close
              </button>
              <button
                type="submit"
                className="rmp-verification-button"
                disabled={!canVerify(selected) || saving || loading}
              >
                {saving ? "Verifying..." : "Verify Payment"}
              </button>
            </div>
          </form>
        )}
      </div>
    </section>
  );
}

export default function ManualPaymentVerifications() {
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(0);
  const [totalRecords, setTotalRecords] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(async (pageNumber: number, query: string) => {
    setLoading(true);
    setError("");

    try {
      const params = new URLSearchParams({
        page: String(pageNumber),
        q: query.trim(),
      });

      const response = await authService.authFetch(
        `${API}?${params.toString()}`,
      );

      const data = await response.json();

      if (!response.ok || !data.success) {
        throw new Error(data.message || "Unable to load Finance history.");
      }

      setTransactions(
        Array.isArray(data.transactions) ? data.transactions : [],
      );

      setTotalPages(Number(data.pagination?.total_pages || 0));
      setTotalRecords(Number(data.pagination?.total_records || 0));
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Unable to load Finance history.",
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load(page, search);
  }, [load, page, search]);

  return (
    <DashboardLayout>
      <main className="registrar-manual-payment">
        <div className="registrar-manual-payment__header-frame">
          <header className="registrar-manual-payment__header">
            <div>
              <span>
                <ShieldCheck size={16} />
                REGISTRAR · FINANCE
              </span>

              <h1>Payment History</h1>

              <p>
                Verify eligible manual payments and view paid Finance
                transaction history.
              </p>
            </div>
          </header>
        </div>

        <PendingManualVerifications />

        {error && <p className="registrar-manual-payment__error">{error}</p>}

        <section className="registrar-manual-payment__toolbar">
          <Search size={17} />

          <input
            type="search"
            value={search}
            onChange={(event) => {
              setSearch(event.target.value);
              setPage(1);
            }}
            placeholder="Search student name, student number, ticket, or transaction"
          />
        </section>

        <section className="registrar-manual-payment__panel">
          <h2>Paid Transactions ({totalRecords})</h2>

          {loading ? (
            <p>Loading Finance history...</p>
          ) : transactions.length === 0 ? (
            <p>No paid transactions found.</p>
          ) : (
            <div className="registrar-manual-payment__table">
              <table>
                <thead>
                  <tr>
                    <th>Ticket</th>
                    <th>Student</th>
                    <th>Transaction</th>
                    <th>Payment</th>
                    <th>Status</th>
                  </tr>
                </thead>

                <tbody>
                  {transactions.map((item) => (
                    <tr key={item.ticket_id}>
                      <td>{item.ticket_number}</td>

                      <td>
                        {item.student.student_name}
                        <small>{item.student.student_number}</small>
                      </td>

                      <td>
                        {item.transaction.transaction_name}
                        <small>{item.transaction.transaction_code}</small>
                      </td>

                      <td>
                        PHP {Number(item.payment.amount_paid).toFixed(2)}
                        <small>
                          {item.payment.payment_method || "Not specified"}
                        </small>
                      </td>

                      <td>
                        <strong>{item.payment.payment_status}</strong>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>

              <div className="registrar-manual-payment__pagination">
                <button
                  type="button"
                  onClick={() => setPage((current) => Math.max(1, current - 1))}
                  disabled={loading || page <= 1}
                >
                  Previous
                </button>

                <span>
                  Page {page} of {totalPages || 1}
                </span>

                <button
                  type="button"
                  onClick={() =>
                    setPage((current) => Math.min(totalPages, current + 1))
                  }
                  disabled={loading || totalPages === 0 || page >= totalPages}
                >
                  Next
                </button>
              </div>
            </div>
          )}
        </section>
      </main>
    </DashboardLayout>
  );
}
