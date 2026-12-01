import { useEffect, useRef, useState } from "react";
import { AlertCircle, FileText, Printer } from "lucide-react";

import { authService } from "../../../services/auth.service";
import { apiUrl } from "../../../services/api";

interface SlipParticular {
  item_type: string;
  item_name: string;
  category_name?: string | null;
  gross_amount: string;
  unifast_amount: string;
  scholarship_amount: string;
  discount_amount: string;
  net_amount: string;
}

interface AssessmentSlipData {
  success: boolean;
  message?: string;

  assessment_reference: string | number;
  assessment_date: string | null;

  student: {
    student_id: number;
    student_number: string;
    full_name?: string | null;
  };

  academic_information: {
    academic_year: string;
    semester_name: string;
    year_level: number;
  };

  particulars: SlipParticular[];

  financial_summary: {
    tuition_amount: string;
    school_fee_amount: string;
    total_fees: string;
    unifast_amount: string;
    scholarship_amount: string;
    discount_amount: string;
    total_due: string;
    total_paid: string;
    remaining_balance: string;
  };

  billing_status: string;
  financial_standing: string;
  billing_id: number;
  print_ready: boolean;
  official_assessment: boolean;
  is_payment_receipt: boolean;
  notice: string;
}

interface StudentAssessmentSlipProps {
  billingId: number;
  studentName: string;
}

const formatMoney = (value: string) => {
  const amount = Number(value);

  return Number.isFinite(amount)
    ? new Intl.NumberFormat("en-PH", {
        style: "currency",
        currency: "PHP",
        minimumFractionDigits: 2,
      }).format(amount)
    : "—";
};

export default function StudentAssessmentSlip({
  billingId,
  studentName,
}: StudentAssessmentSlipProps) {
  const [open, setOpen] = useState(false);

  const [slip, setSlip] = useState<AssessmentSlipData | null>(null);

  const [loading, setLoading] = useState(false);

  const [error, setError] = useState("");

  const [printError, setPrintError] = useState("");

  const [retryCount, setRetryCount] = useState(0);

  const paperRef = useRef<HTMLDivElement>(null);

  // Load assessment slip
  useEffect(() => {
    if (!open) {
      return;
    }

    const controller = new AbortController();

    const loadSlip = async () => {
      setLoading(true);
      setError("");
      setPrintError("");
      setSlip(null);

      try {
        const response = await authService.authFetch(
          apiUrl(`/api/student/tuition/records/${billingId}/slip`),
          {
            method: "GET",
            cache: "no-store",
            signal: controller.signal,
          },
        );

        const data = (await response.json()) as AssessmentSlipData;

        if (controller.signal.aborted) {
          return;
        }

        if (!response.ok || !data.success) {
          throw new Error(
            data.message || "Unable to load your assessment slip.",
          );
        }

        if (
          data.billing_id !== billingId ||
          !data.official_assessment ||
          !data.print_ready ||
          data.is_payment_receipt !== false ||
          !data.financial_summary ||
          !Array.isArray(data.particulars)
        ) {
          throw new Error("Your assessment slip is incomplete.");
        }

        setSlip(data);
      } catch (error) {
        if (controller.signal.aborted) {
          return;
        }

        setError(
          error instanceof Error
            ? error.message
            : "Unable to load your assessment slip.",
        );
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      }
    };

    void loadSlip();

    return () => controller.abort();
  }, [open, billingId, retryCount]);

  function openPreview() {
    setSlip(null);
    setError("");
    setPrintError("");
    setLoading(true);
    setOpen(true);
  }

  function closePreview() {
    setOpen(false);
    setSlip(null);
    setError("");
    setPrintError("");
    setLoading(false);
  }

  // Print assessment slip
  function printAssessmentSlip() {
    if (
      !slip ||
      !slip.print_ready ||
      slip.billing_id !== billingId ||
      !paperRef.current
    ) {
      return;
    }

    setPrintError("");

    const popup = window.open("", "_blank", "width=900,height=750");

    if (!popup) {
      setPrintError("Please allow pop-ups to print your assessment slip.");

      return;
    }

    try {
      popup.opener = null;

      const document = popup.document;

      document.title = `Assessment Slip - ${slip.student.student_number}`;

      const style = document.createElement("style");

      style.textContent = `
        @page {
          size: A4 portrait;
          margin: 15mm;
        }

        * {
          box-sizing: border-box;
        }

        body {
          margin: 0;
          background: #ffffff;
          color: #17251e;
          font-family: Arial, sans-serif;
          font-size: 11pt;
          line-height: 1.5;
        }

        .student-slip__paper {
          width: 100%;
          padding: 8px;
          background: #ffffff;
          color: #17251e;
        }

        .student-slip__paper-heading {
          text-align: center;
          border-bottom: 2px solid #07512f;
          padding-bottom: 14px;
          margin-bottom: 18px;
        }

        .student-slip__paper-heading h2 {
          font-size: 17pt;
          margin: 0;
        }

        .student-slip__paper-heading h3 {
          font-size: 14pt;
          margin: 12px 0 0;
        }

        .student-slip__paper-heading p {
          margin: 4px 0;
        }

        .student-slip__details {
          display: grid;
          grid-template-columns: 1fr 1fr;
          gap: 8px 20px;
          margin-bottom: 18px;
        }

        .student-slip__details div {
          display: grid;
        }

        .student-slip__details span {
          color: #526158;
          font-size: 10pt;
        }

        table {
          width: 100%;
          border-collapse: collapse;
          font-size: 10pt;
        }

        th, td {
          padding: 9px;
          border: 1px solid #cbd6ce;
          text-align: right;
        }

        th:first-child,
        td:first-child {
          text-align: left;
        }

        th {
          background: #eff4f0;
        }

        tr {
          break-inside: avoid;
        }

        .student-slip__totals {
          width: 65%;
          margin: 18px 0 18px auto;
          break-inside: avoid;
        }

        .student-slip__totals > div {
          display: flex;
          justify-content: space-between;
          gap: 16px;
          padding: 6px 0;
        }

        .student-slip__balance {
          border-top: 2px solid #07512f;
          margin-top: 8px;
          font-size: 13pt;
          font-weight: bold;
        }

        .student-slip__paper-notice {
          margin-top: 20px;
          padding-top: 12px;
          border-top: 1px solid #cbd6ce;
          font-size: 10pt;
          color: #526158;
        }
      `;

      document.head.appendChild(style);

      const paper = document.importNode(paperRef.current, true);

      document.body.replaceChildren(paper);

      popup.focus();
      popup.print();
    } catch {
      popup.close();

      setPrintError("Unable to print your assessment slip.");
    }
  }

  const financial = slip?.financial_summary;

  return (
    <section className="student-tuition__panel student-slip">
      <div className="student-slip__header">
        <div>
          <h2>Assessment Slip</h2>

          <p>View and print your semester assessment.</p>
        </div>

        {!open ? (
          <button
            type="button"
            className="student-tuition__primary"
            onClick={openPreview}
          >
            <FileText size={16} />
            View Assessment Slip
          </button>
        ) : (
          <button
            type="button"
            className="student-slip__secondary"
            onClick={closePreview}
          >
            Close Preview
          </button>
        )}
      </div>

      {open && loading && (
        <div className="student-slip__state" role="status">
          <div className="student-tuition__spinner" />

          <p>Loading assessment slip...</p>
        </div>
      )}

      {open && !loading && error && (
        <div className="student-slip__state" role="alert">
          <AlertCircle size={26} />

          <p>{error}</p>

          <button
            type="button"
            className="student-tuition__primary"
            onClick={() => setRetryCount((previous) => previous + 1)}
          >
            Try Again
          </button>
        </div>
      )}

      {open && !loading && slip && financial && (
        <div className="student-slip__content">
          <div className="student-slip__actions">
            <button
              type="button"
              className="student-tuition__primary"
              onClick={printAssessmentSlip}
            >
              <Printer size={16} />
              Print Assessment Slip
            </button>
          </div>

          {printError && (
            <p className="student-slip__print-error" role="alert">
              {printError}
            </p>
          )}

          <div className="student-slip__paper" ref={paperRef}>
            <header className="student-slip__paper-heading">
              <h2>PATEROS TECHNOLOGICAL COLLEGE</h2>

              <p>Finance Office</p>

              <h3>STUDENT ASSESSMENT SLIP</h3>
            </header>

            <div className="student-slip__details">
              <div>
                <span>Student Name</span>

                <strong>
                  {slip.student.full_name ||
                    studentName ||
                    slip.student.student_number}
                </strong>
              </div>

              <div>
                <span>Student Number</span>

                <strong>{slip.student.student_number}</strong>
              </div>

              <div>
                <span>Academic Year</span>

                <strong>{slip.academic_information.academic_year}</strong>
              </div>

              <div>
                <span>Semester</span>

                <strong>{slip.academic_information.semester_name}</strong>
              </div>

              <div>
                <span>Year Level</span>

                <strong>{slip.academic_information.year_level}</strong>
              </div>

              <div>
                <span>Assessment Reference</span>

                <strong>{slip.assessment_reference}</strong>
              </div>

              <div>
                <span>Assessment Date</span>

                <strong>
                  {slip.assessment_date
                    ? String(slip.assessment_date).slice(0, 10)
                    : "—"}
                </strong>
              </div>

              <div>
                <span>Financial Standing</span>

                <strong>{slip.financial_standing}</strong>
              </div>
            </div>

            <div className="student-slip__table">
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
                  {slip.particulars.map((item, index) => (
                    <tr key={`${item.item_type}-${index}`}>
                      <td>{item.item_name || item.item_type}</td>

                      <td>{formatMoney(item.gross_amount)}</td>

                      <td>{formatMoney(item.unifast_amount)}</td>

                      <td>{formatMoney(item.net_amount)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="student-slip__totals">
              {[
                ["Tuition", financial.tuition_amount],
                ["School fees", financial.school_fee_amount],
                ["Gross assessment", financial.total_fees],
                ["UniFAST deduction", financial.unifast_amount],
                ["Scholarship deduction", financial.scholarship_amount],
                ["Other discounts", financial.discount_amount],
                ["Net assessment", financial.total_due],
                ["Effective tuition payments", financial.total_paid],
              ].map(([label, amount]) => (
                <div key={label}>
                  <span>{label}</span>

                  <strong>{formatMoney(amount)}</strong>
                </div>
              ))}

              <div className="student-slip__balance">
                <span>Remaining Balance</span>

                <strong>{formatMoney(financial.remaining_balance)}</strong>
              </div>
            </div>

            <footer className="student-slip__paper-notice">
              {slip.notice}
            </footer>
          </div>
        </div>
      )}
    </section>
  );
}
