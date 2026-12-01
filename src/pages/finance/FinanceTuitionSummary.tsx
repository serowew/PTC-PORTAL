import { useEffect, useState } from "react";

import {
  AlertCircle,
  Banknote,
  GraduationCap,
  WalletCards,
  CircleDollarSign,
  Loader2,
} from "lucide-react";

import { authService } from "../../services/auth.service";
import { apiUrl } from "../../services/api";
import FinanceReportExportActions from "./FinanceReportExportActions";

const REPORT_API = apiUrl("/api/finance/assessment/reports");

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
  message?: string;

  academic_years: AcademicYear[];
  semesters: Semester[];

  current_academic_year_id: number | null;
}

interface TuitionSummary {
  success: boolean;
  message?: string;

  academic_period: {
    academic_year_id: number;
    academic_year: string;
    semester_id: number;
    semester_name: string;
  };

  assessment_summary: {
    assessment_count: number;
    assessed_student_count: number;
    fully_covered_count: number;
    other_zero_due_count: number;
    fully_paid_count: number;
    partially_paid_count: number;
    unpaid_count: number;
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

  payment_summary: {
    recorded_payment_count: number;
    active_payment_count: number;
    reversed_payment_count: number;
  };

  integrity: {
    status_mismatch_count: number;
    overpaid_count: number;
    requires_review: boolean;
  };

  has_assessments: boolean;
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

function formatDateTime(value: string) {
  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    return "—";
  }

  return date.toLocaleString("en-PH", {
    timeZone: "Asia/Manila",
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

async function fetchReport<T>(url: string, signal: AbortSignal): Promise<T> {
  const response = await authService.authFetch(url, {
    method: "GET",
    cache: "no-store",
    signal,
  });

  const data = await response.json();

  if (!response.ok || !data.success) {
    throw new Error(data.message || "Unable to load the financial report.");
  }

  return data as T;
}

export default function FinanceTuitionSummary() {
  const [years, setYears] = useState<AcademicYear[]>([]);

  const [semesters, setSemesters] = useState<Semester[]>([]);

  const [academicYearId, setAcademicYearId] = useState("");

  const [semesterId, setSemesterId] = useState("");

  const [periodsLoading, setPeriodsLoading] = useState(true);

  const [periodsError, setPeriodsError] = useState("");

  const [periodsRetry, setPeriodsRetry] = useState(0);

  const [report, setReport] = useState<TuitionSummary | null>(null);

  const [reportLoading, setReportLoading] = useState(false);

  const [reportError, setReportError] = useState("");

  const [reportRetry, setReportRetry] = useState(0);

  // Load academic periods
  useEffect(() => {
    const controller = new AbortController();

    const loadPeriods = async () => {
      setPeriodsLoading(true);
      setPeriodsError("");

      try {
        const data = await fetchReport<ReportPeriods>(
          `${REPORT_API}/periods`,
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

        // Default report selection
        const firstSemester = data.semesters.find(
          (semester) => semester.semester_id === 1,
        );

        setSemesterId(firstSemester ? String(firstSemester.semester_id) : "");
      } catch (error) {
        if (controller.signal.aborted) {
          return;
        }

        setPeriodsError(
          error instanceof Error
            ? error.message
            : "Unable to load reporting periods.",
        );
      } finally {
        if (!controller.signal.aborted) {
          setPeriodsLoading(false);
        }
      }
    };

    void loadPeriods();

    return () => controller.abort();
  }, [periodsRetry]);

  // Load semester summary
  useEffect(() => {
    if (!academicYearId || !semesterId) {
      return;
    }

    const controller = new AbortController();

    const loadSummary = async () => {
      setReportLoading(true);
      setReportError("");
      setReport(null);

      try {
        const params = new URLSearchParams({
          academic_year_id: academicYearId,
          semester_id: semesterId,
        });

        const data = await fetchReport<TuitionSummary>(
          `${REPORT_API}/tuition-summary?${params}`,
          controller.signal,
        );

        if (controller.signal.aborted) {
          return;
        }

        if (
          !data.assessment_summary ||
          !data.financial_summary ||
          !data.payment_summary ||
          !data.integrity ||
          Number(data.academic_period?.academic_year_id) !==
            Number(academicYearId) ||
          Number(data.academic_period?.semester_id) !== Number(semesterId) ||
          data.read_only !== true
        ) {
          throw new Error("The tuition report is incomplete.");
        }

        setReport(data);
      } catch (error) {
        if (controller.signal.aborted) {
          return;
        }

        setReportError(
          error instanceof Error
            ? error.message
            : "Unable to load the tuition summary.",
        );
      } finally {
        if (!controller.signal.aborted) {
          setReportLoading(false);
        }
      }
    };

    void loadSummary();

    return () => controller.abort();
  }, [academicYearId, semesterId, reportRetry]);

  function changeAcademicYear(value: string) {
    setReport(null);
    setReportError("");
    setAcademicYearId(value);
  }

  function changeSemester(value: string) {
    setReport(null);
    setReportError("");
    setSemesterId(value);
  }

  const financial = report?.financial_summary;
  const assessments = report?.assessment_summary;
  const payments = report?.payment_summary;

  return (
    <div className="finance-tuition-report">
      {/* Reporting period */}
      <section className="finance-reports__panel">
        <div className="finance-tuition-report__heading">
          <div>
            <h2>Semester Tuition Summary</h2>

            <p>
              Review tuition assessments, deductions, effective payments and
              balances.
            </p>
          </div>
        </div>

        <div className="finance-tuition-report__filters">
          <div>
            <label htmlFor="finance-report-year">Academic Year</label>

            <select
              id="finance-report-year"
              value={academicYearId}
              disabled={periodsLoading}
              onChange={(event) => changeAcademicYear(event.target.value)}
            >
              <option value="" disabled>
                {periodsLoading ? "Loading..." : "Select academic year"}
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
            <label htmlFor="finance-report-semester">Semester</label>

            <select
              id="finance-report-semester"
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

      {periodsLoading && (
        <section className="finance-reports__panel finance-reports__loading">
          <Loader2 size={24} className="finance-reports__spinner" />

          <strong>Loading reporting periods...</strong>
        </section>
      )}

      {!periodsLoading && periodsError && (
        <section
          className="finance-reports__panel finance-tuition-report__state"
          role="alert"
        >
          <AlertCircle size={26} />

          <p>{periodsError}</p>

          <button
            type="button"
            onClick={() => setPeriodsRetry((previous) => previous + 1)}
          >
            Try Again
          </button>
        </section>
      )}

      {!periodsLoading && !periodsError && (!academicYearId || !semesterId) && (
        <section className="finance-reports__panel finance-tuition-report__state">
          <GraduationCap size={28} />

          <strong>Select an Academic Period</strong>

          <p>
            Choose an academic year and semester to view the tuition report.
          </p>
        </section>
      )}

      {reportLoading && (
        <section
          className="finance-reports__panel finance-reports__loading"
          role="status"
        >
          <Loader2 size={24} className="finance-reports__spinner" />

          <strong>Loading tuition summary...</strong>
        </section>
      )}

      {!reportLoading && reportError && (
        <section
          className="finance-reports__panel finance-tuition-report__state"
          role="alert"
        >
          <AlertCircle size={26} />

          <p>{reportError}</p>

          <button
            type="button"
            onClick={() => setReportRetry((previous) => previous + 1)}
          >
            Try Again
          </button>
        </section>
      )}

      {!reportLoading && report && !report.has_assessments && (
        <section className="finance-reports__panel finance-tuition-report__state">
          <GraduationCap size={32} />

          <strong>No Assessments Available</strong>

          <p>
            No tuition assessments have been generated for the selected academic
            period.
          </p>
        </section>
      )}

      {!reportLoading &&
        report?.has_assessments &&
        financial &&
        assessments &&
        payments && (
          <>
            {report.integrity.requires_review && (
              <div className="finance-tuition-report__warning" role="alert">
                <AlertCircle size={20} />

                <div>
                  <strong>Financial Review Required</strong>

                  <p>
                    {report.integrity.status_mismatch_count} status
                    inconsistencies and {report.integrity.overpaid_count}{" "}
                    overpaid assessments detected.
                  </p>
                </div>
              </div>
            )}

            <FinanceReportExportActions
              key={
                `tuition-${report.academic_period.academic_year_id}` +
                `-${report.academic_period.semester_id}`
              }
              kind="tuition"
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
                  label: "Gross Assessment",
                  value: financial.gross_assessment,
                  icon: GraduationCap,
                },
                {
                  label: "UniFAST Coverage",
                  value: financial.unifast_coverage,
                  icon: WalletCards,
                },
                {
                  label: "Effective Payments",
                  value: financial.total_paid,
                  icon: Banknote,
                },
                {
                  label: "Outstanding Balance",
                  value: financial.remaining_balance,
                  icon: CircleDollarSign,
                },
              ].map((item) => {
                const Icon = item.icon;

                return (
                  <article
                    key={item.label}
                    className="finance-reports__summary-card"
                  >
                    <div>
                      <span>{item.label}</span>

                      <strong>{formatMoney(item.value)}</strong>
                    </div>

                    <div className="finance-reports__summary-icon">
                      <Icon size={20} />
                    </div>
                  </article>
                );
              })}
            </section>

            {/* Assessment distribution */}
            <section className="finance-reports__panel">
              <div className="finance-tuition-report__heading">
                <div>
                  <h2>Assessment Distribution</h2>

                  <p>
                    Financial standing of students with generated assessments.
                  </p>
                </div>
              </div>

              <div className="finance-tuition-report__stats">
                {[
                  {
                    label: "Assessed Students",
                    value: assessments.assessed_student_count,
                  },
                  {
                    label: "Fully Paid",
                    value: assessments.fully_paid_count,
                  },
                  {
                    label: "Fully Covered",
                    value: assessments.fully_covered_count,
                  },
                  {
                    label: "Partially Paid",
                    value: assessments.partially_paid_count,
                  },
                  {
                    label: "Unpaid",
                    value: assessments.unpaid_count,
                  },
                  {
                    label: "Other Zero Due",
                    value: assessments.other_zero_due_count,
                  },
                  {
                    label: "Outstanding Students",
                    value: assessments.outstanding_count,
                  },
                  {
                    label: "Overpaid",
                    value: assessments.overpaid_count,
                  },
                ].map((item) => (
                  <div key={item.label} className="finance-reports__mini-stat">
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
                  <h2>Financial Reconciliation</h2>

                  <p>
                    Assessment deductions and effective tuition collections.
                  </p>
                </div>
              </div>

              <div className="finance-tuition-report__reconciliation">
                <div className="finance-tuition-report__breakdown">
                  <h3>Assessment Breakdown</h3>

                  {[
                    ["Gross assessment", financial.gross_assessment],
                    ["UniFAST coverage", financial.unifast_coverage],
                    [
                      "Scholarship deductions",
                      financial.scholarship_deductions,
                    ],
                    ["Other discounts", financial.other_discounts],
                    ["Net assessment", financial.net_assessment],
                    ["Effective payments", financial.total_paid],
                    ["Outstanding balance", financial.remaining_balance],
                    ["Overpayment amount", financial.overpayment_amount],
                  ].map(([label, value]) => (
                    <div className="finance-tuition-report__line" key={label}>
                      <span>{label}</span>

                      <strong>{formatMoney(value)}</strong>
                    </div>
                  ))}
                </div>

                <div className="finance-tuition-report__breakdown">
                  <h3>Payment Reconciliation</h3>

                  {[
                    [
                      "Historical recorded payments",
                      financial.total_recorded_payments,
                    ],
                    ["Reversed payments", financial.total_reversed_payments],
                    ["Effective payments", financial.total_paid],
                  ].map(([label, value]) => (
                    <div className="finance-tuition-report__line" key={label}>
                      <span>{label}</span>

                      <strong>{formatMoney(value)}</strong>
                    </div>
                  ))}

                  <div className="finance-tuition-report__payment-counts">
                    {[
                      ["Recorded", payments.recorded_payment_count],
                      ["Posted", payments.active_payment_count],
                      ["Reversed", payments.reversed_payment_count],
                    ].map(([label, value]) => (
                      <div key={label} className="finance-reports__mini-stat">
                        <span>{label}</span>

                        <strong>{value}</strong>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </section>

            {/* Report information */}
            <section className="finance-reports__panel finance-tuition-report__information">
              <AlertCircle size={20} />

              <div>
                <strong>Report Information</strong>

                <p>
                  This report includes generated tuition assessments only.
                  UniFAST coverage is not a cash payment. Reversed payments and
                  additional service transactions are excluded from effective
                  tuition collections.
                </p>

                <small>Generated: {formatDateTime(report.generated_at)}</small>
              </div>
            </section>
          </>
        )}
    </div>
  );
}
