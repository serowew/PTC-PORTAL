import db from "../db.js";

function reportError(status, code, message) {
  const error = new Error(message);

  error.status = status;
  error.code = code;

  return error;
}

function isValidReportId(value) {
  return Number.isInteger(value) && value > 0 && value <= 2147483647;
}

// Retrieve semester tuition summary
export async function getSemesterTuitionSummary({
  academicYearId,
  semesterId,
}) {
  if (!isValidReportId(academicYearId) || ![1, 2].includes(semesterId)) {
    throw reportError(
      400,
      "INVALID_FINANCE_REPORT_PERIOD",
      "A valid academic year and semester are required.",
    );
  }

  const [rows] = await db.execute(
    `
      SELECT
        ay.academic_year_id,
        ay.academic_year,
        sem.semester_id,
        sem.semester_name,

        COUNT(b.billing_id)
          AS assessment_count,

        COUNT(DISTINCT b.student_id)
          AS assessed_student_count,

        COALESCE(SUM(
          CASE
            WHEN b.total_due = 0
             AND b.total_fees > 0
             AND b.unifast_amount = b.total_fees
            THEN 1 ELSE 0
          END
        ), 0) AS fully_covered_count,

        COALESCE(SUM(
          CASE
            WHEN b.total_due = 0
             AND NOT (
               b.total_fees > 0
               AND b.unifast_amount = b.total_fees
             )
            THEN 1 ELSE 0
          END
        ), 0) AS other_zero_due_count,

        COALESCE(SUM(
          CASE
            WHEN b.total_due > 0
             AND COALESCE(p.effective_paid, 0)
                 = b.total_due
            THEN 1 ELSE 0
          END
        ), 0) AS fully_paid_count,

        COALESCE(SUM(
          CASE
            WHEN b.total_due > 0
             AND COALESCE(p.effective_paid, 0) > 0
             AND COALESCE(p.effective_paid, 0)
                 < b.total_due
            THEN 1 ELSE 0
          END
        ), 0) AS partially_paid_count,

        COALESCE(SUM(
          CASE
            WHEN b.total_due > 0
             AND COALESCE(p.effective_paid, 0) = 0
            THEN 1 ELSE 0
          END
        ), 0) AS unpaid_count,

        COALESCE(SUM(
          CASE
            WHEN b.total_due >
                 COALESCE(p.effective_paid, 0)
            THEN 1 ELSE 0
          END
        ), 0) AS outstanding_count,

        COALESCE(SUM(
          CASE
            WHEN COALESCE(p.effective_paid, 0)
                 > b.total_due
            THEN 1 ELSE 0
          END
        ), 0) AS overpaid_count,

        CAST(CAST(
          COALESCE(SUM(b.total_fees), 0)
          AS DECIMAL(24, 2)
        ) AS CHAR) AS gross_assessment,

        CAST(CAST(
          COALESCE(SUM(b.unifast_amount), 0)
          AS DECIMAL(24, 2)
        ) AS CHAR) AS unifast_coverage,

        CAST(CAST(
          COALESCE(SUM(b.scholarship_amount), 0)
          AS DECIMAL(24, 2)
        ) AS CHAR) AS scholarship_deductions,

        CAST(CAST(
          COALESCE(SUM(b.discount_amount), 0)
          AS DECIMAL(24, 2)
        ) AS CHAR) AS other_discounts,

        CAST(CAST(
          COALESCE(SUM(b.total_due), 0)
          AS DECIMAL(24, 2)
        ) AS CHAR) AS net_assessment,

        COALESCE(SUM(p.recorded_payment_count), 0)
          AS recorded_payment_count,

        COALESCE(SUM(p.active_payment_count), 0)
          AS active_payment_count,

        COALESCE(SUM(p.reversed_payment_count), 0)
          AS reversed_payment_count,

        CAST(CAST(
          COALESCE(SUM(p.recorded_amount), 0)
          AS DECIMAL(24, 2)
        ) AS CHAR) AS total_recorded_payments,

        CAST(CAST(
          COALESCE(SUM(p.reversed_amount), 0)
          AS DECIMAL(24, 2)
        ) AS CHAR) AS total_reversed_payments,

        CAST(CAST(
          COALESCE(SUM(p.effective_paid), 0)
          AS DECIMAL(24, 2)
        ) AS CHAR) AS total_paid,

        CAST(CAST(
          COALESCE(SUM(
            GREATEST(
              b.total_due -
                COALESCE(p.effective_paid, 0),
              0
            )
          ), 0)
          AS DECIMAL(24, 2)
        ) AS CHAR) AS remaining_balance,

        CAST(CAST(
          COALESCE(SUM(
            GREATEST(
              COALESCE(p.effective_paid, 0) -
                b.total_due,
              0
            )
          ), 0)
          AS DECIMAL(24, 2)
        ) AS CHAR) AS overpayment_amount,

        COALESCE(SUM(
          CASE
            WHEN b.billing_id IS NOT NULL

             AND b.billing_status <>
               CASE
                 WHEN COALESCE(p.effective_paid, 0)
                      >= b.total_due
                 THEN 'Paid'

                 WHEN COALESCE(p.effective_paid, 0) > 0
                 THEN 'Partially Paid'

                 ELSE 'Pending'
               END

            THEN 1 ELSE 0
          END
        ), 0) AS status_mismatch_count

      FROM academic_years ay

      CROSS JOIN semesters sem

      LEFT JOIN student_billing b
        ON b.academic_year_id = ay.academic_year_id
       AND b.semester_id = sem.semester_id

      LEFT JOIN (
        SELECT
          pay.billing_id,

          COUNT(pay.payment_id)
            AS recorded_payment_count,

          SUM(
            CASE
              WHEN pr.reversal_id IS NULL
              THEN 1 ELSE 0
            END
          ) AS active_payment_count,

          SUM(
            CASE
              WHEN pr.reversal_id IS NOT NULL
              THEN 1 ELSE 0
            END
          ) AS reversed_payment_count,

          SUM(pay.amount_paid)
            AS recorded_amount,

          SUM(
            CASE
              WHEN pr.reversal_id IS NOT NULL
              THEN pay.amount_paid
              ELSE 0.00
            END
          ) AS reversed_amount,

          SUM(
            CASE
              WHEN pr.reversal_id IS NULL
              THEN pay.amount_paid
              ELSE 0.00
            END
          ) AS effective_paid

        FROM payments pay

        INNER JOIN student_billing period_billing
          ON period_billing.billing_id =
             pay.billing_id

        LEFT JOIN payment_reversals pr
          ON pr.payment_id = pay.payment_id

        WHERE period_billing.academic_year_id = ?
          AND period_billing.semester_id = ?

        GROUP BY pay.billing_id

      ) p ON p.billing_id = b.billing_id

      WHERE ay.academic_year_id = ?
        AND sem.semester_id = ?

      GROUP BY
        ay.academic_year_id,
        ay.academic_year,
        sem.semester_id,
        sem.semester_name
    `,
    [academicYearId, semesterId, academicYearId, semesterId],
  );

  if (rows.length !== 1) {
    throw reportError(
      404,
      "FINANCE_REPORT_PERIOD_NOT_FOUND",
      "The selected academic period was not found.",
    );
  }

  const row = rows[0];

  const assessmentCount = Number(row.assessment_count);

  const statusMismatchCount = Number(row.status_mismatch_count);

  const overpaidCount = Number(row.overpaid_count);

  const hasAssessments = assessmentCount > 0;

  return {
    academic_period: {
      academic_year_id: Number(row.academic_year_id),

      academic_year: row.academic_year,

      semester_id: Number(row.semester_id),

      semester_name: row.semester_name,
    },

    assessment_summary: {
      assessment_count: assessmentCount,

      assessed_student_count: Number(row.assessed_student_count),

      fully_covered_count: Number(row.fully_covered_count),

      other_zero_due_count: Number(row.other_zero_due_count),

      fully_paid_count: Number(row.fully_paid_count),

      partially_paid_count: Number(row.partially_paid_count),

      unpaid_count: Number(row.unpaid_count),

      outstanding_count: Number(row.outstanding_count),

      overpaid_count: overpaidCount,
    },

    financial_summary: {
      gross_assessment: row.gross_assessment,

      unifast_coverage: row.unifast_coverage,

      scholarship_deductions: row.scholarship_deductions,

      other_discounts: row.other_discounts,

      net_assessment: row.net_assessment,

      total_recorded_payments: row.total_recorded_payments,

      total_reversed_payments: row.total_reversed_payments,

      total_paid: row.total_paid,

      remaining_balance: row.remaining_balance,

      overpayment_amount: row.overpayment_amount,
    },

    payment_summary: {
      recorded_payment_count: Number(row.recorded_payment_count),

      active_payment_count: Number(row.active_payment_count),

      reversed_payment_count: Number(row.reversed_payment_count),
    },

    integrity: {
      status_mismatch_count: statusMismatchCount,

      overpaid_count: overpaidCount,

      requires_review: statusMismatchCount > 0 || overpaidCount > 0,
    },

    has_assessments: hasAssessments,

    report_status: hasAssessments ? "Available" : "No Assessments",

    report_type: "Semester Tuition Financial Summary",

    report_basis: "Current Assessment and Effective Payment Balances",

    scope: "Tuition Assessment Ledger Only",

    additional_services_included: false,

    generated_at: new Date().toISOString(),

    read_only: true,
  };
}

// Report export limits
const FINANCE_REPORT_PAGE_SIZE = 50;
const FINANCE_REPORT_EXPORT_LIMIT = 5000;

function resolveFinanceReportPageSize(page, exportAll) {
  if (typeof exportAll !== "boolean") {
    throw reportError(
      400,
      "INVALID_REPORT_EXPORT_MODE",
      "The selected report export mode is invalid.",
    );
  }

  if (exportAll && page !== 1) {
    throw reportError(
      400,
      "INVALID_REPORT_EXPORT_PAGE",
      "Complete report exports must start from page 1.",
    );
  }

  return exportAll ? FINANCE_REPORT_EXPORT_LIMIT : FINANCE_REPORT_PAGE_SIZE;
}

function assertFinanceReportExportLimit(exportAll, totalRecords) {
  if (exportAll && totalRecords > FINANCE_REPORT_EXPORT_LIMIT) {
    throw reportError(
      409,
      "FINANCE_REPORT_EXPORT_LIMIT_EXCEEDED",
      "The report exceeds 5,000 records. Narrow the report filters before exporting.",
    );
  }
}
// Semester UniFAST coverage and beneficiary report
export async function getSemesterUniFASTReport({
  academicYearId,
  semesterId,
  page = 1,
  exportAll = false,
}) {
  if (!isValidReportId(academicYearId) || ![1, 2].includes(semesterId)) {
    throw reportError(
      400,
      "INVALID_FINANCE_REPORT_PERIOD",
      "A valid academic year and semester are required.",
    );
  }

  if (!Number.isInteger(page) || page < 1 || page > 1000000) {
    throw reportError(
      400,
      "INVALID_REPORT_PAGE",
      "A valid report page is required.",
    );
  }

  const pageSize = resolveFinanceReportPageSize(page, exportAll);

  const offset = (page - 1) * pageSize;

  let connection = null;
  let transactionStarted = false;

  try {
    connection = await db.getConnection();

    await connection.query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ");

    await connection.query("START TRANSACTION READ ONLY");

    transactionStarted = true;

    // Verify academic period
    const [periodRows] = await connection.execute(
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
      [academicYearId, semesterId],
    );

    if (periodRows.length !== 1) {
      throw reportError(
        404,
        "FINANCE_REPORT_PERIOD_NOT_FOUND",
        "The selected academic period was not found.",
      );
    }

    const period = periodRows[0];

    // Aggregate applications and assessment coverage
    const [summaryRows] = await connection.execute(
      `
        SELECT
          COUNT(a.application_id)
            AS total_applications,

          COALESCE(SUM(
            CASE WHEN a.status = 'Pending'
              THEN 1 ELSE 0 END
          ), 0) AS pending_count,

          COALESCE(SUM(
            CASE WHEN a.status = 'Under Review'
              THEN 1 ELSE 0 END
          ), 0) AS under_review_count,

          COALESCE(SUM(
            CASE WHEN a.status = 'Returned'
              THEN 1 ELSE 0 END
          ), 0) AS returned_count,

          COALESCE(SUM(
            CASE WHEN a.status = 'Approved'
              THEN 1 ELSE 0 END
          ), 0) AS approved_count,

          COALESCE(SUM(
            CASE WHEN a.status = 'Rejected'
              THEN 1 ELSE 0 END
          ), 0) AS rejected_count,

          COALESCE(SUM(
            CASE
              WHEN a.status IN (
                'Pending',
                'Under Review',
                'Returned'
              )
              THEN 1 ELSE 0
            END
          ), 0) AS unresolved_count,

          COALESCE(SUM(
            CASE
              WHEN a.status = 'Approved'
                AND b.billing_id IS NOT NULL
              THEN 1 ELSE 0
            END
          ), 0) AS approved_with_assessment_count,

          COALESCE(SUM(
            CASE
              WHEN a.status = 'Approved'
                AND b.billing_id IS NULL
              THEN 1 ELSE 0
            END
          ), 0) AS approved_without_assessment_count,

          COALESCE(SUM(
            CASE
              WHEN b.billing_id IS NOT NULL
                AND b.unifast_amount > 0
              THEN 1 ELSE 0
            END
          ), 0) AS applied_coverage_count,

          CAST(CAST(
            COALESCE(SUM(
              CASE
                WHEN a.status = 'Approved'
                THEN COALESCE(a.coverage_amount, 0)
                ELSE 0.00
              END
            ), 0)
            AS DECIMAL(24, 2)
          ) AS CHAR) AS approved_coverage_amount,

          CAST(CAST(
            COALESCE(SUM(b.unifast_amount), 0)
            AS DECIMAL(24, 2)
          ) AS CHAR) AS applied_coverage_amount,

          CAST(CAST(
            COALESCE(SUM(
              CASE
                WHEN a.status = 'Approved'
                THEN GREATEST(
                  COALESCE(a.coverage_amount, 0) -
                    COALESCE(b.unifast_amount, 0),
                  0
                )
                ELSE 0.00
              END
            ), 0)
AS DECIMAL(24, 2)
) AS CHAR) AS approved_coverage_not_applied,

          CAST(CAST(
            COALESCE(SUM(
              CASE
                WHEN a.status = 'Approved'
                  AND b.billing_id IS NULL
                THEN COALESCE(a.coverage_amount, 0)
                ELSE 0.00
              END
            ), 0)
    AS DECIMAL(24, 2)
) AS CHAR) AS approved_unassessed_coverage,

          COALESCE(SUM(
            CASE
              WHEN a.status = 'Approved'
                AND (
                  a.coverage_amount IS NULL
                  OR a.coverage_amount <= 0
                  OR a.reviewed_by IS NULL
                  OR a.reviewed_at IS NULL
                  OR NULLIF(
                    TRIM(a.beneficiary_reference),
                    ''
                  ) IS NULL
                )
              THEN 1 ELSE 0
            END
          ), 0) AS invalid_approval_count,

          COALESCE(SUM(
            CASE
              WHEN b.unifast_amount > 0
                AND (
                  a.application_id IS NULL
                  OR a.status <> 'Approved'
                )
              THEN 1 ELSE 0
            END
          ), 0) AS coverage_without_approval_count,

          COALESCE(SUM(
            CASE
              WHEN a.status = 'Approved'
                AND b.unifast_amount >
                    COALESCE(a.coverage_amount, 0)
              THEN 1 ELSE 0
            END
          ), 0) AS excessive_coverage_count

        FROM (
          SELECT student_id
          FROM unifast_applications
          WHERE academic_year_id = ?
            AND semester_id = ?

          UNION

          SELECT student_id
          FROM student_billing
          WHERE academic_year_id = ?
            AND semester_id = ?
        ) scoped_students

        LEFT JOIN unifast_applications a
          ON a.student_id = scoped_students.student_id
         AND a.academic_year_id = ?
         AND a.semester_id = ?

        LEFT JOIN student_billing b
          ON b.student_id = scoped_students.student_id
         AND b.academic_year_id = ?
         AND b.semester_id = ?
      `,
      [
        academicYearId,
        semesterId,

        academicYearId,
        semesterId,

        academicYearId,
        semesterId,

        academicYearId,
        semesterId,
      ],
    );

    const summary = summaryRows[0];

    assertFinanceReportExportLimit(
      exportAll,
      Number(summary.total_applications),
    );

    // Retrieve application and beneficiary records
    const [applicationRows] = await connection.execute(
      `
          SELECT
            a.application_id,
            a.student_id,
            a.year_level,
            a.status,

            s.student_number,
            s.first_name,
            s.middle_name,
            s.last_name,

            CASE
              WHEN a.status = 'Approved'
              THEN CAST(a.coverage_amount AS CHAR)
              ELSE NULL
            END AS approved_coverage_amount,

            b.billing_id,

            CAST(b.unifast_amount AS CHAR)
              AS applied_coverage_amount,

            CAST(b.total_due AS CHAR)
              AS assessment_total_due,

            b.billing_status,

            DATE_FORMAT(
              a.reviewed_at,
              '%Y-%m-%d %H:%i:%s'
            ) AS reviewed_at

          FROM unifast_applications a

          INNER JOIN students s
            ON s.student_id = a.student_id

          LEFT JOIN student_billing b
            ON b.student_id = a.student_id
           AND b.academic_year_id =
               a.academic_year_id
           AND b.semester_id = a.semester_id

          WHERE a.academic_year_id = ?
            AND a.semester_id = ?

          ORDER BY
            s.student_number ASC,
            a.application_id ASC

          LIMIT ? OFFSET ?
        `,
      [academicYearId, semesterId, pageSize, offset],
    );

    const applications = applicationRows.map((row) => ({
      application_id: Number(row.application_id),

      student_id: Number(row.student_id),

      student_number: row.student_number,

      student_name: [row.first_name, row.middle_name, row.last_name]
        .filter(Boolean)
        .join(" "),

      year_level: Number(row.year_level),

      application_status: row.status,

      approved_coverage_amount: row.approved_coverage_amount,

      assessment_exists: row.billing_id !== null,

      billing_id: row.billing_id === null ? null : Number(row.billing_id),

      applied_coverage_amount: row.applied_coverage_amount,

      assessment_total_due: row.assessment_total_due,

      billing_status: row.billing_status,

      reviewed_at: row.reviewed_at,
    }));

    const totalApplications = Number(summary.total_applications);

    const invalidApprovalCount = Number(summary.invalid_approval_count);

    const coverageWithoutApprovalCount = Number(
      summary.coverage_without_approval_count,
    );

    const excessiveCoverageCount = Number(summary.excessive_coverage_count);

    const totalPages = Math.ceil(totalApplications / pageSize);

    const result = {
      academic_period: {
        academic_year_id: Number(period.academic_year_id),

        academic_year: period.academic_year,

        semester_id: Number(period.semester_id),

        semester_name: period.semester_name,
      },

      application_summary: {
        total_applications: totalApplications,

        pending_count: Number(summary.pending_count),

        under_review_count: Number(summary.under_review_count),

        returned_count: Number(summary.returned_count),

        approved_count: Number(summary.approved_count),

        rejected_count: Number(summary.rejected_count),

        unresolved_count: Number(summary.unresolved_count),
      },

      beneficiary_summary: {
        approved_beneficiary_count: Number(summary.approved_count),

        approved_with_assessment_count: Number(
          summary.approved_with_assessment_count,
        ),

        approved_without_assessment_count: Number(
          summary.approved_without_assessment_count,
        ),

        applied_coverage_count: Number(summary.applied_coverage_count),
      },

      coverage_summary: {
        approved_coverage_amount: summary.approved_coverage_amount,

        applied_coverage_amount: summary.applied_coverage_amount,

        approved_coverage_not_applied: summary.approved_coverage_not_applied,

        approved_unassessed_coverage: summary.approved_unassessed_coverage,
      },

      integrity: {
        invalid_approval_count: invalidApprovalCount,

        coverage_without_approval_count: coverageWithoutApprovalCount,

        excessive_coverage_count: excessiveCoverageCount,

        requires_review:
          invalidApprovalCount > 0 ||
          coverageWithoutApprovalCount > 0 ||
          excessiveCoverageCount > 0,
      },

      applications,

      pagination: {
        page,

        page_size: pageSize,

        total_records: totalApplications,

        total_pages: totalPages,

        has_next_page: page < totalPages,

        has_previous_page: totalPages > 0 && page > 1,
      },

      has_applications: totalApplications > 0,

      report_status:
        totalApplications > 0
          ? "Available"
          : Number(summary.applied_coverage_count) > 0
            ? "Review Required"
            : "No Applications",

      report_type: "Semester UniFAST Report",
      export_scope: exportAll ? "all_matching_records" : "current_page",

      export_limit: FINANCE_REPORT_EXPORT_LIMIT,
      coverage_basis:
        "Current Semester Approvals and Recorded Assessment Coverage",

      coverage_is_cash_payment: false,

      automatic_semester_carryover: false,

      generated_at: new Date().toISOString(),

      read_only: true,
    };

    await connection.commit();

    transactionStarted = false;

    return result;
  } catch (error) {
    if (connection && transactionStarted) {
      try {
        await connection.rollback();
      } catch (rollbackError) {
        console.error("UNIFAST REPORT ROLLBACK ERROR:", rollbackError);

        connection.destroy();
        connection = null;
      }
    }

    throw error;
  } finally {
    if (connection) {
      connection.release();
    }
  }
}
const STUDENT_BALANCE_FILTERS = {
  unpaid: "Unpaid",
  partially_paid: "Partially Paid",
  paid: "Paid",
  fully_covered: "Fully Covered",
  no_amount_due: "No Amount Due",
  overpaid: "Overpaid",
};

// Student balances and collection report
export async function getStudentTuitionBalanceReport({
  academicYearId,
  semesterId,
  status = "all",
  search = "",
  page = 1,
  exportAll = false,
}) {
  if (!isValidReportId(academicYearId) || ![1, 2].includes(semesterId)) {
    throw reportError(
      400,
      "INVALID_FINANCE_REPORT_PERIOD",
      "A valid academic year and semester are required.",
    );
  }

  if (!Number.isInteger(page) || page < 1 || page > 1000000) {
    throw reportError(
      400,
      "INVALID_REPORT_PAGE",
      "A valid report page is required.",
    );
  }

  const allowedStatuses = [
    "all",
    "outstanding",
    ...Object.keys(STUDENT_BALANCE_FILTERS),
  ];

  if (!allowedStatuses.includes(status)) {
    throw reportError(
      400,
      "INVALID_BALANCE_REPORT_STATUS",
      "The selected financial standing is invalid.",
    );
  }

  if (typeof search !== "string" || search.trim().length > 100) {
    throw reportError(
      400,
      "INVALID_BALANCE_REPORT_SEARCH",
      "The search must not exceed 100 characters.",
    );
  }

  const searchText = search.trim();

  const pageSize = resolveFinanceReportPageSize(page, exportAll);

  const offset = (page - 1) * pageSize;

  let connection = null;
  let transactionStarted = false;

  try {
    connection = await db.getConnection();

    await connection.query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ");

    await connection.query("START TRANSACTION READ ONLY");

    transactionStarted = true;

    // Verify academic period
    const [periodRows] = await connection.execute(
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
      [academicYearId, semesterId],
    );

    if (periodRows.length !== 1) {
      throw reportError(
        404,
        "FINANCE_REPORT_PERIOD_NOT_FOUND",
        "The selected academic period was not found.",
      );
    }

    const period = periodRows[0];

    // Aggregate payments before joining assessments
    const balanceQuery = `
      SELECT
        b.billing_id,
        b.student_id,

        s.student_number,

        CONCAT_WS(
          ' ',
          s.first_name,
          NULLIF(TRIM(s.middle_name), ''),
          s.last_name
        ) AS student_name,

        b.total_fees AS gross_assessment,
        b.unifast_amount,
        b.scholarship_amount,
        b.discount_amount,
        b.total_due,
        b.billing_status,

        DATE_FORMAT(
          b.billing_date,
          '%Y-%m-%d'
        ) AS billing_date,

        COALESCE(p.recorded_payment_count, 0)
          AS recorded_payment_count,

        COALESCE(p.active_payment_count, 0)
          AS active_payment_count,

        COALESCE(p.reversed_payment_count, 0)
          AS reversed_payment_count,

        COALESCE(p.recorded_amount, 0.00)
          AS total_recorded_payments,

        COALESCE(p.reversed_amount, 0.00)
          AS total_reversed_payments,

        COALESCE(p.effective_paid, 0.00)
          AS total_paid,

        GREATEST(
          b.total_due -
            COALESCE(p.effective_paid, 0),
          0.00
        ) AS remaining_balance,

        GREATEST(
          COALESCE(p.effective_paid, 0) -
            b.total_due,
          0.00
        ) AS overpayment_amount,

        CASE
          WHEN COALESCE(p.effective_paid, 0)
               > b.total_due
          THEN 'Overpaid'

          WHEN b.total_due = 0
            AND b.total_fees > 0
            AND b.unifast_amount = b.total_fees
          THEN 'Fully Covered'

          WHEN b.total_due = 0
          THEN 'No Amount Due'

          WHEN COALESCE(p.effective_paid, 0)
               = b.total_due
          THEN 'Paid'

          WHEN COALESCE(p.effective_paid, 0) > 0
          THEN 'Partially Paid'

          ELSE 'Unpaid'
        END AS financial_standing,

        CASE
          WHEN b.billing_status <>
            CASE
              WHEN COALESCE(p.effective_paid, 0)
                   >= b.total_due
              THEN 'Paid'

              WHEN COALESCE(p.effective_paid, 0) > 0
              THEN 'Partially Paid'

              ELSE 'Pending'
            END
          THEN 1
          ELSE 0
        END AS status_mismatch

      FROM student_billing b

      INNER JOIN students s
        ON s.student_id = b.student_id

      LEFT JOIN (
        SELECT
          pay.billing_id,

          COUNT(pay.payment_id)
            AS recorded_payment_count,

          SUM(
            CASE
              WHEN pr.reversal_id IS NULL
              THEN 1 ELSE 0
            END
          ) AS active_payment_count,

          SUM(
            CASE
              WHEN pr.reversal_id IS NOT NULL
              THEN 1 ELSE 0
            END
          ) AS reversed_payment_count,

          SUM(pay.amount_paid)
            AS recorded_amount,

          SUM(
            CASE
              WHEN pr.reversal_id IS NOT NULL
              THEN pay.amount_paid
              ELSE 0.00
            END
          ) AS reversed_amount,

          SUM(
            CASE
              WHEN pr.reversal_id IS NULL
              THEN pay.amount_paid
              ELSE 0.00
            END
          ) AS effective_paid

        FROM payments pay

        INNER JOIN student_billing pb
          ON pb.billing_id = pay.billing_id

        LEFT JOIN payment_reversals pr
          ON pr.payment_id = pay.payment_id

        WHERE pb.academic_year_id = ?
          AND pb.semester_id = ?

        GROUP BY pay.billing_id

      ) p ON p.billing_id = b.billing_id

      WHERE b.academic_year_id = ?
        AND b.semester_id = ?
    `;

    const filters = [];
    const filterParams = [];

    // Filter financial standing
    if (status === "outstanding") {
      filters.push("r.remaining_balance > 0");
    } else if (status !== "all") {
      filters.push("r.financial_standing = ?");

      filterParams.push(STUDENT_BALANCE_FILTERS[status]);
    }

    // Search student number or name
    if (searchText) {
      filters.push(`
        (
          LOCATE(
            LOWER(?),
            LOWER(r.student_number)
          ) > 0

          OR LOCATE(
            LOWER(?),
            LOWER(r.student_name)
          ) > 0
        )
      `);

      filterParams.push(searchText, searchText);
    }

    const filteredQuery = `
      SELECT r.*

      FROM (${balanceQuery}) r

      ${filters.length > 0 ? `WHERE ${filters.join(" AND ")}` : ""}
    `;

    const reportParams = [
      academicYearId,
      semesterId,
      academicYearId,
      semesterId,
      ...filterParams,
    ];

    // Summarize all matching assessments
    const [summaryRows] = await connection.execute(
      `
        SELECT
          COUNT(*) AS total_records,

          COALESCE(SUM(
            CASE
              WHEN f.remaining_balance > 0
              THEN 1 ELSE 0
            END
          ), 0) AS outstanding_count,

          COALESCE(SUM(
            CASE
              WHEN f.financial_standing = 'Overpaid'
              THEN 1 ELSE 0
            END
          ), 0) AS overpaid_count,

          COALESCE(SUM(f.status_mismatch), 0)
            AS status_mismatch_count,

          CAST(CAST(
            COALESCE(SUM(f.gross_assessment), 0)
            AS DECIMAL(24, 2)
          ) AS CHAR) AS gross_assessment,

          CAST(CAST(
            COALESCE(SUM(f.unifast_amount), 0)
            AS DECIMAL(24, 2)
          ) AS CHAR) AS unifast_coverage,

          CAST(CAST(
            COALESCE(SUM(f.scholarship_amount), 0)
            AS DECIMAL(24, 2)
          ) AS CHAR) AS scholarship_deductions,

          CAST(CAST(
            COALESCE(SUM(f.discount_amount), 0)
            AS DECIMAL(24, 2)
          ) AS CHAR) AS other_discounts,

          CAST(CAST(
            COALESCE(SUM(f.total_due), 0)
            AS DECIMAL(24, 2)
          ) AS CHAR) AS net_assessment,

          CAST(CAST(
            COALESCE(SUM(f.total_recorded_payments), 0)
            AS DECIMAL(24, 2)
          ) AS CHAR) AS total_recorded_payments,

          CAST(CAST(
            COALESCE(SUM(f.total_reversed_payments), 0)
            AS DECIMAL(24, 2)
          ) AS CHAR) AS total_reversed_payments,

          CAST(CAST(
            COALESCE(SUM(f.total_paid), 0)
            AS DECIMAL(24, 2)
          ) AS CHAR) AS total_paid,

          CAST(CAST(
            COALESCE(SUM(f.remaining_balance), 0)
            AS DECIMAL(24, 2)
          ) AS CHAR) AS remaining_balance,

          CAST(CAST(
            COALESCE(SUM(f.overpayment_amount), 0)
            AS DECIMAL(24, 2)
          ) AS CHAR) AS overpayment_amount

               FROM (${filteredQuery}) f
      `,
      reportParams,
    );

    const summary = summaryRows[0];

    assertFinanceReportExportLimit(exportAll, Number(summary.total_records));

    // Retrieve paginated student records
    const [studentRows] = await connection.execute(
      `
        SELECT
          f.billing_id,
          f.student_id,
          f.student_number,
          f.student_name,
          f.billing_date,
          f.billing_status,
          f.financial_standing,
          f.status_mismatch,

          CAST(f.gross_assessment AS CHAR)
            AS gross_assessment,

          CAST(f.unifast_amount AS CHAR)
            AS unifast_amount,

          CAST(f.scholarship_amount AS CHAR)
            AS scholarship_amount,

          CAST(f.discount_amount AS CHAR)
            AS discount_amount,

          CAST(f.total_due AS CHAR)
            AS total_due,

          f.recorded_payment_count,
          f.active_payment_count,
          f.reversed_payment_count,

          CAST(f.total_recorded_payments AS CHAR)
            AS total_recorded_payments,

          CAST(f.total_reversed_payments AS CHAR)
            AS total_reversed_payments,

          CAST(f.total_paid AS CHAR)
            AS total_paid,

          CAST(f.remaining_balance AS CHAR)
            AS remaining_balance,

          CAST(f.overpayment_amount AS CHAR)
            AS overpayment_amount

        FROM (${filteredQuery}) f

        ORDER BY
          f.remaining_balance DESC,
          f.student_number ASC,
          f.billing_id ASC

        LIMIT ? OFFSET ?
      `,
      [...reportParams, pageSize, offset],
    );

    // Payment methods for all matching assessments
    const [methodRows] = await connection.execute(
      `
        SELECT
          pay.payment_method,

          COUNT(pay.payment_id)
            AS recorded_payment_count,

          SUM(
            CASE
              WHEN pr.reversal_id IS NULL
              THEN 1 ELSE 0
            END
          ) AS active_payment_count,

          SUM(
            CASE
              WHEN pr.reversal_id IS NOT NULL
              THEN 1 ELSE 0
            END
          ) AS reversed_payment_count,

          CAST(CAST(
            SUM(pay.amount_paid)
            AS DECIMAL(24, 2)
          ) AS CHAR) AS total_recorded_payments,

          CAST(CAST(
            SUM(
              CASE
                WHEN pr.reversal_id IS NOT NULL
                THEN pay.amount_paid
                ELSE 0.00
              END
            )
            AS DECIMAL(24, 2)
          ) AS CHAR) AS total_reversed_payments,

          CAST(CAST(
            SUM(
              CASE
                WHEN pr.reversal_id IS NULL
                THEN pay.amount_paid
                ELSE 0.00
              END
            )
            AS DECIMAL(24, 2)
          ) AS CHAR) AS total_paid

        FROM payments pay

        INNER JOIN (${filteredQuery}) f
          ON f.billing_id = pay.billing_id

        LEFT JOIN payment_reversals pr
          ON pr.payment_id = pay.payment_id

        GROUP BY pay.payment_method

        ORDER BY pay.payment_method ASC
      `,
      reportParams,
    );

    const students = studentRows.map((row) => ({
      ...row,

      billing_id: Number(row.billing_id),
      student_id: Number(row.student_id),

      recorded_payment_count: Number(row.recorded_payment_count),

      active_payment_count: Number(row.active_payment_count),

      reversed_payment_count: Number(row.reversed_payment_count),

      status_mismatch: Number(row.status_mismatch) === 1,

      requires_review:
        Number(row.status_mismatch) === 1 ||
        row.financial_standing === "Overpaid",
    }));

    const paymentMethods = ["Cash", "GCash", "Bank", "Online"].map((method) => {
      const row = methodRows.find((item) => item.payment_method === method);

      return {
        payment_method: method,

        recorded_payment_count: Number(row?.recorded_payment_count ?? 0),

        active_payment_count: Number(row?.active_payment_count ?? 0),

        reversed_payment_count: Number(row?.reversed_payment_count ?? 0),

        total_recorded_payments: row?.total_recorded_payments ?? "0.00",

        total_reversed_payments: row?.total_reversed_payments ?? "0.00",

        total_paid: row?.total_paid ?? "0.00",
      };
    });

    const totalRecords = Number(summary.total_records);

    const totalPages = Math.ceil(totalRecords / pageSize);

    const statusMismatchCount = Number(summary.status_mismatch_count);

    const overpaidCount = Number(summary.overpaid_count);

    const result = {
      academic_period: {
        academic_year_id: Number(period.academic_year_id),

        academic_year: period.academic_year,

        semester_id: Number(period.semester_id),

        semester_name: period.semester_name,
      },

      filters: {
        status,
        search: searchText,
      },

      assessment_summary: {
        assessed_student_count: totalRecords,

        outstanding_count: Number(summary.outstanding_count),

        overpaid_count: overpaidCount,
      },

      financial_summary: {
        gross_assessment: summary.gross_assessment,

        unifast_coverage: summary.unifast_coverage,

        scholarship_deductions: summary.scholarship_deductions,

        other_discounts: summary.other_discounts,

        net_assessment: summary.net_assessment,

        total_recorded_payments: summary.total_recorded_payments,

        total_reversed_payments: summary.total_reversed_payments,

        total_paid: summary.total_paid,

        remaining_balance: summary.remaining_balance,

        overpayment_amount: summary.overpayment_amount,
      },

      payment_method_summary: paymentMethods,

      students,

      pagination: {
        page,
        page_size: pageSize,

        total_records: totalRecords,

        total_pages: totalPages,

        has_next_page: page < totalPages,

        has_previous_page: totalPages > 0 && page > 1,
      },

      integrity: {
        status_mismatch_count: statusMismatchCount,

        overpaid_count: overpaidCount,

        requires_review: statusMismatchCount > 0 || overpaidCount > 0,
      },

      report_type: "Student Tuition Balance and Collection Report",
      export_scope: exportAll ? "all_matching_records" : "current_page",

      export_limit: FINANCE_REPORT_EXPORT_LIMIT,

      report_basis: "Current Assessment and Effective Payment Balances",

      totals_scope: "All Matching Assessments Before Pagination",

      additional_services_included: false,

      generated_at: new Date().toISOString(),

      read_only: true,
    };

    await connection.commit();

    transactionStarted = false;

    return result;
  } catch (error) {
    if (connection && transactionStarted) {
      try {
        await connection.rollback();
      } catch (rollbackError) {
        console.error("STUDENT BALANCE REPORT ROLLBACK ERROR:", rollbackError);

        connection.destroy();
        connection = null;
      }
    }

    throw error;
  } finally {
    if (connection) {
      connection.release();
    }
  }
}
const SERVICE_REPORT_STATUSES = [
  "all",
  "Pending Payment",
  "Paid",
  "Cancelled",
  "Refunded",
];

function isValidServiceReportDate(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false;
  }

  const date = new Date(`${value}T00:00:00Z`);

  return (
    Number.isFinite(date.getTime()) &&
    date.toISOString().slice(0, 10) === value &&
    value >= "1000-01-01" &&
    value <= "9998-12-31"
  );
}

// Additional service transaction report
export async function getAdditionalServiceReport({
  dateFrom,
  dateTo,
  transactionTypeId = null,
  status = "all",
  search = "",
  page = 1,
  exportAll = false,
}) {
  if (
    !isValidServiceReportDate(dateFrom) ||
    !isValidServiceReportDate(dateTo) ||
    dateFrom > dateTo
  ) {
    throw reportError(
      400,
      "INVALID_SERVICE_REPORT_DATE_RANGE",
      "A valid reporting date range is required.",
    );
  }

  if (!SERVICE_REPORT_STATUSES.includes(status)) {
    throw reportError(
      400,
      "INVALID_SERVICE_REPORT_STATUS",
      "The selected payment status is invalid.",
    );
  }

  if (transactionTypeId !== null && !isValidReportId(transactionTypeId)) {
    throw reportError(
      400,
      "INVALID_TRANSACTION_TYPE",
      "A valid transaction type is required.",
    );
  }

  if (typeof search !== "string" || search.trim().length > 100) {
    throw reportError(
      400,
      "INVALID_SERVICE_REPORT_SEARCH",
      "The search must not exceed 100 characters.",
    );
  }

  if (!Number.isInteger(page) || page < 1 || page > 1000000) {
    throw reportError(
      400,
      "INVALID_REPORT_PAGE",
      "A valid report page is required.",
    );
  }

  const searchText = search.trim();
  const pageSize = resolveFinanceReportPageSize(page, exportAll);

  const offset = (page - 1) * pageSize;

  let connection = null;
  let transactionStarted = false;

  try {
    connection = await db.getConnection();

    await connection.query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ");

    await connection.query("START TRANSACTION READ ONLY");

    transactionStarted = true;

    // Include inactive historical transaction types
    const [transactionTypes] = await connection.execute(
      `
          SELECT
            transaction_type_id,
            transaction_code,
            transaction_name,
            is_active

          FROM finance_transaction_types

          ORDER BY transaction_name ASC,
                   transaction_type_id ASC
        `,
    );

    if (
      transactionTypeId !== null &&
      !transactionTypes.some(
        (item) => Number(item.transaction_type_id) === transactionTypeId,
      )
    ) {
      throw reportError(
        404,
        "TRANSACTION_TYPE_NOT_FOUND",
        "The selected transaction type was not found.",
      );
    }

    // Report filters
    const conditions = [
      "t.created_at >= ?",
      "t.created_at < DATE_ADD(?, INTERVAL 1 DAY)",
    ];

    const params = [dateFrom, dateTo];

    if (transactionTypeId !== null) {
      conditions.push("t.transaction_type_id = ?");

      params.push(transactionTypeId);
    }

    if (status !== "all") {
      conditions.push("t.payment_status = ?");

      params.push(status);
    }

    if (searchText) {
      conditions.push(`
        (
          LOCATE(
            LOWER(?),
            LOWER(s.student_number)
          ) > 0

          OR LOCATE(
            LOWER(?),
            LOWER(
              CONCAT_WS(
                ' ',
                s.first_name,
                NULLIF(TRIM(s.middle_name), ''),
                s.last_name
              )
            )
          ) > 0

          OR LOCATE(
            LOWER(?),
            LOWER(t.ticket_number)
          ) > 0
        )
      `);

      params.push(searchText, searchText, searchText);
    }

    // Service ticket financial classification
    const reportQuery = `
      SELECT
        t.ticket_id,
        t.ticket_number,
        t.student_id,
        s.student_number,

        CONCAT_WS(
          ' ',
          s.first_name,
          NULLIF(TRIM(s.middle_name), ''),
          s.last_name
        ) AS student_name,

        t.transaction_type_id,
        tt.transaction_code,
        tt.transaction_name,
        tt.workflow_type,

        t.source_type,
        t.amount_due,
        t.amount_paid,
        t.payment_method,
        t.payment_status,
        t.registrar_status,
        t.receipt_number,

        DATE_FORMAT(
          t.created_at,
          '%Y-%m-%d %H:%i:%s'
        ) AS created_at,

        DATE_FORMAT(
          t.paid_at,
          '%Y-%m-%d %H:%i:%s'
        ) AS paid_at,

        CASE
          WHEN t.payment_status = 'Paid'
          THEN t.amount_paid
          ELSE 0.00
        END AS effective_paid,

        CASE
          WHEN t.payment_status = 'Pending Payment'
            AND t.amount_due IS NOT NULL
            AND t.amount_due >= 0
            AND t.amount_paid = 0
          THEN t.amount_due

          WHEN t.payment_status = 'Pending Payment'
          THEN NULL

          ELSE 0.00
        END AS outstanding_balance,

        CASE
          WHEN t.payment_status = 'Pending Payment'
            AND t.amount_due IS NULL
          THEN 1
          ELSE 0
        END AS unpriced_pending,

        CASE
          WHEN t.amount_due < 0
            OR t.amount_paid < 0
          THEN 1

          WHEN t.payment_status = 'Paid'
            AND (
              t.amount_due IS NULL
              OR t.amount_paid <> t.amount_due
              OR (
                t.amount_paid > 0
                AND (
                  t.payment_method IS NULL
                  OR t.paid_at IS NULL
                  OR NULLIF(
                    TRIM(t.receipt_number),
                    ''
                  ) IS NULL
                )
              )
            )
          THEN 1

          WHEN t.payment_status IN (
            'Pending Payment',
            'Cancelled'
          )
            AND t.amount_paid <> 0
          THEN 1

          ELSE 0
        END AS requires_review

      FROM finance_tickets t

      INNER JOIN students s
        ON s.student_id = t.student_id

      INNER JOIN finance_transaction_types tt
        ON tt.transaction_type_id =
           t.transaction_type_id

      WHERE ${conditions.join(" AND ")}
    `;

    // Summarize all matching service tickets
    const [summaryRows] = await connection.execute(
      `
          SELECT
            COUNT(*) AS total_transactions,

            COUNT(DISTINCT r.student_id)
              AS student_count,

            COALESCE(SUM(
              CASE
                WHEN r.payment_status = 'Pending Payment'
                THEN 1 ELSE 0
              END
            ), 0) AS pending_count,

            COALESCE(SUM(
              CASE
                WHEN r.payment_status = 'Paid'
                THEN 1 ELSE 0
              END
            ), 0) AS paid_count,

            COALESCE(SUM(
              CASE
                WHEN r.payment_status = 'Cancelled'
                THEN 1 ELSE 0
              END
            ), 0) AS cancelled_count,

            COALESCE(SUM(
              CASE
                WHEN r.payment_status = 'Refunded'
                THEN 1 ELSE 0
              END
            ), 0) AS refunded_count,

            COALESCE(
              SUM(r.unpriced_pending),
              0
            ) AS unpriced_pending_count,

            COALESCE(SUM(
              CASE
                WHEN r.outstanding_balance > 0
                THEN 1 ELSE 0
              END
            ), 0) AS outstanding_count,

            COALESCE(SUM(
              CASE
                WHEN r.outstanding_balance IS NULL
                THEN 1 ELSE 0
              END
            ), 0) AS unresolved_balance_count,

            COALESCE(
              SUM(r.requires_review),
              0
            ) AS review_required_count,

            CAST(CAST(
              COALESCE(SUM(
                CASE
                  WHEN r.payment_status IN (
                    'Pending Payment',
                    'Paid'
                  )
                  THEN COALESCE(r.amount_due, 0)
                  ELSE 0.00
                END
              ), 0)
              AS DECIMAL(24, 2)
            ) AS CHAR) AS known_active_charges,

            CAST(CAST(
              COALESCE(
                SUM(r.effective_paid),
                0
              )
              AS DECIMAL(24, 2)
            ) AS CHAR) AS effective_collections,

            CAST(CAST(
              COALESCE(
                SUM(r.outstanding_balance),
                0
              )
              AS DECIMAL(24, 2)
            ) AS CHAR) AS known_outstanding_balance,

            CAST(CAST(
              COALESCE(SUM(
                CASE
                  WHEN r.payment_status = 'Cancelled'
                  THEN COALESCE(r.amount_due, 0)
                  ELSE 0.00
                END
              ), 0)
              AS DECIMAL(24, 2)
            ) AS CHAR) AS cancelled_charge_amount,

            CAST(CAST(
              COALESCE(SUM(
                CASE
                  WHEN r.payment_status = 'Refunded'
                  THEN r.amount_paid
                  ELSE 0.00
                END
              ), 0)
              AS DECIMAL(24, 2)
            ) AS CHAR) AS refunded_recorded_amount

          FROM (${reportQuery}) r
        `,
      params,
    );

    const summary = summaryRows[0];
    assertFinanceReportExportLimit(
      exportAll,
      Number(summary.total_transactions),
    );

    // Paginated transaction records
    const [ticketRows] = await connection.execute(
      `
          SELECT
            r.ticket_id,
            r.ticket_number,
            r.student_id,
            r.student_number,
            r.student_name,
            r.transaction_type_id,
            r.transaction_code,
            r.transaction_name,
            r.workflow_type,
            r.source_type,

            CAST(r.amount_due AS CHAR)
              AS amount_due,

            CAST(r.amount_paid AS CHAR)
              AS amount_paid,

            CAST(r.effective_paid AS CHAR)
              AS effective_paid,

            CAST(
              r.outstanding_balance AS CHAR
            ) AS outstanding_balance,

            r.payment_method,
            r.payment_status,
            r.registrar_status,
            r.receipt_number,
            r.created_at,
            r.paid_at,
            r.unpriced_pending,
            r.requires_review

          FROM (${reportQuery}) r

          ORDER BY
            r.created_at DESC,
            r.ticket_id DESC

          LIMIT ? OFFSET ?
        `,
      [...params, pageSize, offset],
    );

    // Effective collections by payment method
    const [methodRows] = await connection.execute(
      `
          SELECT
            COALESCE(
              r.payment_method,
              'Unspecified'
            ) AS payment_method,

            COUNT(*) AS paid_transaction_count,

            CAST(CAST(
              COALESCE(
                SUM(r.effective_paid),
                0
              )
              AS DECIMAL(24, 2)
            ) AS CHAR) AS total_paid

          FROM (${reportQuery}) r

          WHERE r.payment_status = 'Paid'

          GROUP BY COALESCE(
            r.payment_method,
            'Unspecified'
          )
        `,
      params,
    );

    // Breakdown by service type
    const [typeRows] = await connection.execute(
      `
          SELECT
            r.transaction_type_id,
            r.transaction_code,
            r.transaction_name,

            COUNT(*) AS transaction_count,

            COALESCE(SUM(
              CASE
                WHEN r.payment_status = 'Paid'
                THEN 1 ELSE 0
              END
            ), 0) AS paid_count,

            COALESCE(SUM(
              CASE
                WHEN r.payment_status = 'Pending Payment'
                THEN 1 ELSE 0
              END
            ), 0) AS pending_count,

            CAST(CAST(
              COALESCE(
                SUM(r.effective_paid),
                0
              )
              AS DECIMAL(24, 2)
            ) AS CHAR) AS total_paid,

            CAST(CAST(
              COALESCE(
                SUM(r.outstanding_balance),
                0
              )
              AS DECIMAL(24, 2)
            ) AS CHAR) AS known_outstanding_balance,

            COALESCE(SUM(
              CASE
                WHEN r.outstanding_balance IS NULL
                THEN 1 ELSE 0
              END
            ), 0) AS unresolved_balance_count

          FROM (${reportQuery}) r

          GROUP BY
            r.transaction_type_id,
            r.transaction_code,
            r.transaction_name

          ORDER BY r.transaction_name ASC
        `,
      params,
    );

    const tickets = ticketRows.map((row) => ({
      ...row,

      ticket_id: Number(row.ticket_id),

      student_id: Number(row.student_id),

      transaction_type_id: Number(row.transaction_type_id),

      unpriced_pending: Number(row.unpriced_pending) === 1,

      requires_review: Number(row.requires_review) === 1,
    }));

    const methods = ["Cash", "GCash", "Bank", "Online"];

    if (methodRows.some((row) => row.payment_method === "Unspecified")) {
      methods.push("Unspecified");
    }

    const paymentMethods = methods.map((method) => {
      const row = methodRows.find((item) => item.payment_method === method);

      return {
        payment_method: method,

        paid_transaction_count: Number(row?.paid_transaction_count ?? 0),

        total_paid: row?.total_paid ?? "0.00",
      };
    });

    const totalRecords = Number(summary.total_transactions);

    const totalPages = Math.ceil(totalRecords / pageSize);

    const unresolvedBalanceCount = Number(summary.unresolved_balance_count);

    const reviewRequiredCount = Number(summary.review_required_count);

    const balanceComplete =
      unresolvedBalanceCount === 0 && reviewRequiredCount === 0;

    const result = {
      date_range: {
        date_from: dateFrom,
        date_to: dateTo,
        date_basis: "Ticket Creation Date",
      },

      filters: {
        transaction_type_id: transactionTypeId,

        status,

        search: searchText,
      },

      transaction_summary: {
        total_transactions: totalRecords,

        student_count: Number(summary.student_count),

        pending_count: Number(summary.pending_count),

        paid_count: Number(summary.paid_count),

        cancelled_count: Number(summary.cancelled_count),

        refunded_count: Number(summary.refunded_count),

        outstanding_count: Number(summary.outstanding_count),

        unpriced_pending_count: Number(summary.unpriced_pending_count),
      },

      financial_summary: {
        known_active_charges: summary.known_active_charges,

        effective_collections: summary.effective_collections,

        known_outstanding_balance: summary.known_outstanding_balance,

        outstanding_balance: balanceComplete
          ? summary.known_outstanding_balance
          : null,

        cancelled_charge_amount: summary.cancelled_charge_amount,

        refunded_recorded_amount: summary.refunded_recorded_amount,

        balance_complete: balanceComplete,
      },

      payment_method_summary: paymentMethods,

      transaction_type_summary: typeRows.map((row) => ({
        ...row,

        transaction_type_id: Number(row.transaction_type_id),

        transaction_count: Number(row.transaction_count),

        paid_count: Number(row.paid_count),

        pending_count: Number(row.pending_count),

        unresolved_balance_count: Number(row.unresolved_balance_count),
      })),

      available_transaction_types: transactionTypes.map((row) => ({
        transaction_type_id: Number(row.transaction_type_id),

        transaction_code: row.transaction_code,

        transaction_name: row.transaction_name,

        is_active: Number(row.is_active) === 1,
      })),

      transactions: tickets,

      pagination: {
        page,
        page_size: pageSize,

        total_records: totalRecords,

        total_pages: totalPages,

        has_next_page: page < totalPages,

        has_previous_page: totalPages > 0 && page > 1,
      },

      integrity: {
        review_required_count: reviewRequiredCount,

        unresolved_balance_count: unresolvedBalanceCount,

        requires_review: reviewRequiredCount > 0 || unresolvedBalanceCount > 0,
      },

      report_type: "Additional Service Transaction Report",
      export_scope: exportAll ? "all_matching_records" : "current_page",

      export_limit: FINANCE_REPORT_EXPORT_LIMIT,

      report_basis:
        "Current Financial Status of Tickets Created Within the Selected Date Range",

      totals_scope: "All Matching Transactions Before Pagination",

      tuition_payments_included: false,

      unifast_coverage_included: false,

      refund_disbursements_verified: false,

      generated_at: new Date().toISOString(),

      read_only: true,
    };

    await connection.commit();

    transactionStarted = false;

    return result;
  } catch (error) {
    if (connection && transactionStarted) {
      try {
        await connection.rollback();
      } catch (rollbackError) {
        console.error("SERVICE REPORT ROLLBACK ERROR:", rollbackError);

        connection.destroy();
        connection = null;
      }
    }

    throw error;
  } finally {
    if (connection) {
      connection.release();
    }
  }
}
// Available Finance reporting periods
export async function getFinanceReportPeriods() {
  const [years] = await db.execute(`
    SELECT
      academic_year_id,
      academic_year,
      is_current
    FROM academic_years
    ORDER BY academic_year DESC,
             academic_year_id DESC
  `);

  const [semesters] = await db.execute(`
    SELECT
      semester_id,
      semester_name
    FROM semesters
    WHERE semester_id IN (1, 2)
    ORDER BY semester_id ASC
  `);

  const currentYears = years.filter((year) => Number(year.is_current) === 1);

  return {
    academic_years: years.map((year) => ({
      academic_year_id: Number(year.academic_year_id),

      academic_year: year.academic_year,

      is_current: Number(year.is_current) === 1,
    })),

    semesters: semesters.map((semester) => ({
      semester_id: Number(semester.semester_id),

      semester_name: semester.semester_name,
    })),

    current_academic_year_id:
      currentYears.length === 1
        ? Number(currentYears[0].academic_year_id)
        : null,

    read_only: true,
  };
}
