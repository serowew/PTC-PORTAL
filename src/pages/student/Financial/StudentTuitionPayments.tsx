import { useEffect, useRef, useState } from "react";
import { AlertCircle, FileText, Printer, ReceiptText } from "lucide-react";

import { authService } from "../../../services/auth.service";
import { apiUrl } from "../../../services/api";

interface TuitionPayment {
  payment_id: number;
  receipt_number: string;
  amount_paid: string;
  effective_amount: string;
  payment_method: string;
  payment_date: string;
  payment_status: "Posted" | "Reversed";
  is_reversed: boolean;
  reversed_at: string | null;

  balance_at_posting: {
    previous_balance: string;
    total_paid_at_posting: string;
    balance_after_payment: string;
  };

  receipt_available: boolean;
  valid_as_active_payment: boolean;
}

interface PaymentHistoryData {
  success: boolean;
  message?: string;
  billing_id: number;

  assessment: {
    total_due: string;
    billing_status: string;
  };

  payment_summary: {
    recorded_payment_count: number;
    active_payment_count: number;
    reversed_payment_count: number;
    total_recorded_payments: string;
    total_reversed_payments: string;
    total_paid: string;
    remaining_balance: string;
  };

  payments: TuitionPayment[];
  read_only: boolean;
}

interface PaymentReceiptData {
  success: boolean;
  message?: string;
  billing_id: number;
  payment_id: number;

  student: {
    student_id: number;
    student_number: string;
    first_name: string | null;
    middle_name: string | null;
    last_name: string | null;
  };

  academic_period: {
    academic_year: string;
    semester_name: string;
  };

  receipt_number: string;
  payment_date: string;
  payment_method: string;

  financial_summary: {
    original_assessment: string;
    previous_total_paid: string;
    previous_balance: string;
    amount_paid: string;
    total_paid_at_posting: string;
    balance_after_payment: string;
    billing_status_at_posting: string;
  };

  current_financial_information: {
    total_paid: string;
    remaining_balance: string;
    billing_status: string;
  };

  payment_status: "Posted" | "Reversed";
  is_reversed: boolean;
  reversed_at: string | null;
  receipt_data_ready: boolean;
  valid_as_active_payment: boolean;
  existing_receipt: boolean;
  new_receipt_generated: boolean;
  notice: string;
  read_only: boolean;
}

interface StudentTuitionPaymentsProps {
  billingId: number;
}

function formatMoney(value: string) {
  if (typeof value !== "string" || !value.trim()) {
    return "—";
  }

  const amount = Number(value);

  return Number.isFinite(amount)
    ? new Intl.NumberFormat("en-PH", {
        style: "currency",
        currency: "PHP",
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      }).format(amount)
    : "—";
}

function getStudentName(student: PaymentReceiptData["student"]) {
  return [student.first_name, student.middle_name, student.last_name]
    .filter(Boolean)
    .join(" ");
}

function getReceiptDetails(receipt: PaymentReceiptData): [string, string][] {
  return [
    ["Receipt Number", receipt.receipt_number],
    ["Payment Date", receipt.payment_date],
    [
      "Student Name",
      getStudentName(receipt.student) || receipt.student.student_number,
    ],
    ["Student Number", receipt.student.student_number],
    ["Academic Year", receipt.academic_period.academic_year],
    ["Semester", receipt.academic_period.semester_name],
    ["Payment Method", receipt.payment_method],
    ["Payment Status", receipt.payment_status],
  ];
}

function getReceiptAmounts(receipt: PaymentReceiptData): [string, string][] {
  const financial = receipt.financial_summary;

  return [
    ["Original assessment", formatMoney(financial.original_assessment)],
    ["Previous total paid", formatMoney(financial.previous_total_paid)],
    ["Previous balance", formatMoney(financial.previous_balance)],
    ["Amount paid", formatMoney(financial.amount_paid)],
    ["Total paid at posting", formatMoney(financial.total_paid_at_posting)],
    ["Balance after payment", formatMoney(financial.balance_after_payment)],
  ];
}

async function loadPaymentReceipt(
  billingId: number,
  paymentId: number,
  signal?: AbortSignal,
): Promise<PaymentReceiptData> {
  const response = await authService.authFetch(
    apiUrl(
      `/api/student/tuition/records/${billingId}/payments/${paymentId}/receipt`,
    ),
    {
      method: "GET",
      cache: "no-store",
      signal,
    },
  );

  const data = (await response.json()) as PaymentReceiptData;

  if (!response.ok || !data.success) {
    throw new Error(data.message || "Unable to load your payment receipt.");
  }

  if (
    data.billing_id !== billingId ||
    data.payment_id !== paymentId ||
    data.read_only !== true ||
    !data.financial_summary ||
    !data.current_financial_information ||
    !data.student ||
    !data.academic_period
  ) {
    throw new Error("The payment receipt information is incomplete.");
  }

  return data;
}

export default function StudentTuitionPayments({
  billingId,
}: StudentTuitionPaymentsProps) {
  const [history, setHistory] = useState<PaymentHistoryData | null>(null);

  const [historyLoading, setHistoryLoading] = useState(true);

  const [historyError, setHistoryError] = useState("");

  const [historyRetry, setHistoryRetry] = useState(0);

  const [selectedPaymentId, setSelectedPaymentId] = useState<number | null>(
    null,
  );

  const [receipt, setReceipt] = useState<PaymentReceiptData | null>(null);

  const [receiptLoading, setReceiptLoading] = useState(false);

  const [receiptError, setReceiptError] = useState("");

  const [receiptRetry, setReceiptRetry] = useState(0);

  const [printing, setPrinting] = useState(false);

  const [printError, setPrintError] = useState("");

  const printRequestRef = useRef<{
    controller: AbortController;
    popup: Window;
  } | null>(null);

  // Load payment history
  useEffect(() => {
    const controller = new AbortController();

    const loadHistory = async () => {
      setHistoryLoading(true);
      setHistoryError("");
      setHistory(null);

      try {
        const response = await authService.authFetch(
          apiUrl(`/api/student/tuition/records/${billingId}/payments`),
          {
            method: "GET",
            cache: "no-store",
            signal: controller.signal,
          },
        );

        const data = (await response.json()) as PaymentHistoryData;

        if (controller.signal.aborted) {
          return;
        }

        if (!response.ok || !data.success) {
          throw new Error(
            data.message || "Unable to load your payment history.",
          );
        }

        if (
          data.billing_id !== billingId ||
          !data.payment_summary ||
          !Array.isArray(data.payments) ||
          data.read_only !== true
        ) {
          throw new Error("Your payment history is incomplete.");
        }

        setHistory(data);
      } catch (error) {
        if (controller.signal.aborted) {
          return;
        }

        setHistoryError(
          error instanceof Error
            ? error.message
            : "Unable to load payment history.",
        );
      } finally {
        if (!controller.signal.aborted) {
          setHistoryLoading(false);
        }
      }
    };

    void loadHistory();

    return () => controller.abort();
  }, [billingId, historyRetry]);

  // Load selected receipt
  useEffect(() => {
    if (selectedPaymentId === null) {
      return;
    }

    const controller = new AbortController();

    const loadReceipt = async () => {
      setReceiptLoading(true);
      setReceiptError("");
      setPrintError("");
      setReceipt(null);

      try {
        const data = await loadPaymentReceipt(
          billingId,
          selectedPaymentId,
          controller.signal,
        );

        if (!controller.signal.aborted) {
          setReceipt(data);
        }
      } catch (error) {
        if (controller.signal.aborted) {
          return;
        }

        setReceiptError(
          error instanceof Error
            ? error.message
            : "Unable to load payment receipt.",
        );
      } finally {
        if (!controller.signal.aborted) {
          setReceiptLoading(false);
        }
      }
    };

    void loadReceipt();

    return () => controller.abort();
  }, [billingId, selectedPaymentId, receiptRetry]);

  // Cancel unfinished print requests
  useEffect(() => {
    return () => {
      const pending = printRequestRef.current;

      if (pending) {
        pending.controller.abort();
        pending.popup.close();
        printRequestRef.current = null;
      }
    };
  }, [billingId]);

  function openReceipt(paymentId: number) {
    if (printing) {
      return;
    }

    if (selectedPaymentId === paymentId) {
      return;
    }

    setReceipt(null);
    setReceiptError("");
    setPrintError("");
    setReceiptLoading(true);
    setSelectedPaymentId(paymentId);
  }

  function closeReceipt() {
    setSelectedPaymentId(null);
    setReceipt(null);
    setReceiptError("");
    setPrintError("");
    setReceiptLoading(false);
  }

  // Print an active payment record
  async function printReceipt() {
    if (
      !receipt ||
      receipt.is_reversed ||
      receipt.receipt_data_ready !== true ||
      receipt.valid_as_active_payment !== true ||
      receipt.billing_id !== billingId ||
      receipt.payment_id !== selectedPaymentId ||
      printRequestRef.current
    ) {
      return;
    }

    setPrintError("");

    const popup = window.open("", "_blank", "width=850,height=750");

    if (!popup) {
      setPrintError("Please allow pop-ups to print your payment record.");

      return;
    }

    popup.opener = null;
    popup.document.body.textContent = "Verifying payment record...";

    const controller = new AbortController();

    printRequestRef.current = {
      controller,
      popup,
    };

    setPrinting(true);

    try {
      // Recheck payment status before printing
      const fresh = await loadPaymentReceipt(
        billingId,
        receipt.payment_id,
        controller.signal,
      );

      if (controller.signal.aborted) {
        popup.close();
        return;
      }

      setReceipt(fresh);

      if (
        fresh.is_reversed ||
        fresh.payment_status !== "Posted" ||
        fresh.receipt_data_ready !== true ||
        fresh.valid_as_active_payment !== true
      ) {
        setHistoryRetry((previous) => previous + 1);

        throw new Error("This payment is no longer eligible for printing.");
      }

      if (popup.closed) {
        return;
      }

      const doc = popup.document;

      doc.title = `Tuition Payment - ${fresh.receipt_number}`;

      const style = doc.createElement("style");

      style.textContent = `
        @page {
          size: A4 portrait;
          margin: 18mm;
        }

        * {
          box-sizing: border-box;
        }

        body {
          margin: 0;
          padding: 15px;
          background: #ffffff;
          color: #192d24;
          font-family: Arial, sans-serif;
          font-size: 11pt;
          line-height: 1.5;
        }

        main {
          max-width: 680px;
          margin: auto;
        }

        header {
          text-align: center;
          border-bottom: 2px solid #07512f;
          padding-bottom: 15px;
          margin-bottom: 18px;
        }

        h1 {
          font-size: 17pt;
          margin: 0;
        }

        h2 {
          font-size: 14pt;
          margin: 12px 0 0;
        }

        h3 {
          font-size: 12pt;
          margin: 20px 0 8px;
        }

        p {
          margin: 4px 0;
        }

        .line {
          display: flex;
          justify-content: space-between;
          gap: 18px;
          padding: 7px 0;
          border-bottom: 1px solid #dce5df;
          break-inside: avoid;
        }

        .line strong {
          text-align: right;
          overflow-wrap: anywhere;
        }

        .total {
          font-size: 13pt;
          border-top: 2px solid #07512f;
          margin-top: 8px;
        }

        footer {
          margin-top: 22px;
          padding-top: 12px;
          border-top: 1px solid #cbd6ce;
          color: #526158;
          font-size: 10pt;
        }
      `;

      doc.head.appendChild(style);

      const paper = doc.createElement("main");
      const header = doc.createElement("header");

      function appendText(parent: HTMLElement, tag: string, value: string) {
        const element = doc.createElement(tag);

        element.textContent = value;
        parent.appendChild(element);

        return element;
      }

      function appendLine(label: string, value: string, isTotal = false) {
        const row = doc.createElement("div");

        row.className = isTotal ? "line total" : "line";

        appendText(row, "span", label);
        appendText(row, "strong", value);

        paper.appendChild(row);
      }

      appendText(header, "h1", "PATEROS TECHNOLOGICAL COLLEGE");

      appendText(header, "p", "Finance Office");

      appendText(header, "h2", "TUITION PAYMENT RECEIPT RECORD");

      paper.appendChild(header);

      getReceiptDetails(fresh).forEach(([label, value]) =>
        appendLine(label, value),
      );

      appendText(paper, "h3", "Financial Information at Posting");

      getReceiptAmounts(fresh).forEach(([label, value]) =>
        appendLine(label, value, label === "Balance after payment"),
      );

      appendText(paper, "h3", "Current Financial Information");

      appendLine(
        "Current total paid",
        formatMoney(fresh.current_financial_information.total_paid),
      );

      appendLine(
        "Current remaining balance",
        formatMoney(fresh.current_financial_information.remaining_balance),
      );

      const footer = doc.createElement("footer");

      appendText(footer, "p", fresh.notice);

      appendText(
        footer,
        "p",
        "This portal-generated copy is a payment record, not a newly issued official receipt.",
      );

      paper.appendChild(footer);

      doc.body.replaceChildren(paper);

      popup.focus();
      popup.print();
    } catch (error) {
      popup.close();

      if (!controller.signal.aborted) {
        setPrintError(
          error instanceof Error
            ? error.message
            : "Unable to print payment record.",
        );
      }
    } finally {
      if (printRequestRef.current?.controller === controller) {
        printRequestRef.current = null;
      }

      if (!controller.signal.aborted) {
        setPrinting(false);
      }
    }
  }

  const summary = history?.payment_summary;

  const canPrint =
    receipt !== null &&
    receipt.payment_id === selectedPaymentId &&
    receipt.billing_id === billingId &&
    receipt.payment_status === "Posted" &&
    !receipt.is_reversed &&
    receipt.receipt_data_ready === true &&
    receipt.valid_as_active_payment === true;

  return (
    <section className="student-tuition__panel student-payments">
      {/* Header */}
      <div className="student-payments__header">
        <div>
          <h2>Tuition Payment History</h2>

          <p>Review your recorded tuition payments and receipt information.</p>
        </div>

        <ReceiptText size={23} />
      </div>

      {historyLoading && (
        <div className="student-slip__state" role="status">
          <div className="student-tuition__spinner" />
          <p>Loading payment history...</p>
        </div>
      )}

      {!historyLoading && historyError && (
        <div className="student-slip__state" role="alert">
          <AlertCircle size={26} />

          <p>{historyError}</p>

          <button
            type="button"
            className="student-tuition__primary"
            onClick={() => setHistoryRetry((previous) => previous + 1)}
          >
            Try Again
          </button>
        </div>
      )}

      {!historyLoading && history && summary && (
        <>
          {/* Payment summary */}
          <div className="student-payments__summary">
            <div>
              <span>Recorded Payments</span>

              <strong>{summary.recorded_payment_count}</strong>
            </div>

            <div>
              <span>Effective Payments</span>

              <strong>{formatMoney(summary.total_paid)}</strong>
            </div>

            <div>
              <span>Reversed Amount</span>

              <strong>{formatMoney(summary.total_reversed_payments)}</strong>
            </div>

            <div>
              <span>Remaining Balance</span>

              <strong>{formatMoney(summary.remaining_balance)}</strong>
            </div>
          </div>

          {history.payments.length === 0 ? (
            <div className="student-slip__state">
              <ReceiptText size={30} />

              <strong>No Recorded Payments</strong>

              <p>There are no tuition payment records for this semester.</p>
            </div>
          ) : (
            <div className="student-tuition__table-wrap">
              <table className="student-payments__table">
                <thead>
                  <tr>
                    <th>Receipt Number</th>
                    <th>Payment Date</th>
                    <th>Method</th>
                    <th>Amount</th>
                    <th>Status</th>
                    <th>Action</th>
                  </tr>
                </thead>

                <tbody>
                  {history.payments.map((payment) => (
                    <tr
                      key={payment.payment_id}
                      className={payment.is_reversed ? "is-reversed" : ""}
                    >
                      <td>
                        <strong>{payment.receipt_number}</strong>
                      </td>

                      <td>{payment.payment_date}</td>

                      <td>{payment.payment_method}</td>

                      <td>{formatMoney(payment.amount_paid)}</td>

                      <td>
                        <span
                          className={
                            "student-payments__status " +
                            (payment.is_reversed ? "reversed" : "posted")
                          }
                        >
                          {payment.payment_status}
                        </span>
                      </td>

                      <td>
                        <button
                          type="button"
                          className="student-payments__view"
                          disabled={!payment.receipt_available || printing}
                          onClick={() => openReceipt(payment.payment_id)}
                        >
                          <FileText size={14} />

                          {payment.is_reversed ? "View Record" : "View Receipt"}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {summary.reversed_payment_count > 0 && (
            <div className="student-payments__notice">
              <AlertCircle size={17} />

              <span>
                Reversed payments are retained for reference but are excluded
                from your effective tuition payments.
              </span>
            </div>
          )}
        </>
      )}

      {/* Receipt preview */}
      {selectedPaymentId !== null && (
        <div className="student-payments__preview">
          <div className="student-payments__preview-header">
            <h3>Payment Receipt Record</h3>

            <button
              type="button"
              className="student-slip__secondary"
              disabled={printing}
              onClick={closeReceipt}
            >
              Close Preview
            </button>
          </div>

          {receiptLoading && (
            <div className="student-slip__state" role="status">
              <div className="student-tuition__spinner" />
              <p>Loading payment receipt...</p>
            </div>
          )}

          {!receiptLoading && receiptError && (
            <div className="student-slip__state" role="alert">
              <AlertCircle size={26} />

              <p>{receiptError}</p>

              <button
                type="button"
                className="student-tuition__primary"
                onClick={() => setReceiptRetry((previous) => previous + 1)}
              >
                Try Again
              </button>
            </div>
          )}

          {!receiptLoading && receipt && (
            <>
              {canPrint && (
                <div className="student-slip__actions">
                  <button
                    type="button"
                    className="student-tuition__primary"
                    disabled={printing}
                    onClick={() => void printReceipt()}
                  >
                    <Printer size={16} />

                    {printing ? "Verifying Payment..." : "Print Payment Record"}
                  </button>
                </div>
              )}

              {printError && (
                <p className="student-slip__print-error" role="alert">
                  {printError}
                </p>
              )}

              <div className="student-slip__paper student-payment-paper">
                <header className="student-slip__paper-heading">
                  <h2>PATEROS TECHNOLOGICAL COLLEGE</h2>

                  <p>Finance Office</p>

                  <h3>TUITION PAYMENT RECEIPT RECORD</h3>
                </header>

                {receipt.is_reversed && (
                  <div className="student-payment-paper__reversed">
                    <strong>REVERSED PAYMENT</strong>

                    <p>Not valid as proof of an active payment.</p>

                    {receipt.reversed_at && (
                      <small>Reversed on {receipt.reversed_at}</small>
                    )}
                  </div>
                )}

                <div className="student-slip__details">
                  {getReceiptDetails(receipt).map(([label, value]) => (
                    <div key={label}>
                      <span>{label}</span>
                      <strong>{value}</strong>
                    </div>
                  ))}
                </div>

                <div className="student-payment-paper__amount">
                  <span>Recorded Payment Amount</span>

                  <strong>
                    {formatMoney(receipt.financial_summary.amount_paid)}
                  </strong>
                </div>

                <h4>Financial Information at Posting</h4>

                <div className="student-slip__totals">
                  {getReceiptAmounts(receipt).map(([label, amount]) => (
                    <div
                      key={label}
                      className={
                        label === "Balance after payment"
                          ? "student-slip__balance"
                          : ""
                      }
                    >
                      <span>{label}</span>
                      <strong>{amount}</strong>
                    </div>
                  ))}
                </div>

                <div className="student-payment-paper__current">
                  <h4>Current Financial Information</h4>

                  <div>
                    <span>Current total paid</span>

                    <strong>
                      {formatMoney(
                        receipt.current_financial_information.total_paid,
                      )}
                    </strong>
                  </div>

                  <div>
                    <span>Current remaining balance</span>

                    <strong>
                      {formatMoney(
                        receipt.current_financial_information.remaining_balance,
                      )}
                    </strong>
                  </div>

                  <div>
                    <span>Billing status</span>

                    <strong>
                      {receipt.current_financial_information.billing_status}
                    </strong>
                  </div>
                </div>

                <footer className="student-slip__paper-notice">
                  {receipt.notice}

                  <p>
                    This portal-generated copy is a payment record, not a newly
                    issued official receipt.
                  </p>
                </footer>
              </div>
            </>
          )}
        </div>
      )}
    </section>
  );
}
