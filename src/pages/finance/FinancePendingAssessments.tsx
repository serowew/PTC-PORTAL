import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import {
  ClipboardCheck,
  ClipboardList,
  FileText,
  Loader2,
  Search,
  WalletCards,
} from "lucide-react";
import DashboardLayout from "../../components/Layout/DashboardLayout";
import { authService } from "../../services/auth.service";
import { apiUrl } from "../../services/api";
import "../../styles/FinancePendingAssessments.css";

const ASSESSMENTS_API = apiUrl("/api/finance/ticket-assessments");
const PENDING_API = `${ASSESSMENTS_API}/pending`;
type WorkflowFilter = "All" | "FINANCE_ONLY" | "DOCUMENT_REQUEST";

interface PendingAssessment {
  assessment_id: number;
  ticket_id: number;
  ticket_number: string;
  student_id: number;
  student_name: string;
  student_number: string;
  program_year_section: string;
  last_attendance_at_ptc: string;
  transaction_name: string;
  transaction_code: string;
  workflow_type: string;
  payment_category: string;
  payment_description: string;
  reference_amount: number | null;
  allow_amount_override: boolean;
  transaction_type_active: boolean;
  document_request: {
    request_number: string;
    document_type: string;
    academic_year: string | null;
    semester_name: string | null;
    purpose: string | null;
    copies: number;
  } | null;
  created_at: string;
}

interface QueueSummary {
  total: number;
  finance_only: number;
  document_requests: number;
}

interface PendingDetail {
  assessment: PendingAssessment;
  amount_configuration: {
    reference_amount: number | null;
    has_reference_amount: boolean;
    allow_amount_override: boolean;
    suggested_amount: number | null;
    requires_finance_input: boolean;
  };
  permissions: {
    can_complete_assessment: boolean;
    can_edit_amount: boolean;
    can_proceed_to_payment: boolean;
    can_print_assessment_slip: boolean;
  };
}

function money(value: number | null) {
  return value == null
    ? "Not configured"
    : new Intl.NumberFormat("en-PH", {
        style: "currency",
        currency: "PHP",
      }).format(value);
}
function validAmount(value: string) {
  const trimmed = value.trim();
  return (
    /^\d{1,10}(\.\d{1,2})?$/.test(trimmed) &&
    Number.isFinite(Number(trimmed)) &&
    Number(trimmed) > 0 &&
    Number(trimmed) <= 9999999999.99
  );
}
function dateLabel(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? value
    : date.toLocaleString("en-PH", {
        timeZone: "Asia/Manila",
        dateStyle: "medium",
        timeStyle: "short",
      });
}
function workflowLabel(value: string) {
  return value === "DOCUMENT_REQUEST"
    ? "Document Request"
    : "Finance Transaction";
}
function Field({ label, value }: { label: string; value: string | number }) {
  return (
    <div className="fpa-field">
      <span>{label}</span>
      <strong>{value}</strong>
    </div>
  );
}

export default function FinancePendingAssessments() {
  const navigate = useNavigate();
  const isFinance =
    authService.getSession()?.role === "Finance" &&
    Boolean(authService.getToken());
  const [rows, setRows] = useState<PendingAssessment[]>([]);
  const [summary, setSummary] = useState<QueueSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<WorkflowFilter>("All");
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [detail, setDetail] = useState<PendingDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState("");
  const [amount, setAmount] = useState("");
  const [confirming, setConfirming] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState("");
  const [success, setSuccess] = useState("");
  const [queueNotice, setQueueNotice] = useState("");
  const submittingRef = useRef(false);
  const dialogRef = useRef<HTMLDialogElement>(null);

  // Native modal provides focus trapping and keyboard dismissal.
  useEffect(() => {
    const dialog = dialogRef.current;
    if (selectedId !== null && dialog && !dialog.open) dialog.showModal();
    return () => {
      if (dialog?.open) dialog.close();
    };
  }, [selectedId]);

  const loadQueue = useCallback(
    async (signal?: AbortSignal) => {
      if (!isFinance) return;
      setLoading(true);
      setError("");
      setSummary(null);
      setRows([]);
      try {
        const response = await authService.authFetch(PENDING_API, {
          method: "GET",
          headers: { Accept: "application/json" },
          signal,
        });
        if (signal?.aborted) return;
        if (response.status === 401) {
          authService.logout();
          navigate("/login", { replace: true });
          return;
        }
        if (response.status === 403) {
          navigate("/login", { replace: true });
          return;
        }
        const data = await response.json();
        if (signal?.aborted) return;
        if (
          !response.ok ||
          !data.success ||
          !Array.isArray(data.data?.assessments) ||
          !data.data?.summary
        ) {
          throw new Error(
            data.message || "Unable to retrieve pending assessments.",
          );
        }
        setRows(data.data.assessments);
        setSummary(data.data.summary);
      } catch (err) {
        if (!signal?.aborted)
          setError(
            err instanceof Error
              ? err.message
              : "Unable to retrieve pending assessments.",
          );
      } finally {
        if (!signal?.aborted) setLoading(false);
      }
    },
    [isFinance, navigate],
  );

  useEffect(() => {
    if (!isFinance) {
      navigate("/login", { replace: true });
      return;
    }
    const controller = new AbortController();
    void loadQueue(controller.signal);
    return () => controller.abort();
  }, [isFinance, navigate, loadQueue]);

  useEffect(() => {
    if (selectedId === null || !isFinance) return;
    const controller = new AbortController();
    const { signal } = controller;
    setDetail(null);
    setDetailError("");
    setDetailLoading(true);
    async function loadDetail() {
      try {
        const response = await authService.authFetch(
          `${PENDING_API}/${selectedId}`,
          {
            method: "GET",
            headers: { Accept: "application/json" },
            signal,
          },
        );
        if (signal.aborted) return;
        if (response.status === 401) {
          authService.logout();
          navigate("/login", { replace: true });
          return;
        }
        if (response.status === 403) {
          navigate("/login", { replace: true });
          return;
        }
        const data = await response.json();
        if (signal.aborted) return;
        if (
          !response.ok ||
          !data.success ||
          !data.data?.assessment ||
          !data.data?.permissions ||
          !data.data?.amount_configuration
        ) {
          throw new Error(
            data.message || "Unable to retrieve assessment details.",
          );
        }
        const loaded = data.data as PendingDetail;
        if (Number(loaded.assessment.assessment_id) !== selectedId) {
          throw new Error(
            "The returned assessment does not match the selected request.",
          );
        }
        setDetail(loaded);
        const suggested = loaded.amount_configuration.suggested_amount;
        setAmount(
          suggested !== null &&
            Number.isFinite(Number(suggested)) &&
            Number(suggested) > 0
            ? Number(suggested).toFixed(2)
            : "",
        );
      } catch (err) {
        if (!signal.aborted)
          setDetailError(
            err instanceof Error
              ? err.message
              : "Unable to retrieve assessment details.",
          );
      } finally {
        if (!signal.aborted) setDetailLoading(false);
      }
    }
    void loadDetail();
    return () => controller.abort();
  }, [selectedId, isFinance, navigate]);

  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase();
    return rows.filter(
      (row) =>
        (filter === "All" || row.workflow_type === filter) &&
        [
          row.student_name,
          row.student_number,
          row.ticket_number,
          row.transaction_name,
          row.payment_description,
          row.program_year_section,
        ]
          .join(" ")
          .toLowerCase()
          .includes(query),
    );
  }, [rows, search, filter]);

  function openDetails(id: number) {
    if (submittingRef.current) return;
    setSuccess("");
    setQueueNotice("");
    setAmount("");
    setConfirming(false);
    setSaveError("");
    setDetail(null);
    setDetailError("");
    setDetailLoading(true);
    setSelectedId(id);
  }
  function closeDetails() {
    if (submittingRef.current) return;
    setSelectedId(null);
    setConfirming(false);
    setSaveError("");
    setAmount("");
    setDetail(null);
    setDetailError("");
    setDetailLoading(false);
  }

  const item = detail?.assessment;
  const canEditAmount =
    detail?.permissions.can_edit_amount === true &&
    detail?.amount_configuration.allow_amount_override === true;
  const canReview = Boolean(
    detail &&
    item &&
    item.assessment_id === selectedId &&
    detail.permissions.can_complete_assessment === true &&
    validAmount(amount) &&
    !detailLoading &&
    !saving,
  );

  async function handleAssessment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!isFinance || !canReview || !detail || !item || submittingRef.current)
      return;
    if (!confirming) {
      setSaveError("");
      setConfirming(true);
      return;
    }
    submittingRef.current = true;
    setSaving(true);
    setSaveError("");
    const confirmedAmount = Number(amount.trim()).toFixed(2);
    let reload = false;
    let close = false;
    try {
      // Include the reviewed amount even for fixed-price requests so that
      // the server rejects an outdated price rather than silently changing it.
      const response = await authService.authFetch(
        `${ASSESSMENTS_API}/${item.assessment_id}/complete`,
        {
          method: "PATCH",
          headers: {
            Accept: "application/json",
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ assessed_amount: confirmedAmount }),
        },
      );
      if (response.status === 401) {
        authService.logout();
        navigate("/login", { replace: true });
        return;
      }
      const data = await response.json();
      if (
        response.ok &&
        data.success === true &&
        data.code === "FINANCE_MANUAL_ASSESSMENT_COMPLETED"
      ) {
        setSuccess(
          `${item.ticket_number} assessed successfully for ${money(Number(confirmedAmount))}. Payment is now available.`,
        );
        close = true;
        reload = true;
      } else if (response.status === 409 || response.status === 404) {
        setQueueNotice(
          data.message ||
            "This request or its amount configuration has changed. Review the current queue before continuing.",
        );
        close = true;
        reload = true;
      } else if (response.status >= 500 || response.ok) {
        setQueueNotice(
          "The assessment result could not be confirmed. The queue has been reloaded; review the current record before trying again.",
        );
        close = true;
        reload = true;
      } else {
        setSaveError(data.message || "Unable to complete this assessment.");
        setConfirming(false);
      }
    } catch {
      setQueueNotice(
        "The assessment result could not be confirmed. The queue will reload; review the current record before trying again.",
      );
      close = true;
      reload = true;
    } finally {
      submittingRef.current = false;
      setSaving(false);
      if (close) closeDetails();
      if (reload) await loadQueue();
    }
  }

  if (!isFinance) return null;

  return (
    <DashboardLayout>
      <main className="finance-pending-assessments">
        <header className="fpa-hero">
          <span>FINANCE · TRANSACTION MANAGEMENT</span>
          <h1>Pending Assessments</h1>
          <p>Review student requests awaiting Finance assessment.</p>
        </header>
        <section
          className="fpa-summary"
          aria-label="Pending assessment summary"
        >
          {[
            {
              label: "Pending Assessments",
              value: summary?.total,
              Icon: ClipboardList,
            },
            {
              label: "Finance Transactions",
              value: summary?.finance_only,
              Icon: WalletCards,
            },
            {
              label: "Document Requests",
              value: summary?.document_requests,
              Icon: FileText,
            },
          ].map(({ label, value, Icon }) => (
            <article className="fpa-stat" key={label}>
              <div>
                <span>{label}</span>
                <strong>{value ?? "—"}</strong>
              </div>
              <Icon size={22} aria-hidden="true" />
            </article>
          ))}
        </section>
        {success && (
          <div className="fpa-feedback fpa-feedback-success" role="status">
            <ClipboardCheck size={20} aria-hidden="true" />
            <span>{success}</span>
          </div>
        )}
        {queueNotice && (
          <div className="fpa-feedback fpa-feedback-warning" role="alert">
            {queueNotice}
          </div>
        )}
        <section className="fpa-panel">
          <div className="fpa-heading">
            <div>
              <h2>Assessment Queue</h2>
              <p>
                {loading
                  ? "Loading requests…"
                  : error
                    ? "Queue unavailable"
                    : `${filtered.length} requests shown · Oldest first`}
              </p>
            </div>
          </div>
          <div className="fpa-filters">
            <label className="fpa-search">
              <Search size={17} aria-hidden="true" />
              <input
                type="search"
                aria-label="Search assessments"
                placeholder="Search student, ticket or description…"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </label>
            <select
              aria-label="Filter request type"
              value={filter}
              onChange={(e) => setFilter(e.target.value as WorkflowFilter)}
            >
              <option value="All">All Requests</option>
              <option value="FINANCE_ONLY">Finance Transactions</option>
              <option value="DOCUMENT_REQUEST">Document Requests</option>
            </select>
          </div>
          {loading ? (
            <div className="fpa-state" role="status">
              <Loader2 className="fpa-spin" size={24} />
              <strong>Loading assessments…</strong>
            </div>
          ) : error ? (
            <div className="fpa-state" role="alert">
              <strong>Unable to load assessments</strong>
              <p>{error}</p>
              <button
                type="button"
                className="fpa-button"
                onClick={() => void loadQueue()}
              >
                Try Again
              </button>
            </div>
          ) : filtered.length === 0 ? (
            <div className="fpa-state">
              <ClipboardCheck size={30} />
              <strong>
                {rows.length
                  ? "No matching requests"
                  : "No pending assessments"}
              </strong>
              <p>
                {rows.length
                  ? "Try another search or request type."
                  : "New manual assessment requests will appear here."}
              </p>
            </div>
          ) : (
            <div className="fpa-queue">
              {filtered.map((row) => (
                <article className="fpa-row" key={row.assessment_id}>
                  <div className="fpa-row-main">
                    <strong>{row.student_name}</strong>
                    <span>
                      {row.student_number} · {row.program_year_section}
                    </span>
                    <b>{row.payment_description || row.transaction_name}</b>
                    <small>
                      {row.ticket_number} · {workflowLabel(row.workflow_type)}
                    </small>
                    <small>{dateLabel(row.created_at)}</small>
                  </div>
                  <div className="fpa-row-end">
                    <span className="fpa-badge">Pending Assessment</span>
                    <button
                      type="button"
                      className="fpa-button"
                      aria-expanded={selectedId === row.assessment_id}
                      onClick={() =>
                        selectedId === row.assessment_id
                          ? closeDetails()
                          : openDetails(row.assessment_id)
                      }
                    >
                      {selectedId === row.assessment_id
                        ? "Close Details"
                        : "Review Request"}
                    </button>
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>
        {selectedId !== null && (
          <dialog
            ref={dialogRef}
            className="fpa-assessment-dialog"
            aria-labelledby="fpa-dialog-title"
            onCancel={(event) => {
              event.preventDefault();
              closeDetails();
            }}
          >
            <section className="fpa-panel fpa-dialog-panel">
              <div className="fpa-heading">
                <div>
                  <h2 id="fpa-dialog-title">Complete Assessment</h2>
                  <p>
                    Review the recorded request information and authorized
                    amount.
                  </p>
                </div>
                <button
                  className="fpa-button fpa-secondary"
                  type="button"
                  disabled={saving}
                  onClick={closeDetails}
                >
                  Close
                </button>
              </div>
              {detailLoading ? (
                <div className="fpa-state" role="status">
                  <Loader2 size={24} className="fpa-spin" />
                  Loading details…
                </div>
              ) : detailError ? (
                <div className="fpa-state" role="alert">
                  <p>{detailError}</p>
                  <button
                    type="button"
                    className="fpa-button"
                    onClick={() => {
                      closeDetails();
                      void loadQueue();
                    }}
                  >
                    Return to Queue
                  </button>
                </div>
              ) : (
                item &&
                detail && (
                  <>
                    <div className="fpa-details">
                      <Field label="Student Name" value={item.student_name} />
                      <Field
                        label="Student Number"
                        value={item.student_number}
                      />
                      <Field
                        label="Program / Year / Section"
                        value={item.program_year_section}
                      />
                      <Field
                        label="Last Attendance at PTC"
                        value={item.last_attendance_at_ptc}
                      />
                      <Field
                        label="Finance Ticket"
                        value={item.ticket_number}
                      />
                      <Field
                        label="Transaction"
                        value={item.transaction_name}
                      />
                      <Field
                        label="Payment Category"
                        value={item.payment_category.replaceAll("_", " ")}
                      />
                      <Field
                        label="Payment Description"
                        value={item.payment_description}
                      />
                      <Field
                        label="Reference Amount (not assessed)"
                        value={money(
                          detail.amount_configuration.reference_amount,
                        )}
                      />
                      <Field
                        label="Amount Configuration"
                        value={
                          detail.amount_configuration.allow_amount_override
                            ? "Finance-entered amount"
                            : "Fixed amount"
                        }
                      />
                      {item.document_request && (
                        <>
                          <Field
                            label="Document Request"
                            value={item.document_request.request_number}
                          />
                          <Field
                            label="Academic Period"
                            value={
                              [
                                item.document_request.academic_year,
                                item.document_request.semester_name,
                              ]
                                .filter(Boolean)
                                .join(" · ") || "No specific academic period"
                            }
                          />
                          <Field
                            label="Copies"
                            value={item.document_request.copies}
                          />
                          <Field
                            label="Purpose"
                            value={item.document_request.purpose || "—"}
                          />
                        </>
                      )}
                    </div>
                    {!item.transaction_type_active && (
                      <p className="fpa-note">
                        This transaction type is inactive for new requests.
                        Existing requests remain subject to Finance review.
                      </p>
                    )}
                    {!detail.permissions.can_complete_assessment ? (
                      <p className="fpa-note" role="alert">
                        Assessment cannot be completed under the current amount
                        configuration. Review the transaction settings first.
                      </p>
                    ) : (
                      <form
                        className="fpa-assessment-form"
                        onSubmit={handleAssessment}
                      >
                        <div className="fpa-heading">
                          <div>
                            <h2>Assessment Amount</h2>
                            <p>
                              {canEditAmount
                                ? "Enter the authorized amount in Philippine pesos."
                                : "The configured fixed amount cannot be edited."}
                            </p>
                          </div>
                        </div>
                        <label
                          className="fpa-amount-label"
                          htmlFor="fpa-assessed-amount"
                        >
                          Assessed Amount (PHP) *
                        </label>
                        <input
                          id="fpa-assessed-amount"
                          className="fpa-amount-input"
                          type="text"
                          inputMode="decimal"
                          autoComplete="off"
                          maxLength={13}
                          value={amount}
                          readOnly={!canEditAmount || confirming}
                          disabled={saving}
                          required
                          aria-describedby="fpa-amount-hint"
                          onChange={(event) => {
                            setAmount(event.target.value);
                            setSaveError("");
                          }}
                        />
                        <p id="fpa-amount-hint" className="fpa-amount-hint">
                          Enter a positive amount with no more than two decimal
                          places.{" "}
                          {canEditAmount
                            ? "The reference amount is only a suggestion."
                            : "The backend verifies the fixed amount when saving."}
                        </p>
                        {amount.trim() && !validAmount(amount) && (
                          <p
                            role="alert"
                            className="fpa-feedback fpa-feedback-warning"
                          >
                            Enter a valid positive amount with up to ten
                            whole-number digits and two decimal places.
                          </p>
                        )}
                        {saveError && (
                          <p
                            role="alert"
                            className="fpa-feedback fpa-feedback-warning"
                          >
                            {saveError}
                          </p>
                        )}
                        {confirming && (
                          <div className="fpa-confirmation" role="status">
                            <strong>
                              Confirm assessment of {money(Number(amount))}
                            </strong>
                            <p>
                              {item.student_name} · {item.ticket_number}
                            </p>
                            <p>
                              This will set the official amount due, record the
                              authenticated Finance officer, and enable payment
                              and assessment slip access. The completed
                              assessment cannot be edited through this form.
                            </p>
                          </div>
                        )}
                        <div className="fpa-form-actions">
                          <button
                            type="button"
                            className="fpa-button fpa-secondary"
                            disabled={saving}
                            onClick={() =>
                              confirming ? setConfirming(false) : closeDetails()
                            }
                          >
                            {confirming ? "Back" : "Cancel"}
                          </button>
                          <button
                            type="submit"
                            className="fpa-button"
                            disabled={!canReview}
                          >
                            {saving ? (
                              <>
                                <Loader2
                                  size={16}
                                  className="fpa-spin"
                                  aria-hidden="true"
                                />{" "}
                                Saving…
                              </>
                            ) : confirming ? (
                              "Confirm Assessment"
                            ) : (
                              "Review Assessment"
                            )}
                          </button>
                        </div>
                      </form>
                    )}
                    <p className="fpa-note">
                      Payment and slip printing are unavailable until assessment
                      is complete.
                    </p>
                  </>
                )
              )}
            </section>
          </dialog>
        )}
      </main>
    </DashboardLayout>
  );
}
