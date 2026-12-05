import { useCallback, useEffect, useMemo, useState } from "react";
import type { ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import {
  AlertCircle,
  CheckCircle2,
  CircleDollarSign,
  Clock3,
  CreditCard,
  FileText,
  GraduationCap,
  ReceiptText,
  RefreshCcw,
  Search,
  ShieldCheck,
  WalletCards,
  X,
} from "lucide-react";

import DashboardLayout from "../../../components/Layout/DashboardLayout";
import { authService } from "../../../services/auth.service";
import { apiUrl } from "../../../services/api";
import "../../../styles/StudentTransactions.css";
import StudentAssessmentRequest from "./StudentAssessmentRequest";

const STUDENT_TRANSACTIONS_API = apiUrl("/api/student/transactions");
const STUDENT_MANUAL_PAYMENT_VERIFICATIONS_API = apiUrl(
  "/api/manual-payment-verifications/student",
);

type PaymentStatus =
  | "Pending Payment"
  | "Paid"
  | "Cancelled"
  | "Refunded"
  | string;

interface StudentSummary {
  student_id: number;
  student_number: string;
  student_name: string;
}

interface TransactionSummary {
  total: number;
  pending_assessment: number;
  requires_review: number;
  total_assessed: number;
  pending_payment: number;
  paid: number;
  cancelled: number;
  refunded: number;
  total_outstanding: number;
  total_paid: number;
}

interface TransactionTypeInfo {
  transaction_type_id: number;
  transaction_code: string;
  transaction_name: string;
  description: string | null;
  payment_description?: string | null;
  workflow_type:
    | "FINANCE_ONLY"
    | "DOCUMENT_REQUEST"
    | "INCOMPLETE_GRADE"
    | string;
}

interface AcademicPeriod {
  academic_year: string | null;
  semester_name: string | null;
  enrollment_status: string | null;
}

interface DocumentRequestInfo {
  request_id: number;
  request_number: string;
  document_type: string;
  enrollment_id: number | null;
  academic_period: AcademicPeriod | null;
  purpose: string | null;
  copies: number;
  requested_at: string | null;
  cancelled_at: string | null;
  cancellation_reason: string | null;
}

interface PaymentInfo {
  amount_due: number | null;
  amount_paid: number;
  payment_method: string | null;
  receipt_number: string | null;
  payment_status: PaymentStatus;
  paid_at: string | null;
}

interface RegistrarInfo {
  status: string;
  remarks: string | null;
  started_at: string | null;
  completed_at: string | null;
}

interface TransactionAssessment {
  assessment_id: number;
  assessment_method: "AUTOMATIC" | "MANUAL" | null;
  assessed_amount: number | string | null;
  last_attendance_at_ptc?: string | null;
  payment_description?: string | null;
  payment_category?: string | null;
  assessed_at?: string | null;
}

interface AssessmentPermissions {
  can_proceed_to_payment: boolean;
  can_view_assessment_slip: boolean;
  can_print_assessment_slip: boolean;
}

interface StudentTransaction {
  requires_assessment?: boolean;
  assessment_status?: string;
  display_status?: string;
  assessment?: TransactionAssessment | null;
  permissions?: AssessmentPermissions;
  ticket_id: number;
  ticket_number: string;
  source_type:
    | "STUDENT_REQUEST"
    | "FINANCE_MANUAL"
    | "FACULTY_VERIFIED"
    | "SYSTEM"
    | string;
  transaction: TransactionTypeInfo;
  document_request: DocumentRequestInfo | null;
  grade_id: number | null;
  payment: PaymentInfo;
  registrar: RegistrarInfo;
  finance_remarks: string | null;
  created_at: string;
  updated_at: string;
}

interface StudentManualPaymentVerification {
  ticket_number: string;
  verification_status: string;
  verification_remarks: string | null;
  verified_at: string | null;
}

interface TransactionsResponse {
  success?: boolean;
  code?: string;
  message?: string;
  student?: StudentSummary;
  summary?: TransactionSummary;
  transactions?: StudentTransaction[];
}

interface StudentManualPaymentVerificationResponse {
  success?: boolean;
  code?: string;
  message?: string;
  verifications?: StudentManualPaymentVerification[];
}

type StatusFilter =
  | "All"
  | "Pending Assessment"
  | "Requires Finance Review"
  | "Pending Payment"
  | "Paid"
  | "Cancelled"
  | "Refunded";

function formatMoney(value: number | string | null | undefined) {
  if (value === null || value === undefined || value === "") {
    return "Not set";
  }

  const numericValue = Number(value);

  if (!Number.isFinite(numericValue)) {
    return "—";
  }

  return new Intl.NumberFormat("en-PH", {
    style: "currency",
    currency: "PHP",
    minimumFractionDigits: 2,
  }).format(numericValue);
}

function formatDate(value: string | null | undefined) {
  if (!value) {
    return "—";
  }

  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    return value;
  }

  return date.toLocaleString("en-PH", {
    timeZone: "Asia/Manila",
    year: "numeric",
    month: "short",
    day: "2-digit",
    hour: "numeric",
    minute: "2-digit",
  });
}

function getDisplayStatus(item: StudentTransaction) {
  if (item.display_status) return item.display_status;
  if (
    item.payment.payment_status === "Pending Payment" &&
    item.requires_assessment
  ) {
    return item.assessment_status === "PENDING_ASSESSMENT"
      ? "Pending Assessment"
      : "Requires Finance Review";
  }
  return item.payment.payment_status;
}

function getTransactionTitle(item: StudentTransaction) {
  return (
    item.transaction.payment_description?.trim() ||
    item.assessment?.payment_description?.trim() ||
    item.transaction.transaction_name
  );
}

function getPaymentStatusClass(status: string) {
  if (status === "Paid") return "is-paid";
  if (status === "Pending Assessment") return "is-assessment-pending";
  if (status === "Requires Finance Review") return "is-review";
  if (status === "Pending Payment") return "is-pending";
  if (status === "Cancelled") return "is-cancelled";
  if (status === "Refunded") return "is-refunded";
  return "is-default";
}

function getRegistrarStatusClass(status: string) {
  if (status === "Done") return "is-done";
  if (status === "Ready for Processing" || status === "Processing") {
    return "is-processing";
  }
  if (status === "Pending") return "is-pending";
  if (status === "Cancelled" || status === "Rejected") {
    return "is-cancelled";
  }
  return "is-default";
}

function getVerificationStatusClass(status: string) {
  return status === "Verified" ? "is-verified" : "is-pending";
}

function getSourceLabel(source: string) {
  if (source === "FINANCE_MANUAL") return "Assigned by Finance";
  if (source === "STUDENT_REQUEST") return "Student Request";
  if (source === "FACULTY_VERIFIED") return "Faculty Verified";
  if (source === "SYSTEM") return "System";

  return source
    .replaceAll("_", " ")
    .toLowerCase()
    .replace(/\b\w/g, (letter) => letter.toUpperCase());
}

interface SummaryCardProps {
  title: string;
  value: string | number;
  subtitle: string;
  icon: ReactNode;
}

function SummaryCard({ title, value, subtitle, icon }: SummaryCardProps) {
  return (
    <article className="my-transactions__summary-card">
      <div className="my-transactions__summary-copy">
        <p className="my-transactions__summary-title">{title}</p>
        <div className="my-transactions__summary-value">{value}</div>
        <p className="my-transactions__summary-subtitle">{subtitle}</p>
      </div>

      <div className="my-transactions__summary-icon">{icon}</div>
    </article>
  );
}

interface DetailItemProps {
  label: string;
  value: ReactNode;
}

function DetailItem({ label, value }: DetailItemProps) {
  return (
    <div className="my-transactions__detail-item">
      <div className="my-transactions__detail-label">{label}</div>
      <div className="my-transactions__detail-value">{value}</div>
    </div>
  );
}

export default function MyTransactions() {
  const navigate = useNavigate();

  const session = authService.getSession();
  const token = authService.getToken();
  const role = session?.role ?? null;
  const isStudent = role === "Student" && Boolean(token);

  const [student, setStudent] = useState<StudentSummary | null>(null);
  const [summary, setSummary] = useState<TransactionSummary>({
    total: 0,
    pending_assessment: 0,
    requires_review: 0,
    total_assessed: 0,
    pending_payment: 0,
    paid: 0,
    cancelled: 0,
    refunded: 0,
    total_outstanding: 0,
    total_paid: 0,
  });
  const [transactions, setTransactions] = useState<StudentTransaction[]>([]);
  const [manualVerifications, setManualVerifications] = useState<
    StudentManualPaymentVerification[]
  >([]);
  const [loading, setLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState("");
  const [searchText, setSearchText] = useState("");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("All");
  const [selectedTransaction, setSelectedTransaction] =
    useState<StudentTransaction | null>(null);

  useEffect(() => {
    if (!isStudent) {
      navigate("/login", { replace: true });
    }
  }, [isStudent, navigate]);

  const loadTransactions = useCallback(async () => {
    if (!isStudent) return;

    setLoading(true);

    setErrorMessage("");

    try {
      const [response, verificationResponse] = await Promise.all([
        authService.authFetch(STUDENT_TRANSACTIONS_API, {
          method: "GET",
          headers: { Accept: "application/json" },
        }),
        authService.authFetch(STUDENT_MANUAL_PAYMENT_VERIFICATIONS_API, {
          method: "GET",
          headers: { Accept: "application/json" },
        }),
      ]);

      if (response.status === 401 || verificationResponse.status === 401) {
        authService.logout();
        navigate("/login", { replace: true });
        return;
      }

      if (response.status === 403 || verificationResponse.status === 403) {
        navigate("/login", { replace: true });
        return;
      }

      const data = (await response.json()) as TransactionsResponse;
      const verificationData =
        (await verificationResponse.json()) as StudentManualPaymentVerificationResponse;

      if (!response.ok || !data.success) {
        throw new Error(data.message || "Unable to load your transactions.");
      }

      if (!verificationResponse.ok || !verificationData.success) {
        throw new Error(
          verificationData.message ||
            "Unable to load your manual payment verification status.",
        );
      }

      setStudent(data.student ?? null);
      setSummary({
        total: Number(data.summary?.total ?? 0),
        pending_assessment: Number(data.summary?.pending_assessment ?? 0),
        requires_review: Number(data.summary?.requires_review ?? 0),
        total_assessed: Number(data.summary?.total_assessed ?? 0),
        pending_payment: Number(data.summary?.pending_payment ?? 0),
        paid: Number(data.summary?.paid ?? 0),
        cancelled: Number(data.summary?.cancelled ?? 0),
        refunded: Number(data.summary?.refunded ?? 0),
        total_outstanding: Number(data.summary?.total_outstanding ?? 0),
        total_paid: Number(data.summary?.total_paid ?? 0),
      });
      const loadedTransactions = Array.isArray(data.transactions)
        ? data.transactions
        : [];
      setTransactions(loadedTransactions);
      setSelectedTransaction((current) =>
        current
          ? (loadedTransactions.find(
              (item) => item.ticket_id === current.ticket_id,
            ) ?? null)
          : null,
      );

      setManualVerifications(
        Array.isArray(verificationData.verifications)
          ? verificationData.verifications
          : [],
      );
    } catch (error) {
      console.error("LOAD STUDENT TRANSACTIONS ERROR:", error);
      setErrorMessage(
        error instanceof Error
          ? error.message
          : "Unable to load your transactions.",
      );
    } finally {
      setLoading(false);
    }
  }, [isStudent, navigate]);

  useEffect(() => {
    if (!isStudent) return;
    void loadTransactions();
  }, [isStudent, loadTransactions]);

  const manualVerificationByTicket = useMemo(() => {
    return new Map(
      manualVerifications.map((verification) => [
        verification.ticket_number,
        verification,
      ]),
    );
  }, [manualVerifications]);

  useEffect(() => {
    if (!selectedTransaction) {
      document.body.style.overflow = "";
      return;
    }

    document.body.style.overflow = "hidden";

    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setSelectedTransaction(null);
      }
    };

    window.addEventListener("keydown", handleEscape);

    return () => {
      document.body.style.overflow = "";
      window.removeEventListener("keydown", handleEscape);
    };
  }, [selectedTransaction]);

  const filteredTransactions = useMemo(() => {
    const normalizedSearch = searchText.trim().toLowerCase();

    return transactions.filter((item) => {
      if (statusFilter !== "All" && getDisplayStatus(item) !== statusFilter) {
        return false;
      }

      if (!normalizedSearch) return true;

      const academicPeriod = item.document_request?.academic_period;
      const searchableText = [
        item.ticket_number,
        item.transaction.transaction_code,
        item.transaction.transaction_name,
        getTransactionTitle(item),
        getDisplayStatus(item),
        item.transaction.description ?? "",
        item.payment.receipt_number ?? "",
        item.payment.payment_method ?? "",
        item.payment.payment_status,
        manualVerificationByTicket.get(item.ticket_number)
          ?.verification_status ?? "",
        manualVerificationByTicket.get(item.ticket_number)
          ?.verification_remarks ?? "",
        item.document_request?.request_number ?? "",
        item.document_request?.document_type ?? "",
        academicPeriod?.academic_year ?? "",
        academicPeriod?.semester_name ?? "",
        getSourceLabel(item.source_type),
      ]
        .join(" ")
        .toLowerCase();

      return searchableText.includes(normalizedSearch);
    });
  }, [transactions, searchText, statusFilter, manualVerificationByTicket]);

  if (!isStudent) return null;

  return (
    <DashboardLayout>
      <main className="my-transactions">
        <section className="my-transactions__hero">
          <div className="my-transactions__hero-content">
            <div className="my-transactions__hero-copy">
              <div className="my-transactions__eyebrow">
                <WalletCards size={16} aria-hidden="true" />
                <span>Student Finance</span>
              </div>

              <h1>My Transactions</h1>
              <p>
                View your school transactions, payment status, receipts,
                document request payments, and other charges assigned to your
                account.
              </p>

              {student && (
                <div className="my-transactions__student-meta">
                  <span className="my-transactions__student-number">
                    {student.student_number}
                  </span>
                  <span className="my-transactions__student-name">
                    {student.student_name}
                  </span>
                </div>
              )}
            </div>
          </div>
        </section>

        <StudentAssessmentRequest onCreated={loadTransactions} />

        <section className="my-transactions__summary-grid">
          <div className="my-transactions__tuition-navigation">
            <button
              type="button"
              className="my-transactions__tuition-button"
              onClick={() => navigate("/student/tuition")}
            >
              <GraduationCap size={17} aria-hidden="true" />
              Tuition and Assessment
            </button>
          </div>

          <SummaryCard
            title="Pending Assessment"
            value={summary.pending_assessment}
            subtitle="Awaiting Finance assessment"
            icon={<FileText size={21} />}
          />
          <SummaryCard
            title="Pending Payment"
            value={summary.pending_payment}
            subtitle="Transactions currently waiting for payment"
            icon={<Clock3 size={21} />}
          />
          <SummaryCard
            title="Paid"
            value={summary.paid}
            subtitle={`Total paid: ${formatMoney(summary.total_paid)}`}
            icon={<CheckCircle2 size={21} />}
          />
          <SummaryCard
            title="Outstanding"
            value={formatMoney(summary.total_outstanding)}
            subtitle={`Total assessed: ${formatMoney(summary.total_assessed)}`}
            icon={<CircleDollarSign size={21} />}
          />
        </section>

        {errorMessage && (
          <section className="my-transactions__alert my-transactions__alert--error">
            <AlertCircle size={19} aria-hidden="true" />
            <div>{errorMessage}</div>
          </section>
        )}

        {summary.requires_review > 0 && (
          <section
            className="my-transactions__alert my-transactions__alert--error"
            role="status"
          >
            <AlertCircle size={19} aria-hidden="true" />
            <div>
              {summary.requires_review} transaction(s) require Finance review
              before payment.
            </div>
          </section>
        )}

        <section className="my-transactions__history-card">
          <div className="my-transactions__history-heading">
            <div>
              <span className="my-transactions__section-kicker">
                Student Transactions
              </span>
              <h2>Transaction History</h2>
              <p>
                {filteredTransactions.length} transaction
                {filteredTransactions.length === 1 ? "" : "s"} shown of{" "}
                {summary.total}
              </p>
            </div>
          </div>

          <div className="my-transactions__filters">
            <label className="my-transactions__search">
              <Search size={17} aria-hidden="true" />
              <input
                type="search"
                value={searchText}
                onChange={(event) => setSearchText(event.target.value)}
                placeholder="Search ticket, transaction, receipt..."
                aria-label="Search transactions"
              />
            </label>

            <select
              className="my-transactions__status-select"
              value={statusFilter}
              onChange={(event) =>
                setStatusFilter(event.target.value as StatusFilter)
              }
              aria-label="Filter transactions by status"
            >
              <option value="All">All Statuses</option>
              <option value="Pending Assessment">Pending Assessment</option>
              <option value="Pending Payment">Pending Payment</option>
              <option value="Requires Finance Review">
                Requires Finance Review
              </option>
              <option value="Paid">Paid</option>
              <option value="Cancelled">Cancelled</option>
              <option value="Refunded">Refunded</option>
            </select>
          </div>
        </section>

        {loading && (
          <section className="my-transactions__state-card" aria-live="polite">
            <div className="my-transactions__state-content">
              <RefreshCcw
                className="is-spinning"
                size={28}
                aria-hidden="true"
              />
              <strong>Loading your transactions...</strong>
              <span>Please wait while we retrieve your finance records.</span>
            </div>
          </section>
        )}

        {!loading && filteredTransactions.length === 0 && (
          <section className="my-transactions__state-card">
            <div className="my-transactions__empty-icon" aria-hidden="true">
              <ReceiptText size={27} />
            </div>
            <h3>No transactions found</h3>
            <p>
              There are no transactions matching your current search or status
              filter.
            </p>
          </section>
        )}

        {!loading && filteredTransactions.length > 0 && (
          <section className="my-transactions__list">
            {filteredTransactions.map((item) => {
              const isFinanceOnly =
                item.transaction.workflow_type === "FINANCE_ONLY";
              const manualVerification = isFinanceOnly
                ? manualVerificationByTicket.get(item.ticket_number)
                : undefined;

              return (
                <button
                  type="button"
                  className="my-transactions__transaction-card"
                  key={item.ticket_id}
                  onClick={() => setSelectedTransaction(item)}
                  aria-label={`View ${getTransactionTitle(item)} transaction details`}
                >
                  <div
                    className={`my-transactions__transaction-card-icon ${
                      isFinanceOnly ? "is-finance" : "is-document"
                    }`}
                    aria-hidden="true"
                  >
                    {isFinanceOnly ? (
                      <CreditCard size={23} />
                    ) : (
                      <FileText size={23} />
                    )}
                  </div>

                  <div className="my-transactions__transaction-card-content">
                    <h3>{getTransactionTitle(item)}</h3>
                    <p>
                      {item.document_request?.requested_at
                        ? `Requested ${formatDate(
                            item.document_request.requested_at,
                          )}`
                        : `Created ${formatDate(item.created_at)}`}
                    </p>
                  </div>

                  <div className="my-transactions__transaction-card-status">
                    <span
                      className={`my-transactions__status-badge ${getPaymentStatusClass(
                        getDisplayStatus(item),
                      )}`}
                    >
                      {getDisplayStatus(item)}
                    </span>

                    {!isFinanceOnly && (
                      <span
                        className={`my-transactions__registrar-badge ${getRegistrarStatusClass(
                          item.registrar.status,
                        )}`}
                      >
                        {item.registrar.status}
                      </span>
                    )}

                    {manualVerification && (
                      <span
                        className={`my-transactions__verification-badge ${getVerificationStatusClass(
                          manualVerification.verification_status,
                        )}`}
                      >
                        <ShieldCheck size={13} aria-hidden="true" />
                        {manualVerification.verification_status}
                      </span>
                    )}
                  </div>
                </button>
              );
            })}
          </section>
        )}

        {!loading && (
          <section className="my-transactions__guide">
            <div className="my-transactions__guide-icon" aria-hidden="true">
              <WalletCards size={16} />
            </div>
            <div>
              <strong>Transaction Status Guide</strong>
              <p>
                Pending Assessment means Finance has not yet assigned the
                payable amount. Pending Payment means payment is still
                outstanding. Requires Finance Review means you should contact
                Finance before payment. Paid means Finance has recorded the
                payment. Some paid transactions may also require Registrar
                processing or verification.
              </p>
            </div>
          </section>
        )}

        {selectedTransaction &&
          (() => {
            const item = selectedTransaction;
            const isFinanceOnly =
              item.transaction.workflow_type === "FINANCE_ONLY";
            const manualVerification = isFinanceOnly
              ? manualVerificationByTicket.get(item.ticket_number)
              : undefined;
            const documentRequest = item.document_request;
            const academicPeriod = documentRequest?.academic_period;
            const assessmentId = item.assessment?.assessment_id;
            const canViewSlip =
              typeof assessmentId === "number" &&
              Number.isSafeInteger(assessmentId) &&
              assessmentId > 0 &&
              item.permissions?.can_view_assessment_slip === true &&
              (item.payment.payment_status === "Pending Payment" ||
                item.payment.payment_status === "Paid");

            return (
              <div
                className="my-transactions__modal-overlay"
                onMouseDown={(event) => {
                  if (event.target === event.currentTarget) {
                    setSelectedTransaction(null);
                  }
                }}
              >
                <div
                  className="my-transactions__modal"
                  role="dialog"
                  aria-modal="true"
                  aria-labelledby="transaction-modal-title"
                >
                  <div className="my-transactions__modal-header">
                    <div className="my-transactions__modal-header-left">
                      <div
                        className={`my-transactions__modal-icon ${
                          isFinanceOnly ? "is-finance" : "is-document"
                        }`}
                        aria-hidden="true"
                      >
                        {isFinanceOnly ? (
                          <CreditCard size={23} />
                        ) : (
                          <FileText size={23} />
                        )}
                      </div>

                      <div>
                        <h2 id="transaction-modal-title">
                          {getTransactionTitle(item)}
                        </h2>
                        <p>
                          {documentRequest?.requested_at
                            ? `Requested ${formatDate(documentRequest.requested_at)}`
                            : `Created ${formatDate(item.created_at)}`}
                        </p>
                      </div>
                    </div>

                    <div className="my-transactions__modal-header-actions">
                      <span
                        className={`my-transactions__status-badge ${getPaymentStatusClass(
                          getDisplayStatus(item),
                        )}`}
                      >
                        {getDisplayStatus(item)}
                      </span>

                      {!isFinanceOnly && (
                        <span
                          className={`my-transactions__registrar-badge ${getRegistrarStatusClass(
                            item.registrar.status,
                          )}`}
                        >
                          {item.registrar.status}
                        </span>
                      )}

                      {manualVerification && (
                        <span
                          className={`my-transactions__verification-badge ${getVerificationStatusClass(
                            manualVerification.verification_status,
                          )}`}
                        >
                          <ShieldCheck size={13} aria-hidden="true" />
                          {manualVerification.verification_status}
                        </span>
                      )}

                      <button
                        type="button"
                        className="my-transactions__modal-close"
                        onClick={() => setSelectedTransaction(null)}
                        aria-label="Close transaction details"
                      >
                        <X size={20} />
                      </button>
                    </div>
                  </div>

                  <div className="my-transactions__modal-body">
                    <section className="my-transactions__modal-section">
                      <div className="my-transactions__modal-section-title">
                        <ReceiptText size={18} aria-hidden="true" />
                        <h3>Transaction Information</h3>
                      </div>

                      <div className="my-transactions__modal-grid">
                        {documentRequest && (
                          <DetailItem
                            label="Request Number"
                            value={documentRequest.request_number}
                          />
                        )}

                        <DetailItem
                          label="Finance Ticket"
                          value={item.ticket_number}
                        />

                        {academicPeriod && (
                          <DetailItem
                            label="Academic Period"
                            value={`${academicPeriod.academic_year || "—"} — ${
                              academicPeriod.semester_name || "—"
                            }`}
                          />
                        )}

                        {documentRequest && (
                          <DetailItem
                            label="Copies"
                            value={documentRequest.copies}
                          />
                        )}

                        <DetailItem
                          label="Amount Due"
                          value={formatMoney(item.payment.amount_due)}
                        />

                        <DetailItem
                          label="Amount Paid"
                          value={formatMoney(item.payment.amount_paid)}
                        />

                        <DetailItem
                          label="Payment Method"
                          value={item.payment.payment_method || "—"}
                        />

                        <DetailItem
                          label="Receipt Number"
                          value={item.payment.receipt_number || "—"}
                        />

                        <DetailItem
                          label="Transaction Status"
                          value={
                            <span
                              className={`my-transactions__status-badge my-transactions__status-badge--compact ${getPaymentStatusClass(
                                getDisplayStatus(item),
                              )}`}
                            >
                              {getDisplayStatus(item)}
                            </span>
                          }
                        />

                        <DetailItem
                          label="Paid At"
                          value={formatDate(item.payment.paid_at)}
                        />

                        <DetailItem
                          label="Source"
                          value={getSourceLabel(item.source_type)}
                        />

                        {manualVerification && (
                          <DetailItem
                            label="Payment Verification"
                            value={
                              <span
                                className={`my-transactions__verification-badge ${getVerificationStatusClass(
                                  manualVerification.verification_status,
                                )}`}
                              >
                                <ShieldCheck size={13} aria-hidden="true" />
                                {manualVerification.verification_status}
                              </span>
                            }
                          />
                        )}

                        {!isFinanceOnly && (
                          <DetailItem
                            label="Registrar Status"
                            value={
                              <span
                                className={`my-transactions__registrar-badge ${getRegistrarStatusClass(
                                  item.registrar.status,
                                )}`}
                              >
                                {item.registrar.status}
                              </span>
                            }
                          />
                        )}
                      </div>
                    </section>

                    {(item.requires_assessment || item.assessment) && (
                      <section className="my-transactions__modal-section">
                        <div className="my-transactions__modal-section-title">
                          <FileText size={18} aria-hidden="true" />
                          <h3>Assessment Information</h3>
                        </div>
                        <div className="my-transactions__modal-grid">
                          <DetailItem
                            label="Assessment Status"
                            value={getDisplayStatus(item)}
                          />
                          <DetailItem
                            label="Payment Description"
                            value={getTransactionTitle(item)}
                          />
                          <DetailItem
                            label="Assessment Method"
                            value={
                              item.assessment?.assessment_method === "AUTOMATIC"
                                ? "Automatic"
                                : item.assessment?.assessment_method ===
                                    "MANUAL"
                                  ? "Manual"
                                  : "Not recorded"
                            }
                          />
                          <DetailItem
                            label="Assessed Amount"
                            value={formatMoney(
                              item.assessment?.assessed_amount,
                            )}
                          />
                          <DetailItem
                            label="Last Attendance at PTC"
                            value={
                              item.assessment?.last_attendance_at_ptc || "—"
                            }
                          />
                          <DetailItem
                            label="Assessed At"
                            value={formatDate(item.assessment?.assessed_at)}
                          />
                          <DetailItem
                            label="Payment Eligibility"
                            value={
                              item.payment.payment_status === "Paid"
                                ? "Payment completed"
                                : item.permissions?.can_proceed_to_payment ===
                                    true
                                  ? "Ready for payment"
                                  : "Payment unavailable"
                            }
                          />
                          <DetailItem
                            label="Assessment Slip"
                            value={
                              canViewSlip
                                ? item.permissions
                                    ?.can_print_assessment_slip === true
                                  ? "Available to view and print"
                                  : "View only"
                                : "Unavailable"
                            }
                          />
                        </div>
                        {item.assessment_status === "PENDING_ASSESSMENT" && (
                          <div className="my-transactions__remarks-note">
                            Wait for Finance to complete your assessment before
                            payment.
                          </div>
                        )}
                        {!item.assessment && (
                          <div className="my-transactions__remarks-note">
                            No assessment record is available for this
                            transaction.
                          </div>
                        )}
                      </section>
                    )}

                    {documentRequest && (
                      <section className="my-transactions__modal-section">
                        <div className="my-transactions__modal-section-title">
                          <FileText size={18} aria-hidden="true" />
                          <h3>Document Request</h3>
                        </div>

                        <div className="my-transactions__modal-grid">
                          <DetailItem
                            label="Document"
                            value={documentRequest.document_type}
                          />
                          <DetailItem
                            label="Requested At"
                            value={formatDate(documentRequest.requested_at)}
                          />
                        </div>

                        <div className="my-transactions__modal-purpose">
                          <span>Purpose</span>
                          <p>{documentRequest.purpose || "—"}</p>
                        </div>

                        {documentRequest.cancellation_reason && (
                          <div className="my-transactions__cancellation-note">
                            <strong>Cancellation:</strong>{" "}
                            {documentRequest.cancellation_reason}
                          </div>
                        )}
                      </section>
                    )}

                    {!isFinanceOnly && (
                      <section className="my-transactions__modal-section">
                        <div className="my-transactions__modal-section-title">
                          <GraduationCap size={18} aria-hidden="true" />
                          <h3>Registrar Processing</h3>
                        </div>

                        <div className="my-transactions__modal-grid">
                          <DetailItem
                            label="Status"
                            value={
                              <span
                                className={`my-transactions__registrar-badge ${getRegistrarStatusClass(
                                  item.registrar.status,
                                )}`}
                              >
                                {item.registrar.status}
                              </span>
                            }
                          />
                          <DetailItem
                            label="Processing Started"
                            value={formatDate(item.registrar.started_at)}
                          />
                          <DetailItem
                            label="Completed"
                            value={formatDate(item.registrar.completed_at)}
                          />
                        </div>

                        {item.registrar.remarks && (
                          <div className="my-transactions__remarks-note">
                            <strong>Registrar Remarks:</strong>{" "}
                            {item.registrar.remarks}
                          </div>
                        )}
                      </section>
                    )}

                    {item.finance_remarks && (
                      <section className="my-transactions__modal-section">
                        <div className="my-transactions__modal-section-title">
                          <CreditCard size={18} aria-hidden="true" />
                          <h3>Finance Remarks</h3>
                        </div>

                        <div className="my-transactions__remarks-note">
                          {item.finance_remarks}
                        </div>
                      </section>
                    )}

                    {manualVerification && (
                      <section className="my-transactions__modal-section">
                        <div className="my-transactions__modal-section-title">
                          <ShieldCheck size={18} aria-hidden="true" />
                          <h3>Manual Payment Verification</h3>
                        </div>

                        <div className="my-transactions__modal-grid">
                          <DetailItem
                            label="Status"
                            value={
                              <span
                                className={`my-transactions__verification-badge ${getVerificationStatusClass(
                                  manualVerification.verification_status,
                                )}`}
                              >
                                <ShieldCheck size={13} aria-hidden="true" />
                                {manualVerification.verification_status}
                              </span>
                            }
                          />
                          <DetailItem
                            label="Verified At"
                            value={formatDate(manualVerification.verified_at)}
                          />
                        </div>

                        {manualVerification.verification_remarks && (
                          <div className="my-transactions__remarks-note">
                            <strong>Registrar Remarks:</strong>{" "}
                            {manualVerification.verification_remarks}
                          </div>
                        )}
                      </section>
                    )}
                  </div>

                  <div className="my-transactions__modal-footer">
                    {canViewSlip && (
                      <button
                        type="button"
                        className="my-transactions__modal-done my-transactions__view-slip"
                        onClick={() =>
                          navigate(`/student/assessments/${assessmentId}/slip`)
                        }
                      >
                        <FileText size={16} aria-hidden="true" /> View
                        Assessment Slip
                      </button>
                    )}
                    <button
                      type="button"
                      className="my-transactions__modal-done"
                      onClick={() => setSelectedTransaction(null)}
                    >
                      Close
                    </button>
                  </div>
                </div>
              </div>
            );
          })()}
      </main>
    </DashboardLayout>
  );
}
