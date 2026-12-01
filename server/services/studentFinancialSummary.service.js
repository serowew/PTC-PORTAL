import db from "../db.js";

function summaryError(status, code, message) {
  const error = new Error(message);

  error.status = status;
  error.code = code;

  return error;
}

function validateId(value) {
  return Number.isInteger(value) && value > 0 && value <= 2147483647;
}

function toCents(value) {
  if (typeof value !== "string" || !/^\d+\.\d{2}$/.test(value)) {
    throw summaryError(
      409,
      "INVALID_FINANCIAL_AMOUNT",
      "A financial record contains an invalid amount.",
    );
  }

  return BigInt(value.replace(".", ""));
}

function fromCents(value) {
  return `${value / 100n}.${String(value % 100n).padStart(2, "0")}`;
}

// Summarize additional service transactions
export function summarizeAdditionalServiceTickets(tickets) {
  let outstandingCents = 0n;
  let paidCents = 0n;

  let pendingCount = 0;
  let paidCount = 0;
  let cancelledCount = 0;
  let refundedCount = 0;
  let unresolvedCount = 0;
  let reviewCount = 0;

  const records = tickets.map((ticket) => {
    const status = ticket.payment_status;

    const paid = toCents(ticket.amount_paid);

    const due = ticket.amount_due === null ? null : toCents(ticket.amount_due);

    let outstanding = 0n;
    let effectivePaid = 0n;
    let requiresReview = false;
    let reviewCode = null;

    switch (status) {
      case "Pending Payment":
        pendingCount++;

        if (due === null) {
          unresolvedCount++;

          requiresReview = true;
          reviewCode = "SERVICE_AMOUNT_NOT_ASSIGNED";
          outstanding = null;
        } else if (paid !== 0n) {
          requiresReview = true;
          reviewCode = "SERVICE_PENDING_PAYMENT_MISMATCH";
          outstanding = null;
        } else {
          outstanding = due;
        }

        break;

      case "Paid":
        paidCount++;

        if (due === null || paid !== due) {
          requiresReview = true;
          reviewCode = "SERVICE_PAID_AMOUNT_MISMATCH";
          outstanding = null;
        } else {
          effectivePaid = paid;
        }

        break;

      case "Cancelled":
        cancelledCount++;

        if (paid > 0n) {
          requiresReview = true;
          reviewCode = "SERVICE_CANCELLED_WITH_PAYMENT";
        }

        break;

      case "Refunded":
        refundedCount++;
        break;

      default:
        requiresReview = true;
        reviewCode = "UNKNOWN_SERVICE_PAYMENT_STATUS";
        outstanding = null;
    }

    if (requiresReview) {
      reviewCount++;
    }

    if (outstanding !== null) {
      outstandingCents += outstanding;
    }

    paidCents += effectivePaid;

    return {
      ...ticket,

      outstanding_amount: outstanding === null ? null : fromCents(outstanding),

      effective_paid_amount: fromCents(effectivePaid),

      requires_review: requiresReview,

      review_code: reviewCode,
    };
  });

  return {
    scope: "All Service Transactions",

    total_transactions: records.length,

    pending_count: pendingCount,

    paid_count: paidCount,

    cancelled_count: cancelledCount,

    refunded_count: refundedCount,

    unresolved_amount_count: unresolvedCount,

    review_count: reviewCount,

    known_outstanding_balance: fromCents(outstandingCents),

    total_effective_paid: fromCents(paidCents),

    balance_complete: reviewCount === 0,

    requires_review: reviewCount > 0,

    transactions: records,
  };
}

// Retrieve separate tuition and service balances
export async function getStudentFinancialSummary({
  studentId,
  academicYearId,
  semesterId,
}) {
  if (
    !validateId(studentId) ||
    !validateId(academicYearId) ||
    ![1, 2].includes(semesterId)
  ) {
    throw summaryError(
      400,
      "INVALID_FINANCIAL_SUMMARY_PARAMETERS",
      "Valid student and academic period identifiers are required.",
    );
  }

  const connection = await db.getConnection();

  let transactionStarted = false;
  let discardConnection = false;

  try {
    // Consistent read-only snapshot
    await connection.query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ");

    await connection.query("START TRANSACTION READ ONLY");

    transactionStarted = true;

    // Retrieve student and selected academic period
    const [studentRows] = await connection.execute(
      `
        SELECT
          s.student_id,
          s.student_number,
          s.first_name,
          s.middle_name,
          s.last_name,
          s.is_archived,
          ay.academic_year_id,
          ay.academic_year,
          sem.semester_id,
          sem.semester_name

        FROM students s

        CROSS JOIN academic_years ay

        CROSS JOIN semesters sem

        WHERE s.student_id = ?
          AND ay.academic_year_id = ?
          AND sem.semester_id = ?

        LIMIT 1
      `,
      [studentId, academicYearId, semesterId],
    );

    const student = studentRows[0];

    if (!student) {
      throw summaryError(
        404,
        "STUDENT_OR_PERIOD_NOT_FOUND",
        "The selected student or academic period was not found.",
      );
    }

    // Retrieve persisted semester assessment
    const [billingRows] = await connection.execute(
      `
        SELECT
          b.billing_id,
          b.billing_status,

          CAST(b.total_fees AS CHAR)
            AS total_fees,

          CAST(b.unifast_amount AS CHAR)
            AS unifast_amount,

          CAST(b.scholarship_amount AS CHAR)
            AS scholarship_amount,

          CAST(b.discount_amount AS CHAR)
            AS discount_amount,

          CAST(b.total_due AS CHAR)
            AS total_due,

          CAST(
            COALESCE(
              (
                SELECT SUM(p.amount_paid)

                FROM payments p

                WHERE p.billing_id = b.billing_id

                  AND NOT EXISTS (
                    SELECT 1
                    FROM payment_reversals pr
                    WHERE pr.payment_id = p.payment_id
                  )
              ),
              0.00
            ) AS CHAR
          ) AS total_paid

        FROM student_billing b

        WHERE b.student_id = ?
          AND b.academic_year_id = ?
          AND b.semester_id = ?

        LIMIT 2
      `,
      [studentId, academicYearId, semesterId],
    );

    if (billingRows.length > 1) {
      throw summaryError(
        409,
        "MULTIPLE_SEMESTER_ASSESSMENTS",
        "Multiple semester assessments require financial review.",
      );
    }

    const billing = billingRows[0] || null;

    let tuition = null;
    let tuitionBalance = null;
    let tuitionReviewRequired = false;

    if (billing) {
      const due = toCents(billing.total_due);
      const paid = toCents(billing.total_paid);

      tuitionBalance = due > paid ? due - paid : 0n;

      const overpayment = paid > due ? paid - due : 0n;

      const expectedStatus =
        tuitionBalance === 0n
          ? "Paid"
          : paid > 0n
            ? "Partially Paid"
            : "Pending";

      tuitionReviewRequired =
        overpayment > 0n || billing.billing_status !== expectedStatus;

      let standing;

      if (overpayment > 0n) {
        standing = "Overpaid - Requires Review";
      } else if (due === 0n) {
        standing =
          toCents(billing.total_fees) > 0n &&
          toCents(billing.unifast_amount) === toCents(billing.total_fees)
            ? "Fully Covered"
            : "No Amount Due";
      } else if (paid === 0n) {
        standing = "Outstanding";
      } else if (tuitionBalance > 0n) {
        standing = "Partially Paid";
      } else {
        standing = "Paid";
      }

      tuition = {
        ...billing,

        remaining_balance: fromCents(tuitionBalance),

        overpayment_amount: fromCents(overpayment),

        financial_standing: standing,

        requires_review: tuitionReviewRequired,
      };
    }

    // Retrieve existing additional service tickets
    const [ticketRows] = await connection.execute(
      `
        SELECT
          ft.ticket_id,
          ft.ticket_number,
          ft.transaction_type_id,

          ftt.transaction_code,
          ftt.transaction_name,

          ft.source_type,
          ft.document_request_id,

          CAST(ft.amount_due AS CHAR)
            AS amount_due,

          CAST(ft.amount_paid AS CHAR)
            AS amount_paid,

          ft.payment_status,
          ft.registrar_status,
          ft.payment_method,
          ft.receipt_number,
          ft.created_at,
          ft.paid_at

        FROM finance_tickets ft

        INNER JOIN finance_transaction_types ftt
          ON ftt.transaction_type_id =
             ft.transaction_type_id

        WHERE ft.student_id = ?

        ORDER BY ft.ticket_id DESC
      `,
      [studentId],
    );

    const services = summarizeAdditionalServiceTickets(ticketRows);

    const serviceBalance = toCents(services.known_outstanding_balance);

    const balanceComplete =
      tuition !== null && !tuitionReviewRequired && services.balance_complete;

    const combinedKnownBalance =
      tuitionBalance === null
        ? null
        : fromCents(tuitionBalance + serviceBalance);

    const result = {
      student: {
        student_id: student.student_id,

        student_number: student.student_number,

        full_name: [student.first_name, student.middle_name, student.last_name]
          .filter(Boolean)
          .join(" "),

        is_archived: Boolean(student.is_archived),
      },

      academic_period: {
        academic_year_id: student.academic_year_id,

        academic_year: student.academic_year,

        semester_id: student.semester_id,

        semester_name: student.semester_name,
      },

      tuition_scope: "Selected Semester",

      assessment_exists: tuition !== null,

      tuition,

      additional_services: services,

      combined_summary: {
        tuition_balance:
          tuitionBalance === null ? null : fromCents(tuitionBalance),

        known_service_balance: services.known_outstanding_balance,

        combined_known_outstanding_balance: combinedKnownBalance,

        combined_outstanding_balance: balanceComplete
          ? combinedKnownBalance
          : null,

        balance_complete: balanceComplete,

        requires_review: tuitionReviewRequired || services.requires_review,

        informational_only: true,
      },

      ledgers_separate: true,

      standard_cor_requires_payment: false,
    };

    await connection.commit();

    transactionStarted = false;

    return result;
  } catch (error) {
    if (transactionStarted) {
      try {
        await connection.rollback();
      } catch (rollbackError) {
        discardConnection = true;

        console.error("FINANCIAL SUMMARY ROLLBACK ERROR:", rollbackError);
      }
    } else {
      discardConnection = true;
    }

    throw error;
  } finally {
    if (discardConnection) {
      connection.destroy();
    } else {
      connection.release();
    }
  }
}
