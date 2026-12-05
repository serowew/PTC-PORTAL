import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { FormEvent, ReactNode } from "react";
import { createPortal, flushSync } from "react-dom";
import { useNavigate } from "react-router-dom";
import {
  AlertCircle,
  CheckCircle2,
  CircleDollarSign,
  CreditCard,
  FileText,
  Loader2,
  ReceiptText,
  Printer,
  Search,
  UserRound,
  WalletCards,
  X,
} from "lucide-react";
import DashboardLayout from "../../components/Layout/DashboardLayout";
import { authService } from "../../services/auth.service";
import { apiUrl } from "../../services/api";
import ServiceAssessmentSlip from "../../components/Finance/ServiceAssessmentSlip";
import { isValidServiceAssessmentSlip } from "../../components/Finance/serviceAssessmentSlip.utils";
import type {
  ServiceAssessmentSlipData,
  ServicePaymentCategory,
} from "../../components/Finance/serviceAssessmentSlip.utils";
import "../../styles/FinanceCreateStudentTransaction.css";

const STUDENT_SEARCH_API = apiUrl("/api/finance/tickets/students");
const TRANSACTION_TYPES_API = apiUrl("/api/finance/tickets/transaction-types");
const CREATE_TRANSACTION_API = apiUrl("/api/finance/tickets/manual");
const ASSESSMENT_HISTORY_API = apiUrl(
  "/api/finance/ticket-assessments/history",
);
// ============================================================
// TYPES
// ============================================================

interface FinanceStudent {
  student_id: number;
  student_number: string;
  student_name: string;
}

interface StudentSearchResponse {
  success?: boolean;
  code?: string;
  message?: string;
  query?: string | null;
  count?: number;
  students?: FinanceStudent[];
}

interface FinanceTransactionType {
  transaction_type_id: number;
  transaction_code: string;
  transaction_name: string;
  description: string | null;
  requires_grade_reference: boolean;
  workflow_type:
    | "FINANCE_ONLY"
    | "DOCUMENT_REQUEST"
    | "INCOMPLETE_GRADE"
    | string;
  assessment_category?: string | null;
  allow_manual_creation: boolean;
  allow_amount_override: boolean;
  default_amount: number | null;
  is_active: boolean;
}

interface TransactionTypesResponse {
  success?: boolean;
  code?: string;
  message?: string;
  transaction_types?: FinanceTransactionType[];
}

interface CreatedAssessment {
  assessment_id: number;
  assessment_method: "MANUAL" | "AUTOMATIC" | null;
  assessed_amount: number | string | null;
  payment_description?: string | null;
  last_attendance_at_ptc?: string | null;
  assessed_at?: string | null;
  officer_name?: string | null;
  officer_position?: string | null;
}

interface CreatedTicket {
  assessment?: CreatedAssessment;
  ticket_id: number;
  ticket_number: string;
  source_type: string;
  student: {
    student_id: number;
    student_number: string;
    student_name: string;
  };
  transaction: {
    transaction_type_id: number;
    transaction_code: string;
    transaction_name: string;
    workflow_type: string;
  };
  payment: {
    amount_due: number;
    amount_paid: number;
    payment_status: string;
  };
  registrar: {
    status: string;
  };
  remarks: string | null;
}

interface AssessmentHistoryRecord {
  assessment_id: number;
  ticket_number: string;
  student_name: string;
  student_number: string;
  program_year_section: string;
  last_attendance_at_ptc: string;
  payment_category: string;
  payment_description: string;
  assessment_status: string;
  assessment_method: "AUTOMATIC" | "MANUAL" | null;
  assessed_amount: number | null;
  assessed_at: string | null;
  officer_name: string | null;
  officer_position: string | null;
  assessment_completed: boolean;
  amount_synchronized: boolean;
  payment_status: string;
  can_view_assessment_slip: boolean;
  can_print_assessment_slip: boolean;
}

function buildAssessmentSlipData(
  record: AssessmentHistoryRecord,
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

interface CreateTransactionResponse {
  success?: boolean;
  code?: string;
  message?: string;
  ticket?: CreatedTicket;
  assessment?: CreatedAssessment;
}
// ============================================================
// FORMAT MONEY
// ============================================================

function formatMoney(value: number | string | null | undefined) {
  if (value === null || value === undefined) {
    return "Not configured";
  }
  return new Intl.NumberFormat("en-PH", {
    style: "currency",
    currency: "PHP",
    minimumFractionDigits: 2,
  }).format(Number(value));
}

export default function CreateStudentTransaction() {
  const navigate = useNavigate();
  const session = authService.getSession();
  const token = authService.getToken();
  const role = session?.role ?? null;
  const isFinance = role === "Finance" && Boolean(token);
  // ==========================================================
  // STUDENT SEARCH
  // ==========================================================
  const [studentQuery, setStudentQuery] = useState("");
  const [studentResults, setStudentResults] = useState<FinanceStudent[]>([]);
  const [selectedStudent, setSelectedStudent] = useState<FinanceStudent | null>(
    null,
  );
  const [searchingStudents, setSearchingStudents] = useState(false);
  const [studentSearchMessage, setStudentSearchMessage] = useState("");
  // ==========================================================
  // TRANSACTION TYPES
  // ==========================================================
  const [transactionTypes, setTransactionTypes] = useState<
    FinanceTransactionType[]
  >([]);
  const [selectedTransactionCode, setSelectedTransactionCode] = useState("");
  const [loadingTypes, setLoadingTypes] = useState(true);
  // ==========================================================
  // FORM
  // ==========================================================
  const [amountDue, setAmountDue] = useState("");
  const [remarks, setRemarks] = useState("");
  const [lastAttendance, setLastAttendance] = useState("");
  const [paymentDescription, setPaymentDescription] = useState("");
  const submissionLock = useRef(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");
  const [successMessage, setSuccessMessage] = useState("");
  const [createdTicket, setCreatedTicket] = useState<CreatedTicket | null>(
    null,
  );
  const [assessmentSlip, setAssessmentSlip] =
    useState<ServiceAssessmentSlipData | null>(null);
  const [showAssessmentSlip, setShowAssessmentSlip] = useState(false);
  const [assessmentSlipCanPrint, setAssessmentSlipCanPrint] = useState(false);
  const [assessmentSlipLoading, setAssessmentSlipLoading] = useState(false);
  const [assessmentSlipPrinting, setAssessmentSlipPrinting] = useState(false);
  const [assessmentSlipError, setAssessmentSlipError] = useState("");
  const [printSlip, setPrintSlip] = useState<ServiceAssessmentSlipData | null>(
    null,
  );
  const slipRequestRef = useRef<AbortController | null>(null);
  // ==========================================================
  // AUTH GUARD
  // ==========================================================
  useEffect(() => {
    if (!isFinance) {
      navigate("/login", {
        replace: true,
      });
    }
  }, [isFinance, navigate]);
  async function readAssessmentSlip(
    assessmentId: number,
    ticketNumber: string,
    signal?: AbortSignal,
  ) {
    const response = await authService.authFetch(
      `${ASSESSMENT_HISTORY_API}/${assessmentId}`,
      {
        method: "GET",
        headers: { Accept: "application/json" },
        signal,
      },
    );
    if (signal?.aborted) return null;
    if (response.status === 401) {
      authService.logout();
      navigate("/login", { replace: true });
      return null;
    }
    const data = await response.json();
    if (signal?.aborted) return null;
    if (!response.ok || data.success !== true || !data.data?.assessment) {
      throw new Error(
        data.message || "Unable to retrieve the saved assessment slip.",
      );
    }
    const record = data.data.assessment as AssessmentHistoryRecord;
    const slip = buildAssessmentSlipData(record);
    if (
      Number(record.assessment_id) !== Number(assessmentId) ||
      record.ticket_number !== ticketNumber ||
      record.can_view_assessment_slip !== true ||
      !slip
    ) {
      throw new Error(
        "The saved assessment is incomplete or viewing permission is unavailable.",
      );
    }
    return { record, slip };
  }

  async function handleViewCreatedAssessmentSlip() {
    const assessmentId = createdTicket?.assessment?.assessment_id;
    if (!isFinance || !createdTicket || !assessmentId || slipRequestRef.current)
      return;
    if (showAssessmentSlip) {
      setShowAssessmentSlip(false);
      return;
    }
    const controller = new AbortController();
    slipRequestRef.current = controller;
    setAssessmentSlipLoading(true);
    setAssessmentSlipError("");
    setAssessmentSlip(null);
    setAssessmentSlipCanPrint(false);
    try {
      const result = await readAssessmentSlip(
        assessmentId,
        createdTicket.ticket_number,
        controller.signal,
      );
      if (!result || controller.signal.aborted) return;
      setAssessmentSlip(result.slip);
      setAssessmentSlipCanPrint(
        result.record.can_print_assessment_slip === true,
      );
      setShowAssessmentSlip(true);
    } catch (error) {
      if (!controller.signal.aborted)
        setAssessmentSlipError(
          error instanceof Error
            ? error.message
            : "Unable to load the assessment slip.",
        );
    } finally {
      if (!controller.signal.aborted) setAssessmentSlipLoading(false);
      if (slipRequestRef.current === controller) slipRequestRef.current = null;
    }
  }

  async function handlePrintCreatedAssessmentSlip() {
    const assessmentId = createdTicket?.assessment?.assessment_id;
    if (
      !isFinance ||
      !createdTicket ||
      !assessmentId ||
      !assessmentSlipCanPrint ||
      slipRequestRef.current
    )
      return;
    const controller = new AbortController();
    slipRequestRef.current = controller;
    setAssessmentSlipPrinting(true);
    setAssessmentSlipError("");
    try {
      const result = await readAssessmentSlip(
        assessmentId,
        createdTicket.ticket_number,
        controller.signal,
      );
      if (!result || controller.signal.aborted) return;
      if (result.record.can_print_assessment_slip !== true) {
        setShowAssessmentSlip(false);
        setAssessmentSlipError(
          "Printing is no longer authorized for this assessment.",
        );
        return;
      }
      flushSync(() => setPrintSlip(result.slip));
      window.print();
    } catch (error) {
      if (!controller.signal.aborted)
        setAssessmentSlipError(
          error instanceof Error
            ? error.message
            : "Unable to print the assessment slip.",
        );
    } finally {
      if (!controller.signal.aborted) {
        setPrintSlip(null);
        setAssessmentSlipPrinting(false);
      }
      if (slipRequestRef.current === controller) slipRequestRef.current = null;
    }
  }

  useEffect(() => {
    slipRequestRef.current?.abort();
    slipRequestRef.current = null;
    setAssessmentSlip(null);
    setShowAssessmentSlip(false);
    setAssessmentSlipCanPrint(false);
    setAssessmentSlipLoading(false);
    setAssessmentSlipPrinting(false);
    setAssessmentSlipError("");
    setPrintSlip(null);
    return () => slipRequestRef.current?.abort();
  }, [createdTicket?.ticket_number]);

  useEffect(() => () => slipRequestRef.current?.abort(), []);

  // ==========================================================
  // SELECTED TRANSACTION TYPE
  // ==========================================================
  const selectedTransactionType = useMemo(() => {
    return (
      transactionTypes.find(
        (item) => item.transaction_code === selectedTransactionCode,
      ) ?? null
    );
  }, [transactionTypes, selectedTransactionCode]);
  const requiresDescription =
    selectedTransactionType?.transaction_code === "OTHERS";
  const fixedAmount = selectedTransactionType?.allow_amount_override === false;
  const effectiveAmount =
    amountDue.trim() ||
    (selectedTransactionType?.default_amount == null
      ? ""
      : String(selectedTransactionType.default_amount));
  const validAmount =
    /^\d{1,10}(\.\d{1,2})?$/.test(effectiveAmount) &&
    Number(effectiveAmount) > 0 &&
    Number(effectiveAmount) <= 9999999999.99;
  const validFixedAmount =
    !fixedAmount ||
    (selectedTransactionType?.default_amount != null &&
      Number(effectiveAmount) ===
        Number(selectedTransactionType.default_amount));
  const canSubmit =
    !submitting &&
    !loadingTypes &&
    Boolean(
      selectedStudent && selectedTransactionType && lastAttendance.trim(),
    ) &&
    (!requiresDescription || Boolean(paymentDescription.trim())) &&
    validAmount &&
    validFixedAmount;

  // ==========================================================
  // LOAD TRANSACTION TYPES
  // ==========================================================
  const loadTransactionTypes = useCallback(async () => {
    if (!isFinance) {
      return;
    }
    setLoadingTypes(true);
    setErrorMessage("");
    try {
      const response = await authService.authFetch(TRANSACTION_TYPES_API, {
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
      const data = (await response.json()) as TransactionTypesResponse;
      if (!response.ok || !data.success) {
        throw new Error(
          data.message || "Unable to load Finance transaction types.",
        );
      }
      const loadedTypes = Array.isArray(data.transaction_types)
        ? data.transaction_types
        : [];
      /*
       * Finance manual assignment must ONLY use:
       *
       * - Active types
       * - FINANCE_ONLY workflow
       * - allow_manual_creation = true
       *
       * This matches backend enforcement.
       */
      setTransactionTypes(
        loadedTypes.filter(
          (item) =>
            item.is_active &&
            item.workflow_type === "FINANCE_ONLY" &&
            item.allow_manual_creation &&
            !item.requires_grade_reference &&
            Boolean(item.assessment_category),
        ),
      );
    } catch (error) {
      console.error("LOAD FINANCE TRANSACTION TYPES ERROR:", error);
      setErrorMessage(
        error instanceof Error
          ? error.message
          : "Unable to load Finance transaction types.",
      );
    } finally {
      setLoadingTypes(false);
    }
  }, [isFinance, navigate]);
  useEffect(() => {
    if (!isFinance) {
      return;
    }
    void loadTransactionTypes();
  }, [isFinance, loadTransactionTypes]);
  // ==========================================================
  // SEARCH STUDENTS
  //
  // Debounced so the backend is not called every keystroke.
  // ==========================================================
  useEffect(() => {
    if (!isFinance || selectedStudent) {
      return;
    }
    const query = studentQuery.trim();
    if (query.length < 2) {
      setStudentResults([]);
      setStudentSearchMessage("");
      setSearchingStudents(false);
      return;
    }
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      setSearchingStudents(true);
      setStudentSearchMessage("");
      try {
        const response = await authService.authFetch(
          `${STUDENT_SEARCH_API}?q=${encodeURIComponent(query)}`,
          {
            method: "GET",
            signal: controller.signal,
            headers: {
              Accept: "application/json",
            },
          },
        );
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
        const data = (await response.json()) as StudentSearchResponse;
        if (!response.ok || !data.success) {
          throw new Error(data.message || "Unable to search students.");
        }
        if (controller.signal.aborted) return;
        const students = Array.isArray(data.students) ? data.students : [];
        setStudentResults(students);
        if (students.length === 0) {
          setStudentSearchMessage("No students matched your search.");
        }
      } catch (error) {
        if (controller.signal.aborted) return;
        console.error("FINANCE STUDENT SEARCH ERROR:", error);
        setStudentResults([]);
        setStudentSearchMessage(
          error instanceof Error ? error.message : "Unable to search students.",
        );
      } finally {
        if (!controller.signal.aborted) setSearchingStudents(false);
      }
    }, 350);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [isFinance, studentQuery, selectedStudent, navigate]);
  // ==========================================================
  // TRANSACTION TYPE CHANGE
  // ==========================================================
  const handleTransactionTypeChange = (transactionCode: string) => {
    if (submissionLock.current) return;
    setSelectedTransactionCode(transactionCode);
    setPaymentDescription("");
    setErrorMessage("");
    setSuccessMessage("");
    setCreatedTicket(null);
    const selectedType = transactionTypes.find(
      (item) => item.transaction_code === transactionCode,
    );
    if (!selectedType) {
      setAmountDue("");
      return;
    }
    if (
      selectedType.default_amount !== null &&
      selectedType.default_amount !== undefined
    ) {
      setAmountDue(String(selectedType.default_amount));
    } else {
      setAmountDue("");
    }
  };
  // ==========================================================
  // SELECT STUDENT
  // ==========================================================
  const selectStudent = (student: FinanceStudent) => {
    if (submissionLock.current) return;
    setSearchingStudents(false);
    setSelectedStudent(student);
    setLastAttendance("");
    setPaymentDescription("");
    setRemarks("");
    setStudentQuery(`${student.student_number} — ${student.student_name}`);
    setStudentResults([]);
    setStudentSearchMessage("");
    setErrorMessage("");
    setSuccessMessage("");
    setCreatedTicket(null);
  };
  // ==========================================================
  // CLEAR STUDENT
  // ==========================================================
  const clearStudent = () => {
    if (submissionLock.current) return;
    setSearchingStudents(false);
    setSelectedStudent(null);
    setLastAttendance("");
    setPaymentDescription("");
    setRemarks("");
    setSelectedTransactionCode("");
    setAmountDue("");
    setStudentQuery("");
    setStudentResults([]);
    setStudentSearchMessage("");
    setCreatedTicket(null);
    setSuccessMessage("");
    setErrorMessage("");
  };
  // ==========================================================
  // CREATE STUDENT TRANSACTION
  // ==========================================================
  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submissionLock.current || submitting) {
      return;
    }
    setErrorMessage("");
    setSuccessMessage("");
    setCreatedTicket(null);
    if (!selectedStudent) {
      setErrorMessage("Please select a student.");
      return;
    }
    if (!selectedTransactionType) {
      setErrorMessage("Please select a Finance transaction type.");
      return;
    }
    if (!lastAttendance.trim() || lastAttendance.trim().length > 100) {
      setErrorMessage("Enter Last Attendance at PTC (maximum 100 characters).");
      return;
    }
    if (
      requiresDescription &&
      (!paymentDescription.trim() || paymentDescription.trim().length > 150)
    ) {
      setErrorMessage("Enter a payment description (maximum 150 characters).");
      return;
    }
    if (!validAmount) {
      setErrorMessage(
        "Enter a positive assessment amount with up to 10 whole digits and two decimal places.",
      );
      return;
    }
    if (!validFixedAmount) {
      setErrorMessage("This transaction must use its configured fixed amount.");
      return;
    }
    if (!canSubmit) return;
    submissionLock.current = true;
    try {
      setSubmitting(true);
      const body = {
        student_id: selectedStudent.student_id,
        transaction_code: selectedTransactionType.transaction_code,
        last_attendance_at_ptc: lastAttendance.trim(),
        amount_due: Number(effectiveAmount).toFixed(2),
        ...(requiresDescription
          ? { payment_description: paymentDescription.trim() }
          : {}),
        ...(remarks.trim() ? { remarks: remarks.trim() } : {}),
      };
      const response = await authService.authFetch(CREATE_TRANSACTION_API, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify(body),
      });
      if (response.status === 401) {
        authService.logout();
        navigate("/login", {
          replace: true,
        });
        return;
      }
      if (response.status === 403) {
        const data = (await response.json()) as CreateTransactionResponse;
        throw new Error(
          data.message ||
            "This transaction cannot be manually assigned by Finance.",
        );
      }
      const data = (await response.json()) as CreateTransactionResponse;
      if (!response.ok || !data.success || !data.ticket) {
        throw new Error(
          data.message || "Unable to create the student Finance transaction.",
        );
      }
      setCreatedTicket({
        ...data.ticket,
        assessment: data.ticket.assessment ?? data.assessment,
      });
      setSuccessMessage(
        data.message || "Student Finance transaction created successfully.",
      );
      /*
       * Keep student selected so Finance can quickly
       * assign another transaction to the same student.
       */
      setSelectedTransactionCode("");
      setAmountDue("");
      setRemarks("");
      setPaymentDescription("");
      setLastAttendance("");
    } catch (error) {
      console.error("CREATE STUDENT FINANCE TRANSACTION ERROR:", error);
      setErrorMessage(
        error instanceof Error
          ? error.message
          : "Unable to create the student Finance transaction.",
      );
    } finally {
      submissionLock.current = false;
      setSubmitting(false);
    }
  };
  // ==========================================================
  // AUTHORIZED RENDER ONLY
  // ==========================================================
  if (!isFinance) {
    return null;
  }
  return (
    <DashboardLayout>
      <main className="finance-create-transaction">
        {/* =================================================
            HEADER
        ================================================= */}
        <section className="finance-create-transaction__hero">
          <div className="finance-create-transaction__hero-copy">
            <div className="finance-create-transaction__eyebrow">
              <span className="finance-create-transaction__eyebrow-icon">
                <WalletCards size={16} aria-hidden="true" />
              </span>
              <span>Finance Office</span>
            </div>
            <h1>Create Student Transaction</h1>
            <p>
              Assign a Finance-only transaction to a specific student. The
              system automatically generates a Finance ticket for the new
              transaction.
            </p>
          </div>
        </section>
        {/* =================================================
            ERROR
        ================================================= */}
        {errorMessage && (
          <section
            className="finance-create-transaction__message finance-create-transaction__message--error"
            role="alert"
          >
            <AlertCircle size={19} aria-hidden="true" />
            <div>{errorMessage}</div>
          </section>
        )}
        {/* =================================================
            SUCCESS
        ================================================= */}
        {successMessage && createdTicket && (
          <section className="finance-create-transaction__success-card">
            <div className="finance-create-transaction__success-header">
              <div className="finance-create-transaction__success-icon">
                <CheckCircle2 size={22} aria-hidden="true" />
              </div>
              <div>
                <span className="finance-create-transaction__section-kicker">
                  Transaction Complete
                </span>
                <h2>Transaction Created</h2>
                <p>{successMessage}</p>
              </div>
            </div>
            <div className="finance-create-transaction__info-grid">
              <InfoBox
                label="Finance Ticket"
                value={createdTicket.ticket_number}
                icon={<ReceiptText size={13} />}
              />
              <InfoBox
                label="Student"
                value={`${createdTicket.student.student_number} — ${createdTicket.student.student_name}`}
                icon={<UserRound size={13} />}
              />
              <InfoBox
                label="Transaction"
                value={createdTicket.transaction.transaction_name}
              />
              <InfoBox
                label="Amount Due"
                value={formatMoney(createdTicket.payment.amount_due)}
                icon={<CircleDollarSign size={13} />}
              />
              {createdTicket.assessment && (
                <>
                  <InfoBox
                    label="Assessment Method"
                    value={
                      createdTicket.assessment.assessment_method === "MANUAL"
                        ? "Manual"
                        : (createdTicket.assessment.assessment_method ?? "—")
                    }
                  />
                  <InfoBox
                    label="Assessed Amount"
                    value={formatMoney(
                      createdTicket.assessment.assessed_amount,
                    )}
                  />
                  <InfoBox
                    label="Payment Description"
                    value={createdTicket.assessment.payment_description || "—"}
                  />
                  <InfoBox
                    label="Last Attendance at PTC"
                    value={
                      createdTicket.assessment.last_attendance_at_ptc || "—"
                    }
                  />
                  <InfoBox
                    label="Assessment Officer"
                    value={createdTicket.assessment.officer_name || "—"}
                  />
                  <InfoBox
                    label="Officer Position"
                    value={createdTicket.assessment.officer_position || "—"}
                  />
                </>
              )}
              <InfoBox
                label="Payment Status"
                value={
                  <span className="finance-create-transaction__status finance-create-transaction__status--pending">
                    {createdTicket.payment.payment_status}
                  </span>
                }
              />
              <InfoBox
                label="Registrar"
                value={
                  <span className="finance-create-transaction__status finance-create-transaction__status--neutral">
                    {createdTicket.registrar.status}
                  </span>
                }
              />
            </div>
            {createdTicket.assessment?.assessment_id && (
              <section
                className="finance-create-transaction__slip-panel"
                aria-label="Service assessment slip"
              >
                <div className="finance-create-transaction__slip-toolbar">
                  <div>
                    <h3>Service Assessment Slip</h3>
                    <p>
                      View or print the saved assessment for this newly created
                      transaction.
                    </p>
                  </div>
                  <div className="finance-create-transaction__slip-actions">
                    <button
                      type="button"
                      className="finance-create-transaction__slip-button finance-create-transaction__slip-button--secondary"
                      disabled={assessmentSlipLoading || assessmentSlipPrinting}
                      onClick={() => void handleViewCreatedAssessmentSlip()}
                    >
                      {assessmentSlipLoading ? (
                        <Loader2 size={16} aria-hidden="true" />
                      ) : (
                        <FileText size={16} aria-hidden="true" />
                      )}
                      {assessmentSlipLoading
                        ? "Loading…"
                        : showAssessmentSlip
                          ? "Hide Slip"
                          : "View Assessment Slip"}
                    </button>
                    {showAssessmentSlip && assessmentSlipCanPrint && (
                      <button
                        type="button"
                        className="finance-create-transaction__slip-button finance-create-transaction__slip-button--primary"
                        disabled={
                          assessmentSlipPrinting || assessmentSlipLoading
                        }
                        onClick={() => void handlePrintCreatedAssessmentSlip()}
                      >
                        {assessmentSlipPrinting ? (
                          <Loader2 size={16} aria-hidden="true" />
                        ) : (
                          <Printer size={16} aria-hidden="true" />
                        )}
                        {assessmentSlipPrinting
                          ? "Preparing…"
                          : "Print Assessment Slip"}
                      </button>
                    )}
                  </div>
                </div>
                {assessmentSlipError && (
                  <p
                    className="finance-create-transaction__slip-error"
                    role="alert"
                  >
                    {assessmentSlipError}
                  </p>
                )}
                {showAssessmentSlip && assessmentSlip && (
                  <div className="finance-create-transaction__slip-preview">
                    <ServiceAssessmentSlip
                      data={assessmentSlip}
                      canView={true}
                    />
                  </div>
                )}
              </section>
            )}
            <div className="finance-create-transaction__success-note">
              The student can now see this ticket in their{" "}
              <strong>My Transactions</strong> page. Payment remains pending
              until Finance receives and records the payment.
            </div>
          </section>
        )}
        {/* =================================================
            CREATE TRANSACTION FORM
        ================================================= */}
        <form
          onSubmit={handleSubmit}
          className="finance-create-transaction__form"
        >
          {/* ===============================================
              STEP 1 — STUDENT
          =============================================== */}
          <section className="finance-create-transaction__panel">
            <StepHeader
              step="1"
              title="Select Student"
              description="Search using the student number or student name."
            />
            {selectedStudent ? (
              <div className="finance-create-transaction__selected-student">
                <div className="finance-create-transaction__selected-student-info">
                  <div className="finance-create-transaction__student-icon">
                    <UserRound size={20} aria-hidden="true" />
                  </div>
                  <div>
                    <strong>{selectedStudent.student_name}</strong>
                    <span>{selectedStudent.student_number}</span>
                  </div>
                </div>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={clearStudent}
                  className="finance-create-transaction__clear-student"
                  title="Change student"
                  aria-label="Change selected student"
                >
                  <X size={16} aria-hidden="true" />
                </button>
              </div>
            ) : (
              <div className="finance-create-transaction__student-search">
                <div className="finance-create-transaction__search-field">
                  <Search
                    size={17}
                    className="finance-create-transaction__search-icon"
                    aria-hidden="true"
                  />
                  <input
                    type="search"
                    disabled={submitting}
                    value={studentQuery}
                    onChange={(event) => setStudentQuery(event.target.value)}
                    placeholder="Search student number or name..."
                    autoComplete="off"
                  />
                  {searchingStudents && (
                    <Loader2
                      size={17}
                      className="finance-create-transaction__search-spinner"
                      aria-hidden="true"
                    />
                  )}
                </div>
                {studentResults.length > 0 && (
                  <div className="finance-create-transaction__student-results">
                    {studentResults.map((student) => (
                      <button
                        key={student.student_id}
                        type="button"
                        disabled={submitting}
                        onClick={() => selectStudent(student)}
                        className="finance-create-transaction__student-result"
                      >
                        <div className="finance-create-transaction__student-result-icon">
                          <UserRound size={17} aria-hidden="true" />
                        </div>
                        <div>
                          <strong>{student.student_name}</strong>
                          <span>{student.student_number}</span>
                        </div>
                      </button>
                    ))}
                  </div>
                )}
                {studentSearchMessage && (
                  <div className="finance-create-transaction__search-message">
                    {studentSearchMessage}
                  </div>
                )}
              </div>
            )}
          </section>
          {/* ===============================================
              STEP 2 — TRANSACTION
          =============================================== */}
          <section className="finance-create-transaction__panel">
            <StepHeader
              step="2"
              title="Select Transaction"
              description="Only active manual Finance-only transaction types are available."
            />
            <label className="finance-create-transaction__field">
              <span>Transaction Type</span>
              <select
                value={selectedTransactionCode}
                onChange={(event) =>
                  handleTransactionTypeChange(event.target.value)
                }
                disabled={loadingTypes || submitting}
                required
              >
                <option value="">
                  {loadingTypes
                    ? "Loading transaction types..."
                    : transactionTypes.length === 0
                      ? "No manual Finance transaction types available"
                      : "Select transaction type"}
                </option>
                {transactionTypes.map((item) => (
                  <option
                    key={item.transaction_type_id}
                    value={item.transaction_code}
                  >
                    {item.transaction_name} ({item.transaction_code})
                  </option>
                ))}
              </select>
            </label>
            {selectedTransactionType && (
              <div className="finance-create-transaction__type-preview">
                <div className="finance-create-transaction__type-preview-header">
                  <div>
                    <strong>{selectedTransactionType.transaction_name}</strong>
                    <span>{selectedTransactionType.transaction_code}</span>
                  </div>
                  <CreditCard size={19} aria-hidden="true" />
                </div>
                {selectedTransactionType.description && (
                  <p>{selectedTransactionType.description}</p>
                )}
                <div className="finance-create-transaction__type-tags">
                  <span className="finance-create-transaction__tag finance-create-transaction__tag--blue">
                    Finance Only
                  </span>
                  <span className="finance-create-transaction__tag finance-create-transaction__tag--green">
                    {selectedTransactionType.allow_amount_override
                      ? "Amount Can Be Overridden"
                      : "Fixed Amount"}
                  </span>
                  <span className="finance-create-transaction__tag finance-create-transaction__tag--neutral">
                    {selectedTransactionType.default_amount === null
                      ? "No Default Amount"
                      : `Default ${formatMoney(
                          selectedTransactionType.default_amount,
                        )}`}
                  </span>
                </div>
              </div>
            )}
          </section>
          {/* ===============================================
              STEP 3 — AMOUNT / REMARKS
          =============================================== */}
          <section className="finance-create-transaction__panel">
            <StepHeader
              step="3"
              title="Assessment Details"
              description="Record the last attendance and authorized fee. The backend assigns the assessment officer."
            />
            <div className="finance-create-transaction__details-form">
              <label className="finance-create-transaction__field">
                <span>Last Attendance at PTC *</span>
                <input
                  type="text"
                  value={lastAttendance}
                  onChange={(event) => setLastAttendance(event.target.value)}
                  maxLength={100}
                  disabled={submitting}
                  placeholder="A.Y. 2026-2027, First Semester"
                  required
                />
                <small>
                  Enter the student's last academic year and semester at PTC.
                </small>
              </label>
              {requiresDescription && (
                <label className="finance-create-transaction__field">
                  <span>Payment Description *</span>
                  <input
                    type="text"
                    value={paymentDescription}
                    onChange={(event) =>
                      setPaymentDescription(event.target.value)
                    }
                    maxLength={150}
                    disabled={submitting}
                    placeholder="Describe the requested service"
                    required
                  />
                  <small>{paymentDescription.length}/150 characters</small>
                </label>
              )}
              <label className="finance-create-transaction__field">
                <span>Assessment Amount (PHP) *</span>
                <input
                  type="text"
                  inputMode="decimal"
                  maxLength={13}
                  value={amountDue}
                  onChange={(event) => setAmountDue(event.target.value)}
                  disabled={submitting || !selectedTransactionType}
                  readOnly={fixedAmount}
                  placeholder="Enter amount"
                  className={
                    selectedTransactionType &&
                    selectedTransactionType.default_amount !== null &&
                    !selectedTransactionType.allow_amount_override
                      ? "is-fixed"
                      : ""
                  }
                />
                {selectedTransactionType && (
                  <small>
                    {selectedTransactionType.default_amount === null
                      ? "No default amount is configured. Finance must enter the amount."
                      : selectedTransactionType.allow_amount_override
                        ? `Default amount: ${formatMoney(
                            selectedTransactionType.default_amount,
                          )}. Finance may override it.`
                        : `Fixed configured amount: ${formatMoney(
                            selectedTransactionType.default_amount,
                          )}.`}
                  </small>
                )}
              </label>
              <label className="finance-create-transaction__field">
                <span>Finance Remarks</span>
                <textarea
                  value={remarks}
                  onChange={(event) => setRemarks(event.target.value)}
                  maxLength={500}
                  rows={4}
                  disabled={submitting}
                  placeholder="Optional remarks about this transaction..."
                />
                <small>{remarks.length}/500 characters</small>
              </label>
            </div>
          </section>
          {/* ===============================================
              SUBMIT
          =============================================== */}
          <section className="finance-create-transaction__submit-panel">
            <div className="finance-create-transaction__submit-note">
              <div className="finance-create-transaction__submit-note-icon">
                <FileText size={17} aria-hidden="true" />
              </div>
              <span>
                Creating the transaction saves a Finance ticket and its manual
                assessment together. Payment remains{" "}
                <strong>Pending Payment</strong> until Finance records the
                actual payment. The assessment officer is assigned by the
                server.
              </span>
            </div>
            <button
              type="submit"
              className="finance-create-transaction__submit-button"
              disabled={!canSubmit}
            >
              {submitting ? (
                <>
                  <Loader2
                    size={17}
                    className="finance-create-transaction__spinner"
                    aria-hidden="true"
                  />
                  Creating...
                </>
              ) : (
                <>
                  <ReceiptText size={17} aria-hidden="true" />
                  Create Transaction
                </>
              )}
            </button>
          </section>
        </form>
        {printSlip &&
          createPortal(
            <div className="fct-slip-print-root">
              <ServiceAssessmentSlip data={printSlip} canView={true} />
            </div>,
            document.body,
          )}
      </main>
    </DashboardLayout>
  );
}

function StepHeader({
  step,
  title,
  description,
}: {
  step: string;
  title: string;
  description: string;
}) {
  return (
    <div className="finance-create-transaction__step-header">
      <div className="finance-create-transaction__step-number">{step}</div>
      <div>
        <h2>{title}</h2>
        <p>{description}</p>
      </div>
    </div>
  );
}

function InfoBox({
  label,
  value,
  icon,
}: {
  label: string;
  value: ReactNode;
  icon?: ReactNode;
}) {
  return (
    <div className="finance-create-transaction__info-box">
      <div className="finance-create-transaction__info-label">
        {icon}
        {label}
      </div>
      <div className="finance-create-transaction__info-value">{value}</div>
    </div>
  );
}
