import { useRef, useState } from "react";
import type { FormEvent } from "react";

import {
  AlertCircle,
  CheckCircle2,
  ClipboardList,
  Loader2,
  Plus,
} from "lucide-react";

import { authService } from "../../../services/auth.service";
import { apiUrl } from "../../../services/api";

import "../../../styles/StudentAssessmentRequest.css";

const ASSESSMENT_API = apiUrl("/api/student/assessments");

const TRANSACTION_TYPES_API = apiUrl(
  "/api/student/assessments/transaction-types",
);

interface AssessmentTransactionType {
  transaction_type_id: number;
  transaction_code: string;
  transaction_name: string;
  description?: string | null;
  workflow_type: string;
  default_amount?: number | string | null;
  assessed_amount?: number | string | null;
  assessment_method?: "AUTOMATIC" | "MANUAL";
  auto_assess_enabled?: boolean | number;
}

interface TransactionTypesResponse {
  success?: boolean;
  message?: string;
  data?: {
    transaction_types?: AssessmentTransactionType[];
  };
}

interface AssessmentResponse {
  success?: boolean;
  code?: string;
  message?: string;
}

interface StudentAssessmentRequestProps {
  onCreated: () => void | Promise<void>;
}

function formatMoney(value: number | string) {
  return new Intl.NumberFormat("en-PH", {
    style: "currency",
    currency: "PHP",
    minimumFractionDigits: 2,
  }).format(Number(value));
}

export default function StudentAssessmentRequest({
  onCreated,
}: StudentAssessmentRequestProps) {
  const [isOpen, setIsOpen] = useState(false);

  const [transactionTypes, setTransactionTypes] = useState<
    AssessmentTransactionType[]
  >([]);

  const [selectedTypeId, setSelectedTypeId] = useState("");

  const [paymentDescription, setPaymentDescription] = useState("");

  const [lastAttendance, setLastAttendance] = useState("");

  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const [errorMessage, setErrorMessage] = useState("");

  const [successMessage, setSuccessMessage] = useState("");

  const submissionLock = useRef(false);

  const selectedType = transactionTypes.find(
    (item) => String(item.transaction_type_id) === selectedTypeId,
  );

  const requiresDescription = selectedType?.transaction_code === "OTHERS";

  const isAutomatic =
    selectedType?.assessment_method === "AUTOMATIC" ||
    Number(selectedType?.auto_assess_enabled) === 1;

  const configuredAmount =
    selectedType?.assessed_amount ?? selectedType?.default_amount ?? null;

  const hasValidAutomaticAmount =
    configuredAmount !== null &&
    Number.isFinite(Number(configuredAmount)) &&
    Number(configuredAmount) > 0;

  const canSubmit =
    !loading &&
    !submitting &&
    Boolean(selectedType) &&
    Boolean(lastAttendance.trim()) &&
    (!requiresDescription || Boolean(paymentDescription.trim())) &&
    (!isAutomatic || hasValidAutomaticAmount);

  // Load authorized transaction types

  async function loadTransactionTypes() {
    setLoading(true);
    setErrorMessage("");
    setTransactionTypes([]);

    try {
      const response = await authService.authFetch(TRANSACTION_TYPES_API, {
        method: "GET",
        headers: {
          Accept: "application/json",
        },
      });

      const data = (await response.json()) as TransactionTypesResponse;

      if (!response.ok || !data.success) {
        throw new Error(
          data.message || "Unable to load assessment transaction types.",
        );
      }

      if (!Array.isArray(data.data?.transaction_types)) {
        throw new Error("The assessment transaction list is unavailable.");
      }

      const availableTypes = data.data.transaction_types.filter(
        (item) => item.workflow_type === "FINANCE_ONLY",
      );

      setTransactionTypes(availableTypes);
    } catch (error) {
      setErrorMessage(
        error instanceof Error
          ? error.message
          : "Unable to load transaction types.",
      );
    } finally {
      setLoading(false);
    }
  }

  // Open assessment request

  async function openRequest() {
    setSelectedTypeId("");
    setPaymentDescription("");
    setLastAttendance("");
    setErrorMessage("");
    setSuccessMessage("");

    setIsOpen(true);

    await loadTransactionTypes();
  }

  // Close assessment request

  function closeRequest() {
    if (submissionLock.current) return;

    setIsOpen(false);
    setSelectedTypeId("");
    setPaymentDescription("");
    setLastAttendance("");
    setErrorMessage("");
  }

  // Submit assessment request

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (submissionLock.current || !canSubmit || !selectedType) {
      return;
    }

    submissionLock.current = true;

    setSubmitting(true);
    setErrorMessage("");
    setSuccessMessage("");

    const payload = {
      transaction_type_id: selectedType.transaction_type_id,

      last_attendance_at_ptc: lastAttendance.trim(),

      ...(requiresDescription
        ? {
            payment_description: paymentDescription.trim(),
          }
        : {}),
    };

    let created = false;

    try {
      const response = await authService.authFetch(ASSESSMENT_API, {
        method: "POST",

        headers: {
          Accept: "application/json",
          "Content-Type": "application/json",
        },

        body: JSON.stringify(payload),
      });

      const data = (await response.json()) as AssessmentResponse;

      if (!response.ok || !data.success) {
        throw new Error(data.message || "Unable to submit assessment request.");
      }

      created = true;

      setSuccessMessage(
        data.message || "Your assessment request was submitted successfully.",
      );

      setIsOpen(false);
      setSelectedTypeId("");
      setPaymentDescription("");
      setLastAttendance("");
    } catch (error) {
      setErrorMessage(
        error instanceof Error
          ? error.message
          : "Unable to submit assessment request.",
      );
    } finally {
      submissionLock.current = false;
      setSubmitting(false);
    }

    if (created) {
      try {
        await onCreated();
      } catch {
        setSuccessMessage(
          "Your assessment was created, but the transaction history could not be reloaded.",
        );
      }
    }
  }

  return (
    <section className="student-assessment-request">
      <div className="student-assessment-request__heading">
        <div className="student-assessment-request__heading-copy">
          <div className="student-assessment-request__icon">
            <ClipboardList size={21} />
          </div>

          <div>
            <h2>Request Assessment</h2>

            <p>Submit a request for other school transactions and services.</p>
          </div>
        </div>

        {!isOpen && (
          <button
            type="button"
            className="student-assessment-request__primary"
            onClick={() => void openRequest()}
          >
            <Plus size={17} />
            Request Assessment
          </button>
        )}
      </div>

      {successMessage && (
        <div className="student-assessment-request__success" role="status">
          <CheckCircle2 size={19} />

          <span>{successMessage}</span>
        </div>
      )}

      {isOpen && (
        <form
          className="student-assessment-request__form"
          onSubmit={handleSubmit}
        >
          {errorMessage && (
            <div className="student-assessment-request__error" role="alert">
              <AlertCircle size={19} />

              <span>{errorMessage}</span>
            </div>
          )}

          {loading ? (
            <div className="student-assessment-request__loading">
              <Loader2
                size={21}
                className="student-assessment-request__spinner"
              />
              Loading available transactions...
            </div>
          ) : (
            <>
              <div className="student-assessment-request__field">
                <label htmlFor="assessment-transaction-type">
                  Transaction Type
                  <span> *</span>
                </label>

                <select
                  id="assessment-transaction-type"
                  value={selectedTypeId}
                  disabled={submitting}
                  required
                  onChange={(event) => {
                    setSelectedTypeId(event.target.value);

                    setPaymentDescription("");
                    setErrorMessage("");
                  }}
                >
                  <option value="">Select transaction type</option>

                  {transactionTypes.map((item) => (
                    <option
                      key={item.transaction_type_id}
                      value={item.transaction_type_id}
                    >
                      {item.transaction_name}
                    </option>
                  ))}
                </select>

                {selectedType?.description && (
                  <small>{selectedType.description}</small>
                )}

                {!transactionTypes.length && (
                  <small>
                    No available assessment transactions at this time.
                  </small>
                )}

                {!transactionTypes.length && errorMessage && (
                  <button
                    type="button"
                    className="student-assessment-request__secondary"
                    onClick={() => void loadTransactionTypes()}
                  >
                    Try Again
                  </button>
                )}
              </div>

              {requiresDescription && (
                <div className="student-assessment-request__field">
                  <label htmlFor="assessment-payment-description">
                    Payment Description
                    <span> *</span>
                  </label>

                  <textarea
                    id="assessment-payment-description"
                    value={paymentDescription}
                    disabled={submitting}
                    onChange={(event) =>
                      setPaymentDescription(event.target.value)
                    }
                    placeholder="Describe the transaction you are requesting."
                    maxLength={150}
                    rows={3}
                    required
                  />

                  <small>{paymentDescription.length}/150 characters</small>
                </div>
              )}

              <div className="student-assessment-request__field">
                <label htmlFor="assessment-last-attendance">
                  Last Attendance at PTC
                  <span> *</span>
                </label>

                <input
                  id="assessment-last-attendance"
                  type="text"
                  value={lastAttendance}
                  disabled={submitting}
                  onChange={(event) => setLastAttendance(event.target.value)}
                  placeholder="Enter academic year and semester"
                  maxLength={100}
                  required
                />

                <small>Example: A.Y. 2026-2027, First Semester</small>
              </div>

              {selectedType && (
                <div className="student-assessment-request__preview">
                  <span>Assessment Method</span>

                  <strong>
                    {isAutomatic ? "Automatic Assessment" : "Manual Assessment"}
                  </strong>

                  {isAutomatic ? (
                    <>
                      <div className="student-assessment-request__amount">
                        {hasValidAutomaticAmount
                          ? formatMoney(Number(configuredAmount))
                          : "Amount unavailable"}
                      </div>

                      <p>
                        The final assessed amount will be confirmed by the
                        system.
                      </p>
                    </>
                  ) : (
                    <p>
                      Finance will review your request and determine the
                      authorized assessment amount before payment.
                    </p>
                  )}
                </div>
              )}
            </>
          )}

          <div className="student-assessment-request__actions">
            <button
              type="button"
              className="student-assessment-request__secondary"
              disabled={submitting || loading}
              onClick={closeRequest}
            >
              Cancel
            </button>

            <button
              type="submit"
              className="student-assessment-request__primary"
              disabled={!canSubmit}
            >
              {submitting ? (
                <>
                  <Loader2
                    size={17}
                    className="student-assessment-request__spinner"
                  />
                  Submitting...
                </>
              ) : (
                "Submit Request"
              )}
            </button>
          </div>
        </form>
      )}
    </section>
  );
}
