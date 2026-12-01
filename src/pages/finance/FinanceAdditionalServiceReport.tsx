import { useEffect, useState } from "react";
import {
  AlertCircle,
  Banknote,
  CircleDollarSign,
  Loader2,
  ReceiptText,
  Search,
  WalletCards,
} from "lucide-react";

import { authService } from "../../services/auth.service";
import { api } from "../../services/api";

const REPORT_API =
  "/api/finance/assessment/reports/additional-services";

interface ReportFilters {
  date_from: string;
  date_to: string;
  transaction_type_id: string;
  status: string;
  search: string;
}

interface TransactionType {
  transaction_type_id: number;
  transaction_code: string;
  transaction_name: string;
  is_active: boolean;
}

interface ServiceTransaction {
  ticket_id: number;
  ticket_number: string;
  student_id: number;
  student_number: string;
  student_name: string;

  transaction_type_id: number;
  transaction_code: string;
  transaction_name: string;

  amount_due: string | null;
  amount_paid: string;
  effective_paid: string;
  outstanding_balance: string | null;

  payment_method: string | null;
  payment_status: string;
  registrar_status: string;
  receipt_number: string | null;

  created_at: string;
  paid_at: string | null;

  unpriced_pending: boolean;
  requires_review: boolean;
}

interface AdditionalServiceReport {
  date_range: {
    date_from: string;
    date_to: string;
    date_basis: string;
  };

  filters: {
    transaction_type_id: number | null;
    status: string;
    search: string;
  };

  transaction_summary: {
    total_transactions: number;
    student_count: number;
    pending_count: number;
    paid_count: number;
    cancelled_count: number;
    refunded_count: number;
    outstanding_count: number;
    unpriced_pending_count: number;
  };

  financial_summary: {
    known_active_charges: string;
    effective_collections: string;
    known_outstanding_balance: string;
    outstanding_balance: string | null;
    cancelled_charge_amount: string;
    refunded_recorded_amount: string;
    balance_complete: boolean;
  };

  payment_method_summary: {
    payment_method: string;
    paid_transaction_count: number;
    total_paid: string;
  }[];

  transaction_type_summary: {
    transaction_type_id: number;
    transaction_code: string;
    transaction_name: string;
    transaction_count: number;
    paid_count: number;
    pending_count: number;
    total_paid: string;
    known_outstanding_balance: string;
    unresolved_balance_count: number;
  }[];

  available_transaction_types: TransactionType[];

  transactions: ServiceTransaction[];

  pagination: {
    page: number;
    page_size: number;
    total_records: number;
    total_pages: number;
    has_next_page: boolean;
    has_previous_page: boolean;
  };

  integrity: {
    review_required_count: number;
    unresolved_balance_count: number;
    requires_review: boolean;
  };

  tuition_payments_included: boolean;
  unifast_coverage_included: boolean;
  refund_disbursements_verified: boolean;
  generated_at: string;
  read_only: boolean;
}

const PAYMENT_STATUSES = [
  { value: "all", label: "All Payment Statuses" },
  { value: "Pending Payment", label: "Pending Payment" },
  { value: "Paid", label: "Paid" },
  { value: "Cancelled", label: "Cancelled" },
  { value: "Refunded", label: "Refunded" },
];

function getDefaultFilters(): ReportFilters {
  const year = new Intl.DateTimeFormat("en-PH", {
    year: "numeric",
    timeZone: "Asia/Manila",
  }).format(new Date());

  return {
    date_from: `${year}-01-01`,
    date_to: `${year}-12-31`,
    transaction_type_id: "",
    status: "all",
    search: "",
  };
}

function formatMoney(value: string | null | undefined) {
  if (
    typeof value !== "string" ||
    !/^-?\d+\.\d{2}$/.test(value)
  ) {
    return "—";
  }

  const [whole, decimal] = value.split(".");

  return `₱${whole.replace(
    /\B(?=(\d{3})+(?!\d))/g,
    ","
  )}.${decimal}`;
}

function getStatusClass(status: string) {
  switch (status) {
    case "Paid":
      return "approved";

    case "Cancelled":
      return "rejected";

    case "Refunded":
      return "returned";

    case "Pending Payment":
      return "pending";

    default:
      return "under-review";
  }
}

export default function FinanceAdditionalServiceReport() {
  const [filters, setFilters] =
    useState<ReportFilters>(getDefaultFilters);

  const [appliedFilters, setAppliedFilters] =
    useState<ReportFilters>(getDefaultFilters);

  const [transactionTypes, setTransactionTypes] =
    useState<TransactionType[]>([]);

  const [report, setReport] =
    useState<AdditionalServiceReport | null>(null);

  const [page, setPage] = useState(1);

  const [loading, setLoading] = useState(true);

  const [error, setError] = useState("");

  const [filterError, setFilterError] = useState("");

  const [retryCount, setRetryCount] = useState(0);

  // Load service transaction report
  useEffect(() => {
    const controller = new AbortController();

    const loadReport = async () => {
      setLoading(true);
      setError("");
      setReport(null);

      try {
        const params = new URLSearchParams({
          date_from: appliedFilters.date_from,
          date_to: appliedFilters.date_to,
          status: appliedFilters.status,
          search: appliedFilters.search,
          page: String(page),
        });

        if (appliedFilters.transaction_type_id) {
          params.set(
            "transaction_type_id",
            appliedFilters.transaction_type_id
          );
        }

        const response = await authService.authFetch(
          api.url(`${REPORT_API}?${params}`),
          {
            method: "GET",
            cache: "no-store",
            signal: controller.signal,
          }
        );

        const data = await response.json();

        if (controller.signal.aborted) {
          return;
        }

        if (!response.ok || !data.success) {
          throw new Error(
            data.message ||
              "Unable to load the additional service report."
          );
        }

        const result = data as AdditionalServiceReport;

        const expectedTypeId =
          appliedFilters.transaction_type_id
            ? Number(appliedFilters.transaction_type_id)
            : null;

        if (
          !result.transaction_summary ||
          !result.financial_summary ||
          !result.integrity ||
          !result.pagination ||
          !Array.isArray(result.transactions) ||
          !Array.isArray(result.available_transaction_types) ||
          !Array.isArray(result.payment_method_summary) ||
          !Array.isArray(result.transaction_type_summary) ||
          result.read_only !== true ||
          result.tuition_payments_included !== false ||
          result.unifast_coverage_included !== false ||
          result.pagination.page !== page ||
          result.date_range?.date_from !==
            appliedFilters.date_from ||
          result.date_range?.date_to !==
            appliedFilters.date_to ||
          result.filters?.status !== appliedFilters.status ||
          result.filters?.search !== appliedFilters.search ||
          result.filters?.transaction_type_id !== expectedTypeId
        ) {
          throw new Error(
            "The additional service report is incomplete."
          );
        }

        setTransactionTypes(
          result.available_transaction_types
        );

        setReport(result);

      } catch (error) {
        if (!controller.signal.aborted) {
          setError(
            error instanceof Error
              ? error.message
              : "Unable to load the service report."
          );
        }

      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      }
    };

    void loadReport();

    return () => controller.abort();

  }, [
    appliedFilters,
    page,
    retryCount,
  ]);

  function updateFilter(
    field: keyof ReportFilters,
    value: string
  ) {
    setFilterError("");

    setFilters((previous) => ({
      ...previous,
      [field]: value,
    }));
  }

  function applyFilters() {
    if (
      !filters.date_from ||
      !filters.date_to ||
      filters.date_from > filters.date_to
    ) {
      setFilterError(
        "Please select a valid reporting date range."
      );

      return;
    }

    setFilterError("");
    setError("");
    setReport(null);
    setLoading(true);
    setPage(1);

    setAppliedFilters({
      ...filters,
      search: filters.search.trim(),
    });
  }

  function clearFilters() {
    const defaults = getDefaultFilters();

    setFilters(defaults);
    setAppliedFilters(defaults);
    setFilterError("");
    setError("");
    setReport(null);
    setLoading(true);
    setPage(1);
  }

  function changePage(value: number) {
    if (
      !report ||
      value < 1 ||
      value > Math.max(
        1,
        report.pagination.total_pages
      ) ||
      value === page
    ) {
      return;
    }

    setReport(null);
    setError("");
    setLoading(true);
    setPage(value);
  }

  const financial = report?.financial_summary;
  const transactions = report?.transaction_summary;

  return (
    <div className="finance-tuition-report finance-service-report">

      {/* Report filters */}
      <section className="finance-reports__panel">
        <div className="finance-tuition-report__heading">
          <div>
            <h2>Additional Service Transactions</h2>

            <p>
              Review service payments, outstanding
              balances and transaction activity.
            </p>
          </div>
        </div>

        <form
          onSubmit={(event) => {
            event.preventDefault();
            applyFilters();
          }}
        >
          <div className="finance-tuition-report__filters finance-service-report__filters">

            <div>
              <label htmlFor="service-report-from">
                Date From
              </label>

              <input
                id="service-report-from"
                type="date"
                required
                value={filters.date_from}
                onChange={(event) =>
                  updateFilter(
                    "date_from",
                    event.target.value
                  )
                }
              />
            </div>

            <div>
              <label htmlFor="service-report-to">
                Date To
              </label>

              <input
                id="service-report-to"
                type="date"
                required
                min={filters.date_from}
                value={filters.date_to}
                onChange={(event) =>
                  updateFilter(
                    "date_to",
                    event.target.value
                  )
                }
              />
            </div>

            <div>
              <label htmlFor="service-report-type">
                Transaction Type
              </label>

              <select
                id="service-report-type"
                value={filters.transaction_type_id}
                onChange={(event) =>
                  updateFilter(
                    "transaction_type_id",
                    event.target.value
                  )
                }
              >
                <option value="">
                  All Transaction Types
                </option>

                {transactionTypes.map((type) => (
                  <option
                    key={type.transaction_type_id}
                    value={type.transaction_type_id}
                  >
                    {type.transaction_name}
                    {!type.is_active
                      ? " (Inactive)"
                      : ""}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="service-report-status">
                Payment Status
              </label>

              <select
                id="service-report-status"
                value={filters.status}
                onChange={(event) =>
                  updateFilter(
                    "status",
                    event.target.value
                  )
                }
              >
                {PAYMENT_STATUSES.map((status) => (
                  <option
                    key={status.value}
                    value={status.value}
                  >
                    {status.label}
                  </option>
                ))}
              </select>
            </div>

          </div>

          <div className="finance-balance-report__search">
            <div className="finance-balance-report__search-field">
              <Search size={17} aria-hidden="true" />

              <input
                type="search"
                maxLength={100}
                value={filters.search}
                aria-label="Search student or ticket"
                placeholder="Search student or ticket number..."
                onChange={(event) =>
                  updateFilter(
                    "search",
                    event.target.value
                  )
                }
              />
            </div>

            <button
              type="submit"
              className="finance-balance-report__primary"
              disabled={loading}
            >
              Apply Filters
            </button>

            <button
              type="button"
              className="finance-balance-report__secondary"
              disabled={loading}
              onClick={clearFilters}
            >
              Clear Filters
            </button>
          </div>

          {filterError && (
            <p
              className="finance-service-report__filter-error"
              role="alert"
            >
              {filterError}
            </p>
          )}
        </form>

        <p className="finance-service-report__date-note">
          Date filters are based on ticket creation dates.
          Payment statuses and balances reflect the current
          financial records.
        </p>
      </section>

      {/* Loading state */}
      {loading && (
        <section
          className="finance-reports__panel finance-reports__loading"
          role="status"
        >
          <Loader2
            size={24}
            className="finance-reports__spinner"
          />

          <strong>
            Loading additional service transactions...
          </strong>
        </section>
      )}

      {/* Error state */}
      {!loading && error && (
        <section
          className="finance-reports__panel finance-tuition-report__state"
          role="alert"
        >
          <AlertCircle size={26} />

          <p>{error}</p>

          <button
            type="button"
            onClick={() =>
              setRetryCount(
                (previous) => previous + 1
              )
            }
          >
            Try Again
          </button>
        </section>
      )}

      {!loading &&
        !error &&
        report &&
        financial &&
        transactions && (
          <>

            {/* Review warning */}
            {report.integrity.requires_review && (
              <div
                className="finance-tuition-report__warning"
                role="alert"
              >
                <AlertCircle size={20} />

                <div>
                  <strong>
                    Financial Review Required
                  </strong>

                  <p>
                    {report.integrity.review_required_count}
                    {" "}inconsistent records and{" "}
                    {report.integrity.unresolved_balance_count}
                    {" "}unresolved balances detected.
                  </p>
                </div>
              </div>
            )}

            {/* Financial summary */}
            <section className="finance-reports__summary-grid">
              {[
                {
                  label: "Total Transactions",
                  value: String(
                    transactions.total_transactions
                  ),
                  icon: ReceiptText,
                },
                {
                  label: "Known Active Charges",
                  value: formatMoney(
                    financial.known_active_charges
                  ),
                  icon: WalletCards,
                },
                {
                  label: "Effective Collections",
                  value: formatMoney(
                    financial.effective_collections
                  ),
                  icon: Banknote,
                },
                {
                  label: "Outstanding Balance",
                  value: financial.balance_complete
                    ? formatMoney(
                        financial.outstanding_balance
                      )
                    : "Review Required",
                  icon: CircleDollarSign,
                },
              ].map((item, index) => {
                const Icon = item.icon;

                return (
                  <article
                    key={item.label}
                    className="finance-reports__summary-card"
                  >
                    <div>
                      <span>{item.label}</span>
                      <strong>{item.value}</strong>
                    </div>

                    <div
                      className={
                        `finance-reports__summary-icon ` +
                        `finance-unifast-icon-${index}`
                      }
                    >
                      <Icon size={20} />
                    </div>
                  </article>
                );
              })}
            </section>

            {/* Transaction distribution */}
            <section className="finance-reports__panel">
              <div className="finance-tuition-report__heading">
                <div>
                  <h2>Transaction Distribution</h2>

                  <p>
                    Payment status of all matching service tickets.
                  </p>
                </div>
              </div>

              <div className="finance-unifast-report__status-grid finance-service-report__status-grid">
                {[
                  {
                    label: "Pending Payment",
                    value: transactions.pending_count,
                    status: "Pending Payment",
                  },
                  {
                    label: "Paid",
                    value: transactions.paid_count,
                    status: "Paid",
                  },
                  {
                    label: "Cancelled",
                    value: transactions.cancelled_count,
                    status: "Cancelled",
                  },
                  {
                    label: "Refunded",
                    value: transactions.refunded_count,
                    status: "Refunded",
                  },
                ].map((item) => (
                  <div
                    key={item.label}
                    className={
                      "finance-unifast-report__status-card " +
                      getStatusClass(item.status)
                    }
                  >
                    <span>{item.label}</span>
                    <strong>{item.value}</strong>
                  </div>
                ))}
              </div>
            </section>

            {/* Financial reconciliation */}
            <section className="finance-reports__panel">
              <div className="finance-tuition-report__heading">
                <div>
                  <h2>Service Financial Reconciliation</h2>

                  <p>
                    Collections and outstanding service charges.
                  </p>
                </div>
              </div>

              <div className="finance-tuition-report__reconciliation">

                <div className="finance-tuition-report__breakdown">
                  <h3>Financial Summary</h3>

                  {[
                    [
                      "Known active charges",
                      formatMoney(
                        financial.known_active_charges
                      ),
                    ],
                    [
                      "Effective collections",
                      formatMoney(
                        financial.effective_collections
                      ),
                    ],
                    [
                      "Known outstanding balance",
                      formatMoney(
                        financial.known_outstanding_balance
                      ),
                    ],
                    [
                      "Total outstanding balance",
                      financial.balance_complete
                        ? formatMoney(
                            financial.outstanding_balance
                          )
                        : "Unresolved",
                    ],
                    [
                      "Cancelled charges",
                      formatMoney(
                        financial.cancelled_charge_amount
                      ),
                    ],
                    [
                      "Refunded recorded amount",
                      formatMoney(
                        financial.refunded_recorded_amount
                      ),
                    ],
                  ].map(([label, value]) => (
                    <div
                      key={label}
                      className="finance-tuition-report__line"
                    >
                      <span>{label}</span>
                      <strong>{value}</strong>
                    </div>
                  ))}
                </div>

                <div className="finance-tuition-report__breakdown">
                  <h3>Transaction Information</h3>

                  {[
                    ["Students", transactions.student_count],
                    [
                      "Outstanding transactions",
                      transactions.outstanding_count,
                    ],
                    [
                      "Unpriced pending transactions",
                      transactions.unpriced_pending_count,
                    ],
                    [
                      "Unresolved balances",
                      report.integrity.unresolved_balance_count,
                    ],
                    [
                      "Records requiring review",
                      report.integrity.review_required_count,
                    ],
                  ].map(([label, value]) => (
                    <div
                      key={label}
                      className="finance-tuition-report__line"
                    >
                      <span>{label}</span>
                      <strong>{value}</strong>
                    </div>
                  ))}
                </div>

              </div>
            </section>

            {/* Transaction records */}
            <section className="finance-reports__panel">
              <div className="finance-tuition-report__heading">
                <div>
                  <h2>Service Transaction Records</h2>

                  <p>
                    {report.pagination.total_records}
                    {" "}matching transactions
                    {" · "}
                    {report.date_range.date_from}
                    {" to "}
                    {report.date_range.date_to}
                  </p>
                </div>
              </div>

              {report.transactions.length === 0 ? (
                <div className="finance-tuition-report__state finance-unifast-report__empty">
                  <ReceiptText size={28} />

                  <strong>
                    {report.pagination.total_records > 0
                      ? "No Records on This Page"
                      : "No Matching Transactions"}
                  </strong>

                  <p>
                    No service transactions match the
                    current page and filters.
                  </p>
                </div>
              ) : (
                <div className="finance-unifast-report__table-wrap">
                  <table className="finance-unifast-report__table finance-service-report__table">
                    <thead>
                      <tr>
                        <th>Ticket / Date</th>
                        <th>Student</th>
                        <th>Transaction</th>
                        <th>Amount Due</th>
                        <th>Effective Paid</th>
                        <th>Balance</th>
                        <th>Payment Status</th>
                        <th>Receipt Number</th>
                      </tr>
                    </thead>

                    <tbody>
                      {report.transactions.map((item) => (
                        <tr key={item.ticket_id}>
                          <td>
                            <strong>
                              {item.ticket_number}
                            </strong>

                            <small>{item.created_at}</small>
                          </td>

                          <td>
                            <strong>
                              {item.student_name}
                            </strong>

                            <small>
                              {item.student_number}
                            </small>
                          </td>

                          <td>
                            {item.transaction_name}
                          </td>

                          <td>
                            {item.amount_due === null
                              ? "Unpriced"
                              : formatMoney(item.amount_due)}
                          </td>

                          <td>
                            {formatMoney(
                              item.effective_paid
                            )}
                          </td>

                          <td>
                            {item.outstanding_balance === null
                              ? "Unresolved"
                              : formatMoney(
                                  item.outstanding_balance
                                )}
                          </td>

                          <td>
                            <span
                              className={
                                "finance-unifast-report__badge " +
                                getStatusClass(item.payment_status)
                              }
                            >
                              {item.payment_status}
                            </span>

                            {item.requires_review && (
                              <small className="finance-balance-report__review">
                                Review required
                              </small>
                            )}
                          </td>

                          <td>
                            {item.receipt_number || "—"}

                            {item.payment_method && (
                              <small>
                                {item.payment_method}
                              </small>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              {(report.pagination.total_records > 0 ||
                page > 1) && (
                <div className="finance-unifast-report__pagination">
                  <span>
                    Page {page} of{" "}
                    {Math.max(
                      1,
                      report.pagination.total_pages
                    )}
                  </span>

                  <div>
                    <button
                      type="button"
                      disabled={page <= 1}
                      onClick={() =>
                        changePage(page - 1)
                      }
                    >
                      Previous
                    </button>

                    <button
                      type="button"
                      disabled={
                        !report.pagination.has_next_page
                      }
                      onClick={() =>
                        changePage(page + 1)
                      }
                    >
                      Next
                    </button>
                  </div>
                </div>
              )}
            </section>

            {/* Service type breakdown */}
            <section className="finance-reports__panel">
              <div className="finance-tuition-report__heading">
                <div>
                  <h2>Collections by Service Type</h2>

                  <p>
                    Financial totals for each matching
                    transaction type.
                  </p>
                </div>
              </div>

              {report.transaction_type_summary.length === 0 ? (
                <div className="finance-tuition-report__state">
                  <p>No service type records available.</p>
                </div>
              ) : (
                <div className="finance-unifast-report__table-wrap">
                  <table className="finance-unifast-report__table finance-service-report__types">
                    <thead>
                      <tr>
                        <th>Transaction Type</th>
                        <th>Total</th>
                        <th>Paid</th>
                        <th>Pending</th>
                        <th>Collections</th>
                        <th>Known Balance</th>
                        <th>Unresolved</th>
                      </tr>
                    </thead>

                    <tbody>
                      {report.transaction_type_summary.map(
                        (item) => (
                          <tr key={item.transaction_type_id}>
                            <td>
                              <strong>
                                {item.transaction_name}
                              </strong>
                            </td>

                            <td>{item.transaction_count}</td>
                            <td>{item.paid_count}</td>
                            <td>{item.pending_count}</td>

                            <td>
                              {formatMoney(item.total_paid)}
                            </td>

                            <td>
                              {formatMoney(
                                item.known_outstanding_balance
                              )}
                            </td>

                            <td>
                              {item.unresolved_balance_count}
                            </td>
                          </tr>
                        )
                      )}
                    </tbody>
                  </table>
                </div>
              )}
            </section>

            {/* Payment method breakdown */}
            <section className="finance-reports__panel">
              <div className="finance-tuition-report__heading">
                <div>
                  <h2>Collections by Payment Method</h2>

                  <p>
                    Effective recorded payments grouped
                    by payment method.
                  </p>
                </div>
              </div>

              <div className="finance-tuition-report__breakdown">
                {report.payment_method_summary.map(
                  (method) => (
                    <div
                      key={method.payment_method}
                      className="finance-tuition-report__line"
                    >
                      <span>
                        {method.payment_method}
                        {" · "}
                        {method.paid_transaction_count}
                        {" "}paid transactions
                      </span>

                      <strong>
                        {formatMoney(method.total_paid)}
                      </strong>
                    </div>
                  )
                )}
              </div>
            </section>

            {/* Report information */}
            <section className="finance-reports__panel finance-tuition-report__information">
              <AlertCircle size={20} />

              <div>
                <strong>Report Information</strong>

                <p>
                  This report includes additional service
                  transactions only. Tuition payments and
                  UniFAST coverage are excluded.
                  Cancelled and refunded transactions do
                  not contribute to effective collections.
                </p>

                <p>
                  Refunded recorded amounts do not represent
                  independently verified refund disbursements.
                  Unresolved balances require Finance review.
                </p>

                <small>
                  All financial totals reflect the applied
                  filters before pagination.
                </small>
              </div>
            </section>

          </>
        )}

    </div>
  );
}