import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  ArrowLeft,
  AlertCircle,
  CircleDollarSign,
  CreditCard,
  GraduationCap,
  WalletCards,
} from "lucide-react";

import DashboardLayout from "../../../components/Layout/DashboardLayout";
import { authService } from "../../../services/auth.service";
import { apiUrl } from "../../../services/api";
import StudentAssessmentSlip from "./StudentAssessmentSlip";
import StudentTuitionPayments from "./StudentTuitionPayments";

import "../../../styles/StudentTuition.css";

const TUITION_API = apiUrl("/api/student/tuition");

interface AcademicYearOption {
  academic_year_id: number;
  academic_year: string;
}

interface AcademicPeriod {
  academic_year_id: number;
  academic_year: string;
  semester_id: number;
  semester_name: string;
}

interface StudentIdentity {
  student_id: number;
  student_number: string;
  first_name: string | null;
  middle_name: string | null;
  last_name: string | null;
}

interface TuitionAssessment {
  billing_id: number;
  total_fees: string;
  unifast_amount: string;
  scholarship_amount: string;
  discount_amount: string;
  total_due: string;
  billing_status: string;
  billing_date: string | null;
}

interface AssessmentItem {
  item_type: string;
  item_name: string;
  category_name?: string | null;
  gross_amount: string;
  unifast_amount: string;
  scholarship_amount: string;
  discount_amount: string;
  net_amount: string;
}

interface PaymentSummary {
  recorded_payment_count: number;
  active_payment_count: number;
  reversed_payment_count: number;
  total_recorded_payments: string;
  total_reversed_payments: string;
  total_paid: string;
  remaining_balance: string;
}

interface TuitionOverview {
  success: boolean;
  message?: string;
  student: StudentIdentity;
  academic_period: AcademicPeriod;
  assessment_exists: boolean;
  assessment: TuitionAssessment | null;
  assessment_items: AssessmentItem[];
  payment_summary: PaymentSummary | null;
  financial_standing: string;
  assessment_slip_available: boolean;
  payment_history_available: boolean;
  read_only: boolean;
}

interface PeriodSelection {
  academic_year_id: number;
  semester_id: number;
}

function formatMoney(value: string | number | null | undefined) {
  if (value === null || value === undefined || value === "") {
    return "—";
  }

  const amount = Number(value);

  if (!Number.isFinite(amount)) {
    return "—";
  }

  return new Intl.NumberFormat("en-PH", {
    style: "currency",
    currency: "PHP",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(amount);
}

function getStandingClass(standing: string) {
  switch (standing) {
    case "Paid":
    case "Fully Covered":
    case "No Amount Due":
      return "settled";

    case "Partially Paid":
      return "partial";

    case "Outstanding":
      return "outstanding";

    default:
      return "neutral";
  }
}

export default function StudentTuition() {
  const navigate = useNavigate();

  const [overview, setOverview] = useState<TuitionOverview | null>(null);

  const [currentPeriod, setCurrentPeriod] = useState<AcademicPeriod | null>(
    null,
  );

  const [academicYears, setAcademicYears] = useState<AcademicYearOption[]>([]);

  const [periodsLoading, setPeriodsLoading] = useState(true);

  const [periodsError, setPeriodsError] = useState("");

  const [periodsRetry, setPeriodsRetry] = useState(0);
  const [selectedPeriod, setSelectedPeriod] = useState<PeriodSelection | null>(
    null,
  );

  const [loading, setLoading] = useState(true);

  const [errorMessage, setErrorMessage] = useState("");

  const [retryCount, setRetryCount] = useState(0);

  // Load available academic years
  useEffect(() => {
    const controller = new AbortController();

    const loadPeriods = async () => {
      setPeriodsLoading(true);
      setPeriodsError("");

      try {
        const response = await authService.authFetch(`${TUITION_API}/periods`, {
          method: "GET",
          cache: "no-store",
          signal: controller.signal,
        });

        const data = await response.json();

        if (controller.signal.aborted) {
          return;
        }

        if (
          !response.ok ||
          !data.success ||
          !Array.isArray(data.academic_years)
        ) {
          throw new Error(data.message || "Unable to load academic years.");
        }

        setAcademicYears(data.academic_years);
      } catch (error) {
        if (controller.signal.aborted) {
          return;
        }

        setPeriodsError(
          error instanceof Error
            ? error.message
            : "Unable to load academic years.",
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

  // Load tuition information
  useEffect(() => {
    const controller = new AbortController();

    const loadTuition = async () => {
      setLoading(true);
      setErrorMessage("");
      setOverview(null);

      try {
        const params = selectedPeriod
          ? `?${new URLSearchParams({
              academic_year_id: String(selectedPeriod.academic_year_id),
              semester_id: String(selectedPeriod.semester_id),
            }).toString()}`
          : "";

        const response = await authService.authFetch(
          `${TUITION_API}${params}`,
          {
            method: "GET",

            headers: {
              Accept: "application/json",
            },

            cache: "no-store",

            signal: controller.signal,
          },
        );

        if (controller.signal.aborted) {
          return;
        }

        if (response.status === 401) {
          authService.logout();

          navigate("/login", {
            replace: true,
          });

          return;
        }

        const data = (await response.json()) as TuitionOverview;

        if (controller.signal.aborted) {
          return;
        }

        if (!response.ok || !data.success) {
          throw new Error(
            data.message || "Unable to load your tuition information.",
          );
        }

        if (
          !data.student ||
          !data.academic_period ||
          !Array.isArray(data.assessment_items)
        ) {
          throw new Error("The tuition response is incomplete.");
        }

        if (
          data.assessment_exists &&
          (!data.assessment || !data.payment_summary)
        ) {
          throw new Error("Your assessment information is incomplete.");
        }

        if (!selectedPeriod) {
          setCurrentPeriod(data.academic_period);
        }

        setOverview(data);
      } catch (error) {
        if (controller.signal.aborted) {
          return;
        }

        setErrorMessage(
          error instanceof Error
            ? error.message
            : "Unable to load your tuition information.",
        );
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      }
    };

    void loadTuition();

    return () => {
      controller.abort();
    };
  }, [selectedPeriod, retryCount, navigate]);

  const displayedPeriod = overview?.academic_period ?? currentPeriod;

  const selectedAcademicYearId =
    selectedPeriod?.academic_year_id ?? currentPeriod?.academic_year_id ?? "";

  const selectedSemester =
    selectedPeriod?.semester_id ?? currentPeriod?.semester_id ?? "";

  const availableAcademicYears =
    currentPeriod &&
    !academicYears.some(
      (year) => year.academic_year_id === currentPeriod.academic_year_id,
    )
      ? [
          {
            academic_year_id: currentPeriod.academic_year_id,

            academic_year: currentPeriod.academic_year,
          },

          ...academicYears,
        ]
      : academicYears;

  const assessment = overview?.assessment;

  const payments = overview?.payment_summary;

  const studentName = overview
    ? [
        overview.student.first_name,
        overview.student.middle_name,
        overview.student.last_name,
      ]
        .filter(Boolean)
        .join(" ")
    : "";

  function changeSemester(semesterId: number) {
    if (
      typeof selectedAcademicYearId !== "number" ||
      ![1, 2].includes(semesterId) ||
      semesterId === selectedSemester
    ) {
      return;
    }

    setOverview(null);
    setLoading(true);
    setErrorMessage("");

    setSelectedPeriod({
      academic_year_id: selectedAcademicYearId,

      semester_id: semesterId,
    });
  }

  // Change academic year
  function changeAcademicYear(academicYearId: number) {
    if (
      academicYearId === selectedAcademicYearId ||
      !availableAcademicYears.some(
        (year) => year.academic_year_id === academicYearId,
      )
    ) {
      return;
    }

    const semesterId =
      typeof selectedSemester === "number" && [1, 2].includes(selectedSemester)
        ? selectedSemester
        : 1;

    setOverview(null);
    setLoading(true);
    setErrorMessage("");

    setSelectedPeriod({
      academic_year_id: academicYearId,
      semester_id: semesterId,
    });
  }

  return (
    <DashboardLayout>
      <main className="student-tuition">
        {/* Header */}
        <header className="student-tuition__header">
          <div>
            <span className="student-tuition__eyebrow">Student · Finance</span>

            <h1>Tuition and Assessment</h1>

            <p>
              View your semester assessment, tuition coverage, payments and
              remaining balance.
            </p>

            {overview && (
              <div className="student-tuition__identity">
                <span>{overview.student.student_number}</span>

                <span>{studentName}</span>
              </div>
            )}
          </div>

          <button
            type="button"
            className="student-tuition__back"
            onClick={() => navigate("/student/transactions")}
          >
            <ArrowLeft size={16} />
            Back
          </button>
        </header>

        {/* Academic period */}
        <section className="student-tuition__period">
          <div>
            <label htmlFor="tuition-academic-year">Academic Year</label>

            <select
              id="tuition-academic-year"
              value={selectedAcademicYearId}
              disabled={
                periodsLoading || loading || availableAcademicYears.length === 0
              }
              onChange={(event) =>
                changeAcademicYear(Number(event.target.value))
              }
            >
              <option value="" disabled>
                {periodsLoading
                  ? "Loading academic years..."
                  : "Select academic year"}
              </option>

              {availableAcademicYears.map((year) => (
                <option
                  key={year.academic_year_id}
                  value={year.academic_year_id}
                >
                  {year.academic_year}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="tuition-semester">Semester</label>

            <select
              id="tuition-semester"
              value={selectedSemester}
              disabled={!selectedAcademicYearId || loading}
              onChange={(event) => changeSemester(Number(event.target.value))}
            >
              <option value="" disabled>
                Select semester
              </option>

              <option value="1">First Semester</option>

              <option value="2">Second Semester</option>
            </select>
          </div>

          {overview && (
            <div className="student-tuition__standing">
              <span>Financial Standing</span>

              <strong
                className={
                  `student-tuition__status ` +
                  getStandingClass(overview.financial_standing)
                }
              >
                {overview.financial_standing}
              </strong>
            </div>
          )}
        </section>
        {periodsError && (
          <div className="student-tuition__period-error" role="status">
            <AlertCircle size={17} />

            <span>
              Historical academic years could not be loaded. Your current
              academic year remains available when your tuition overview loads
              successfully.
            </span>

            <button
              type="button"
              disabled={periodsLoading}
              onClick={() => setPeriodsRetry((previous) => previous + 1)}
            >
              Try Again
            </button>
          </div>
        )}
        {/* Loading state */}
        {loading && (
          <section className="student-tuition__state" role="status">
            <div className="student-tuition__spinner" />

            <h2>Loading tuition information</h2>

            <p>Retrieving your semester assessment.</p>
          </section>
        )}

        {/* Error state */}
        {!loading && errorMessage && (
          <section className="student-tuition__state" role="alert">
            <AlertCircle size={30} />

            <h2>Unable to load tuition</h2>

            <p>{errorMessage}</p>

            <button
              type="button"
              className="student-tuition__primary"
              onClick={() => setRetryCount((previous) => previous + 1)}
            >
              Try Again
            </button>
          </section>
        )}

        {/* Missing assessment */}
        {!loading &&
          !errorMessage &&
          overview &&
          !overview.assessment_exists && (
            <section className="student-tuition__state">
              <GraduationCap size={36} />

              <h2>No Assessment Available</h2>

              <p>
                Your tuition assessment for {displayedPeriod?.academic_year}
                {" · "}
                {overview.academic_period.semester_name} has not been generated
                by the Finance Office.
              </p>

              <p>Your balance will appear once the assessment is available.</p>
            </section>
          )}

        {!loading &&
          !errorMessage &&
          overview?.assessment_exists &&
          assessment &&
          payments && (
            <>
              {/* Financial summary */}
              <section className="student-tuition__summary">
                <article className="student-tuition__summary-card">
                  <div className="student-tuition__summary-icon assessment">
                    <GraduationCap size={21} />
                  </div>

                  <div>
                    <span>Gross Assessment</span>

                    <strong>{formatMoney(assessment.total_fees)}</strong>

                    <small>Before deductions</small>
                  </div>
                </article>

                <article className="student-tuition__summary-card">
                  <div className="student-tuition__summary-icon coverage">
                    <WalletCards size={21} />
                  </div>

                  <div>
                    <span>UniFAST Coverage</span>

                    <strong>{formatMoney(assessment.unifast_amount)}</strong>

                    <small>Applied semester coverage</small>
                  </div>
                </article>

                <article className="student-tuition__summary-card">
                  <div className="student-tuition__summary-icon payment">
                    <CreditCard size={21} />
                  </div>

                  <div>
                    <span>Total Paid</span>

                    <strong>{formatMoney(payments.total_paid)}</strong>

                    <small>Effective tuition payments</small>
                  </div>
                </article>

                <article className="student-tuition__summary-card">
                  <div className="student-tuition__summary-icon balance">
                    <CircleDollarSign size={21} />
                  </div>

                  <div>
                    <span>Remaining Balance</span>

                    <strong>{formatMoney(payments.remaining_balance)}</strong>

                    <small>Outstanding tuition</small>
                  </div>
                </article>
              </section>

              {/* Assessment particulars */}
              <section className="student-tuition__panel">
                <div className="student-tuition__panel-header">
                  <h2>Assessment Particulars</h2>

                  <p>Breakdown of your assessed tuition and applicable fees.</p>
                </div>

                <div className="student-tuition__table-wrap">
                  <table>
                    <thead>
                      <tr>
                        <th>Particulars</th>
                        <th>Gross Amount</th>
                        <th>UniFAST</th>
                        <th>Net Amount</th>
                      </tr>
                    </thead>

                    <tbody>
                      {overview.assessment_items.map((item, index) => (
                        <tr key={`${item.item_type}-${index}`}>
                          <td>
                            <strong>{item.item_name || item.item_type}</strong>

                            <small>
                              {item.category_name || item.item_type}
                            </small>
                          </td>

                          <td>{formatMoney(item.gross_amount)}</td>

                          <td>{formatMoney(item.unifast_amount)}</td>

                          <td>{formatMoney(item.net_amount)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <div className="student-tuition__breakdown">
                  <div>
                    <span>Gross assessment</span>

                    <strong>{formatMoney(assessment.total_fees)}</strong>
                  </div>

                  <div>
                    <span>UniFAST deduction</span>

                    <strong>{formatMoney(assessment.unifast_amount)}</strong>
                  </div>

                  <div>
                    <span>Scholarship deduction</span>

                    <strong>
                      {formatMoney(assessment.scholarship_amount)}
                    </strong>
                  </div>

                  <div>
                    <span>Other discounts</span>

                    <strong>{formatMoney(assessment.discount_amount)}</strong>
                  </div>

                  <div className="student-tuition__subtotal">
                    <span>Net assessment</span>

                    <strong>{formatMoney(assessment.total_due)}</strong>
                  </div>

                  <div>
                    <span>Effective tuition payments</span>

                    <strong>{formatMoney(payments.total_paid)}</strong>
                  </div>

                  <div className="student-tuition__total">
                    <span>Remaining Balance</span>

                    <strong>{formatMoney(payments.remaining_balance)}</strong>
                  </div>
                </div>
              </section>
              {overview.assessment_slip_available && (
                <StudentAssessmentSlip
                  key={assessment.billing_id}
                  billingId={assessment.billing_id}
                  studentName={studentName}
                />
              )}
              {overview.payment_history_available && (
                <StudentTuitionPayments
                  key={assessment.billing_id}
                  billingId={assessment.billing_id}
                />
              )}
              {/* Financial information */}
              <section className="student-tuition__notice">
                <AlertCircle size={20} aria-hidden="true" />

                <div>
                  <strong>Tuition Information</strong>

                  <p>
                    Additional service transactions are recorded separately.
                    Please contact the Finance Office for payment concerns or
                    assessment corrections.
                  </p>
                </div>
              </section>
            </>
          )}
      </main>
    </DashboardLayout>
  );
}
