import db from "../db.js";

import {
  getOfficialStudentAssessment,
  getStudentAssessmentSlipData,
} from "./tuitionAssessment.service.js";

import {
  getTuitionPaymentHistory,
  getTuitionPaymentReceiptData,
} from "./tuitionPayment.service.js";
function studentTuitionError(status, code, message) {
  const error = new Error(message);

  error.status = status;
  error.code = code;

  return error;
}

function validateStudentTuitionId(value) {
  return Number.isInteger(value) && value > 0 && value <= 2147483647;
}

// Resolve authenticated student
export async function resolveStudentTuitionIdentity(userId) {
  if (!validateStudentTuitionId(userId)) {
    throw studentTuitionError(
      401,
      "INVALID_AUTHENTICATED_USER",
      "A valid authenticated Student account is required.",
    );
  }

  const [rows] = await db.execute(
    `
      SELECT
        student_id,
        student_number,
        first_name,
        middle_name,
        last_name,
        academic_year_id,
        semester_id

      FROM students

      WHERE user_id = ?
        AND is_archived = 0

      LIMIT 2
    `,
    [userId],
  );

  if (rows.length === 0) {
    throw studentTuitionError(
      404,
      "STUDENT_PROFILE_NOT_FOUND",
      "No active Student profile is connected to this account.",
    );
  }

  if (rows.length !== 1) {
    throw studentTuitionError(
      409,
      "STUDENT_IDENTITY_REVIEW_REQUIRED",
      "The Student account requires review.",
    );
  }

  const student = rows[0];

  return {
    student_id: Number(student.student_id),

    student_number: student.student_number,

    first_name: student.first_name,

    middle_name: student.middle_name,

    last_name: student.last_name,

    academic_year_id:
      student.academic_year_id === null
        ? null
        : Number(student.academic_year_id),

    semester_id:
      student.semester_id === null ? null : Number(student.semester_id),
  };
}

// Verify assessment ownership
export async function assertStudentAssessmentOwnership({ userId, billingId }) {
  if (!validateStudentTuitionId(billingId)) {
    throw studentTuitionError(
      400,
      "INVALID_BILLING_ID",
      "A valid billing ID is required.",
    );
  }

  const student = await resolveStudentTuitionIdentity(userId);

  const [rows] = await db.execute(
    `
      SELECT
        billing_id,
        student_id,
        academic_year_id,
        semester_id

      FROM student_billing

      WHERE billing_id = ?
        AND student_id = ?

      LIMIT 1
    `,
    [billingId, student.student_id],
  );

  if (rows.length !== 1) {
    throw studentTuitionError(
      404,
      "STUDENT_ASSESSMENT_NOT_FOUND",
      "The requested tuition assessment was not found.",
    );
  }

  return {
    student,

    billing_id: Number(rows[0].billing_id),

    academic_year_id: Number(rows[0].academic_year_id),

    semester_id: Number(rows[0].semester_id),
  };
}

// Retrieve student's own semester assessment
export async function getStudentTuitionOverview({
  userId,
  academicYearId = null,
  semesterId = null,
}) {
  const student = await resolveStudentTuitionIdentity(userId);

  if ((academicYearId === null) !== (semesterId === null)) {
    throw studentTuitionError(
      400,
      "INVALID_STUDENT_TUITION_PERIOD",
      "Academic year and semester must be provided together.",
    );
  }

  const selectedAcademicYearId = academicYearId ?? student.academic_year_id;

  const selectedSemesterId = semesterId ?? student.semester_id;

  if (
    !validateStudentTuitionId(selectedAcademicYearId) ||
    ![1, 2].includes(selectedSemesterId)
  ) {
    throw studentTuitionError(
      400,
      "INVALID_STUDENT_TUITION_PERIOD",
      "A valid academic year and semester are required.",
    );
  }

  // Verify academic period
  const [periodRows] = await db.execute(
    `
      SELECT
        ay.academic_year_id,
        ay.academic_year,
        sem.semester_id,
        sem.semester_name

      FROM academic_years ay

      CROSS JOIN semesters sem

      WHERE ay.academic_year_id = ?
        AND sem.semester_id = ?
    `,
    [selectedAcademicYearId, selectedSemesterId],
  );

  if (periodRows.length !== 1) {
    throw studentTuitionError(
      404,
      "ACADEMIC_PERIOD_NOT_FOUND",
      "The selected academic period was not found.",
    );
  }

  const academicPeriod = {
    academic_year_id: selectedAcademicYearId,

    academic_year: periodRows[0].academic_year,

    semester_id: selectedSemesterId,

    semester_name: periodRows[0].semester_name,
  };

  // Retrieve assessments belonging to this student
  const [billingRows] = await db.execute(
    `
      SELECT billing_id

      FROM student_billing

      WHERE student_id = ?
        AND academic_year_id = ?
        AND semester_id = ?

      LIMIT 2
    `,
    [student.student_id, selectedAcademicYearId, selectedSemesterId],
  );

  const publicStudent = {
    student_id: student.student_id,

    student_number: student.student_number,

    first_name: student.first_name,

    middle_name: student.middle_name,

    last_name: student.last_name,
  };

  // No assessment generated yet
  if (billingRows.length === 0) {
    return {
      student: publicStudent,

      academic_period: academicPeriod,

      assessment_exists: false,

      assessment: null,

      assessment_items: [],

      payment_summary: null,

      financial_standing: "Not Yet Assessed",

      assessment_slip_available: false,

      payment_history_available: false,

      read_only: true,
    };
  }

  if (billingRows.length !== 1) {
    throw studentTuitionError(
      409,
      "STUDENT_ASSESSMENT_REVIEW_REQUIRED",
      "The semester assessment requires review by the Finance Office.",
    );
  }

  const billingId = Number(billingRows[0].billing_id);

  await assertStudentAssessmentOwnership({
    userId,
    billingId,
  });

  // Reuse official assessment calculation
  const official = await getOfficialStudentAssessment({
    billingId,
  });

  if (
    Number(official.student?.student_id) !== student.student_id ||
    Number(official.billing_id) !== billingId ||
    Number(official.academic_period?.academic_year_id) !==
      selectedAcademicYearId ||
    Number(official.academic_period?.semester_id) !== selectedSemesterId
  ) {
    throw studentTuitionError(
      404,
      "STUDENT_ASSESSMENT_NOT_FOUND",
      "The requested tuition assessment was not found.",
    );
  }

  if (official.integrity?.requires_review !== false) {
    throw studentTuitionError(
      409,
      "STUDENT_ASSESSMENT_REVIEW_REQUIRED",
      "Please contact the Finance Office to review your assessment.",
    );
  }

  const billing = official.billing;

  const paymentSummary = official.payment_summary;

  // Expose student-facing fields only
  const assessment = {
    billing_id: billingId,

    total_fees: billing.total_fees,

    unifast_amount: billing.unifast_amount,

    scholarship_amount: billing.scholarship_amount,

    discount_amount: billing.discount_amount,

    total_due: billing.total_due,

    billing_status: billing.billing_status,

    billing_date: billing.billing_date ?? null,
  };

  const assessmentItems = official.billing_items.map((item) => ({
    item_type: item.item_type,

    item_name: item.item_name,

    category_name: item.category_name,

    gross_amount: item.gross_amount,

    unifast_amount: item.unifast_amount,

    scholarship_amount: item.scholarship_amount,

    discount_amount: item.discount_amount,

    net_amount: item.net_amount,
  }));

  let financialStanding = "Outstanding";

  if (billing.total_due === "0.00") {
    financialStanding =
      billing.unifast_amount !== "0.00" ? "Fully Covered" : "No Amount Due";
  } else if (paymentSummary.remaining_balance === "0.00") {
    financialStanding = "Paid";
  } else if (paymentSummary.total_paid !== "0.00") {
    financialStanding = "Partially Paid";
  }

  return {
    student: publicStudent,

    academic_period: academicPeriod,

    assessment_exists: true,

    assessment,

    assessment_items: assessmentItems,

    payment_summary: {
      recorded_payment_count: paymentSummary.recorded_payment_count,

      active_payment_count: paymentSummary.active_payment_count,

      reversed_payment_count: paymentSummary.reversed_payment_count,

      total_recorded_payments: paymentSummary.total_recorded_payments,

      total_reversed_payments: paymentSummary.total_reversed_payments,

      total_paid: paymentSummary.total_paid,

      remaining_balance: paymentSummary.remaining_balance,
    },

    financial_standing: financialStanding,

    assessment_slip_available: true,

    payment_history_available: true,

    read_only: true,
  };
}
// Calculate assessment deductions
function sumStudentSlipAmounts(items, field) {
  let total = 0n;

  for (const item of items) {
    const value = item[field];

    if (typeof value !== "string" || !/^\d+\.\d{2}$/.test(value)) {
      throw studentTuitionError(
        409,
        "STUDENT_ASSESSMENT_REVIEW_REQUIRED",
        "Please contact the Finance Office to review your assessment.",
      );
    }

    const [whole, decimal] = value.split(".");

    total += BigInt(whole) * 100n + BigInt(decimal);
  }

  return `${total / 100n}.${String(total % 100n).padStart(2, "0")}`;
}

// Retrieve student's own assessment slip
export async function getStudentTuitionAssessmentSlip({ userId, billingId }) {
  // Verify authenticated student ownership
  const ownership = await assertStudentAssessmentOwnership({
    userId,
    billingId,
  });

  // Retrieve official assessment slip
  const slip = await getStudentAssessmentSlipData({
    billingId,
  });

  // Verify returned assessment ownership
  if (
    Number(slip.student?.student_id) !== ownership.student.student_id ||
    Number(slip.academic_information?.academic_year_id) !==
      ownership.academic_year_id ||
    Number(slip.academic_information?.semester_id) !== ownership.semester_id
  ) {
    throw studentTuitionError(
      404,
      "STUDENT_ASSESSMENT_NOT_FOUND",
      "The requested tuition assessment was not found.",
    );
  }

  if (
    slip.official_assessment !== true ||
    slip.print_ready !== true ||
    !Array.isArray(slip.particulars) ||
    slip.particulars.length === 0
  ) {
    throw studentTuitionError(
      409,
      "STUDENT_ASSESSMENT_REVIEW_REQUIRED",
      "Please contact the Finance Office to review your assessment.",
    );
  }

  // Expose assessment particulars only
  const particulars = slip.particulars.map((item) => ({
    item_type: item.item_type,

    item_name: item.item_name,

    category_name: item.category_name,

    gross_amount: item.gross_amount,

    unifast_amount: item.unifast_amount,

    scholarship_amount: item.scholarship_amount,

    discount_amount: item.discount_amount,

    net_amount: item.net_amount,
  }));

  const financial = slip.financial_summary;

  return {
    document_type: "Student Assessment Slip",

    institution: {
      name: "Pateros Technological College",
      department: "Finance Office",
    },

    billing_id: ownership.billing_id,

    assessment_reference: slip.assessment_reference,

    assessment_date: slip.assessment_date,

    student: {
      student_id: ownership.student.student_id,

      student_number: slip.student.student_number,

      full_name: slip.student.full_name,
    },

    academic_information: {
      academic_year_id: ownership.academic_year_id,

      academic_year: slip.academic_information.academic_year,

      semester_id: ownership.semester_id,

      semester_name: slip.academic_information.semester_name,

      year_level: slip.academic_information.year_level,
    },

    particulars,

    financial_summary: {
      tuition_amount: financial.tuition_amount,

      school_fee_amount: financial.school_fee_amount,

      total_fees: financial.total_fees,

      unifast_amount: sumStudentSlipAmounts(particulars, "unifast_amount"),

      scholarship_amount: sumStudentSlipAmounts(
        particulars,
        "scholarship_amount",
      ),

      discount_amount: sumStudentSlipAmounts(particulars, "discount_amount"),

      total_due: financial.total_due,

      total_paid: financial.total_paid,

      remaining_balance: financial.remaining_balance,
    },

    billing_status: slip.billing_status,

    financial_standing: slip.financial_standing,

    official_assessment: true,

    print_ready: true,

    is_payment_receipt: false,

    notice: "This assessment slip is not an official payment receipt.",

    read_only: true,
  };
}
// Retrieve student's own tuition payment history
export async function getStudentTuitionPaymentHistory({ userId, billingId }) {
  const ownership = await assertStudentAssessmentOwnership({
    userId,
    billingId,
  });

  const history = await getTuitionPaymentHistory({
    billingId,
  });

  // Verify returned record ownership
  if (
    Number(history.billing_id) !== billingId ||
    Number(history.student?.student_id) !== ownership.student.student_id ||
    Number(history.academic_period?.academic_year_id) !==
      ownership.academic_year_id ||
    Number(history.academic_period?.semester_id) !== ownership.semester_id
  ) {
    throw studentTuitionError(
      404,
      "STUDENT_ASSESSMENT_NOT_FOUND",
      "The requested tuition assessment was not found.",
    );
  }

  if (history.integrity?.requires_review !== false) {
    throw studentTuitionError(
      409,
      "STUDENT_PAYMENT_REVIEW_REQUIRED",
      "Please contact the Finance Office to review your payment records.",
    );
  }

  // Exclude internal Finance information
  const payments = history.payments.map((payment) => ({
    payment_id: payment.payment_id,

    receipt_number: payment.receipt_number,

    amount_paid: payment.amount_paid,

    effective_amount: payment.effective_amount,

    payment_method: payment.payment_method,

    payment_date: payment.payment_date,

    payment_status: payment.payment_status,

    is_reversed: payment.is_reversed,

    reversed_at: payment.is_reversed
      ? (payment.reversal?.reversed_at ?? null)
      : null,

    balance_at_posting: {
      previous_balance: payment.balance_at_posting.previous_remaining_balance,

      total_paid_at_posting: payment.balance_at_posting.updated_total_paid,

      balance_after_payment:
        payment.balance_at_posting.updated_remaining_balance,
    },

    receipt_available: true,

    valid_as_active_payment: !payment.is_reversed,
  }));

  const summary = history.payment_summary;

  return {
    billing_id: billingId,

    student: {
      student_id: ownership.student.student_id,

      student_number: ownership.student.student_number,

      first_name: ownership.student.first_name,

      middle_name: ownership.student.middle_name,

      last_name: ownership.student.last_name,
    },

    academic_period: {
      academic_year_id: ownership.academic_year_id,

      academic_year: history.academic_period.academic_year,

      semester_id: ownership.semester_id,

      semester_name: history.academic_period.semester_name,
    },

    assessment: {
      total_fees: history.assessment.total_fees,

      unifast_amount: history.assessment.unifast_amount,

      scholarship_amount: history.assessment.scholarship_amount,

      discount_amount: history.assessment.discount_amount,

      total_due: history.assessment.total_due,

      billing_status: history.assessment.billing_status,
    },

    payment_summary: {
      recorded_payment_count: summary.recorded_payment_count,

      active_payment_count: summary.active_payment_count,

      reversed_payment_count: summary.reversed_payment_count,

      total_recorded_payments: summary.total_recorded_payments,

      total_reversed_payments: summary.total_reversed_payments,

      total_paid: summary.total_paid,

      remaining_balance: summary.remaining_balance,
    },

    payments,

    scope: "Tuition Payments Only",

    read_only: true,
  };
}
// Retrieve student's own tuition receipt
export async function getStudentTuitionPaymentReceipt({
  userId,
  billingId,
  paymentId,
}) {
  if (!validateStudentTuitionId(paymentId)) {
    throw studentTuitionError(
      400,
      "INVALID_PAYMENT_IDENTIFIER",
      "A valid payment ID is required.",
    );
  }

  const ownership = await assertStudentAssessmentOwnership({
    userId,
    billingId,
  });

  const receipt = await getTuitionPaymentReceiptData({
    billingId,
    paymentId,
  });

  // Verify returned receipt ownership
  if (
    Number(receipt.billing_id) !== billingId ||
    Number(receipt.payment_id) !== paymentId ||
    Number(receipt.student?.student_id) !== ownership.student.student_id ||
    Number(receipt.academic_period?.academic_year_id) !==
      ownership.academic_year_id ||
    Number(receipt.academic_period?.semester_id) !== ownership.semester_id
  ) {
    throw studentTuitionError(
      404,
      "STUDENT_PAYMENT_NOT_FOUND",
      "The requested tuition payment was not found.",
    );
  }

  if (
    receipt.receipt_integrity_verified !== true ||
    receipt.historical_snapshot_verified !== true
  ) {
    throw studentTuitionError(
      409,
      "STUDENT_PAYMENT_REVIEW_REQUIRED",
      "Please contact the Finance Office to review your payment records.",
    );
  }

  const financial = receipt.financial_summary;

  const current = receipt.current_financial_information;

  const isReversed = receipt.is_reversed === true;

  return {
    document_type: "Tuition Payment Receipt Record",

    institution: {
      name: "Pateros Technological College",
      department: "Finance Office",
    },

    student: {
      student_id: ownership.student.student_id,

      student_number: ownership.student.student_number,

      first_name: ownership.student.first_name,

      middle_name: ownership.student.middle_name,

      last_name: ownership.student.last_name,
    },

    academic_period: {
      academic_year_id: ownership.academic_year_id,

      academic_year: receipt.academic_period.academic_year,

      semester_id: ownership.semester_id,

      semester_name: receipt.academic_period.semester_name,
    },

    billing_id: billingId,

    payment_id: paymentId,

    receipt_number: receipt.receipt_number,

    payment_date: receipt.payment_date,

    payment_method: receipt.payment_method,

    particulars: [
      {
        description: "Tuition Payment",

        amount: financial.amount_paid,
      },
    ],

    financial_summary: {
      original_assessment: financial.original_assessment,

      previous_total_paid: financial.previous_total_paid,

      previous_balance: financial.previous_balance,

      amount_paid: financial.amount_paid,

      total_paid_at_posting: financial.total_paid_at_posting,

      balance_after_payment: financial.balance_after_payment,

      billing_status_at_posting: financial.billing_status_at_posting,
    },

    current_financial_information: {
      total_paid: current.total_paid,

      remaining_balance: current.remaining_balance,

      billing_status: current.billing_status,
    },

    payment_status: receipt.payment_status,

    is_reversed: isReversed,

    reversed_at: isReversed ? (receipt.reversal?.reversed_at ?? null) : null,

    receipt_data_ready: !isReversed && receipt.receipt_data_ready === true,

    valid_as_active_payment: !isReversed,

    existing_receipt: true,

    new_receipt_generated: false,

    notice: isReversed
      ? "This payment has been reversed and is not valid proof of an active payment."
      : "This record displays your previously recorded tuition payment. No new receipt number has been issued.",

    read_only: true,
  };
}
// Retrieve available student academic years
export async function getStudentTuitionPeriods({ userId }) {
  const student = await resolveStudentTuitionIdentity(userId);

  const [rows] = await db.execute(
    `
      SELECT
        ay.academic_year_id,
        ay.academic_year

      FROM academic_years ay

      WHERE ay.academic_year_id = ?

        OR EXISTS (
          SELECT 1

          FROM student_billing b

          WHERE b.student_id = ?
            AND b.academic_year_id =
                ay.academic_year_id
            AND b.semester_id IN (1, 2)
        )

      ORDER BY ay.academic_year DESC,
               ay.academic_year_id DESC
    `,
    [student.academic_year_id, student.student_id],
  );

  return {
    academic_years: rows.map((row) => ({
      academic_year_id: Number(row.academic_year_id),

      academic_year: row.academic_year,
    })),

    semesters: [
      {
        semester_id: 1,
        semester_name: "First Semester",
      },
      {
        semester_id: 2,
        semester_name: "Second Semester",
      },
    ],

    current_period: {
      academic_year_id: student.academic_year_id,

      semester_id: student.semester_id,
    },

    read_only: true,
  };
}
