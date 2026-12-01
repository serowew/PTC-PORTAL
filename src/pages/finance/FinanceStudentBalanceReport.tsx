import { useEffect, useState } from "react";
import {
  AlertCircle,
  Banknote,
  CircleDollarSign,
  GraduationCap,
  Loader2,
  Search,
  Users,
} from "lucide-react";

import { authService } from "../../services/auth.service";
import { api } from "../../services/api";
import FinanceReportExportActions from "./FinanceReportExportActions";

const REPORT_API = "/api/finance/assessment/reports";

interface AcademicYear {
  academic_year_id: number;
  academic_year: string;
  is_current: boolean;
}

interface Semester {
  semester_id: number;
  semester_name: string;
}

interface ReportPeriods {
  academic_years: AcademicYear[];
  semesters: Semester[];
  current_academic_year_id: number | null;
}

interface StudentBalance {
  billing_id: number;
  student_id: number;
  student_number: string;
  student_name: string;
  billing_date: string | null;
  billing_status: string;
  financial_standing: string;

  gross_assessment: string;
  unifast_amount: string;
  scholarship_amount: string;
  discount_amount: string;
  total_due: string;

  recorded_payment_count: number;
  active_payment_count: number;
  reversed_payment_count: number;

  total_recorded_payments: string;
  total_reversed_payments: string;
  total_paid: string;
  remaining_balance: string;
  overpayment_amount: string;

  status_mismatch: boolean;
  requires_review: boolean;
}

interface PaymentMethodSummary {
  payment_method: string;
  recorded_payment_count: number;
  active_payment_count: number;
  reversed_payment_count: number;
  total_recorded_payments: string;
  total_reversed_payments: string;
  total_paid: string;
}

interface StudentBalanceReport {
  academic_period: {
    academic_year_id: number;
    academic_year: string;
    semester_id: number;
    semester_name: string;
  };

  filters: {
    status: string;
    search: string;
  };

  assessment_summary: {
    assessed_student_count: number;
    outstanding_count: number;
    overpaid_count: number;
  };

  financial_summary: {
    gross_assessment: string;
    unifast_coverage: string;
    scholarship_deductions: string;
    other_discounts: string;
    net_assessment: string;
    total_recorded_payments: string;
    total_reversed_payments: string;
    total_paid: string;
    remaining_balance: string;
    overpayment_amount: string;
  };

  payment_method_summary: PaymentMethodSummary[];

  students: StudentBalance[];

  pagination: {
    page: number;
    page_size: number;
    total_records: number;
    total_pages: number;
    has_next_page: boolean;
    has_previous_page: boolean;
  };

  integrity: {
    status_mismatch_count: number;
    overpaid_count: number;
    requires_review: boolean;
  };

  read_only: boolean;
}

const STATUS_OPTIONS = [
  { value: "all", label: "All Financial Standings" },
  { value: "outstanding", label: "Outstanding Balance" },
  { value: "unpaid", label: "Unpaid" },
  { value: "partially_paid", label: "Partially Paid" },
  { value: "paid", label: "Paid" },
  { value: "fully_covered", label: "Fully Covered" },
  { value: "no_amount_due", label: "No Amount Due" },
  { value: "overpaid", label: "Overpaid" },
];

function formatMoney(value: string | null | undefined) {
  if (typeof value !== "string" || !/^-?\d+\.\d{2}$/.test(value)) {
    return "—";
  }

  const [whole, decimal] = value.split(".");

  return `₱${whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",")}.${decimal}`;
}

function getStandingClass(standing: string) {
  switch (standing) {
    case "Paid":
    case "Fully Covered":
    case "No Amount Due":
      return "approved";

    case "Partially Paid":
      return "pending";

    case "Unpaid":
    case "Overpaid":
      return "rejected";

    default:
      return "under-review";
  }
}

async function fetchReport<T>(
  endpoint: string,
  signal: AbortSignal,
): Promise<T> {
  const response = await authService.authFetch(
    api.url(`${REPORT_API}${endpoint}`),
    {
      method: "GET",
      cache: "no-store",
      signal,
    },
  );

  const data = await response.json();

  if (!response.ok || !data.success) {
    throw new Error(data.message || "Unable to load the financial report.");
  }

  return data as T;
}

export default function FinanceStudentBalanceReport() {
  const [years, setYears] = useState<AcademicYear[]>([]);

  const [semesters, setSemesters] = useState<Semester[]>([]);

  const [academicYearId, setAcademicYearId] = useState("");

  const [semesterId, setSemesterId] = useState("");

  const [status, setStatus] = useState("all");

  const [searchInput, setSearchInput] = useState("");

  const [search, setSearch] = useState("");

  const [page, setPage] = useState(1);

  const [periodsLoading, setPeriodsLoading] = useState(true);

  const [periodsError, setPeriodsError] = useState("");

  const [periodsRetry, setPeriodsRetry] = useState(0);

  const [report, setReport] = useState<StudentBalanceReport | null>(null);

  const [loading, setLoading] = useState(false);

  const [error, setError] = useState("");

  const [retryCount, setRetryCount] = useState(0);

  // Load academic periods
  useEffect(() => {
    const controller = new AbortController();

    const loadPeriods = async () => {
      setPeriodsLoading(true);
      setPeriodsError("");

      try {
        const data = await fetchReport<ReportPeriods>(
          "/periods",
          controller.signal,
        );

        if (controller.signal.aborted) {
          return;
        }

        if (
          !Array.isArray(data.academic_years) ||
          !Array.isArray(data.semesters)
        ) {
          throw new Error("The reporting periods are incomplete.");
        }

        setYears(data.academic_years);
        setSemesters(data.semesters);

        setAcademicYearId(
          data.current_academic_year_id !== null
            ? String(data.current_academic_year_id)
            : "",
        );

        setSemesterId(
          data.semesters.some((item) => item.semester_id === 1) ? "1" : "",
        );

        setPage(1);
      } catch (error) {
        if (!controller.signal.aborted) {
          setPeriodsError(
            error instanceof Error
              ? error.message
              : "Unable to load reporting periods.",
          );
        }
      } finally {
        if (!controller.signal.aborted) {
          setPeriodsLoading(false);
        }
      }
    };

    void loadPeriods();

    return () => controller.abort();
  }, [periodsRetry]);

  // Load student financial report
  useEffect(() => {
    if (periodsLoading || periodsError || !academicYearId || !semesterId) {
      return;
    }

    const controller = new AbortController();

    const loadReport = async () => {
      setLoading(true);
      setError("");
      setReport(null);

      try {
        const params = new URLSearchParams({
          academic_year_id: academicYearId,
          semester_id: semesterId,
          status,
          search,
          page: String(page),
        });

        const data = await fetchReport<StudentBalanceReport>(
          `/student-balances?${params}`,
          controller.signal,
        );

        if (controller.signal.aborted) {
          return;
        }

        if (
          !data.assessment_summary ||
          !data.financial_summary ||
          !data.pagination ||
          !data.integrity ||
          !Array.isArray(data.students) ||
          !Array.isArray(data.payment_method_summary) ||
          data.read_only !== true ||
          data.pagination.page !== page ||
          Number(data.academic_period?.academic_year_id) !==
            Number(academicYearId) ||
          Number(data.academic_period?.semester_id) !== Number(semesterId) ||
          data.filters?.status !== status ||
          data.filters?.search !== search
        ) {
          throw new Error("The student balance report is incomplete.");
        }

        setReport(data);
      } catch (error) {
        if (!controller.signal.aborted) {
          setError(
            error instanceof Error
              ? error.message
              : "Unable to load student balances.",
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
    academicYearId,
    semesterId,
    status,
    search,
    page,
    retryCount,
    periodsLoading,
    periodsError,
  ]);

  function resetReport() {
    setReport(null);
    setError("");
    setPage(1);
  }

  function changeYear(value: string) {
    if (value === academicYearId) return;

    resetReport();
    setAcademicYearId(value);
  }

  function changeSemester(value: string) {
    if (value === semesterId) return;

    resetReport();
    setSemesterId(value);
  }

  function changeStatus(value: string) {
    if (value === status) return;

    resetReport();
    setStatus(value);
  }

  function applySearch() {
    const value = searchInput.trim();

    if (value === search && page === 1) {
      return;
    }

    resetReport();
    setSearch(value);
  }

  function clearFilters() {
    setSearchInput("");

    if (status === "all" && search === "" && page === 1) {
      return;
    }

    resetReport();
    setStatus("all");
    setSearch("");
  }

  function changePage(value: number) {
    if (value < 1 || value === page) {
      return;
    }

    setReport(null);
    setError("");
    setPage(value);
  }

  const financial = report?.financial_summary;
  const assessments = report?.assessment_summary;

  const ready =
    !periodsLoading && !periodsError && Boolean(academicYearId && semesterId);

  return (
    <div className="finance-tuition-report finance-balance-report">
      {/* Report filters */}
      <section className="finance-reports__panel">
        <div className="finance-tuition-report__heading">
          <div>
            <h2>Student Balances and Collections</h2>

            <p>
              Monitor tuition settlement, outstanding balances and recorded
              student payments.
            </p>
          </div>
        </div>

        <div className="finance-tuition-report__filters">
          <div>
            <label htmlFor="balance-report-year">Academic Year</label>

            <select
              id="balance-report-year"
              value={academicYearId}
              disabled={periodsLoading}
              onChange={(event) => changeYear(event.target.value)}
            >
              <option value="" disabled>
                Select academic year
              </option>

              {years.map((year) => (
                <option
                  key={year.academic_year_id}
                  value={year.academic_year_id}
                >
                  {year.academic_year}
                  {year.is_current ? " (Current)" : ""}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="balance-report-semester">Semester</label>

            <select
              id="balance-report-semester"
              value={semesterId}
              disabled={periodsLoading}
              onChange={(event) => changeSemester(event.target.value)}
            >
              <option value="" disabled>
                Select semester
              </option>

              {semesters.map((semester) => (
                <option key={semester.semester_id} value={semester.semester_id}>
                  {semester.semester_name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="balance-report-status">Financial Standing</label>

            <select
              id="balance-report-status"
              value={status}
              disabled={!ready}
              onChange={(event) => changeStatus(event.target.value)}
            >
              {STATUS_OPTIONS.map((item) => (
                <option key={item.value} value={item.value}>
                  {item.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        <form
          className="finance-balance-report__search"
          onSubmit={(event) => {
            event.preventDefault();
            applySearch();
          }}
        >
          <div className="finance-balance-report__search-field">
            <Search size={17} aria-hidden="true" />

            <input
              type="search"
              value={searchInput}
              maxLength={100}
              disabled={!ready}
              aria-label="Search student number or name"
              placeholder="Search student number or name..."
              onChange={(event) => setSearchInput(event.target.value)}
            />
          </div>

          <button
            type="submit"
            className="finance-balance-report__primary"
            disabled={!ready}
          >
            Search
          </button>

          <button
            type="button"
            className="finance-balance-report__secondary"
            disabled={!ready}
            onClick={clearFilters}
          >
            Clear Filters
          </button>
        </form>
      </section>

      {/* Loading */}
      {(periodsLoading || loading) && (
        <section
          className="finance-reports__panel finance-reports__loading"
          role="status"
        >
          <Loader2 size={24} className="finance-reports__spinner" />

          <strong>Loading student balances...</strong>
        </section>
      )}

      {/* Errors */}
      {!periodsLoading && !loading && (periodsError || error) && (
        <section
          className="finance-reports__panel finance-tuition-report__state"
          role="alert"
        >
          <AlertCircle size={27} />

          <p>{periodsError || error}</p>

          <button
            type="button"
            onClick={() => {
              if (periodsError) {
                setPeriodsRetry((previous) => previous + 1);
              } else {
                setRetryCount((previous) => previous + 1);
              }
            }}
          >
            Try Again
          </button>
        </section>
      )}

      {!periodsLoading && !periodsError && !loading && !error && !ready && (
        <section className="finance-reports__panel finance-tuition-report__state">
          <GraduationCap size={28} />

          <strong>Select an Academic Period</strong>

          <p>Choose an academic year and semester to generate the report.</p>
        </section>
      )}

      {ready && !loading && !error && report && financial && assessments && (
        <>
          {/* Financial review */}
          {report.integrity.requires_review && (
            <div className="finance-tuition-report__warning" role="alert">
              <AlertCircle size={20} />

              <div>
                <strong>Financial Review Required</strong>

                <p>
                  Status inconsistencies:{" "}
                  {report.integrity.status_mismatch_count}
                  {" · "}
                  Overpaid assessments: {report.integrity.overpaid_count}
                </p>
              </div>
            </div>
          )}

          <FinanceReportExportActions
            key={JSON.stringify([
              report.academic_period.academic_year_id,
              report.academic_period.semester_id,
              report.filters.status,
              report.filters.search,
            ])}
            kind="student-balances"
            params={{
              academic_year_id: String(report.academic_period.academic_year_id),
              semester_id: String(report.academic_period.semester_id),
              status: report.filters.status,
              search: report.filters.search,
            }}
          />
          {/* Summary cards */}
          <section className="finance-reports__summary-grid">
            {[
              {
                label: "Matching Students",
                value: String(assessments.assessed_student_count),
                icon: Users,
              },
              {
                label: "Net Assessment",
                value: formatMoney(financial.net_assessment),
                icon: GraduationCap,
              },
              {
                label: "Effective Collections",
                value: formatMoney(financial.total_paid),
                icon: Banknote,
              },
              {
                label: "Outstanding Balance",
                value: formatMoney(financial.remaining_balance),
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

          {/* Financial reconciliation */}
          <section className="finance-reports__panel">
            <div className="finance-tuition-report__heading">
              <div>
                <h2>Financial Reconciliation</h2>

                <p>Totals for all matching assessments before pagination.</p>
              </div>
            </div>

            <div className="finance-tuition-report__reconciliation">
              <div className="finance-tuition-report__breakdown">
                <h3>Assessment Breakdown</h3>

                {[
                  ["Gross assessment", financial.gross_assessment],
                  ["UniFAST coverage", financial.unifast_coverage],
                  ["Scholarship deductions", financial.scholarship_deductions],
                  ["Other discounts", financial.other_discounts],
                  ["Net assessment", financial.net_assessment],
                ].map(([label, amount]) => (
                  <div key={label} className="finance-tuition-report__line">
                    <span>{label}</span>
                    <strong>{formatMoney(amount)}</strong>
                  </div>
                ))}
              </div>

              <div className="finance-tuition-report__breakdown">
                <h3>Payment Breakdown</h3>

                {[
                  ["Historical payments", financial.total_recorded_payments],
                  ["Reversed payments", financial.total_reversed_payments],
                  ["Effective collections", financial.total_paid],
                  ["Outstanding balance", financial.remaining_balance],
                  ["Overpayment amount", financial.overpayment_amount],
                ].map(([label, amount]) => (
                  <div key={label} className="finance-tuition-report__line">
                    <span>{label}</span>
                    <strong>{formatMoney(amount)}</strong>
                  </div>
                ))}
              </div>
            </div>
          </section>

          {/* Student records */}
          <section className="finance-reports__panel">
            <div className="finance-tuition-report__heading">
              <div>
                <h2>Student Financial Records</h2>

                <p>
                  {report.pagination.total_records} matching students
                  {" · "}
                  {assessments.outstanding_count} with outstanding balances
                  {" · "}
                  {report.academic_period.academic_year}
                  {" · "}
                  {report.academic_period.semester_name}
                </p>
              </div>
            </div>

            {report.students.length === 0 ? (
              <div className="finance-tuition-report__state finance-unifast-report__empty">
                <Users size={28} />

                <strong>
                  {report.pagination.total_records > 0
                    ? "No Records on This Page"
                    : status === "outstanding"
                      ? "No Outstanding Balances"
                      : "No Matching Students"}
                </strong>

                <p>
                  No student assessments match the current page and filters.
                </p>
              </div>
            ) : (
              <div className="finance-unifast-report__table-wrap">
                <table className="finance-unifast-report__table finance-balance-report__table">
                  <thead>
                    <tr>
                      <th>Student</th>
                      <th>Gross Assessment</th>
                      <th>UniFAST</th>
                      <th>Net Due</th>
                      <th>Total Paid</th>
                      <th>Reversed</th>
                      <th>Balance</th>
                      <th>Financial Standing</th>
                    </tr>
                  </thead>

                  <tbody>
                    {report.students.map((student) => (
                      <tr key={student.billing_id}>
                        <td>
                          <strong>{student.student_name}</strong>

                          <small>{student.student_number}</small>
                        </td>

                        <td>{formatMoney(student.gross_assessment)}</td>

                        <td>{formatMoney(student.unifast_amount)}</td>

                        <td>{formatMoney(student.total_due)}</td>

                        <td>{formatMoney(student.total_paid)}</td>

                        <td>{formatMoney(student.total_reversed_payments)}</td>

                        <td>
                          <strong
                            className={
                              Number(student.remaining_balance) > 0
                                ? "finance-balance-report__outstanding"
                                : ""
                            }
                          >
                            {formatMoney(student.remaining_balance)}
                          </strong>
                        </td>

                        <td>
                          <span
                            className={
                              "finance-unifast-report__badge " +
                              getStandingClass(student.financial_standing)
                            }
                          >
                            {student.financial_standing}
                          </span>

                          {student.requires_review && (
                            <small className="finance-balance-report__review">
                              Review required
                            </small>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {(report.pagination.total_records > 0 || page > 1) && (
              <div className="finance-unifast-report__pagination">
                <span>
                  Page {page} of {Math.max(1, report.pagination.total_pages)}
                </span>

                <div>
                  <button
                    type="button"
                    disabled={page <= 1}
                    onClick={() => changePage(page - 1)}
                  >
                    Previous
                  </button>

                  <button
                    type="button"
                    disabled={!report.pagination.has_next_page}
                    onClick={() => changePage(page + 1)}
                  >
                    Next
                  </button>
                </div>
              </div>
            )}
          </section>

          {/* Payment methods */}
          <section className="finance-reports__panel">
            <div className="finance-tuition-report__heading">
              <div>
                <h2>Tuition Collections by Payment Method</h2>

                <p>
                  Recorded and effective payments for all matching student
                  assessments.
                </p>
              </div>
            </div>

            <div className="finance-unifast-report__table-wrap">
              <table className="finance-unifast-report__table finance-balance-report__methods">
                <thead>
                  <tr>
                    <th>Payment Method</th>
                    <th>Recorded</th>
                    <th>Posted</th>
                    <th>Reversed</th>
                    <th>Recorded Amount</th>
                    <th>Reversed Amount</th>
                    <th>Effective Collections</th>
                  </tr>
                </thead>

                <tbody>
                  {report.payment_method_summary.map((method) => (
                    <tr key={method.payment_method}>
                      <td>
                        <strong>{method.payment_method}</strong>
                      </td>

                      <td>{method.recorded_payment_count}</td>

                      <td>{method.active_payment_count}</td>

                      <td>{method.reversed_payment_count}</td>

                      <td>{formatMoney(method.total_recorded_payments)}</td>

                      <td>{formatMoney(method.total_reversed_payments)}</td>

                      <td>
                        <strong>{formatMoney(method.total_paid)}</strong>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          {/* Report information */}
          <section className="finance-reports__panel finance-tuition-report__information">
            <AlertCircle size={20} />

            <div>
              <strong>Report Information</strong>

              <p>
                This report includes generated tuition assessments only. UniFAST
                coverage and additional service payments are excluded from
                tuition collections. Reversed payments remain recorded but do
                not contribute to effective collections.
              </p>

              <small>
                Financial totals reflect the selected search and status filters,
                including records on other pages.
              </small>
            </div>
          </section>
        </>
      )}
    </div>
  );
}
