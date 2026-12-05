import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal, flushSync } from "react-dom";
import {
  CheckCircle2,
  ClipboardList,
  FileText,
  Loader2,
  Printer,
  Search,
  WalletCards,
} from "lucide-react";
import { useNavigate } from "react-router-dom";
import DashboardLayout from "../../components/Layout/DashboardLayout";
import { authService } from "../../services/auth.service";
import { apiUrl } from "../../services/api";
import ServiceAssessmentSlip from "../../components/Finance/ServiceAssessmentSlip";
import { isValidServiceAssessmentSlip } from "../../components/Finance/serviceAssessmentSlip.utils";
import type {
  ServiceAssessmentSlipData,
  ServicePaymentCategory,
} from "../../components/Finance/serviceAssessmentSlip.utils";
import "../../styles/FinancePendingAssessments.css";
import "../../styles/FinanceAssessmentHistory.css";

const HISTORY_API = apiUrl("/api/finance/ticket-assessments/history");

interface AssessmentRecord {
  assessment_id: number;
  ticket_id: number;
  ticket_number: string;
  student_name: string;
  student_number: string;
  program_year_section: string;
  last_attendance_at_ptc: string;
  transaction_name: string;
  workflow_type: string;
  payment_category: string;
  payment_description: string;
  assessment_status: string;
  assessment_method: "AUTOMATIC" | "MANUAL" | null;
  assessed_amount: number | null;
  assessed_at: string | null;
  assessed_by: number | null;
  officer_name: string | null;
  officer_position: string | null;
  amount_due: number | null;
  amount_paid: number;
  payment_status: string;
  payment_method: string | null;
  receipt_number: string | null;
  paid_at: string | null;
  paid_by: number | null;
  registrar_status: string;
  assessment_completed: boolean;
  amount_synchronized: boolean;
  can_proceed_to_payment: boolean;
  can_view_assessment_slip: boolean;
  can_print_assessment_slip: boolean;
  created_at: string;
  document_request: {
    request_number: string;
    document_type: string;
    academic_year: string | null;
    semester_name: string | null;
    purpose: string | null;
    copies: number;
    cancelled_at: string | null;
  } | null;
}
interface HistorySummary {
  total: number;
  pending: number;
  assessed: number;
  paid: number;
  cancelled: number;
  refunded: number;
  inconsistent: number;
  automatic: number;
  manual: number;
}
const statusLabels: Record<string, string> = {
  PENDING_ASSESSMENT: "Pending Assessment",
  ASSESSED: "Pending Payment",
  PAID: "Paid",
  CANCELLED: "Cancelled",
  REFUNDED: "Refunded",
  INCONSISTENT: "Requires Finance Review",
};
function statusLabel(status: string) {
  return statusLabels[status] ?? "Requires Finance Review";
}
function money(value: number | null | undefined) {
  if (value == null || !Number.isFinite(Number(value))) return "Not assessed";
  return new Intl.NumberFormat("en-PH", {
    style: "currency",
    currency: "PHP",
  }).format(value);
}
function dateLabel(value: string | null | undefined) {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? value
    : date.toLocaleString("en-PH", {
        timeZone: "Asia/Manila",
        dateStyle: "medium",
        timeStyle: "short",
      });
}
function methodLabel(value: AssessmentRecord["assessment_method"]) {
  return value === "AUTOMATIC"
    ? "Automatic"
    : value === "MANUAL"
      ? "Manual"
      : "Not assessed";
}
function Field({ label, value }: { label: string; value: string | number }) {
  return (
    <div className="fpa-field">
      <span>{label}</span>
      <strong>{value}</strong>
    </div>
  );
}
function Status({ status }: { status: string }) {
  const tone =
    status === "PAID"
      ? "paid"
      : status === "CANCELLED" || status === "REFUNDED"
        ? "closed"
        : status === "ASSESSED" || status === "PENDING_ASSESSMENT"
          ? "pending"
          : "review";
  return (
    <span className={`fah-status fah-status--${tone}`}>
      {statusLabel(status)}
    </span>
  );
}

function buildAssessmentSlipData(
  record: AssessmentRecord,
): ServiceAssessmentSlipData | null {
  if (
    record.assessment_completed !== true ||
    record.amount_synchronized !== true ||
    (record.payment_status !== "Pending Payment" &&
      record.payment_status !== "Paid") ||
    (record.assessment_method !== "AUTOMATIC" &&
      record.assessment_method !== "MANUAL") ||
    record.assessed_amount === null ||
    !record.assessed_at ||
    !record.officer_name ||
    !record.officer_position
  )
    return null;

  const candidate: ServiceAssessmentSlipData = {
    assessment_id: Number(record.assessment_id),
    ticket_number: record.ticket_number,
    student_name: record.student_name,
    student_number: record.student_number,
    program_year_section: record.program_year_section,
    last_attendance_at_ptc: record.last_attendance_at_ptc,
    payment_category: record.payment_category as ServicePaymentCategory,
    payment_description: record.payment_description,
    assessed_amount: record.assessed_amount,
    assessment_method: record.assessment_method,
    assessed_at: record.assessed_at,
    officer_name: record.officer_name,
    officer_position: record.officer_position,
    payment_status: record.payment_status,
  };
  return isValidServiceAssessmentSlip(candidate) ? candidate : null;
}

export default function FinanceAssessmentHistory() {
  const navigate = useNavigate();
  const isFinance =
    authService.getSession()?.role === "Finance" &&
    Boolean(authService.getToken());
  const [records, setRecords] = useState<AssessmentRecord[]>([]);
  const [summary, setSummary] = useState<HistorySummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("All");
  const [method, setMethod] = useState("All");
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [detail, setDetail] = useState<AssessmentRecord | null>(null);
  const [detailError, setDetailError] = useState("");
  const [detailLoading, setDetailLoading] = useState(false);
  const [showSlip, setShowSlip] = useState(false);
  const [printing, setPrinting] = useState(false);
  const [printError, setPrintError] = useState("");
  const [printSlip, setPrintSlip] = useState<ServiceAssessmentSlipData | null>(
    null,
  );
  const printRequestRef = useRef<AbortController | null>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);

  const getHistory = useCallback(
    async (url: string, signal?: AbortSignal) => {
      const response = await authService.authFetch(url, {
        method: "GET",
        headers: { Accept: "application/json" },
        signal,
      });
      if (signal?.aborted) return null;
      if (response.status === 401 || response.status === 403) {
        if (response.status === 401) authService.logout();
        navigate("/login", { replace: true });
        return null;
      }
      const data = await response.json();
      if (signal?.aborted) return null;
      if (!response.ok || data.success !== true)
        throw new Error(
          data.message || "Unable to retrieve assessment records.",
        );
      return data.data;
    },
    [navigate],
  );

  const loadHistory = useCallback(
    async (signal?: AbortSignal) => {
      if (!isFinance) return;
      setLoading(true);
      setError("");
      setSummary(null);
      setRecords([]);
      try {
        const data = await getHistory(HISTORY_API, signal);
        if (!data || signal?.aborted) return;
        if (!Array.isArray(data.assessments) || !data.summary)
          throw new Error("Assessment history response is incomplete.");
        setRecords(data.assessments);
        setSummary(data.summary);
      } catch (err) {
        if (!signal?.aborted)
          setError(
            err instanceof Error
              ? err.message
              : "Unable to retrieve assessment history.",
          );
      } finally {
        if (!signal?.aborted) setLoading(false);
      }
    },
    [getHistory, isFinance],
  );

  useEffect(() => {
    if (!isFinance) {
      navigate("/login", { replace: true });
      return;
    }
    const controller = new AbortController();
    void loadHistory(controller.signal);
    return () => controller.abort();
  }, [isFinance, navigate, loadHistory]);

  useEffect(() => {
    if (selectedId === null || !isFinance) return;
    const dialog = dialogRef.current;
    if (dialog && !dialog.open) dialog.showModal();
    const controller = new AbortController();
    const { signal } = controller;
    setDetail(null);
    setDetailError("");
    setDetailLoading(true);
    setShowSlip(false);
    setPrintError("");
    async function loadDetail() {
      try {
        const data = await getHistory(`${HISTORY_API}/${selectedId}`, signal);
        if (!data || signal.aborted) return;
        if (
          !data.assessment ||
          Number(data.assessment.assessment_id) !== selectedId
        )
          throw new Error("The requested assessment details are unavailable.");
        setDetail(data.assessment);
      } catch (err) {
        if (!signal.aborted)
          setDetailError(
            err instanceof Error
              ? err.message
              : "Unable to load assessment details.",
          );
      } finally {
        if (!signal.aborted) setDetailLoading(false);
      }
    }
    void loadDetail();
    return () => {
      controller.abort();
      if (dialog?.open) dialog.close();
    };
  }, [selectedId, getHistory, isFinance]);

  const detailSlip = detail ? buildAssessmentSlipData(detail) : null;
  const canViewSlip = Boolean(
    detail && detail.can_view_assessment_slip === true && detailSlip,
  );
  const canPrintSlip =
    canViewSlip && detail?.can_print_assessment_slip === true;

  const handlePrintSlip = async () => {
    if (!isFinance || !detail || !canPrintSlip || printRequestRef.current)
      return;
    const controller = new AbortController();
    printRequestRef.current = controller;
    setPrinting(true);
    setPrintError("");
    try {
      // Re-read the authorized Finance history detail immediately before printing.
      const latestData = await getHistory(
        `${HISTORY_API}/${detail.assessment_id}`,
        controller.signal,
      );
      if (controller.signal.aborted) return;
      const latest = latestData?.assessment as AssessmentRecord | undefined;
      const latestSlip = latest ? buildAssessmentSlipData(latest) : null;
      if (
        !latest ||
        Number(latest.assessment_id) !== Number(detail.assessment_id) ||
        latest.can_view_assessment_slip !== true ||
        latest.can_print_assessment_slip !== true ||
        !latestSlip
      ) {
        setShowSlip(false);
        setPrintError(
          "Printing is no longer authorized, or the saved assessment is incomplete.",
        );
        return;
      }
      flushSync(() => setPrintSlip(latestSlip));
      window.print();
    } catch (err) {
      if (!controller.signal.aborted) {
        setPrintError(
          err instanceof Error
            ? err.message
            : "Unable to print the assessment slip.",
        );
      }
    } finally {
      if (!controller.signal.aborted) {
        setPrintSlip(null);
        setPrinting(false);
      }
      if (printRequestRef.current === controller)
        printRequestRef.current = null;
    }
  };

  const closeDetails = () => {
    if (printing) return;
    setSelectedId(null);
    setShowSlip(false);
    setPrintError("");
  };

  useEffect(
    () => () => {
      printRequestRef.current?.abort();
    },
    [],
  );

  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase();
    return records.filter(
      (row) =>
        (status === "All" || row.assessment_status === status) &&
        (method === "All" || (row.assessment_method ?? "NONE") === method) &&
        [
          row.student_name,
          row.student_number,
          row.ticket_number,
          row.transaction_name,
          row.payment_description,
          row.receipt_number,
          row.officer_name,
        ].some((value) =>
          String(value ?? "")
            .toLowerCase()
            .includes(query),
        ),
    );
  }, [records, status, method, search]);

  if (!isFinance) return null;
  return (
    <DashboardLayout>
      <main className="finance-pending-assessments finance-assessment-history">
        <section className="fpa-hero">
          <span>FINANCE · FINANCE RECORDS</span>
          <h1>Assessment History</h1>
          <p>
            Review saved assessments, authorized amounts, payment status, and
            officer records.
          </p>
        </section>
        <section
          className="fpa-summary fah-summary"
          aria-label="Assessment summary"
        >
          {[
            {
              label: "Total Assessments",
              value: summary?.total,
              icon: ClipboardList,
            },
            {
              label: "Pending Assessment",
              value: summary?.pending,
              icon: FileText,
            },
            {
              label: "Pending Payment",
              value: summary?.assessed,
              icon: WalletCards,
            },
            { label: "Paid", value: summary?.paid, icon: CheckCircle2 },
          ].map(({ label, value, icon: Icon }) => (
            <article className="fpa-stat" key={label}>
              <div>
                <span>{label}</span>
                <strong>{value ?? "—"}</strong>
              </div>
              <Icon size={22} aria-hidden="true" />
            </article>
          ))}
        </section>
        <section className="fpa-panel">
          <div className="fpa-heading">
            <div>
              <h2>Assessment Records</h2>
              <p>
                {loading
                  ? "Loading records…"
                  : error
                    ? "Records unavailable"
                    : `${filtered.length} of ${records.length} records`}
              </p>
            </div>
          </div>
          {summary && (
            <p className="fah-counts">
              Automatic: {summary.automatic ?? 0} · Manual:{" "}
              {summary.manual ?? 0} · Cancelled: {summary.cancelled ?? 0} ·
              Refunded: {summary.refunded ?? 0} · Requires review:{" "}
              {summary.inconsistent ?? 0}
            </p>
          )}
          <div className="fpa-filters fah-filters">
            <label className="fpa-search">
              <Search size={17} aria-hidden="true" />
              <input
                type="search"
                aria-label="Search assessments"
                placeholder="Search student, ticket, transaction, receipt…"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </label>
            <select
              aria-label="Filter assessment status"
              value={status}
              onChange={(e) => setStatus(e.target.value)}
            >
              <option value="All">All Statuses</option>
              {Object.entries(statusLabels).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
            <select
              aria-label="Filter assessment method"
              value={method}
              onChange={(e) => setMethod(e.target.value)}
            >
              <option value="All">All Methods</option>
              <option value="AUTOMATIC">Automatic</option>
              <option value="MANUAL">Manual</option>
              <option value="NONE">Not assessed</option>
            </select>
          </div>
          {loading ? (
            <div className="fpa-state" role="status">
              <Loader2 className="fpa-spin" size={25} />
              <strong>Loading assessment history…</strong>
            </div>
          ) : error ? (
            <div className="fpa-state" role="alert">
              <strong>{error}</strong>
              <button
                type="button"
                className="fpa-button"
                onClick={() => void loadHistory()}
              >
                Try Again
              </button>
            </div>
          ) : filtered.length === 0 ? (
            <div className="fpa-state">
              <ClipboardList size={26} />
              <strong>No matching assessment records</strong>
              <p>Adjust your search or filters.</p>
            </div>
          ) : (
            <div className="fpa-queue">
              {filtered.map((row) => (
                <article className="fpa-row" key={row.assessment_id}>
                  <div className="fpa-row-main">
                    <strong>
                      {row.payment_description || row.transaction_name}
                    </strong>
                    <span>
                      {row.student_name} · {row.student_number}
                    </span>
                    <small>
                      {row.ticket_number} · {methodLabel(row.assessment_method)}{" "}
                      · {dateLabel(row.created_at)}
                    </small>
                  </div>
                  <div className="fpa-row-end">
                    <strong className="fah-amount">
                      {money(row.assessed_amount)}
                    </strong>
                    <Status status={row.assessment_status} />
                    <button
                      className="fpa-button fpa-secondary"
                      type="button"
                      onClick={() => {
                        setDetail(null);
                        setDetailError("");
                        setDetailLoading(true);
                        setSelectedId(row.assessment_id);
                      }}
                    >
                      View Details
                    </button>
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>
        <dialog
          ref={dialogRef}
          className="fah-dialog"
          aria-labelledby="fah-title"
          onCancel={(event) => {
            event.preventDefault();
            closeDetails();
          }}
        >
          <header className="fah-dialog-header">
            <div>
              <h2 id="fah-title">Assessment Details</h2>
              <p>{detail?.ticket_number ?? "Read-only assessment record"}</p>
            </div>
          </header>
          <div className="fah-dialog-body">
            {detailLoading ? (
              <div className="fpa-state" role="status">
                <Loader2 size={24} className="fpa-spin" />
                Loading details…
              </div>
            ) : detailError ? (
              <p role="alert">{detailError}</p>
            ) : (
              detail && (
                <>
                  <div className="fah-detail-heading">
                    <strong>
                      {detail.payment_description || detail.transaction_name}
                    </strong>
                    <Status status={detail.assessment_status} />
                  </div>
                  <h3>Student Information</h3>
                  <div className="fpa-details">
                    <Field label="Student" value={detail.student_name} />
                    <Field
                      label="Student Number"
                      value={detail.student_number}
                    />
                    <Field
                      label="Program / Year / Section"
                      value={detail.program_year_section || "—"}
                    />
                    <Field
                      label="Last Attendance at PTC"
                      value={detail.last_attendance_at_ptc || "—"}
                    />
                  </div>
                  <h3>Assessment Information</h3>
                  <div className="fpa-details">
                    <Field label="Assessment ID" value={detail.assessment_id} />
                    <Field
                      label="Payment Category"
                      value={detail.payment_category}
                    />
                    <Field
                      label="Assessment Method"
                      value={methodLabel(detail.assessment_method)}
                    />
                    <Field
                      label="Assessed Amount"
                      value={money(detail.assessed_amount)}
                    />
                    <Field
                      label="Assessed By"
                      value={detail.officer_name ?? "Not assigned"}
                    />
                    <Field
                      label="Officer Position"
                      value={detail.officer_position ?? "—"}
                    />
                    <Field
                      label="Assessed At"
                      value={dateLabel(detail.assessed_at)}
                    />
                    <Field
                      label="Requested At"
                      value={dateLabel(detail.created_at)}
                    />
                  </div>
                  {detail.document_request && (
                    <>
                      <h3>Document Request</h3>
                      <div className="fpa-details">
                        <Field
                          label="Request Number"
                          value={detail.document_request.request_number}
                        />
                        <Field
                          label="Academic Period"
                          value={
                            [
                              detail.document_request.academic_year,
                              detail.document_request.semester_name,
                            ]
                              .filter(Boolean)
                              .join(" · ") || "No specific period"
                          }
                        />
                        <Field
                          label="Purpose"
                          value={detail.document_request.purpose || "—"}
                        />
                        <Field
                          label="Copies"
                          value={detail.document_request.copies}
                        />
                      </div>
                    </>
                  )}
                  <h3>Payment and Processing</h3>
                  <div className="fpa-details">
                    <Field
                      label="Amount Due"
                      value={money(detail.amount_due)}
                    />
                    <Field
                      label="Amount Paid"
                      value={money(detail.amount_paid)}
                    />
                    <Field
                      label="Payment Status"
                      value={detail.payment_status}
                    />
                    <Field
                      label="Payment Method"
                      value={detail.payment_method || "—"}
                    />
                    <Field
                      label="Receipt Number"
                      value={detail.receipt_number || "—"}
                    />
                    <Field label="Paid At" value={dateLabel(detail.paid_at)} />
                    <Field
                      label="Registrar Status"
                      value={detail.registrar_status}
                    />
                    <Field
                      label="Payment Eligibility"
                      value={
                        detail.payment_status === "Paid"
                          ? "Payment completed"
                          : detail.can_proceed_to_payment === true
                            ? "Ready for payment"
                            : "Payment unavailable"
                      }
                    />
                    <Field
                      label="Assessment Slip"
                      value={
                        detail.can_print_assessment_slip === true
                          ? "Eligible for printing"
                          : "Unavailable"
                      }
                    />
                  </div>
                  <p className="fpa-note">
                    This is a read-only historical record. New assessments are
                    completed from Pending Assessments; payments are processed
                    in Requests.
                  </p>
                  {canViewSlip && detailSlip && (
                    <section
                      className="fah-slip-section"
                      aria-label="Service assessment slip"
                    >
                      <div className="fah-slip-toolbar">
                        <div>
                          <h3>Service Assessment Slip</h3>
                          <p>
                            Uses the saved assessment and officer snapshots.
                          </p>
                        </div>
                        <div className="fah-slip-actions">
                          <button
                            type="button"
                            className="fpa-button fpa-secondary"
                            onClick={() => {
                              setShowSlip((value) => !value);
                              setPrintError("");
                            }}
                          >
                            <FileText size={16} aria-hidden="true" />{" "}
                            {showSlip ? "Hide Slip" : "View Assessment Slip"}
                          </button>
                          {showSlip && canPrintSlip && (
                            <button
                              type="button"
                              className="fpa-button"
                              disabled={printing}
                              onClick={() => void handlePrintSlip()}
                            >
                              {printing ? (
                                <Loader2
                                  size={16}
                                  className="fpa-spin"
                                  aria-hidden="true"
                                />
                              ) : (
                                <Printer size={16} aria-hidden="true" />
                              )}
                              {printing
                                ? "Preparing…"
                                : "Print Assessment Slip"}
                            </button>
                          )}
                        </div>
                      </div>
                      {printError && (
                        <p className="fah-slip-error" role="alert">
                          {printError}
                        </p>
                      )}
                      {showSlip && (
                        <div className="fah-slip-paper">
                          <ServiceAssessmentSlip
                            data={detailSlip}
                            canView={true}
                          />
                        </div>
                      )}
                    </section>
                  )}
                </>
              )
            )}
          </div>
          <footer className="fah-dialog-footer">
            <button
              type="button"
              className="fpa-button fpa-secondary"
              disabled={printing}
              onClick={closeDetails}
            >
              Close
            </button>
          </footer>
        </dialog>
        {printSlip &&
          createPortal(
            <div className="fah-print-root">
              <ServiceAssessmentSlip data={printSlip} canView={true} />
            </div>,
            document.body,
          )}
      </main>
    </DashboardLayout>
  );
}
