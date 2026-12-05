import {
  PAYMENT_CATEGORIES,
  assessmentDate,
  isValidServiceAssessmentSlip,
} from "./serviceAssessmentSlip.utils";
import type { ServiceAssessmentSlipData } from "./serviceAssessmentSlip.utils";
import "../../styles/ServiceAssessmentSlip.css";

interface ServiceAssessmentSlipProps {
  data: ServiceAssessmentSlipData;
  canView: boolean;
}

function Field({ label, value }: { label: string; value: string }) {
  return (
    <div className="sas-field">
      <span>{label}</span>
      <strong>{value}</strong>
    </div>
  );
}

export default function ServiceAssessmentSlip({
  data,
  canView,
}: ServiceAssessmentSlipProps) {
  if (canView !== true || !isValidServiceAssessmentSlip(data)) {
    return (
      <p className="sas-unavailable" role="status">
        Assessment slip unavailable. A valid completed assessment and viewing
        permission are required.
      </p>
    );
  }
  const date = assessmentDate(data.assessed_at) ?? "";
  const amount = Number(data.assessed_amount).toLocaleString("en-PH", {
    style: "currency",
    currency: "PHP",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return (
    <article
      className="sas-paper"
      aria-label="Service assessment order of payment slip"
    >
      <header className="sas-heading">
        <h2>PATEROS TECHNOLOGICAL COLLEGE</h2>
        <p>College St., Sto. Rosario Kanluran, Pateros, Metro Manila</p>
        <h3>ASSESSMENT / ORDER OF PAYMENT SLIP</h3>
      </header>
      <div className="sas-reference">
        <span>
          Ticket No.: <strong>{data.ticket_number}</strong>
        </span>
        <span>
          Assessment No.: <strong>{data.assessment_id}</strong>
        </span>
      </div>
      <section className="sas-information" aria-label="Student information">
        <Field label="Date:" value={date} />
        <Field label="Name of Student:" value={data.student_name} />
        <Field
          label="Program/Yr. & Section:"
          value={data.program_year_section}
        />
        <Field label="Student No.:" value={data.student_number} />
        <Field
          label="Last Attendance at PTC:"
          value={data.last_attendance_at_ptc}
        />
      </section>
      <section className="sas-payment" aria-label="Payment details">
        <h4>Payment for:</h4>
        <div className="sas-categories">
          {PAYMENT_CATEGORIES.map(([key, label]) => {
            const selected = data.payment_category === key;
            return (
              <div key={key} className="sas-category">
                <span className="sas-check" aria-hidden="true">
                  {selected ? "✓" : ""}
                </span>
                <span>
                  {label}
                  {selected && <span className="sas-sr-only"> (selected)</span>}
                </span>
              </div>
            );
          })}
        </div>
        <Field label="Payment Description:" value={data.payment_description} />
        <div className="sas-amount">
          <span>Amount to be paid:</span>
          <strong>{amount}</strong>
        </div>
      </section>
      <div className="sas-officer">
        <span>Assessed by:</span>
        <div>
          <strong>{data.officer_name}</strong>
          <span>{data.officer_position}</span>
        </div>
      </div>
      <footer className="sas-footer">
        <p>
          Assessment Method:{" "}
          {data.assessment_method === "AUTOMATIC" ? "Automatic" : "Manual"}
        </p>
        <p className="sas-payment-status">
          {data.payment_status === "Paid"
            ? "PAID — No further payment required"
            : "PENDING PAYMENT"}
        </p>
        <p>System-generated assessment. This is not an official receipt.</p>
      </footer>
    </article>
  );
}
