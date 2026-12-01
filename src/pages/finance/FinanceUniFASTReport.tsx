import { useEffect, useState } from "react";
import {
  AlertCircle,
  GraduationCap,
  Loader2,
  Users,
  WalletCards,
  BadgeCheck,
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
  success: boolean;
  academic_years: AcademicYear[];
  semesters: Semester[];
  current_academic_year_id: number | null;
}

interface UniFASTApplication {
  application_id: number;
  student_id: number;
  student_number: string;
  student_name: string;
  year_level: number;

  application_status:
    | "Pending"
    | "Under Review"
    | "Returned"
    | "Approved"
    | "Rejected";

  approved_coverage_amount: string | null;
  assessment_exists: boolean;
  billing_id: number | null;
  applied_coverage_amount: string | null;
  assessment_total_due: string | null;
  billing_status: string | null;
  reviewed_at: string | null;
}

interface UniFASTReport {
  success: boolean;

  academic_period: {
    academic_year_id: number;
    academic_year: string;
    semester_id: number;
    semester_name: string;
  };

  application_summary: {
    total_applications: number;
    pending_count: number;
    under_review_count: number;
    returned_count: number;
    approved_count: number;
    rejected_count: number;
    unresolved_count: number;
  };

  beneficiary_summary: {
    approved_beneficiary_count: number;
    approved_with_assessment_count: number;
    approved_without_assessment_count: number;
    applied_coverage_count: number;
  };

  coverage_summary: {
    approved_coverage_amount: string;
    applied_coverage_amount: string;
    approved_coverage_not_applied: string;
    approved_unassessed_coverage: string;
  };

  integrity: {
    invalid_approval_count: number;
    coverage_without_approval_count: number;
    excessive_coverage_count: number;
    requires_review: boolean;
  };

  applications: UniFASTApplication[];

  pagination: {
    page: number;
    page_size: number;
    total_records: number;
    total_pages: number;
    has_next_page: boolean;
    has_previous_page: boolean;
  };

  has_applications: boolean;
  coverage_is_cash_payment: boolean;
  automatic_semester_carryover: boolean;
  generated_at: string;
  read_only: boolean;
}

function formatMoney(value: string | null | undefined) {
  if (typeof value !== "string" || !/^-?\d+\.\d{2}$/.test(value)) {
    return "—";
  }

  const [whole, decimal] = value.split(".");

  return `₱${whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",")}.${decimal}`;
}

function getStatusClass(status: string) {
  switch (status) {
    case "Approved":
      return "approved";

    case "Rejected":
      return "rejected";

    case "Under Review":
      return "under-review";

    case "Returned":
      return "returned";

    default:
      return "pending";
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
    throw new Error(data.message || "Unable to load UniFAST report.");
  }

  return data as T;
}

export default function FinanceUniFASTReport() {
  const [years, setYears] = useState<AcademicYear[]>([]);

  const [semesters, setSemesters] = useState<Semester[]>([]);

  const [academicYearId, setAcademicYearId] = useState("");

  const [semesterId, setSemesterId] = useState("");

  const [page, setPage] = useState(1);

  const [periodsLoading, setPeriodsLoading] = useState(true);

  const [periodsError, setPeriodsError] = useState("");

  const [periodsRetry, setPeriodsRetry] = useState(0);

  const [report, setReport] = useState<UniFASTReport | null>(null);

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

        const firstSemester = data.semesters.find(
          (semester) => semester.semester_id === 1,
        );

        setSemesterId(firstSemester ? String(firstSemester.semester_id) : "");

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

  // Load UniFAST report
  useEffect(() => {
    if (!academicYearId || !semesterId) {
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
          page: String(page),
        });

        const data = await fetchReport<UniFASTReport>(
          `/unifast-summary?${params}`,
          controller.signal,
        );

        if (controller.signal.aborted) {
          return;
        }

        if (
          !data.application_summary ||
          !data.beneficiary_summary ||
          !data.coverage_summary ||
          !data.integrity ||
          !data.pagination ||
          !Array.isArray(data.applications) ||
          data.pagination.page !== page ||
          Number(data.academic_period?.academic_year_id) !==
            Number(academicYearId) ||
          Number(data.academic_period?.semester_id) !== Number(semesterId) ||
          data.read_only !== true
        ) {
          throw new Error("The UniFAST report is incomplete.");
        }

        setReport(data);
      } catch (error) {
        if (!controller.signal.aborted) {
          setError(
            error instanceof Error
              ? error.message
              : "Unable to load the UniFAST report.",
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
  }, [academicYearId, semesterId, page, retryCount]);

  function changeAcademicYear(value: string) {
    if (value === academicYearId) {
      return;
    }

    setReport(null);
    setError("");
    setPage(1);
    setAcademicYearId(value);
  }

  function changeSemester(value: string) {
    if (value === semesterId) {
      return;
    }

    setReport(null);
    setError("");
    setPage(1);
    setSemesterId(value);
  }

  function changePage(value: number) {
    if (value < 1 || value === page) {
      return;
    }

    setReport(null);
    setError("");
    setPage(value);
  }

  const applications = report?.application_summary;

  const beneficiaries = report?.beneficiary_summary;

  const coverage = report?.coverage_summary;

  return (
    <div className="finance-tuition-report finance-unifast-report">
      {/* Academic period */}
      <section className="finance-reports__panel">
        <div className="finance-tuition-report__heading">
          <div>
            <h2>UniFAST Semester Report</h2>

            <p>
              Review applications, approved beneficiaries and applied tuition
              coverage.
            </p>
          </div>
        </div>

        <div className="finance-tuition-report__filters">
          <div>
            <label htmlFor="unifast-report-year">Academic Year</label>

            <select
              id="unifast-report-year"
              value={academicYearId}
              disabled={periodsLoading}
              onChange={(event) => changeAcademicYear(event.target.value)}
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
            <label htmlFor="unifast-report-semester">Semester</label>

            <select
              id="unifast-report-semester"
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
        </div>
      </section>

      {/* Loading state */}
      {(periodsLoading || loading) && (
        <section
          className="finance-reports__panel finance-reports__loading"
          role="status"
        >
          <Loader2 size={24} className="finance-reports__spinner" />

          <strong>Loading UniFAST report...</strong>
        </section>
      )}

      {/* Error state */}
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

      {!periodsLoading &&
        !loading &&
        !periodsError &&
        !error &&
        (!academicYearId || !semesterId) && (
          <section className="finance-reports__panel finance-tuition-report__state">
            <GraduationCap size={28} />

            <strong>Select an Academic Period</strong>

            <p>
              Choose an academic year and semester to view UniFAST information.
            </p>
          </section>
        )}

      {!periodsLoading &&
        !loading &&
        !periodsError &&
        !error &&
        report &&
        applications &&
        beneficiaries &&
        coverage && (
          <>
            {/* Financial review */}
            {report.integrity.requires_review && (
              <div className="finance-tuition-report__warning" role="alert">
                <AlertCircle size={20} />

                <div>
                  <strong>Coverage Review Required</strong>

                  <p>
                    Invalid approvals: {report.integrity.invalid_approval_count}
                    {" · "}
                    Coverage without approval:{" "}
                    {report.integrity.coverage_without_approval_count}
                    {" · "}
                    Excessive coverage:{" "}
                    {report.integrity.excessive_coverage_count}
                  </p>
                </div>
              </div>
            )}
            <FinanceReportExportActions
              key={
                `unifast-${report.academic_period.academic_year_id}` +
                `-${report.academic_period.semester_id}`
              }
              kind="unifast"
              params={{
                academic_year_id: String(
                  report.academic_period.academic_year_id,
                ),
                semester_id: String(report.academic_period.semester_id),
              }}
            />

            {/* Summary cards */}
            <section className="finance-reports__summary-grid">
              {[
                {
                  label: "Total Applications",
                  value: String(applications.total_applications),
                  icon: Users,
                },
                {
                  label: "Approved Beneficiaries",
                  value: String(beneficiaries.approved_beneficiary_count),
                  icon: BadgeCheck,
                },
                {
                  label: "Approved Coverage",
                  value: formatMoney(coverage.approved_coverage_amount),
                  icon: WalletCards,
                },
                {
                  label: "Applied Coverage",
                  value: formatMoney(coverage.applied_coverage_amount),
                  icon: GraduationCap,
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
            {/* Application distribution */}
            <section className="finance-reports__panel">
              <div className="finance-tuition-report__heading">
                <div>
                  <h2>Application Distribution</h2>

                  <p>Current application statuses for the selected semester.</p>
                </div>
              </div>

              <div className="finance-unifast-report__status-grid">
                {[
                  ["Pending", applications.pending_count],
                  ["Under Review", applications.under_review_count],
                  ["Returned", applications.returned_count],
                  ["Approved", applications.approved_count],
                  ["Rejected", applications.rejected_count],
                ].map(([label, value]) => (
                  <div
                    key={label}
                    className={
                      "finance-unifast-report__status-card " +
                      getStatusClass(String(label))
                    }
                  >
                    <span>{label}</span>
                    <strong>{value}</strong>
                  </div>
                ))}
              </div>
            </section>
            {/* Coverage reconciliation */}
            <section className="finance-reports__panel">
              <div className="finance-tuition-report__heading">
                <div>
                  <h2>Coverage Reconciliation</h2>

                  <p>
                    Approved coverage compared with recorded assessment
                    deductions.
                  </p>
                </div>
              </div>

              <div className="finance-tuition-report__reconciliation">
                <div className="finance-tuition-report__breakdown">
                  <h3>Financial Coverage</h3>

                  {[
                    ["Approved coverage", coverage.approved_coverage_amount],
                    ["Applied coverage", coverage.applied_coverage_amount],
                    [
                      "Approved coverage not applied",
                      coverage.approved_coverage_not_applied,
                    ],
                    [
                      "Approved unassessed coverage",
                      coverage.approved_unassessed_coverage,
                    ],
                  ].map(([label, amount]) => (
                    <div key={label} className="finance-tuition-report__line">
                      <span>{label}</span>

                      <strong>{formatMoney(amount)}</strong>
                    </div>
                  ))}
                </div>

                <div className="finance-tuition-report__breakdown">
                  <h3>Beneficiary Assessments</h3>

                  {[
                    [
                      "Approved beneficiaries",
                      beneficiaries.approved_beneficiary_count,
                    ],
                    [
                      "With assessment",
                      beneficiaries.approved_with_assessment_count,
                    ],
                    [
                      "Without assessment",
                      beneficiaries.approved_without_assessment_count,
                    ],
                    [
                      "Assessments with applied coverage",
                      beneficiaries.applied_coverage_count,
                    ],
                    ["Unresolved applications", applications.unresolved_count],
                  ].map(([label, value]) => (
                    <div key={label} className="finance-tuition-report__line">
                      <span>{label}</span>
                      <strong>{value}</strong>
                    </div>
                  ))}
                </div>
              </div>
            </section>
            {/* Application records */}
            <section className="finance-reports__panel">
              <div className="finance-tuition-report__heading">
                <div>
                  <h2>Application and Beneficiary Records</h2>

                  <p>
                    {report.pagination.total_records} application
                    {report.pagination.total_records === 1 ? "" : "s"} for{" "}
                    {report.academic_period.academic_year}
                    {" · "}
                    {report.academic_period.semester_name}
                  </p>
                </div>
              </div>

              {report.applications.length === 0 ? (
                <div className="finance-tuition-report__state finance-unifast-report__empty">
                  <Users size={28} />

                  <strong>
                    {report.has_applications
                      ? "No Records on This Page"
                      : "No Applications Available"}
                  </strong>

                  <p>
                    {report.has_applications
                      ? "Return to a previous page to view records."
                      : "No UniFAST applications were found for the selected semester."}
                  </p>
                </div>
              ) : (
                <div className="finance-unifast-report__table-wrap">
                  <table className="finance-unifast-report__table">
                    <thead>
                      <tr>
                        <th>Student</th>
                        <th>Year Level</th>
                        <th>Application Status</th>
                        <th>Approved Coverage</th>
                        <th>Applied Coverage</th>
                        <th>Assessment</th>
                        <th>Net Amount Due</th>
                      </tr>
                    </thead>

                    <tbody>
                      {report.applications.map((item) => (
                        <tr key={item.application_id}>
                          <td>
                            <strong>{item.student_name}</strong>

                            <small>{item.student_number}</small>
                          </td>

                          <td>Year {item.year_level}</td>

                          <td>
                            <span
                              className={
                                "finance-unifast-report__badge " +
                                getStatusClass(item.application_status)
                              }
                            >
                              {item.application_status}
                            </span>
                          </td>

                          <td>{formatMoney(item.approved_coverage_amount)}</td>

                          <td>{formatMoney(item.applied_coverage_amount)}</td>

                          <td>
                            {item.assessment_exists
                              ? "Generated"
                              : "Not Yet Assessed"}
                          </td>

                          <td>{formatMoney(item.assessment_total_due)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              {report.pagination.total_records > 0 && (
                <div className="finance-unifast-report__pagination">
                  <span>
                    Page {report.pagination.page} of{" "}
                    {report.pagination.total_pages}
                  </span>

                  <div>
                    <button
                      type="button"
                      disabled={!report.pagination.has_previous_page}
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
            {/* Report information */}
            <section className="finance-reports__panel finance-tuition-report__information">
              <AlertCircle size={20} />

              <div>
                <strong>UniFAST Reporting Information</strong>

                <p>
                  UniFAST approval applies only to the selected semester.
                  Approved coverage does not automatically carry over to another
                  semester and is not counted as a cash payment.
                </p>

                <small>
                  Coverage totals include all matching semester records, not
                  only the current page.
                </small>
              </div>
            </section>
          </>
        )}
    </div>
  );
}
