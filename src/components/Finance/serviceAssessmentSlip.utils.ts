export const PAYMENT_CATEGORIES = [
  ["CERTIFICATION", "Certification"],
  ["HONORABLE_DISMISSAL", "Honorable Dismissal"],
  ["COG", "COG"],
  ["CAV", "CAV"],
  ["CTC", "CTC"],
  ["TOR", "TOR"],
  ["COR", "COR"],
  ["TUITION_FEE", "Tuition Fee"],
  ["OTHERS", "Others"],
] as const;

export type ServicePaymentCategory = Exclude<
  (typeof PAYMENT_CATEGORIES)[number][0],
  "TUITION_FEE"
>;

// Normalize the authorized API response into these saved assessment fields.
// Do not use the current student profile or transaction catalog price.
export interface ServiceAssessmentSlipData {
  assessment_id: number;
  ticket_number: string;
  student_name: string;
  student_number: string;
  program_year_section: string;
  last_attendance_at_ptc: string;
  payment_category: ServicePaymentCategory;
  payment_description: string;
  assessed_amount: number | string;
  assessment_method: "AUTOMATIC" | "MANUAL";
  assessed_at: string;
  officer_name: string;
  officer_position: string;
  payment_status: "Pending Payment" | "Paid";
}

export function assessmentDate(value: string): string | null {
  if (typeof value !== "string" || !value.trim()) return null;
  // Database datetime strings without a timezone represent local school time.
  const local =
    /^(\d{4})-(\d{2})-(\d{2})(?:[ T]\d{2}:\d{2}:\d{2}(?:\.\d+)?)?$/.exec(
      value.trim(),
    );
  if (local) {
    const y = Number(local[1]);
    const m = Number(local[2]);
    const d = Number(local[3]);
    const date = new Date(Date.UTC(y, m - 1, d));
    if (
      date.getUTCFullYear() !== y ||
      date.getUTCMonth() !== m - 1 ||
      date.getUTCDate() !== d
    )
      return null;
    return date.toLocaleDateString("en-PH", {
      year: "numeric",
      month: "long",
      day: "numeric",
      timeZone: "UTC",
    });
  }
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return date.toLocaleDateString("en-PH", {
    year: "numeric",
    month: "long",
    day: "numeric",
    timeZone: "Asia/Manila",
  });
}

function validAmount(value: unknown): boolean {
  if (typeof value !== "string" && typeof value !== "number") return false;
  const text = String(value).trim();
  return /^\d{1,10}(\.\d{1,2})?$/.test(text) && Number(text) > 0;
}

export function isValidServiceAssessmentSlip(
  data: ServiceAssessmentSlipData,
): boolean {
  if (
    !data ||
    !Number.isSafeInteger(data.assessment_id) ||
    data.assessment_id <= 0
  )
    return false;
  const required = [
    data.ticket_number,
    data.student_name,
    data.student_number,
    data.program_year_section,
    data.last_attendance_at_ptc,
    data.payment_description,
    data.officer_name,
    data.officer_position,
  ];
  return (
    required.every(
      (value) => typeof value === "string" && value.trim().length > 0,
    ) &&
    PAYMENT_CATEGORIES.some(
      ([key]) => key !== "TUITION_FEE" && key === data.payment_category,
    ) &&
    (data.assessment_method === "AUTOMATIC" ||
      data.assessment_method === "MANUAL") &&
    (data.payment_status === "Pending Payment" ||
      data.payment_status === "Paid") &&
    validAmount(data.assessed_amount) &&
    assessmentDate(data.assessed_at) !== null
  );
}
