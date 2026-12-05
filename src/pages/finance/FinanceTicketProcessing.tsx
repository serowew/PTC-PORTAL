import { useEffect, useMemo, useRef, useState } from "react";
import type { FormEvent, ReactNode } from "react";
import { createPortal, flushSync } from "react-dom";
import { useNavigate } from "react-router-dom";
import {
  CheckCircle2,
  Clock3,
  CreditCard,
  FileText,
  ListFilter,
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
import { api } from "../../services/api";
import ServiceAssessmentSlip from "../../components/Finance/ServiceAssessmentSlip";
import { isValidServiceAssessmentSlip } from "../../components/Finance/serviceAssessmentSlip.utils";
import type {
  ServiceAssessmentSlipData,
  ServicePaymentCategory,
} from "../../components/Finance/serviceAssessmentSlip.utils";
import "../../styles/FinanceTicketProcessing.css";

const FINANCE_TICKETS_API = api.url("/api/finance/tickets");
const ASSESSMENT_HISTORY_API = api.url(
  "/api/finance/ticket-assessments/history",
);
const MANUAL_VERIFICATION_API = api.url("/api/manual-payment-verifications");

interface TicketAssessment {
  assessment_id: number;
  ticket_id: number;
  ticket_number: string;
  workflow_type: string;
  payment_description: string;
  assessment_status: string;
  assessment_method: "AUTOMATIC" | "MANUAL" | null;
  assessed_amount: number | null;
  last_attendance_at_ptc: string;
  officer_name: string | null;
  officer_position: string | null;
  assessed_at: string | null;
  can_proceed_to_payment: boolean;
  can_print_assessment_slip: boolean;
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

type AssessmentIndex = Map<number, TicketAssessment>;

type PaymentMethod = "Cash" | "GCash" | "Bank" | "Online";

type PaymentFilter =
  | "All"
  | "Pending Payment"
  | "Pending Assessment"
  | "Requires Finance Review"
  | "Paid"
  | "Cancelled"
  | "Refunded";

type TransactionFilter = string;

interface AcademicPeriod {
  academic_year_id: number | null;
  academic_year: string | null;
  semester_id: number | null;
  semester_name: string | null;
  enrollment_status: string | null;
}

interface FinanceTicket {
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
  document_request: {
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
  } | null;
  grade_id: number | null;
  payment: {
    amount_due: number | null;
    amount_paid: number;
    payment_method: string | null;
    receipt_number: string | null;
    payment_status: string;
    finance_remarks: string | null;
    paid_by: number | null;
    paid_at: string | null;
  };
  registrar: {
    status: string;
    remarks: string | null;
    processed_by: number | null;
    started_at: string | null;
    completed_at: string | null;
  };
  created_at: string | null;
  updated_at: string | null;
}

interface TicketListResponse {
  success?: boolean;
  code?: string;
  message?: string;
  query?: string | null;
  count?: number;
  tickets?: FinanceTicket[];
}

interface SingleTicketResponse {
  success?: boolean;
  code?: string;
  message?: string;
  ticket?: FinanceTicket;
}

interface PaymentResponse {
  success?: boolean;
  code?: string;
  message?: string;
  ticket?: FinanceTicket;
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

function formatMoney(value: number | null | undefined) {
  if (value === null || value === undefined) {
    return "Not assigned yet";
  }
  return new Intl.NumberFormat("en-PH", {
    style: "currency",
    currency: "PHP",
    minimumFractionDigits: 2,
  }).format(value);
}

function formatAcademicPeriod(request: FinanceTicket["document_request"]) {
  if (!request?.academic_period) {
    return "No specific academic period";
  }
  const year = request.academic_period.academic_year || "Unknown academic year";
  const semester = request.academic_period.semester_name || "Unknown semester";
  return `${year} — ${semester}`;
}

function safePositiveMoney(value: string) {
  if (!/^\d{1,10}(\.\d{1,2})?$/.test(value.trim())) return null;
  const amount = Number(value);
  if (!Number.isFinite(amount) || amount <= 0) {
    return null;
  }
  return Number(amount.toFixed(2));
}

function isLegacyGrade(ticket: FinanceTicket) {
  return ticket.transaction.workflow_type === "INCOMPLETE_GRADE";
}

function getAssessment(ticket: FinanceTicket, index: AssessmentIndex) {
  const a = index.get(ticket.ticket_id);
  return a &&
    a.ticket_number === ticket.ticket_number &&
    a.workflow_type === ticket.transaction.workflow_type
    ? a
    : undefined;
}

function getPaymentBlock(ticket: FinanceTicket, index: AssessmentIndex) {
  if (ticket.payment.payment_status !== "Pending Payment")
    return "This transaction is not awaiting payment.";
  if (ticket.document_request?.cancelled_at)
    return "The document request was cancelled.";
  const financeOnly = ticket.transaction.workflow_type === "FINANCE_ONLY";
  const registrarAllowed = financeOnly
    ? ["Pending", "Not Applicable", "In Process"].includes(
        ticket.registrar.status,
      )
    : ticket.registrar.status === "Pending";
  if (!registrarAllowed)
    return "The Registrar status does not allow a new payment.";
  if (isLegacyGrade(ticket)) return "";
  const a = getAssessment(ticket, index);
  if (!a)
    return "Assessment record unavailable. Review this transaction before accepting payment.";
  if (a.assessment_status === "PENDING_ASSESSMENT")
    return "Complete the assessment in Pending Assessments before accepting payment.";
  if (
    a.assessment_status !== "ASSESSED" ||
    a.can_proceed_to_payment !== true ||
    a.assessed_amount == null ||
    !Number.isFinite(Number(a.assessed_amount)) ||
    Number(a.assessed_amount) <= 0 ||
    ticket.payment.amount_due == null ||
    Number(a.assessed_amount) !== Number(ticket.payment.amount_due)
  ) {
    return "The assessment and payment records are not eligible or synchronized. Finance review is required.";
  }
  return "";
}

function getDisplayStatus(ticket: FinanceTicket, index: AssessmentIndex) {
  const raw = ticket.payment.payment_status;
  if (raw !== "Pending Payment" || isLegacyGrade(ticket)) return raw;
  if (getAssessment(ticket, index)?.assessment_status === "PENDING_ASSESSMENT")
    return "Pending Assessment";
  return getPaymentBlock(ticket, index)
    ? "Requires Finance Review"
    : "Pending Payment";
}

function getPaymentStatusClass(status: string) {
  if (status === "Paid") {
    return "finance-requests__status--paid";
  }
  if (status === "Pending Payment" || status === "Pending Assessment") {
    return "finance-requests__status--pending";
  }
  if (status === "Cancelled" || status === "Requires Finance Review") {
    return "finance-requests__status--cancelled";
  }
  if (status === "Refunded") {
    return "finance-requests__status--refunded";
  }
  return "finance-requests__status--neutral";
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

function getRegistrarStatusClass(status: string) {
  if (status === "Done") {
    return "finance-requests__status--done";
  }
  if (status === "Ready for Processing") {
    return "finance-requests__status--ready";
  }
  if (status === "Processing") {
    return "finance-requests__status--processing";
  }
  if (status === "Cancelled" || status === "Rejected") {
    return "finance-requests__status--cancelled";
  }
  return "finance-requests__status--neutral";
}

export default function FinanceTicketProcessing() {
  const navigate = useNavigate();
  const session = authService.getSession();
  const token = authService.getToken();
  const isFinance = session?.role === "Finance" && Boolean(token);
  const [tickets, setTickets] = useState<FinanceTicket[]>([]);
  const [assessments, setAssessments] = useState<AssessmentIndex>(new Map());
  const [assessmentError, setAssessmentError] = useState("");
  const [registeredTickets, setRegisteredTickets] = useState<Set<number>>(
    new Set(),
  );
  const actionLock = useRef(false);
  const [registering, setRegistering] = useState(false);
  const [paymentUncertain, setPaymentUncertain] = useState<Set<number>>(
    new Set(),
  );
  const [selectedTicketNumber, setSelectedTicketNumber] = useState<
    string | null
  >(null);
  const [transactionModalOpen, setTransactionModalOpen] = useState(false);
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
  const [searchText, setSearchText] = useState("");
  const [activeSearch, setActiveSearch] = useState("");
  const [paymentFilter, setPaymentFilter] =
    useState<PaymentFilter>("Pending Payment");
  const [transactionFilter, setTransactionFilter] =
    useState<TransactionFilter>("All");
  const [loadingQueue, setLoadingQueue] = useState(false);
  const [paying, setPaying] = useState(false);
  const [amountDue, setAmountDue] = useState("");
  const [amountPaid, setAmountPaid] = useState("");
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>("Cash");
  const [receiptNumber, setReceiptNumber] = useState("");
  const [remarks, setRemarks] = useState("");
  const [errorMessage, setErrorMessage] = useState("");
  const [successMessage, setSuccessMessage] = useState("");
  useEffect(() => {
    if (!isFinance) {
      navigate("/login", {
        replace: true,
      });
    }
  }, [isFinance, navigate]);
  const selectedTicket = useMemo(() => {
    if (!selectedTicketNumber) {
      return null;
    }
    return (
      tickets.find((item) => item.ticket_number === selectedTicketNumber) ??
      null
    );
  }, [tickets, selectedTicketNumber]);
  useEffect(() => {
    if (!transactionModalOpen || !selectedTicket) {
      return;
    }
    const previousOverflow = document.body.style.overflow;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !actionLock.current) {
        closeTransactionModal();
      }
    };
    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [transactionModalOpen, selectedTicket]);
  const filteredTickets = useMemo(() => {
    return tickets.filter((item) => {
      if (
        paymentFilter !== "All" &&
        getDisplayStatus(item, assessments) !== paymentFilter
      ) {
        return false;
      }
      if (
        transactionFilter !== "All" &&
        item.transaction.transaction_code !== transactionFilter &&
        item.transaction.workflow_type !== transactionFilter
      ) {
        return false;
      }
      return true;
    });
  }, [tickets, paymentFilter, transactionFilter, assessments]);
  const summary = useMemo(() => {
    let pending = 0;
    let pendingAssessment = 0;
    let review = 0;
    let paid = 0;
    let waitingForRegistrar = 0;
    for (const item of tickets) {
      const display = getDisplayStatus(item, assessments);
      if (display === "Pending Payment") pending += 1;
      if (display === "Pending Assessment") pendingAssessment += 1;
      if (display === "Requires Finance Review") review += 1;
      if (item.payment.payment_status === "Paid") {
        paid += 1;
      }
      if (
        item.payment.payment_status === "Paid" &&
        item.registrar.status !== "Done" &&
        item.registrar.status !== "Cancelled" &&
        item.registrar.status !== "Rejected" &&
        item.registrar.status !== "Not Applicable"
      ) {
        waitingForRegistrar += 1;
      }
    }
    return {
      total: tickets.length,
      pending,
      pendingAssessment,
      review,
      paid,
      waitingForRegistrar,
    };
  }, [tickets, assessments]);
  const selectedAssessment = selectedTicket
    ? getAssessment(selectedTicket, assessments)
    : undefined;
  const paymentBlock = selectedTicket
    ? paymentUncertain.has(selectedTicket.ticket_id)
      ? "Payment result could not be confirmed. Reopen the page and verify the saved receipt before retrying."
      : getPaymentBlock(selectedTicket, assessments)
    : "No transaction selected.";
  const paymentLocked = Boolean(paymentBlock) || loadingQueue;
  const canRegister =
    selectedTicket?.source_type === "FINANCE_MANUAL" &&
    selectedTicket.transaction.workflow_type === "FINANCE_ONLY" &&
    !selectedTicket.document_request &&
    selectedTicket.payment.payment_status === "Paid" &&
    !["Done", "Cancelled", "Rejected"].includes(
      selectedTicket.registrar.status,
    ) &&
    selectedAssessment?.assessment_method === "MANUAL" &&
    selectedAssessment.assessment_status === "PAID" &&
    selectedAssessment.assessed_amount != null &&
    Number(selectedAssessment.assessed_amount) > 0 &&
    Number(selectedAssessment.assessed_amount) ===
      Number(selectedTicket.payment.amount_due) &&
    Number(selectedAssessment.assessed_amount) ===
      Number(selectedTicket.payment.amount_paid);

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

  async function handleViewAssessmentSlip() {
    if (
      !isFinance ||
      !selectedTicket ||
      !selectedAssessment?.assessment_id ||
      slipRequestRef.current
    )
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
        selectedAssessment.assessment_id,
        selectedTicket.ticket_number,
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

  async function handlePrintAssessmentSlip() {
    if (
      !isFinance ||
      !selectedTicket ||
      !selectedAssessment?.assessment_id ||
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
        selectedAssessment.assessment_id,
        selectedTicket.ticket_number,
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
  }, [selectedTicketNumber, transactionModalOpen]);

  useEffect(() => () => slipRequestRef.current?.abort(), []);

  async function loadAssessmentIndex(): Promise<AssessmentIndex> {
    try {
      const response = await authService.authFetch(ASSESSMENT_HISTORY_API, {
        method: "GET",
        headers: { Accept: "application/json" },
      });
      if (response.status === 401) {
        authService.logout();
        navigate("/login", { replace: true });
        throw new Error("Session expired.");
      }
      const data = await response.json();
      if (
        !response.ok ||
        data.success !== true ||
        !Array.isArray(data.data?.assessments)
      ) {
        throw new Error(data.message || "Assessment records unavailable.");
      }
      const index: AssessmentIndex = new Map();
      for (const a of data.data.assessments as TicketAssessment[])
        index.set(a.ticket_id, a);
      setAssessmentError("");
      return index;
    } catch (err) {
      setAssessmentError(
        "Assessment information could not be loaded. Assessment-based payments are disabled. " +
          (err instanceof Error ? err.message : ""),
      );
      return new Map();
    }
  }
  const resetPaymentForm = (loadedTicket: FinanceTicket) => {
    const due = loadedTicket.payment.amount_due;
    setAmountDue(due === null ? "" : String(due));
    setAmountPaid(due === null ? "" : String(due));
    setPaymentMethod("Cash");
    setReceiptNumber("");
    setRemarks(loadedTicket.payment.finance_remarks || "");
  };
  const selectTicket = (loadedTicket: FinanceTicket) => {
    setSelectedTicketNumber(loadedTicket.ticket_number);
    setTransactionModalOpen(true);
    resetPaymentForm(loadedTicket);
    setErrorMessage("");
    setSuccessMessage("");
  };
  const closeTransactionModal = () => {
    if (!actionLock.current) setTransactionModalOpen(false);
  };
  const loadQueue = async (query = activeSearch, preserveSelection = true) => {
    if (!isFinance || loadingQueue || actionLock.current) {
      return;
    }
    setLoadingQueue(true);
    setAssessments(new Map());
    setErrorMessage("");
    try {
      const cleanedQuery = query.trim();
      const url = cleanedQuery
        ? `${FINANCE_TICKETS_API}?q=${encodeURIComponent(cleanedQuery)}`
        : FINANCE_TICKETS_API;
      const response = await authService.authFetch(url, {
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
        throw new Error("Finance access is required.");
      }
      const data = (await response.json()) as TicketListResponse;
      if (!response.ok || !data.success) {
        throw new Error(data.message || "Unable to load Finance transactions.");
      }
      const loadedTickets = Array.isArray(data.tickets) ? data.tickets : [];
      const index = await loadAssessmentIndex();
      setAssessments(index);
      setTickets(loadedTickets);
      setPaymentUncertain(new Set());
      setActiveSearch(cleanedQuery);
      if (!preserveSelection) {
        setSelectedTicketNumber(null);
      } else if (selectedTicketNumber) {
        const stillExists = loadedTickets.some(
          (item) => item.ticket_number === selectedTicketNumber,
        );
        if (!stillExists) {
          setSelectedTicketNumber(null);
        }
      }
      if (cleanedQuery && loadedTickets.length === 0) {
        setErrorMessage("No Finance transaction matched your search.");
      }
    } catch (error) {
      console.error("LOAD FINANCE QUEUE ERROR:", error);
      setErrorMessage(
        error instanceof Error
          ? error.message
          : "Unable to load Finance transactions.",
      );
    } finally {
      setLoadingQueue(false);
    }
  };
  const refreshSelectedTicket = async (ticketNumber: string) => {
    const response = await authService.authFetch(
      `${FINANCE_TICKETS_API}/${encodeURIComponent(ticketNumber)}`,
      {
        method: "GET",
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
      return null;
    }
    const data = (await response.json()) as SingleTicketResponse;
    if (!response.ok || !data.success || !data.ticket) {
      throw new Error(
        data.message || "Unable to refresh the Finance transaction.",
      );
    }
    const updatedTicket = data.ticket;
    setAssessments(await loadAssessmentIndex());
    setTickets((current) =>
      current.map((item) =>
        item.ticket_number === updatedTicket.ticket_number
          ? updatedTicket
          : item,
      ),
    );
    setSelectedTicketNumber(updatedTicket.ticket_number);
    resetPaymentForm(updatedTicket);
    return updatedTicket;
  };
  useEffect(() => {
    if (!isFinance) {
      return;
    }
    void loadQueue("", false);
    // Load once after authenticated Finance page mounts.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isFinance]);
  const handleSearch = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (loadingQueue || actionLock.current) {
      return;
    }
    // A search should show every matching result regardless of its
    // current payment or transaction filter.
    setPaymentFilter("All");
    setTransactionFilter("All");
    await loadQueue(searchText, false);
  };
  const handleShowAll = async () => {
    if (loadingQueue || actionLock.current) {
      return;
    }
    setSearchText("");
    setActiveSearch("");
    setPaymentFilter("All");
    setTransactionFilter("All");
    setSelectedTicketNumber(null);
    await loadQueue("", false);
  };
  const handlePayment = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!selectedTicket || actionLock.current || paying || paymentLocked) {
      return;
    }
    setErrorMessage("");
    setSuccessMessage("");
    const paid = safePositiveMoney(amountPaid);
    if (paid === null) {
      setErrorMessage("Amount paid must be greater than zero.");
      return;
    }
    const existingAmountDue = selectedTicket.payment.amount_due;
    let newAmountDue: number | null = null;
    if (existingAmountDue === null) {
      if (!isLegacyGrade(selectedTicket)) {
        setErrorMessage("Complete the assessment before payment.");
        return;
      }
      newAmountDue = safePositiveMoney(amountDue);
      if (newAmountDue === null) {
        setErrorMessage(
          "This ticket does not have an amount due yet. Enter the official amount due.",
        );
        return;
      }
      if (Math.abs(newAmountDue - paid) >= 0.005) {
        setErrorMessage(
          "Amount paid must exactly match the amount due for this workflow.",
        );
        return;
      }
    } else if (Math.abs(existingAmountDue - paid) >= 0.005) {
      setErrorMessage(
        `Amount paid must exactly match ${formatMoney(existingAmountDue)}.`,
      );
      return;
    }
    const cleanedReceipt = receiptNumber.trim();
    if (!cleanedReceipt) {
      setErrorMessage("Receipt number is required.");
      return;
    }
    if (
      !window.confirm(
        `Record ${formatMoney(paid)} for ${selectedTicket.ticket_number} with receipt ${cleanedReceipt}?`,
      )
    )
      return;
    actionLock.current = true;
    setPaying(true);
    let paymentConfirmed = false;
    let responseReceived = false;
    try {
      const body: {
        amount_paid: number;
        payment_method: PaymentMethod;
        receipt_number: string;
        remarks?: string;
        amount_due?: number;
      } = {
        amount_paid: paid,
        payment_method: paymentMethod,
        receipt_number: cleanedReceipt,
      };
      if (existingAmountDue === null && newAmountDue !== null) {
        body.amount_due = newAmountDue;
      }
      const cleanedRemarks = remarks.trim();
      if (cleanedRemarks) {
        body.remarks = cleanedRemarks;
      }
      const response = await authService.authFetch(
        `${FINANCE_TICKETS_API}/${encodeURIComponent(
          selectedTicket.ticket_number,
        )}/pay`,
        {
          method: "PATCH",
          headers: {
            "Content-Type": "application/json",
            Accept: "application/json",
          },
          body: JSON.stringify(body),
        },
      );
      if (response.status === 401) {
        authService.logout();
        navigate("/login", {
          replace: true,
        });
        return;
      }
      const data = (await response.json()) as PaymentResponse;
      responseReceived = response.status < 500;
      if (!response.ok || !data.success) {
        throw new Error(data.message || "Unable to complete payment.");
      }
      paymentConfirmed = true;
      setPaymentUncertain((current) =>
        new Set(current).add(selectedTicket.ticket_id),
      );
      setSuccessMessage(data.message || "Payment completed successfully.");
      const updated = await refreshSelectedTicket(selectedTicket.ticket_number);
      if (updated?.payment.payment_status === "Paid") {
        setPaymentUncertain((current) => {
          const next = new Set(current);
          next.delete(selectedTicket.ticket_id);
          return next;
        });
      } else {
        setErrorMessage(
          "Payment saved. Reopen the page to confirm the updated transaction.",
        );
      }
    } catch (error) {
      console.error("FINANCE PAYMENT ERROR:", error);
      if (!responseReceived)
        setPaymentUncertain((current) =>
          new Set(current).add(selectedTicket.ticket_id),
        );
      setErrorMessage(
        paymentConfirmed
          ? "Payment saved, but updated records could not be loaded. Reopen the page before taking another action."
          : error instanceof Error
            ? error.message
            : "Unable to complete payment.",
      );
    } finally {
      actionLock.current = false;
      setPaying(false);
    }
  };
  const handleRegisterVerification = async () => {
    if (!selectedTicket || !canRegister || actionLock.current) return;
    if (
      !window.confirm(
        `Send ${selectedTicket.ticket_number} to Registrar for manual payment verification?`,
      )
    )
      return;
    actionLock.current = true;
    setRegistering(true);
    setErrorMessage("");
    setSuccessMessage("");
    try {
      const response = await authService.authFetch(MANUAL_VERIFICATION_API, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify({ ticket_number: selectedTicket.ticket_number }),
      });
      if (response.status === 401) {
        authService.logout();
        navigate("/login", { replace: true });
        return;
      }
      const data = await response.json();
      if (!response.ok || data.success !== true)
        throw new Error(
          data.message || "Unable to register manual payment verification.",
        );
      setRegisteredTickets((current) =>
        new Set(current).add(selectedTicket.ticket_id),
      );
      setSuccessMessage(
        data.message || "Manual payment verification registered.",
      );
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : "Unable to register verification.",
      );
    } finally {
      actionLock.current = false;
      setRegistering(false);
    }
  };
  if (!isFinance) {
    return null;
  }
  return (
    <DashboardLayout>
      <main className="finance-requests">
        <section className="finance-requests__hero">
          <div className="finance-requests__hero-copy">
            <div className="finance-requests__eyebrow">
              <span className="finance-requests__eyebrow-icon">
                <WalletCards size={16} aria-hidden="true" />
              </span>
              Finance Office
            </div>
            <h1>Finance Requests</h1>
            <p>
              Review student transaction requests, search Finance tickets,
              record payments, and move completed requests forward for Registrar
              processing.
            </p>
          </div>
        </section>
        <section
          className="finance-requests__summary-grid"
          aria-label="Finance request summary"
        >
          <SummaryCard
            icon={<ReceiptText size={21} />}
            label="Pending Assessment"
            value={summary.pendingAssessment}
          />
          <SummaryCard
            icon={<Clock3 size={21} />}
            label="Pending Payment"
            value={summary.pending}
          />
          <SummaryCard
            icon={<CheckCircle2 size={21} />}
            label="Paid"
            value={summary.paid}
          />
          <SummaryCard
            icon={<FileText size={21} />}
            label="Waiting for Registrar"
            value={summary.waitingForRegistrar}
          />
        </section>
        <section className="finance-requests__panel">
          <div className="finance-requests__section-header">
            <div>
              <span className="finance-requests__section-kicker">
                Request Management
              </span>
              <h2>Transaction Queue</h2>
              <p>
                Payment-ready requests are shown by default. Search also locates
                historical tickets. {summary.total} loaded; {summary.review}{" "}
                require review.
              </p>
            </div>
          </div>
          <form onSubmit={handleSearch} className="finance-requests__filters">
            <div className="finance-requests__search">
              <Search
                size={17}
                className="finance-requests__search-icon"
                aria-hidden="true"
              />
              <input
                type="text"
                value={searchText}
                onChange={(event) => setSearchText(event.target.value)}
                placeholder="Ticket, request, student number, or student name"
                disabled={loadingQueue || paying}
              />
            </div>
            <select
              value={paymentFilter}
              onChange={(event) =>
                setPaymentFilter(event.target.value as PaymentFilter)
              }
              disabled={loadingQueue || paying}
              aria-label="Filter by payment status"
            >
              <option value="All">All Payment Statuses</option>
              <option value="Pending Payment">Pending Payment</option>
              <option value="Pending Assessment">Pending Assessment</option>
              <option value="Requires Finance Review">
                Requires Finance Review
              </option>
              <option value="Paid">Paid</option>
              <option value="Cancelled">Cancelled</option>
              <option value="Refunded">Refunded</option>
            </select>
            <select
              value={transactionFilter}
              onChange={(event) =>
                setTransactionFilter(event.target.value as TransactionFilter)
              }
              disabled={loadingQueue || paying}
              aria-label="Filter by transaction type"
            >
              <option value="All">All Transactions</option>
              <option value="FINANCE_ONLY">Finance-only</option>
              <option value="DOCUMENT_REQUEST">Document Requests</option>
              <option value="INCOMPLETE_GRADE">Incomplete / Grade 4</option>
              {Array.from(
                new Map(
                  tickets.map((t) => [
                    t.transaction.transaction_code,
                    t.transaction.transaction_name,
                  ]),
                ),
              )
                .filter(
                  ([code]) =>
                    ![
                      "All",
                      "FINANCE_ONLY",
                      "DOCUMENT_REQUEST",
                      "INCOMPLETE_GRADE",
                    ].includes(code),
                )
                .map(([code, name]) => (
                  <option key={code} value={code}>
                    {name}
                  </option>
                ))}
            </select>
            <button
              type="submit"
              className="finance-requests__button finance-requests__button--primary"
              disabled={loadingQueue || paying || !searchText.trim()}
            >
              {loadingQueue ? (
                <Loader2
                  size={17}
                  className="finance-requests__spinner"
                  aria-hidden="true"
                />
              ) : (
                <Search size={17} aria-hidden="true" />
              )}
              Search
            </button>
            <button
              type="button"
              className="finance-requests__button finance-requests__button--secondary"
              onClick={() => void handleShowAll()}
              disabled={loadingQueue || paying}
            >
              <ListFilter size={16} aria-hidden="true" />
              Show All
            </button>
          </form>
          {activeSearch && (
            <div className="finance-requests__search-note">
              Search results for <strong>{activeSearch}</strong>
            </div>
          )}
          {assessmentError && (
            <div
              className="finance-requests__message finance-requests__message--warning"
              role="alert"
            >
              {assessmentError}
            </div>
          )}
          {errorMessage && (
            <div
              className="finance-requests__message finance-requests__message--error"
              role="alert"
            >
              {errorMessage}
            </div>
          )}
          {successMessage && (
            <div
              className="finance-requests__message finance-requests__message--success"
              role="status"
            >
              {successMessage}
            </div>
          )}
          {loadingQueue ? (
            <div className="finance-requests__state">
              <Loader2
                size={23}
                className="finance-requests__spinner"
                aria-hidden="true"
              />
              <strong>Loading Finance requests...</strong>
              <span>Please wait while Finance requests are loaded.</span>
            </div>
          ) : filteredTickets.length === 0 ? (
            <div className="finance-requests__state finance-requests__state--empty">
              <div className="finance-requests__state-icon">
                <ReceiptText size={27} aria-hidden="true" />
              </div>
              <strong>No transactions found</strong>
              <span>
                Change the filters, search another student, or show all
                transactions.
              </span>
            </div>
          ) : (
            <div className="finance-requests__queue">
              {filteredTickets.map((item) => {
                const selected = selectedTicketNumber === item.ticket_number;
                return (
                  <button
                    key={item.ticket_id}
                    type="button"
                    className={`finance-requests__queue-card ${
                      selected ? "is-selected" : ""
                    }`}
                    onClick={() => selectTicket(item)}
                    disabled={paying || registering}
                    aria-pressed={selected}
                  >
                    <div className="finance-requests__queue-top">
                      <div className="finance-requests__queue-heading">
                        <span className="finance-requests__ticket-number">
                          {item.ticket_number}
                        </span>
                        <strong>
                          {getAssessment(item, assessments)
                            ?.payment_description ||
                            item.transaction.transaction_name}
                        </strong>
                      </div>
                      <div className="finance-requests__status-group">
                        <StatusPill
                          value={getDisplayStatus(item, assessments)}
                          statusClass={getPaymentStatusClass(
                            getDisplayStatus(item, assessments),
                          )}
                        />
                        <StatusPill
                          value={item.registrar.status}
                          statusClass={getRegistrarStatusClass(
                            item.registrar.status,
                          )}
                        />
                      </div>
                    </div>
                    <div className="finance-requests__queue-grid">
                      <QueueInfo
                        label="Student"
                        value={item.student.student_name}
                      />
                      <QueueInfo
                        label="Student No."
                        value={item.student.student_number}
                      />
                      <QueueInfo
                        label="Request"
                        value={
                          item.document_request?.request_number ??
                          (item.grade_id ? `Grade ID ${item.grade_id}` : "—")
                        }
                      />
                      <QueueInfo
                        label="Period"
                        value={formatAcademicPeriod(item.document_request)}
                      />
                      <QueueInfo
                        label="Amount Due"
                        value={formatMoney(item.payment.amount_due)}
                      />
                      <QueueInfo
                        label="Created"
                        value={formatDate(item.created_at)}
                      />
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </section>
        {selectedTicket && transactionModalOpen && (
          <div
            className="finance-requests__modal-backdrop"
            role="presentation"
            onMouseDown={(event) => {
              if (event.target === event.currentTarget) {
                closeTransactionModal();
              }
            }}
          >
            <section
              className="finance-requests__modal"
              role="dialog"
              aria-modal="true"
              aria-labelledby="finance-selected-transaction-title"
            >
              <header className="finance-requests__modal-header">
                <div>
                  <span className="finance-requests__modal-header-icon">
                    <ReceiptText size={17} aria-hidden="true" />
                  </span>
                  <div>
                    <span>Finance Transaction</span>
                    <strong>Selected Transaction</strong>
                  </div>
                </div>
                <button
                  type="button"
                  className="finance-requests__modal-close"
                  onClick={closeTransactionModal}
                  aria-label="Close selected transaction"
                >
                  <X size={18} aria-hidden="true" />
                </button>
              </header>
              <div className="finance-requests__modal-body">
                {errorMessage && (
                  <div
                    className="finance-requests__message finance-requests__message--error finance-requests__modal-message"
                    role="alert"
                  >
                    {errorMessage}
                  </div>
                )}
                {successMessage && (
                  <div
                    className="finance-requests__message finance-requests__message--success finance-requests__modal-message"
                    role="status"
                  >
                    {successMessage}
                  </div>
                )}
                <section className="finance-requests__panel finance-requests__selected-panel">
                  <div className="finance-requests__section-header">
                    <div>
                      <h2
                        id="finance-selected-transaction-title"
                        className="finance-requests__selected-title"
                      >
                        {selectedTicket.ticket_number}
                      </h2>
                      <p>
                        {selectedAssessment?.payment_description ||
                          selectedTicket.transaction.transaction_name}
                      </p>
                    </div>
                    <div className="finance-requests__status-group">
                      <StatusPill
                        value={getDisplayStatus(selectedTicket, assessments)}
                        statusClass={getPaymentStatusClass(
                          getDisplayStatus(selectedTicket, assessments),
                        )}
                      />
                      <StatusPill
                        value={selectedTicket.registrar.status}
                        statusClass={getRegistrarStatusClass(
                          selectedTicket.registrar.status,
                        )}
                      />
                    </div>
                  </div>
                  <div className="finance-requests__student-card">
                    <div className="finance-requests__student-icon">
                      <UserRound size={21} aria-hidden="true" />
                    </div>
                    <div>
                      <strong>{selectedTicket.student.student_name}</strong>
                      <span>{selectedTicket.student.student_number}</span>
                    </div>
                  </div>
                  <div className="finance-requests__details-grid">
                    <InfoBox
                      label="Transaction"
                      value={selectedTicket.transaction.transaction_code}
                    />
                    <InfoBox
                      label="Request Number"
                      value={
                        selectedTicket.document_request?.request_number ??
                        "Not a document request"
                      }
                    />
                    <InfoBox
                      label="Document Type"
                      value={
                        selectedTicket.document_request?.document_type ??
                        selectedTicket.transaction.transaction_name
                      }
                    />
                    <InfoBox
                      label="Academic Period"
                      value={formatAcademicPeriod(
                        selectedTicket.document_request,
                      )}
                    />
                    <InfoBox
                      label="Enrollment ID"
                      value={
                        selectedTicket.document_request?.enrollment_id
                          ? String(
                              selectedTicket.document_request.enrollment_id,
                            )
                          : "Not recorded"
                      }
                    />
                    <InfoBox
                      label="Copies"
                      value={
                        selectedTicket.document_request
                          ? String(selectedTicket.document_request.copies)
                          : "—"
                      }
                    />
                    <InfoBox
                      label="Amount Due"
                      value={formatMoney(selectedTicket.payment.amount_due)}
                    />
                    <InfoBox
                      label="Amount Paid"
                      value={formatMoney(selectedTicket.payment.amount_paid)}
                    />
                    <InfoBox
                      label="Receipt"
                      value={selectedTicket.payment.receipt_number || "—"}
                    />
                    <InfoBox
                      label="Payment Method"
                      value={selectedTicket.payment.payment_method || "—"}
                    />
                    <InfoBox
                      label="Paid At"
                      value={formatDate(selectedTicket.payment.paid_at)}
                    />
                    <InfoBox
                      label="Registrar Status"
                      value={selectedTicket.registrar.status}
                    />
                  </div>
                  {selectedAssessment && (
                    <div className="finance-requests__details-grid">
                      <InfoBox
                        label="Assessment Method"
                        value={
                          selectedAssessment.assessment_method === "AUTOMATIC"
                            ? "Automatic"
                            : selectedAssessment.assessment_method === "MANUAL"
                              ? "Manual"
                              : "Not assessed"
                        }
                      />
                      <InfoBox
                        label="Assessed Amount"
                        value={formatMoney(selectedAssessment.assessed_amount)}
                      />
                      <InfoBox
                        label="Last Attendance at PTC"
                        value={selectedAssessment.last_attendance_at_ptc || "—"}
                      />
                      <InfoBox
                        label="Assessment Officer"
                        value={
                          selectedAssessment.officer_name || "Not assigned"
                        }
                      />
                      <InfoBox
                        label="Officer Position"
                        value={selectedAssessment.officer_position || "—"}
                      />
                      <InfoBox
                        label="Assessed At"
                        value={formatDate(selectedAssessment.assessed_at)}
                      />
                      <InfoBox
                        label="Assessment Slip"
                        value={
                          selectedAssessment.can_print_assessment_slip === true
                            ? "Eligible for printing"
                            : "Unavailable"
                        }
                      />
                    </div>
                  )}
                  {selectedAssessment?.assessment_id && (
                    <section
                      className="finance-requests__slip-panel"
                      aria-label="Service assessment slip"
                    >
                      <div className="finance-requests__slip-toolbar">
                        <div>
                          <h3>Service Assessment Slip</h3>
                          <p>
                            View the saved assessment snapshot for this
                            transaction.
                          </p>
                        </div>
                        <div className="finance-requests__slip-actions">
                          <button
                            type="button"
                            className="finance-requests__button finance-requests__button--secondary"
                            disabled={
                              assessmentSlipLoading || assessmentSlipPrinting
                            }
                            onClick={() => void handleViewAssessmentSlip()}
                          >
                            {assessmentSlipLoading ? (
                              <Loader2
                                size={16}
                                className="finance-requests__spinner"
                                aria-hidden="true"
                              />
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
                              className="finance-requests__button finance-requests__button--primary"
                              disabled={
                                assessmentSlipPrinting || assessmentSlipLoading
                              }
                              onClick={() => void handlePrintAssessmentSlip()}
                            >
                              {assessmentSlipPrinting ? (
                                <Loader2
                                  size={16}
                                  className="finance-requests__spinner"
                                  aria-hidden="true"
                                />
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
                          className="finance-requests__slip-error"
                          role="alert"
                        >
                          {assessmentSlipError}
                        </p>
                      )}
                      {showAssessmentSlip && assessmentSlip && (
                        <div className="finance-requests__slip-preview">
                          <ServiceAssessmentSlip
                            data={assessmentSlip}
                            canView={true}
                          />
                        </div>
                      )}
                    </section>
                  )}
                  {selectedTicket.document_request?.purpose && (
                    <div className="finance-requests__purpose">
                      <span>Purpose</span>
                      <p>{selectedTicket.document_request.purpose}</p>
                    </div>
                  )}
                  {selectedTicket.document_request?.cancelled_at && (
                    <div className="finance-requests__message finance-requests__message--error">
                      This document request was cancelled
                      {selectedTicket.document_request.cancellation_reason
                        ? `: ${selectedTicket.document_request.cancellation_reason}`
                        : "."}
                    </div>
                  )}
                </section>
                <section className="finance-requests__panel">
                  <div className="finance-requests__payment-header">
                    <div className="finance-requests__payment-icon">
                      <CreditCard size={20} aria-hidden="true" />
                    </div>
                    <div>
                      <span className="finance-requests__section-kicker">
                        Cashier Action
                      </span>
                      <h2>Record Payment</h2>
                      <p>
                        Finance records payment only. Registrar processing
                        remains separate.
                      </p>
                    </div>
                  </div>
                  {selectedTicket.payment.payment_status === "Paid" ? (
                    <div className="finance-requests__paid-card">
                      <div className="finance-requests__paid-heading">
                        <CheckCircle2 size={20} aria-hidden="true" />
                        Payment Completed
                      </div>
                      <div className="finance-requests__details-grid">
                        <InfoBox
                          label="Amount Paid"
                          value={formatMoney(
                            selectedTicket.payment.amount_paid,
                          )}
                        />
                        <InfoBox
                          label="Payment Method"
                          value={selectedTicket.payment.payment_method || "—"}
                        />
                        <InfoBox
                          label="Receipt Number"
                          value={selectedTicket.payment.receipt_number || "—"}
                        />
                        <InfoBox
                          label="Paid At"
                          value={formatDate(selectedTicket.payment.paid_at)}
                        />
                        <InfoBox
                          label="Registrar Status"
                          value={selectedTicket.registrar.status}
                        />
                      </div>
                      {canRegister && (
                        <div className="finance-requests__payment-actions">
                          <button
                            type="button"
                            className="finance-requests__button finance-requests__button--secondary"
                            disabled={
                              registering ||
                              registeredTickets.has(selectedTicket.ticket_id)
                            }
                            onClick={() => void handleRegisterVerification()}
                          >
                            {registeredTickets.has(selectedTicket.ticket_id)
                              ? "Verification registered"
                              : registering
                                ? "Registering..."
                                : "Send for Registrar Verification"}
                          </button>
                        </div>
                      )}
                    </div>
                  ) : (
                    <form
                      onSubmit={handlePayment}
                      className="finance-requests__payment-form"
                    >
                      <FieldLabel label="Amount Due">
                        <input
                          type="number"
                          min="0.01"
                          step="0.01"
                          value={amountDue}
                          onChange={(event) => setAmountDue(event.target.value)}
                          disabled={
                            paying ||
                            paymentLocked ||
                            !isLegacyGrade(selectedTicket) ||
                            selectedTicket.payment.amount_due !== null
                          }
                          placeholder={
                            isLegacyGrade(selectedTicket)
                              ? "Enter official amount due"
                              : "Awaiting assessment"
                          }
                        />
                      </FieldLabel>
                      <FieldLabel label="Amount Paid">
                        <input
                          type="number"
                          min="0.01"
                          step="0.01"
                          value={amountPaid}
                          onChange={(event) =>
                            setAmountPaid(event.target.value)
                          }
                          disabled={paying || paymentLocked}
                          placeholder="Enter amount paid"
                        />
                      </FieldLabel>
                      <FieldLabel label="Payment Method">
                        <select
                          value={paymentMethod}
                          onChange={(event) =>
                            setPaymentMethod(
                              event.target.value as PaymentMethod,
                            )
                          }
                          disabled={paying || paymentLocked}
                        >
                          <option value="Cash">Cash</option>
                          <option value="GCash">GCash</option>
                          <option value="Bank">Bank</option>
                          <option value="Online">Online</option>
                        </select>
                      </FieldLabel>
                      <FieldLabel label="Receipt Number">
                        <input
                          type="text"
                          value={receiptNumber}
                          onChange={(event) =>
                            setReceiptNumber(event.target.value)
                          }
                          disabled={paying || paymentLocked}
                          placeholder="Official receipt number"
                          maxLength={50}
                        />
                      </FieldLabel>
                      <label className="finance-requests__field finance-requests__field--full">
                        <span>Finance Remarks</span>
                        <textarea
                          value={remarks}
                          onChange={(event) => setRemarks(event.target.value)}
                          disabled={paying || paymentLocked}
                          placeholder="Optional Finance remarks"
                          maxLength={500}
                          rows={3}
                        />
                      </label>
                      <div className="finance-requests__payment-actions">
                        <button
                          type="submit"
                          className="finance-requests__button finance-requests__button--primary finance-requests__button--pay"
                          disabled={
                            paying ||
                            paymentLocked ||
                            safePositiveMoney(amountPaid) === null ||
                            !receiptNumber.trim() ||
                            (selectedTicket.payment.amount_due !== null &&
                              Number(selectedTicket.payment.amount_due) !==
                                safePositiveMoney(amountPaid))
                          }
                        >
                          {paying ? (
                            <Loader2
                              size={17}
                              className="finance-requests__spinner"
                              aria-hidden="true"
                            />
                          ) : (
                            <WalletCards size={17} aria-hidden="true" />
                          )}
                          {paying ? "Processing..." : "Confirm Payment"}
                        </button>
                      </div>
                    </form>
                  )}
                  {paymentLocked &&
                    selectedTicket.payment.payment_status !== "Paid" && (
                      <div className="finance-requests__message finance-requests__message--warning">
                        {paymentBlock || "Payment is temporarily unavailable."}
                        {getDisplayStatus(selectedTicket, assessments) ===
                          "Pending Assessment" && (
                          <div className="finance-requests__payment-actions">
                            <button
                              type="button"
                              className="finance-requests__button finance-requests__button--secondary"
                              onClick={() =>
                                navigate("/finance/assessments/pending")
                              }
                            >
                              Open Pending Assessments
                            </button>
                          </div>
                        )}
                      </div>
                    )}
                </section>
              </div>
            </section>
          </div>
        )}
        {printSlip &&
          createPortal(
            <div className="ftr-slip-print-root">
              <ServiceAssessmentSlip data={printSlip} canView={true} />
            </div>,
            document.body,
          )}
      </main>
    </DashboardLayout>
  );
}

function SummaryCard({
  icon,
  label,
  value,
}: {
  icon: ReactNode;
  label: string;
  value: number;
}) {
  return (
    <article className="finance-requests__summary-card">
      <div className="finance-requests__summary-icon">{icon}</div>
      <div>
        <span>{label}</span>
        <strong>{value}</strong>
      </div>
    </article>
  );
}

function QueueInfo({ label, value }: { label: string; value: string }) {
  return (
    <div className="finance-requests__queue-info">
      <span>{label}</span>
      <strong>{value}</strong>
    </div>
  );
}

function InfoBox({ label, value }: { label: string; value: string }) {
  return (
    <div className="finance-requests__info-box">
      <span>{label}</span>
      <strong>{value}</strong>
    </div>
  );
}

function StatusPill({
  value,
  statusClass,
}: {
  value: string;
  statusClass: string;
}) {
  return (
    <span className={`finance-requests__status ${statusClass}`}>{value}</span>
  );
}

function FieldLabel({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <label className="finance-requests__field">
      <span>{label}</span>
      {children}
    </label>
  );
}
