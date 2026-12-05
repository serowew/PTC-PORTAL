import { useCallback, useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import {
  CheckCircle2,
  ClipboardList,
  Clock3,
  FileText,
  GraduationCap,
  Loader2,
  ReceiptText,
  Send,
  WalletCards,
  X,
} from "lucide-react";
import DashboardLayout from "../../../components/Layout/DashboardLayout";
import { authService } from "../../../services/auth.service";
import { apiUrl } from "../../../services/api";
import "../../../styles/StudentRequestDocument.css";
const DOCUMENT_REQUEST_API = apiUrl("/api/student/document-requests");
type DocumentType =
  | "COR"
  | "COG"
  | "CERTIFICATION"
  | "HD"
  | "CAV"
  | "CTC"
  | "TOR";
const ASSESSMENT_TYPES_API = apiUrl(
  "/api/student/assessments/transaction-types",
);
const DOCUMENT_LABELS: Record<DocumentType, string> = {
  COR: "Certificate of Registration",
  COG: "Certificate of Grades",
  CERTIFICATION: "Certification",
  HD: "Honorable Dismissal",
  CAV: "Certification, Authentication and Verification",
  CTC: "Certified True Copy",
  TOR: "Transcript of Records",
};
const ENROLLMENT_REQUIRED_DOCUMENTS = new Set<DocumentType>(["COR", "COG"]);
interface DocumentTransactionType {
  transaction_type_id: number;
  transaction_code: DocumentType;
  transaction_name: string;
  workflow_type: string;
  assessment_method?: "AUTOMATIC" | "MANUAL";
  auto_assess_enabled?: boolean | number;
  default_amount?: number | string | null;
  assessed_amount?: number | string | null;
}
interface DocumentAssessment {
  assessment_id: number;
  assessment_method: "AUTOMATIC" | "MANUAL" | null;
  assessed_amount: number | string | null;
  last_attendance_at_ptc: string;
  payment_description: string;
}
interface DocumentAssessmentPermissions {
  can_proceed_to_payment: boolean;
  can_view_assessment_slip: boolean;
  can_print_assessment_slip: boolean;
}
function getDocumentName(type: DocumentType) {
  return DOCUMENT_LABELS[type] ?? type;
}
function isAutomatic(type: DocumentTransactionType | undefined) {
  return (
    type?.assessment_method === "AUTOMATIC" ||
    Number(type?.auto_assess_enabled) === 1
  );
}
interface AcademicPeriod {
  academic_year_id: number | null;
  academic_year: string | null;
  semester_id: number | null;
  semester_name: string | null;
  enrollment_status: string | null;
}
interface AvailableEnrollment {
  enrollment_id: number;
  academic_year_id: number;
  academic_year: string;
  semester_id: number;
  semester_name: string;
  enrollment_status: string;
  approved_at: string | null;
}
interface StudentSummary {
  student_id: number;
  student_number: string;
  student_name: string;
}
interface DocumentRequest {
  requires_assessment?: boolean;
  assessment_status?: string;
  display_status?: string;
  assessment?: DocumentAssessment | null;
  permissions?: DocumentAssessmentPermissions;
  request_id: number;
  request_number: string;
  student_id: number;
  enrollment_id: number | null;
  academic_period: AcademicPeriod | null;
  document_type: DocumentType;
  purpose: string | null;
  copies: number;
  requested_at: string;
  cancelled_at: string | null;
  cancellation_reason: string | null;
  ticket_id: number | null;
  ticket_number: string | null;
  amount_due: number | string | null;
  amount_paid: number | string | null;
  payment_method: string | null;
  receipt_number: string | null;
  payment_status: string;
  registrar_status: string;
  paid_at: string | null;
  registrar_started_at: string | null;
  registrar_completed_at: string | null;
  ticket_created_at: string | null;
}
// Only offer navigation for a saved assessment explicitly authorized by the API.
function viewableAssessmentId(request: DocumentRequest | null): number | null {
  const id = request?.assessment?.assessment_id;
  if (
    !request ||
    request.permissions?.can_view_assessment_slip !== true ||
    typeof id !== "number" ||
    !Number.isInteger(id) ||
    id <= 0 ||
    id > 2147483647 ||
    !["Pending Payment", "Paid"].includes(request.payment_status) ||
    ["Cancelled", "Rejected"].includes(request.registrar_status) ||
    Boolean(request.cancelled_at)
  )
    return null;
  return id;
}
interface RequestsResponse {
  success?: boolean;
  code?: string;
  message?: string;
  student?: StudentSummary;
  available_enrollments?: AvailableEnrollment[];
  requests?: DocumentRequest[];
}
interface CreateRequestResponse {
  assessment?: {
    assessment_id: number;
    assessment_status: string;
    assessment_method: "AUTOMATIC" | "MANUAL" | null;
    assessed_amount: number | string | null;
    can_proceed_to_payment: boolean;
  };
  success?: boolean;
  code?: string;
  message?: string;
  request?: {
    request_id: number;
    request_number: string;
    document_type: DocumentType;
    enrollment_id: number | null;
    academic_period: AcademicPeriod | null;
    purpose: string | null;
    copies: number;
  };
  ticket?: {
    ticket_id: number;
    ticket_number: string;
    transaction_type: string;
    amount_due: number | null;
    amount_paid: number;
    payment_status: string;
    registrar_status: string;
  };
  student?: StudentSummary;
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
function formatMoney(value: number | string | null | undefined) {
  if (value === null || value === undefined || value === "") {
    return "Not assigned yet";
  }
  const amount = Number(value);
  if (!Number.isFinite(amount)) {
    return String(value);
  }
  return new Intl.NumberFormat("en-PH", {
    style: "currency",
    currency: "PHP",
    minimumFractionDigits: 2,
  }).format(amount);
}
function formatAcademicPeriod(
  period:
    | Pick<AvailableEnrollment, "academic_year" | "semester_name">
    | AcademicPeriod
    | null
    | undefined,
) {
  if (!period?.academic_year || !period?.semester_name) {
    return "No specific academic period";
  }
  return `${period.academic_year} — ${period.semester_name}`;
}
function getDocumentDisplayStatus(request: DocumentRequest) {
  return request.display_status ?? request.payment_status;
}
function paymentStatusClass(status: string) {
  if (status === "Paid") {
    return "document-status document-status--success";
  }
  if (status === "Pending Payment" || status === "Pending Assessment") {
    return "document-status document-status--warning";
  }
  if (
    status === "Cancelled" ||
    status === "Refunded" ||
    status === "Requires Finance Review"
  ) {
    return "document-status document-status--danger";
  }
  return "document-status document-status--neutral";
}
function registrarStatusClass(status: string) {
  if (status === "Done") {
    return "document-status document-status--success";
  }
  if (status === "Processing") {
    return "document-status document-status--info";
  }
  if (status === "Ready for Processing") {
    return "document-status document-status--purple";
  }
  if (status === "Rejected" || status === "Cancelled") {
    return "document-status document-status--danger";
  }
  return "document-status document-status--neutral";
}
export default function RequestDocument() {
  const navigate = useNavigate();
  const session = authService.getSession();
  const token = authService.getToken();
  const role = session?.role ?? null;
  const isStudent = role === "Student" && Boolean(token);
  const [documentType, setDocumentType] = useState<DocumentType>("COR");
  const [documentTypes, setDocumentTypes] = useState<DocumentTransactionType[]>(
    [],
  );
  const [loadingDocumentTypes, setLoadingDocumentTypes] = useState(true);
  const [documentTypesError, setDocumentTypesError] = useState("");
  const [lastAttendance, setLastAttendance] = useState("");
  const submissionLock = useRef(false);
  const selectedDocumentType = documentTypes.find(
    (item) => item.transaction_code === documentType,
  );
  const requiresEnrollment = ENROLLMENT_REQUIRED_DOCUMENTS.has(documentType);
  const isAutomaticAssessment = isAutomatic(selectedDocumentType);
  const configuredAmount =
    selectedDocumentType?.assessed_amount ??
    selectedDocumentType?.default_amount ??
    null;
  const validAutomaticAmount =
    configuredAmount !== null &&
    Number.isFinite(Number(configuredAmount)) &&
    Number(configuredAmount) > 0;
  const [availableEnrollments, setAvailableEnrollments] = useState<
    AvailableEnrollment[]
  >([]);
  const [selectedEnrollmentId, setSelectedEnrollmentId] = useState<
    number | null
  >(null);
  const [purpose, setPurpose] = useState("");
  const [copies, setCopies] = useState(1);
  const [requests, setRequests] = useState<DocumentRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");
  const [successMessage, setSuccessMessage] = useState("");
  const [createdRequest, setCreatedRequest] =
    useState<CreateRequestResponse | null>(null);
  const [selectedRequest, setSelectedRequest] =
    useState<DocumentRequest | null>(null);
  const selectedAssessmentId = viewableAssessmentId(selectedRequest);
  useEffect(() => {
    if (!isStudent) {
      navigate("/login", {
        replace: true,
      });
    }
  }, [isStudent, navigate]);
  const loadDocumentTypes = useCallback(async () => {
    if (!isStudent) return;
    setLoadingDocumentTypes(true);
    setDocumentTypesError("");
    setDocumentTypes([]);
    try {
      const response = await authService.authFetch(ASSESSMENT_TYPES_API, {
        method: "GET",
        headers: { Accept: "application/json" },
      });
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
      if (
        !response.ok ||
        !data.success ||
        !Array.isArray(data.data?.transaction_types)
      ) {
        throw new Error(data.message || "Unable to load available documents.");
      }
      const available = (
        data.data.transaction_types as DocumentTransactionType[]
      ).filter(
        (item) =>
          item.workflow_type === "DOCUMENT_REQUEST" &&
          Object.prototype.hasOwnProperty.call(
            DOCUMENT_LABELS,
            item.transaction_code,
          ),
      );
      setDocumentTypes(available);
      setDocumentType((current) =>
        available.some((item) => item.transaction_code === current)
          ? current
          : (available[0]?.transaction_code ?? "COR"),
      );
    } catch (error) {
      setDocumentTypesError(
        error instanceof Error
          ? error.message
          : "Unable to load available documents.",
      );
    } finally {
      setLoadingDocumentTypes(false);
    }
  }, [isStudent, navigate]);
  useEffect(() => {
    if (isStudent) void loadDocumentTypes();
  }, [isStudent, loadDocumentTypes]);
  const loadRequests = useCallback(async () => {
    if (!isStudent) {
      return;
    }
    setLoading(true);
    setErrorMessage("");
    try {
      const response = await authService.authFetch(DOCUMENT_REQUEST_API, {
        method: "GET",
        headers: {
          Accept: "application/json",
        },
      });
      if (response.status === 401) {
        authService.logout();
        navigate("/login", {
          replace: true,
        });
        return;
      }
      if (response.status === 403) {
        navigate("/login", {
          replace: true,
        });
        return;
      }
      const data = (await response.json()) as RequestsResponse;
      if (!response.ok || !data.success) {
        throw new Error(data.message || "Unable to load document requests.");
      }
      const loadedEnrollments = Array.isArray(data.available_enrollments)
        ? data.available_enrollments
        : [];
      setAvailableEnrollments(loadedEnrollments);
      setSelectedEnrollmentId((currentEnrollmentId) => {
        if (
          currentEnrollmentId &&
          loadedEnrollments.some(
            (enrollment) =>
              Number(enrollment.enrollment_id) === Number(currentEnrollmentId),
          )
        ) {
          return currentEnrollmentId;
        }
        return null;
      });
      setRequests(Array.isArray(data.requests) ? data.requests : []);
    } catch (error) {
      console.error("LOAD DOCUMENT REQUESTS ERROR:", error);
      setErrorMessage(
        error instanceof Error
          ? error.message
          : "Unable to load document requests.",
      );
    } finally {
      setLoading(false);
    }
  }, [isStudent, navigate]);
  useEffect(() => {
    if (!isStudent) {
      return;
    }
    void loadRequests();
  }, [isStudent, loadRequests]);
  useEffect(() => {
    if (!selectedRequest) {
      document.body.style.overflow = "";
      return;
    }
    document.body.style.overflow = "hidden";
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setSelectedRequest(null);
      }
    };
    window.addEventListener("keydown", handleEscape);
    return () => {
      document.body.style.overflow = "";
      window.removeEventListener("keydown", handleEscape);
    };
  }, [selectedRequest]);
  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting || submissionLock.current) {
      return;
    }
    setErrorMessage("");
    setSuccessMessage("");
    setCreatedRequest(null);
    if (loading || loadingDocumentTypes || !selectedDocumentType) {
      setErrorMessage("Please select an available document.");
      return;
    }
    if (!lastAttendance.trim() || [...lastAttendance.trim()].length > 100) {
      setErrorMessage(
        "Last Attendance at PTC must contain 1 to 100 characters.",
      );
      return;
    }
    if (requiresEnrollment && !selectedEnrollmentId) {
      setErrorMessage("Please select an approved academic period.");
      return;
    }
    if (
      selectedEnrollmentId !== null &&
      !availableEnrollments.some(
        (enrollment) =>
          Number(enrollment.enrollment_id) === Number(selectedEnrollmentId),
      )
    ) {
      setErrorMessage("The selected academic period is no longer available.");
      return;
    }
    if (isAutomaticAssessment && !validAutomaticAmount) {
      setErrorMessage("The automatic assessment amount is unavailable.");
      return;
    }
    if (!Number.isInteger(copies) || copies < 1) {
      setErrorMessage("Copies must be at least 1.");
      return;
    }
    submissionLock.current = true;
    try {
      setSubmitting(true);
      const response = await authService.authFetch(DOCUMENT_REQUEST_API, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify({
          document_type: documentType,
          enrollment_id: selectedEnrollmentId,
          purpose: purpose.trim(),
          copies,
          last_attendance_at_ptc: lastAttendance.trim(),
        }),
      });
      if (response.status === 401) {
        authService.logout();
        navigate("/login", {
          replace: true,
        });
        return;
      }
      if (response.status === 403) {
        navigate("/login", {
          replace: true,
        });
        return;
      }
      const data = (await response.json()) as CreateRequestResponse;
      if (!response.ok || !data.success) {
        if (data.code === "ACTIVE_DOCUMENT_REQUEST_EXISTS") {
          throw new Error(
            data.message ||
              `You already have an active ${documentType} request.`,
          );
        }
        throw new Error(data.message || "Unable to create document request.");
      }
      setCreatedRequest(data);
      setSuccessMessage(
        data.message || `${documentType} request created successfully.`,
      );
      setSelectedEnrollmentId(null);
      setPurpose("");
      setCopies(1);
      setLastAttendance("");
      await loadRequests();
    } catch (error) {
      console.error("CREATE DOCUMENT REQUEST ERROR:", error);
      setErrorMessage(
        error instanceof Error
          ? error.message
          : "Unable to create document request.",
      );
    } finally {
      submissionLock.current = false;
      setSubmitting(false);
    }
  };
  if (!isStudent) {
    return null;
  }
  return (
    <DashboardLayout>
      <main className="request-document-page">
        <section className="request-document-hero">
          <div className="request-document-hero__content">
            <div className="request-document-kicker">
              <span className="request-document-kicker__icon">
                <FileText size={16} aria-hidden="true" />
              </span>
              <span>Student · Documents</span>
            </div>
            <h1>Request Document</h1>
            <p>
              Request school documents and track assessment, payment, and
              Registrar processing in one place.
            </p>
          </div>
        </section>
        <section className="request-document-panel request-document-panel--form">
          <header className="request-document-section-header">
            <div>
              <span className="request-document-section-eyebrow">
                New Request
              </span>
              <h2>Choose a Document</h2>
              <p>
                Select the document you need and provide the required
                information for Finance assessment.
              </p>
            </div>
          </header>
          {errorMessage && (
            <div className="request-document-alert request-document-alert--error">
              {errorMessage}
            </div>
          )}
          {successMessage && (
            <div className="request-document-alert request-document-alert--success">
              {successMessage}
            </div>
          )}
          {!loading &&
            requiresEnrollment &&
            availableEnrollments.length === 0 && (
              <div className="request-document-alert request-document-alert--warning">
                No approved enrollment period is available for document
                requests. A COR or COG request can only be created from an
                approved enrollment.
              </div>
            )}
          <form className="request-document-form" onSubmit={handleSubmit}>
            <div className="request-document-field request-document-field--documents">
              <span className="request-document-field__label">
                Available Documents
              </span>
              {documentTypesError && (
                <div
                  className="request-document-alert request-document-alert--error"
                  role="alert"
                >
                  <p>{documentTypesError}</p>
                  <button
                    type="button"
                    className="request-document-submit"
                    onClick={() => void loadDocumentTypes()}
                  >
                    Try Again
                  </button>
                </div>
              )}
              {loadingDocumentTypes ? (
                <div className="request-document-loading" role="status">
                  <Loader2
                    size={20}
                    className="request-document-spin"
                    aria-hidden="true"
                  />
                  <span>Loading available documents...</span>
                </div>
              ) : documentTypes.length === 0 ? (
                <div className="request-document-alert request-document-alert--warning">
                  No documents are currently available for requests.
                </div>
              ) : (
                <div
                  className="request-document-type-options"
                  role="group"
                  aria-label="Available documents"
                >
                  {documentTypes.map((item) => {
                    const selected = documentType === item.transaction_code;
                    const Icon =
                      item.transaction_code === "COR"
                        ? ClipboardList
                        : item.transaction_code === "COG"
                          ? GraduationCap
                          : FileText;
                    return (
                      <button
                        key={item.transaction_type_id}
                        type="button"
                        aria-pressed={selected}
                        className={`request-document-type-option ${selected ? "request-document-type-option--selected" : ""}`}
                        disabled={submitting}
                        onClick={() => {
                          if (documentType !== item.transaction_code)
                            setSelectedEnrollmentId(null);
                          setDocumentType(item.transaction_code);
                          setErrorMessage("");
                        }}
                      >
                        <span className="request-document-type-option__icon">
                          <Icon size={18} aria-hidden="true" />
                        </span>
                        <span className="request-document-type-option__copy">
                          <strong>
                            {getDocumentName(item.transaction_code)}
                          </strong>
                          <small>
                            {isAutomatic(item)
                              ? "Automatic Assessment"
                              : "Manual Assessment"}
                          </small>
                        </span>
                        {selected && (
                          <CheckCircle2
                            size={17}
                            className="request-document-type-option__check"
                            aria-hidden="true"
                          />
                        )}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
            <label className="request-document-field">
              <span className="request-document-field__label">
                Academic Period {requiresEnrollment ? "*" : "(Optional)"}
              </span>
              <select
                value={selectedEnrollmentId ?? ""}
                onChange={(event) => {
                  const value = Number(event.target.value);
                  setSelectedEnrollmentId(
                    Number.isInteger(value) && value > 0 ? value : null,
                  );
                  setErrorMessage("");
                }}
                disabled={
                  submitting || loading || availableEnrollments.length === 0
                }
                required={requiresEnrollment}
              >
                <option value="">
                  {loading
                    ? "Loading approved academic periods..."
                    : requiresEnrollment
                      ? "Select academic year and semester"
                      : "No specific academic period"}
                </option>
                {availableEnrollments.map((enrollment) => (
                  <option
                    key={enrollment.enrollment_id}
                    value={enrollment.enrollment_id}
                  >
                    {enrollment.academic_year} — {enrollment.semester_name}
                  </option>
                ))}
              </select>
              <span className="request-document-field__hint">
                {requiresEnrollment
                  ? "An approved academic period is required for this document."
                  : "Select an academic period only if it applies to your request."}
              </span>
            </label>
            <label className="request-document-field request-document-field--full">
              <span className="request-document-field__label">
                Last Attendance at PTC *
              </span>
              <input
                type="text"
                value={lastAttendance}
                onChange={(event) => setLastAttendance(event.target.value)}
                placeholder="A.Y. 2026-2027, First Semester"
                maxLength={100}
                disabled={submitting}
                required
              />
              <span className="request-document-field__hint">
                Enter the last academic year and semester you attended PTC.
              </span>
            </label>
            <label className="request-document-field">
              <span className="request-document-field__label">
                Number of Copies
              </span>
              <input
                type="number"
                min={1}
                step={1}
                value={copies}
                disabled={submitting}
                onChange={(event) => {
                  const value = Number(event.target.value);
                  setCopies(
                    Number.isFinite(value) ? Math.max(1, Math.floor(value)) : 1,
                  );
                }}
              />
            </label>
            <label className="request-document-field request-document-field--full">
              <span className="request-document-field__label">Purpose</span>
              <textarea
                value={purpose}
                onChange={(event) => setPurpose(event.target.value)}
                maxLength={255}
                rows={4}
                placeholder="Example: Scholarship requirement, employment, personal copy..."
                disabled={submitting}
              />
              <span className="request-document-field__counter">
                {purpose.length}/255
              </span>
            </label>
            {selectedDocumentType && (
              <div className="request-document-assessment-preview">
                <span>Assessment Method</span>
                <strong>
                  {isAutomaticAssessment
                    ? "Automatic Assessment"
                    : "Manual Assessment"}
                </strong>
                {isAutomaticAssessment ? (
                  <>
                    <div className="request-document-assessment-amount">
                      {validAutomaticAmount
                        ? formatMoney(configuredAmount)
                        : "Amount unavailable"}
                    </div>
                    <p>
                      Your final assessment amount will be confirmed by the
                      system after submission.
                    </p>
                  </>
                ) : (
                  <p>
                    Finance will assess your document request before you can
                    proceed to payment.
                  </p>
                )}
              </div>
            )}
            <div className="request-document-form__actions">
              <button
                type="submit"
                className="request-document-submit"
                disabled={
                  submitting ||
                  loading ||
                  loadingDocumentTypes ||
                  !selectedDocumentType ||
                  !lastAttendance.trim() ||
                  (requiresEnrollment && !selectedEnrollmentId) ||
                  (isAutomaticAssessment && !validAutomaticAmount)
                }
              >
                {submitting ? (
                  <>
                    <Loader2
                      size={17}
                      className="request-document-spin"
                      aria-hidden="true"
                    />
                    Creating...
                  </>
                ) : (
                  <>
                    <Send size={17} aria-hidden="true" />
                    Submit Request
                  </>
                )}
              </button>
            </div>
          </form>
        </section>
        {createdRequest?.request && createdRequest.ticket && (
          <section className="request-document-created">
            <div className="request-document-created__heading">
              <span className="request-document-created__icon">
                <CheckCircle2 size={22} aria-hidden="true" />
              </span>
              <div>
                <h2>Request Successfully Created</h2>
                <p>
                  {createdRequest.assessment?.can_proceed_to_payment
                    ? "Your assessment is ready. Present your Finance ticket to the Cashier."
                    : "Your request has been submitted. Wait for Finance to complete the assessment before payment."}
                </p>
              </div>
            </div>
            <div className="request-document-info-grid">
              <InfoBox
                label="Request Number"
                value={createdRequest.request.request_number}
              />
              <InfoBox
                label="Academic Period"
                value={formatAcademicPeriod(
                  createdRequest.request.academic_period,
                )}
              />
              <InfoBox
                label="Finance Ticket"
                value={createdRequest.ticket.ticket_number}
              />
              <InfoBox
                label="Payment Status"
                value={
                  createdRequest.assessment?.assessment_status ===
                  "PENDING_ASSESSMENT"
                    ? "Pending Assessment"
                    : createdRequest.ticket.payment_status
                }
              />
              <InfoBox
                label="Assessed Amount"
                value={formatMoney(createdRequest.assessment?.assessed_amount)}
              />
              <InfoBox
                label="Registrar Status"
                value={createdRequest.ticket.registrar_status}
              />
            </div>
          </section>
        )}
        <section className="request-document-panel request-document-panel--history">
          <header className="request-document-history-header">
            <div>
              <span className="request-document-section-eyebrow">
                Request History
              </span>
              <h2>My Document Requests</h2>
              <p>Track assessment, payment, and Registrar processing here.</p>
            </div>
          </header>
          {loading ? (
            <div className="request-document-loading">
              <Loader2
                size={22}
                className="request-document-spin"
                aria-hidden="true"
              />
              <span>Loading document requests...</span>
            </div>
          ) : requests.length === 0 ? (
            <div className="request-document-empty">
              <span className="request-document-empty__icon">
                <FileText size={30} aria-hidden="true" />
              </span>
              <strong>No document requests yet.</strong>
              <p>Select an available document to submit a request.</p>
            </div>
          ) : (
            <div className="request-document-history-list">
              {requests.map((request) => (
                <button
                  type="button"
                  key={request.request_id}
                  className="request-document-history-card request-document-history-card--clickable"
                  onClick={() => setSelectedRequest(request)}
                >
                  <div className="request-document-history-card__header">
                    <div className="request-document-history-card__title-wrap">
                      <span className="request-document-history-card__icon">
                        <FileText size={18} aria-hidden="true" />
                      </span>
                      <div>
                        <h3>{getDocumentName(request.document_type)}</h3>
                        <p>{request.request_number}</p>
                      </div>
                    </div>
                    <div className="request-document-statuses">
                      <StatusBadge
                        label={getDocumentDisplayStatus(request)}
                        className={paymentStatusClass(
                          getDocumentDisplayStatus(request),
                        )}
                      />
                      <StatusBadge
                        label={request.registrar_status}
                        className={registrarStatusClass(
                          request.registrar_status,
                        )}
                      />
                    </div>
                  </div>
                  <div className="request-document-history-card__details">
                    <div>
                      <span>Academic Period</span>
                      <strong>
                        {formatAcademicPeriod(request.academic_period)}
                      </strong>
                    </div>
                    <div>
                      <span>Finance Ticket</span>
                      <strong>
                        {request.ticket_number || "Not generated"}
                      </strong>
                    </div>
                    <div>
                      <span>Requested</span>
                      <strong>{formatDate(request.requested_at)}</strong>
                    </div>
                  </div>
                </button>
              ))}
            </div>
          )}
        </section>
        {selectedRequest && (
          <div
            className="request-document-modal-overlay"
            onMouseDown={(event) => {
              if (event.target === event.currentTarget) {
                setSelectedRequest(null);
              }
            }}
          >
            <div
              className="request-document-modal"
              role="dialog"
              aria-modal="true"
              aria-labelledby="request-document-modal-title"
            >
              <div className="request-document-modal__header">
                <div className="request-document-modal__title-wrap">
                  <span className="request-document-modal__icon">
                    <FileText size={22} aria-hidden="true" />
                  </span>
                  <div>
                    <h2 id="request-document-modal-title">
                      {getDocumentName(selectedRequest.document_type)}
                    </h2>
                    <p>Requested {formatDate(selectedRequest.requested_at)}</p>
                  </div>
                </div>
                <div className="request-document-modal__actions">
                  <StatusBadge
                    label={getDocumentDisplayStatus(selectedRequest)}
                    className={paymentStatusClass(
                      getDocumentDisplayStatus(selectedRequest),
                    )}
                  />
                  <StatusBadge
                    label={selectedRequest.registrar_status}
                    className={registrarStatusClass(
                      selectedRequest.registrar_status,
                    )}
                  />
                  <button
                    type="button"
                    className="request-document-modal__close"
                    onClick={() => setSelectedRequest(null)}
                    aria-label="Close request details"
                  >
                    <X size={20} aria-hidden="true" />
                  </button>
                </div>
              </div>
              <div className="request-document-modal__body">
                <section className="request-document-modal__section">
                  <div className="request-document-modal__section-title">
                    <ReceiptText size={18} aria-hidden="true" />
                    <h3>Request Information</h3>
                  </div>
                  <div className="request-document-info-grid request-document-info-grid--modal">
                    <InfoBox
                      label="Request Number"
                      value={selectedRequest.request_number}
                    />
                    <InfoBox
                      label="Finance Ticket"
                      value={selectedRequest.ticket_number || "Not generated"}
                    />
                    <InfoBox
                      label="Academic Period"
                      value={formatAcademicPeriod(
                        selectedRequest.academic_period,
                      )}
                    />
                    <InfoBox
                      label="Copies"
                      value={String(selectedRequest.copies)}
                    />
                    <InfoBox
                      label="Assessment Method"
                      value={
                        selectedRequest.assessment?.assessment_method ===
                        "AUTOMATIC"
                          ? "Automatic"
                          : selectedRequest.assessment?.assessment_method ===
                              "MANUAL"
                            ? "Manual"
                            : "Not assessed yet"
                      }
                    />
                    <InfoBox
                      label="Assessment Status"
                      value={getDocumentDisplayStatus(selectedRequest)}
                    />
                    <InfoBox
                      label="Last Attendance at PTC"
                      value={
                        selectedRequest.assessment?.last_attendance_at_ptc ||
                        "—"
                      }
                    />
                    <InfoBox
                      label="Assessed Amount"
                      value={formatMoney(
                        selectedRequest.assessment?.assessed_amount,
                      )}
                    />
                    <InfoBox
                      label="Payment Eligibility"
                      value={
                        selectedRequest.payment_status === "Paid"
                          ? "Payment completed"
                          : selectedRequest.permissions
                                ?.can_proceed_to_payment === true
                            ? "Ready for payment"
                            : "Payment unavailable"
                      }
                    />
                    <InfoBox
                      label="Assessment Slip"
                      value={
                        selectedAssessmentId !== null
                          ? selectedRequest.permissions
                              ?.can_print_assessment_slip === true
                            ? "Available for viewing and printing"
                            : "View only"
                          : "Unavailable"
                      }
                    />
                    <InfoBox
                      label="Amount Due"
                      value={formatMoney(selectedRequest.amount_due)}
                    />
                    <InfoBox
                      label="Amount Paid"
                      value={formatMoney(selectedRequest.amount_paid)}
                    />
                    <InfoBox
                      label="Payment Method"
                      value={selectedRequest.payment_method || "—"}
                    />
                    <InfoBox
                      label="Receipt Number"
                      value={selectedRequest.receipt_number || "—"}
                    />
                  </div>
                  <div className="request-document-purpose request-document-purpose--modal">
                    <span>Purpose</span>
                    <p>{selectedRequest.purpose || "—"}</p>
                  </div>
                </section>
                <section className="request-document-modal__section">
                  <div className="request-document-modal__section-title">
                    <WalletCards size={18} aria-hidden="true" />
                    <h3>Payment & Registrar Status</h3>
                  </div>
                  <div className="request-document-info-grid request-document-info-grid--modal">
                    <InfoBox
                      label="Payment Status"
                      value={getDocumentDisplayStatus(selectedRequest)}
                    />
                    <InfoBox
                      label="Paid At"
                      value={formatDate(selectedRequest.paid_at)}
                    />
                    <InfoBox
                      label="Registrar Status"
                      value={selectedRequest.registrar_status}
                    />
                    <InfoBox
                      label="Processing Started"
                      value={formatDate(selectedRequest.registrar_started_at)}
                    />
                    <InfoBox
                      label="Completed At"
                      value={formatDate(selectedRequest.registrar_completed_at)}
                    />
                  </div>
                  {selectedRequest.cancellation_reason && (
                    <div className="request-document-cancellation-note">
                      <strong>Cancellation:</strong>{" "}
                      {selectedRequest.cancellation_reason}
                    </div>
                  )}
                  <RequestProgress
                    paymentStatus={selectedRequest.payment_status}
                    assessmentComplete={
                      selectedRequest.permissions?.can_view_assessment_slip ===
                      true
                    }
                    registrarStatus={selectedRequest.registrar_status}
                  />
                </section>
              </div>
              <div className="request-document-modal__footer">
                {selectedAssessmentId !== null && (
                  <button
                    type="button"
                    className="request-document-modal__done request-document-modal__view-slip"
                    onClick={() => {
                      setSelectedRequest(null);
                      navigate(
                        `/student/assessments/${selectedAssessmentId}/slip`,
                        {
                          state: { from: "document-request" },
                        },
                      );
                    }}
                  >
                    <FileText size={16} aria-hidden="true" />
                    View Assessment Slip
                  </button>
                )}
                <button
                  type="button"
                  className="request-document-modal__done"
                  onClick={() => setSelectedRequest(null)}
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        )}
      </main>
    </DashboardLayout>
  );
}
function InfoBox({ label, value }: { label: string; value: string }) {
  return (
    <div className="request-document-info-box">
      <span>{label}</span>
      <strong>{value}</strong>
    </div>
  );
}
function StatusBadge({
  label,
  className,
}: {
  label: string;
  className: string;
}) {
  return <span className={className}>{label}</span>;
}
function RequestProgress({
  paymentStatus,
  assessmentComplete,
  registrarStatus,
}: {
  paymentStatus: string;
  assessmentComplete: boolean;
  registrarStatus: string;
}) {
  const paymentComplete = paymentStatus === "Paid";
  const ready =
    registrarStatus === "Ready for Processing" ||
    registrarStatus === "Processing" ||
    registrarStatus === "Done";
  const processing =
    registrarStatus === "Processing" || registrarStatus === "Done";
  const done = registrarStatus === "Done";
  const steps = [
    {
      title: "Request Submitted",
      complete: true,
      icon: FileText,
    },
    {
      title: "Assessment Completed",
      complete: assessmentComplete,
      icon: ClipboardList,
    },
    {
      title: "Payment Completed",
      complete: paymentComplete,
      icon: WalletCards,
    },
    {
      title: "Ready for Registrar",
      complete: ready,
      icon: ReceiptText,
    },
    {
      title: "Processing",
      complete: processing,
      icon: Clock3,
    },
    {
      title: "Done",
      complete: done,
      icon: CheckCircle2,
    },
  ];
  return (
    <div className="request-document-progress">
      {steps.map((step) => {
        const Icon = step.icon;
        return (
          <div
            key={step.title}
            className={`request-document-progress__step ${
              step.complete ? "request-document-progress__step--complete" : ""
            }`}
          >
            <span className="request-document-progress__icon">
              <Icon size={14} aria-hidden="true" />
            </span>
            <span>{step.title}</span>
          </div>
        );
      })}
    </div>
  );
}
