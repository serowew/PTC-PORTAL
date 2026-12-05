import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { FormEvent, ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import {
  AlertCircle,
  CheckCircle2,
  CircleDollarSign,
  FileText,
  Loader2,
  Plus,
  ReceiptText,
  Save,
  Settings2,
  ShieldCheck,
} from "lucide-react";
import DashboardLayout from "../../components/Layout/DashboardLayout";
import { authService } from "../../services/auth.service";
import { api } from "../../services/api";
import "../../styles/FinanceTransactionTypes.css";

const TRANSACTION_TYPES_API = api.url("/api/finance/tickets/transaction-types");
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
  assessment_category: string | null;
  allow_student_request: boolean;
  auto_assess_enabled: boolean;
  assessment_method?: string | null;
  allow_manual_creation: boolean;
  allow_amount_override: boolean;
  default_amount: number | null;
  is_active: boolean;
  created_at: string | null;
  updated_at: string | null;
}

interface TransactionTypesResponse {
  success?: boolean;
  code?: string;
  message?: string;
  transaction_types?: FinanceTransactionType[];
}

interface CreateTransactionTypeResponse {
  success?: boolean;
  code?: string;
  message?: string;
  transaction_type?: FinanceTransactionType;
}

interface ConfigurationDraft {
  amount: string;
  automatic: boolean;
  override: boolean;
  studentRequest: boolean;
  manualCreation: boolean;
  active: boolean;
}

function validateAmount(value: string, required: boolean) {
  const cleaned = value.trim();
  if (!cleaned) {
    if (required) throw new Error("A positive default amount is required.");
    return null;
  }
  if (!/^\d{1,10}(\.\d{1,2})?$/.test(cleaned) || Number(cleaned) <= 0) {
    throw new Error(
      "Enter a positive amount with up to 10 whole digits and 2 decimal places.",
    );
  }
  return Number(cleaned).toFixed(2);
}

function supportsAssessment(item: FinanceTransactionType) {
  return (
    !item.requires_grade_reference &&
    (item.workflow_type === "FINANCE_ONLY" ||
      item.workflow_type === "DOCUMENT_REQUEST")
  );
}

function makeDraft(item: FinanceTransactionType): ConfigurationDraft {
  return {
    amount: item.default_amount == null ? "" : String(item.default_amount),
    automatic: item.auto_assess_enabled === true,
    override: item.allow_amount_override === true,
    studentRequest: item.allow_student_request === true,
    manualCreation: item.allow_manual_creation === true,
    active: item.is_active === true,
  };
}

function formatMoney(value: number | null | undefined) {
  if (value === null || value === undefined) {
    return "Not configured";
  }
  return new Intl.NumberFormat("en-PH", {
    style: "currency",
    currency: "PHP",
    minimumFractionDigits: 2,
  }).format(Number(value));
}

function getWorkflowLabel(workflowType: string) {
  if (workflowType === "FINANCE_ONLY") {
    return "Finance Only";
  }
  if (workflowType === "DOCUMENT_REQUEST") {
    return "Document Request";
  }
  if (workflowType === "INCOMPLETE_GRADE") {
    return "Incomplete Grade";
  }
  return workflowType
    .replaceAll("_", " ")
    .toLowerCase()
    .replace(/\b\w/g, (letter) => letter.toUpperCase());
}

export default function FinanceTransactionTypes() {
  const navigate = useNavigate();
  const session = authService.getSession();
  const token = authService.getToken();
  const role = session?.role ?? null;
  const isFinance = role === "Finance" && Boolean(token);
  const [transactionTypes, setTransactionTypes] = useState<
    FinanceTransactionType[]
  >([]);
  const [loading, setLoading] = useState(true);
  const [transactionCode, setTransactionCode] = useState("");
  const [transactionName, setTransactionName] = useState("");
  const [description, setDescription] = useState("");
  const [defaultAmount, setDefaultAmount] = useState("");
  const [allowAmountOverride, setAllowAmountOverride] = useState(true);
  const [creating, setCreating] = useState(false);
  const [allowStudentRequest, setAllowStudentRequest] = useState(false);
  const [autoAssess, setAutoAssess] = useState(false);
  const mutationLock = useRef(false);
  const [editingCode, setEditingCode] = useState<string | null>(null);
  const [draft, setDraft] = useState<ConfigurationDraft | null>(null);
  const [editError, setEditError] = useState("");
  const [savingAmount, setSavingAmount] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");
  const [successMessage, setSuccessMessage] = useState("");
  useEffect(() => {
    if (!isFinance) {
      navigate("/login", {
        replace: true,
      });
    }
  }, [isFinance, navigate]);
  const loadTransactionTypes = useCallback(
    async (showLoading = true) => {
      if (!isFinance) {
        return;
      }
      if (showLoading) {
        setLoading(true);
      }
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
        setTransactionTypes(
          Array.isArray(data.transaction_types) ? data.transaction_types : [],
        );
      } catch (error) {
        console.error("LOAD TRANSACTION TYPES ERROR:", error);
        setErrorMessage(
          error instanceof Error
            ? error.message
            : "Unable to load Finance transaction types.",
        );
      } finally {
        setLoading(false);
      }
    },
    [isFinance, navigate],
  );
  useEffect(() => {
    if (!isFinance) {
      return;
    }
    void loadTransactionTypes();
  }, [isFinance, loadTransactionTypes]);
  const summary = useMemo(() => {
    return {
      total: transactionTypes.length,
      active: transactionTypes.filter((item) => item.is_active).length,
      manual: transactionTypes.filter(
        (item) =>
          item.is_active &&
          item.workflow_type === "FINANCE_ONLY" &&
          item.allow_manual_creation,
      ).length,
      system_workflow: transactionTypes.filter(
        (item) => item.workflow_type !== "FINANCE_ONLY",
      ).length,
    };
  }, [transactionTypes]);
  const handleCreate = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (mutationLock.current || creating || savingAmount || editingCode) return;
    setErrorMessage("");
    setSuccessMessage("");
    const cleanedCode = transactionCode.trim();
    const cleanedName = transactionName.trim();
    const cleanedDescription = description.trim();
    if (!cleanedCode) {
      setErrorMessage("Transaction code is required.");
      return;
    }
    if (!cleanedName) {
      setErrorMessage("Transaction name is required.");
      return;
    }
    let parsedAmount: string | null;
    try {
      if (autoAssess && allowAmountOverride) {
        throw new Error("Automatic assessment requires a fixed amount.");
      }
      parsedAmount = validateAmount(
        defaultAmount,
        autoAssess || !allowAmountOverride,
      );
    } catch (error) {
      setErrorMessage(
        error instanceof Error ? error.message : "Invalid amount.",
      );
      return;
    }
    mutationLock.current = true;
    try {
      setCreating(true);
      const response = await authService.authFetch(TRANSACTION_TYPES_API, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify({
          transaction_code: cleanedCode,
          transaction_name: cleanedName,
          description: cleanedDescription || null,
          default_amount: parsedAmount,
          allow_amount_override: allowAmountOverride,
          assessment_category: "OTHERS",
          allow_student_request: allowStudentRequest,
          auto_assess_enabled: autoAssess,
        }),
      });
      if (response.status === 401) {
        authService.logout();
        navigate("/login", {
          replace: true,
        });
        return;
      }
      const data = (await response.json()) as CreateTransactionTypeResponse;
      if (!response.ok || !data.success) {
        throw new Error(
          data.message || "Unable to create Finance transaction type.",
        );
      }
      setSuccessMessage(
        data.message || "Finance transaction type created successfully.",
      );
      setTransactionCode("");
      setTransactionName("");
      setDescription("");
      setDefaultAmount("");
      setAllowAmountOverride(true);
      setAllowStudentRequest(false);
      setAutoAssess(false);
      await loadTransactionTypes(false);
    } catch (error) {
      console.error("CREATE TRANSACTION TYPE ERROR:", error);
      setErrorMessage(
        error instanceof Error
          ? error.message
          : "Unable to create Finance transaction type.",
      );
    } finally {
      mutationLock.current = false;
      setCreating(false);
    }
  };
  const beginAmountEdit = (item: FinanceTransactionType) => {
    if (mutationLock.current || creating || savingAmount) return;
    setEditingCode(item.transaction_code);
    setDraft(makeDraft(item));
    setEditError("");
    setErrorMessage("");
    setSuccessMessage("");
  };
  const updateDraft = (patch: Partial<ConfigurationDraft>) => {
    setDraft((current) => (current ? { ...current, ...patch } : null));
    setEditError("");
  };
  const cancelEdit = () => {
    if (mutationLock.current) return;
    setEditingCode(null);
    setDraft(null);
    setEditError("");
  };
  const saveAmount = async (item: FinanceTransactionType) => {
    if (
      mutationLock.current ||
      savingAmount ||
      creating ||
      !draft ||
      editingCode !== item.transaction_code
    )
      return;
    const assessmentSupported = supportsAssessment(item);
    let amount: string | null;
    try {
      if (assessmentSupported && draft.automatic && draft.override) {
        throw new Error("Automatic assessment requires a fixed amount.");
      }
      amount = validateAmount(
        draft.amount,
        !assessmentSupported || draft.automatic || !draft.override,
      );
    } catch (error) {
      setEditError(error instanceof Error ? error.message : "Invalid amount.");
      return;
    }
    const original = makeDraft(item);
    const payload: Record<string, string | boolean | null> = {};
    const oldAmount =
      item.default_amount == null
        ? null
        : Number(item.default_amount).toFixed(2);
    if (amount !== oldAmount || !assessmentSupported)
      payload.default_amount = amount;
    if (assessmentSupported) {
      if (draft.automatic !== original.automatic)
        payload.auto_assess_enabled = draft.automatic;
      if (draft.override !== original.override)
        payload.allow_amount_override = draft.override;
      if (draft.studentRequest !== original.studentRequest)
        payload.allow_student_request = draft.studentRequest;
      if (draft.active !== original.active) payload.is_active = draft.active;
      if (
        item.workflow_type === "FINANCE_ONLY" &&
        draft.manualCreation !== original.manualCreation
      ) {
        payload.allow_manual_creation = draft.manualCreation;
      }
    }
    if (!Object.keys(payload).length) {
      setEditError("No configuration changes to save.");
      return;
    }
    if (
      !window.confirm(
        assessmentSupported && original.active && !draft.active
          ? "Deactivate this transaction type for new requests? Existing assessments and payments are retained."
          : "Save this transaction configuration? Completed assessments and historical payments will not be changed.",
      )
    )
      return;
    mutationLock.current = true;
    try {
      setSavingAmount(true);
      setEditError("");
      setErrorMessage("");
      setSuccessMessage("");
      const response = await authService.authFetch(
        `${TRANSACTION_TYPES_API}/${encodeURIComponent(item.transaction_code)}/${assessmentSupported ? "configuration" : "amount"}`,
        {
          method: "PATCH",
          headers: {
            "Content-Type": "application/json",
            Accept: "application/json",
          },
          body: JSON.stringify(payload),
        },
      );
      if (response.status === 401) {
        authService.logout();
        navigate("/login", { replace: true });
        return;
      }
      if (response.status === 403) {
        navigate("/login", { replace: true });
        return;
      }
      const data = (await response.json()) as CreateTransactionTypeResponse;
      if (!response.ok || !data.success) {
        throw new Error(
          data.message || "Unable to save transaction configuration.",
        );
      }
      setSuccessMessage(
        data.message || "Transaction configuration updated successfully.",
      );
      setEditingCode(null);
      setDraft(null);
      await loadTransactionTypes(false);
    } catch (error) {
      setEditError(
        error instanceof Error
          ? error.message
          : "Unable to save configuration.",
      );
    } finally {
      mutationLock.current = false;
      setSavingAmount(false);
    }
  };
  if (!isFinance) {
    return null;
  }
  return (
    <DashboardLayout>
      <main className="finance-transaction-types">
        <section className="finance-transaction-types__hero">
          <div className="finance-transaction-types__hero-copy">
            <div className="finance-transaction-types__eyebrow">
              <span className="finance-transaction-types__eyebrow-icon">
                <Settings2 size={16} aria-hidden="true" />
              </span>
              <span>Finance Configuration</span>
            </div>
            <h1>Transaction Types</h1>
            <p>
              Configure reusable Finance transaction types and default amounts
              used when creating student Finance tickets.
            </p>
          </div>
        </section>
        <section
          className="finance-transaction-types__summary-grid"
          aria-label="Transaction type summary"
        >
          <SummaryCard
            label="Total Types"
            value={summary.total}
            icon={<ReceiptText size={20} />}
          />
          <SummaryCard
            label="Active Types"
            value={summary.active}
            icon={<CheckCircle2 size={20} />}
          />
          <SummaryCard
            label="Manual Finance Types"
            value={summary.manual}
            icon={<CircleDollarSign size={20} />}
          />
          <SummaryCard
            label="System Workflows"
            value={summary.system_workflow}
            icon={<ShieldCheck size={20} />}
          />
        </section>
        {errorMessage && (
          <section
            className="finance-transaction-types__message finance-transaction-types__message--error"
            role="alert"
          >
            <AlertCircle size={18} aria-hidden="true" />
            <span>{errorMessage}</span>
          </section>
        )}
        {successMessage && (
          <section
            className="finance-transaction-types__message finance-transaction-types__message--success"
            role="status"
          >
            <CheckCircle2 size={18} aria-hidden="true" />
            <span>{successMessage}</span>
          </section>
        )}
        <section className="finance-transaction-types__panel">
          <div className="finance-transaction-types__section-header">
            <div className="finance-transaction-types__section-icon">
              <Plus size={19} aria-hidden="true" />
            </div>
            <div>
              <span className="finance-transaction-types__section-kicker">
                Manual Finance Setup
              </span>
              <h2>Create Transaction Type</h2>
              <p>
                New transaction types are Finance-only, use the Others
                assessment category, and can be manually assigned to students.
              </p>
            </div>
          </div>
          <form
            onSubmit={handleCreate}
            className="finance-transaction-types__create-form"
          >
            <FieldLabel label="Transaction Code">
              <input
                value={transactionCode}
                onChange={(event) => setTransactionCode(event.target.value)}
                placeholder="Example: ID_REPLACEMENT"
                disabled={creating}
              />
            </FieldLabel>
            <FieldLabel label="Transaction Name">
              <input
                value={transactionName}
                onChange={(event) => setTransactionName(event.target.value)}
                placeholder="Example: ID Replacement"
                disabled={creating}
              />
            </FieldLabel>
            <FieldLabel label="Default Amount">
              <input
                type="text"
                inputMode="decimal"
                maxLength={13}
                value={defaultAmount}
                onChange={(event) => setDefaultAmount(event.target.value)}
                placeholder={
                  autoAssess || !allowAmountOverride ? "Required" : "Optional"
                }
                required={autoAssess || !allowAmountOverride}
                disabled={creating || savingAmount || editingCode !== null}
              />
            </FieldLabel>
            <label className="finance-transaction-types__checkbox-field">
              <input
                type="checkbox"
                checked={allowAmountOverride}
                onChange={(event) =>
                  setAllowAmountOverride(event.target.checked)
                }
                disabled={
                  creating || savingAmount || editingCode !== null || autoAssess
                }
              />
              <span>
                <strong>Allow amount override</strong>
                <small>
                  Finance can change the configured amount when assigning this
                  transaction.
                </small>
              </span>
            </label>
            <ConfigCheckbox
              label="Automatic assessment"
              hint="Use a fixed default amount without manual assessment."
              checked={autoAssess}
              disabled={creating || savingAmount || editingCode !== null}
              onChange={(checked) => {
                setAutoAssess(checked);
                if (checked) setAllowAmountOverride(false);
              }}
            />
            <ConfigCheckbox
              label="Allow student requests"
              hint="Show this type in the authorized Student request catalog."
              checked={allowStudentRequest}
              disabled={creating || savingAmount || editingCode !== null}
              onChange={setAllowStudentRequest}
            />
            <label className="finance-transaction-types__field finance-transaction-types__field--full">
              <span>Description</span>
              <textarea
                value={description}
                onChange={(event) => setDescription(event.target.value)}
                rows={3}
                maxLength={255}
                disabled={creating}
                placeholder="Optional description..."
              />
              <small>{description.length}/255 characters</small>
            </label>
            <div className="finance-transaction-types__create-actions">
              <button
                type="submit"
                className="finance-transaction-types__button finance-transaction-types__button--primary"
                disabled={
                  creating || savingAmount || editingCode !== null || loading
                }
              >
                {creating ? (
                  <>
                    <Loader2
                      size={17}
                      className="finance-transaction-types__spinner"
                      aria-hidden="true"
                    />
                    Creating...
                  </>
                ) : (
                  <>
                    <Plus size={17} aria-hidden="true" />
                    Create Type
                  </>
                )}
              </button>
            </div>
          </form>
        </section>
        <section className="finance-transaction-types__panel">
          <div className="finance-transaction-types__list-header">
            <div>
              <span className="finance-transaction-types__section-kicker">
                Finance Configuration
              </span>
              <h2>Configured Transaction Types</h2>
              <p>
                System workflows and Finance-created transaction types available
                in the portal.
              </p>
            </div>
          </div>
          {loading ? (
            <div className="finance-transaction-types__state">
              <Loader2
                size={24}
                className="finance-transaction-types__spinner"
                aria-hidden="true"
              />
              <strong>Loading transaction types...</strong>
              <span>Please wait while Finance configuration is loaded.</span>
            </div>
          ) : transactionTypes.length === 0 ? (
            <div className="finance-transaction-types__state finance-transaction-types__state--empty">
              <div className="finance-transaction-types__state-icon">
                <ReceiptText size={26} aria-hidden="true" />
              </div>
              <strong>No transaction types configured</strong>
              <span>
                {errorMessage
                  ? "Unable to retrieve transaction types."
                  : "Create a Finance transaction type above to get started."}
              </span>
              {errorMessage && (
                <button
                  type="button"
                  className="finance-transaction-types__button finance-transaction-types__button--secondary"
                  onClick={() => void loadTransactionTypes()}
                >
                  Try Again
                </button>
              )}
            </div>
          ) : (
            <div className="finance-transaction-types__list">
              {transactionTypes.map((item) => {
                const isEditing = editingCode === item.transaction_code;
                const isFinanceOnly = item.workflow_type === "FINANCE_ONLY";
                const assessmentSupported = supportsAssessment(item);
                return (
                  <article
                    key={item.transaction_type_id}
                    className="finance-transaction-types__card"
                  >
                    <div className="finance-transaction-types__card-main">
                      <div
                        className={`finance-transaction-types__type-icon ${
                          isFinanceOnly
                            ? "finance-transaction-types__type-icon--finance"
                            : "finance-transaction-types__type-icon--system"
                        }`}
                      >
                        {isFinanceOnly ? (
                          <CircleDollarSign size={20} aria-hidden="true" />
                        ) : (
                          <FileText size={20} aria-hidden="true" />
                        )}
                      </div>
                      <div className="finance-transaction-types__card-copy">
                        <div className="finance-transaction-types__card-title-row">
                          <strong>{item.transaction_name}</strong>
                          <span className="finance-transaction-types__code-badge">
                            {item.transaction_code}
                          </span>
                          <span
                            className={`finance-transaction-types__status-badge ${
                              item.is_active
                                ? "finance-transaction-types__status-badge--active"
                                : "finance-transaction-types__status-badge--inactive"
                            }`}
                          >
                            {item.is_active ? "Active" : "Inactive"}
                          </span>
                        </div>
                        <p>{item.description || "No description provided."}</p>
                        <div className="finance-transaction-types__badges">
                          <Badge>{getWorkflowLabel(item.workflow_type)}</Badge>
                          {item.allow_manual_creation && (
                            <Badge>Manual Creation</Badge>
                          )}
                          <Badge>
                            {item.allow_amount_override
                              ? "Amount Override Allowed"
                              : "Fixed Amount"}
                          </Badge>
                          {item.requires_grade_reference && (
                            <Badge>Grade Reference Required</Badge>
                          )}
                          {assessmentSupported && (
                            <>
                              <Badge>
                                {item.auto_assess_enabled
                                  ? "Automatic Assessment"
                                  : "Manual Assessment"}
                              </Badge>
                              <Badge>
                                {item.allow_student_request
                                  ? "Student Requests Enabled"
                                  : "Student Requests Disabled"}
                              </Badge>
                              <Badge>
                                Category:{" "}
                                {item.assessment_category
                                  ? getWorkflowLabel(item.assessment_category)
                                  : "Not configured"}
                              </Badge>
                            </>
                          )}
                        </div>
                      </div>
                    </div>
                    <div className="finance-transaction-types__amount-panel">
                      <span className="finance-transaction-types__amount-label">
                        Default Amount
                      </span>
                      <strong className="finance-transaction-types__amount-value">
                        {formatMoney(item.default_amount)}
                      </strong>
                      {(assessmentSupported || item.is_active) &&
                        !isEditing && (
                          <button
                            type="button"
                            className="finance-transaction-types__edit-amount"
                            disabled={
                              creating || savingAmount || editingCode !== null
                            }
                            onClick={() => beginAmountEdit(item)}
                          >
                            {assessmentSupported
                              ? "Edit Configuration"
                              : "Edit Amount"}
                          </button>
                        )}
                    </div>
                    {isEditing && draft && (
                      <section
                        className="finance-transaction-types__configuration"
                        aria-label={`Configuration for ${item.transaction_name}`}
                      >
                        <h3>
                          {assessmentSupported
                            ? "Assessment Configuration"
                            : "Default Amount"}
                        </h3>
                        <div className="finance-transaction-types__configuration-grid">
                          <FieldLabel
                            label={
                              assessmentSupported &&
                              !draft.automatic &&
                              draft.override
                                ? "Default / Reference Amount (Optional)"
                                : "Default Amount (Required)"
                            }
                          >
                            <input
                              type="text"
                              inputMode="decimal"
                              maxLength={13}
                              value={draft.amount}
                              onChange={(event) =>
                                updateDraft({ amount: event.target.value })
                              }
                              disabled={savingAmount}
                              autoFocus
                            />
                          </FieldLabel>
                          {assessmentSupported && (
                            <>
                              <ConfigCheckbox
                                label="Automatic assessment"
                                hint="Requires a fixed, positive default amount."
                                checked={draft.automatic}
                                disabled={savingAmount}
                                onChange={(checked) =>
                                  updateDraft({
                                    automatic: checked,
                                    ...(checked ? { override: false } : {}),
                                  })
                                }
                              />
                              <ConfigCheckbox
                                label="Allow amount override"
                                hint="Finance may determine the authorized amount for manual assessments."
                                checked={draft.override}
                                disabled={savingAmount || draft.automatic}
                                onChange={(checked) =>
                                  updateDraft({ override: checked })
                                }
                              />
                              <ConfigCheckbox
                                label="Allow student requests"
                                hint="Allow students to request this transaction when active."
                                checked={draft.studentRequest}
                                disabled={savingAmount}
                                onChange={(checked) =>
                                  updateDraft({ studentRequest: checked })
                                }
                              />
                              {isFinanceOnly && (
                                <ConfigCheckbox
                                  label="Allow Finance manual creation"
                                  hint="Allow Finance to assign this transaction directly to students."
                                  checked={draft.manualCreation}
                                  disabled={savingAmount}
                                  onChange={(checked) =>
                                    updateDraft({ manualCreation: checked })
                                  }
                                />
                              )}
                              <ConfigCheckbox
                                label="Active transaction type"
                                hint="Deactivation prevents new requests, not existing payments."
                                checked={draft.active}
                                disabled={savingAmount}
                                onChange={(checked) =>
                                  updateDraft({ active: checked })
                                }
                              />
                            </>
                          )}
                        </div>
                        <p className="finance-transaction-types__configuration-note">
                          {assessmentSupported
                            ? "Changes apply to new requests and current authorized pricing for assessments still pending. Completed assessments retain their saved amounts."
                            : "This separate workflow retains its existing default-amount controls."}
                        </p>
                        {editError && (
                          <div
                            className="finance-transaction-types__message finance-transaction-types__message--error"
                            role="alert"
                          >
                            <AlertCircle size={17} /> <span>{editError}</span>
                          </div>
                        )}
                        <div className="finance-transaction-types__configuration-actions">
                          <button
                            type="button"
                            className="finance-transaction-types__button finance-transaction-types__button--secondary"
                            disabled={savingAmount}
                            onClick={cancelEdit}
                          >
                            Cancel
                          </button>
                          <button
                            type="button"
                            className="finance-transaction-types__button finance-transaction-types__button--primary"
                            disabled={savingAmount}
                            onClick={() => void saveAmount(item)}
                          >
                            {savingAmount ? (
                              <Loader2
                                size={17}
                                className="finance-transaction-types__spinner"
                              />
                            ) : (
                              <Save size={17} />
                            )}
                            {savingAmount ? "Saving..." : "Save Changes"}
                          </button>
                        </div>
                      </section>
                    )}
                  </article>
                );
              })}
            </div>
          )}
        </section>
      </main>
    </DashboardLayout>
  );
}

function SummaryCard({
  label,
  value,
  icon,
}: {
  label: string;
  value: number;
  icon: ReactNode;
}) {
  return (
    <article className="finance-transaction-types__summary-card">
      <div>
        <span>{label}</span>
        <strong>{value}</strong>
      </div>
      <div className="finance-transaction-types__summary-icon">{icon}</div>
    </article>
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
    <label className="finance-transaction-types__field">
      <span>{label}</span>
      {children}
    </label>
  );
}

function Badge({ children }: { children: ReactNode }) {
  return <span className="finance-transaction-types__badge">{children}</span>;
}

function ConfigCheckbox({
  label,
  hint,
  checked,
  disabled,
  onChange,
}: {
  label: string;
  hint: string;
  checked: boolean;
  disabled: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <label className="finance-transaction-types__checkbox-field">
      <input
        type="checkbox"
        checked={checked}
        disabled={disabled}
        onChange={(event) => onChange(event.target.checked)}
      />
      <span>
        <strong>{label}</strong>
        <small>{hint}</small>
      </span>
    </label>
  );
}
