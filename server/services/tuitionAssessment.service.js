import db from "../db.js";

import {
  calculateStudentSemesterTuition,
  calculateSemesterAssessmentItems,
} from "./tuitionCalculation.service.js";

import { assertQaTuitionFinanceDatabase } from "./tuitionFinanceQaWriteGuard.service.js";
import { recordTuitionFinanceAudit } from "./tuitionFinance.service.js";
// Assessment errors
function assessmentError(status, code, message) {
  const error = new Error(message);

  error.status = status;
  error.code = code;

  return error;
}

function validateAssessmentId(value, code, message) {
  const id = Number(value);

  if (!Number.isInteger(id) || id <= 0 || id > 2147483647) {
    throw assessmentError(400, code, message);
  }

  return id;
}

// Resolve academic records for assessment
export async function getStudentAssessmentContext({
  studentId,
  academicYearId,
  semesterId,
  executor = db,
  lockForWrite = false,
}) {
  const id = validateAssessmentId(
    studentId,
    "INVALID_STUDENT_ID",
    "A valid student ID is required.",
  );

  const yearId = validateAssessmentId(
    academicYearId,
    "INVALID_ACADEMIC_YEAR_ID",
    "A valid academic year is required.",
  );

  const termId = validateAssessmentId(
    semesterId,
    "INVALID_SEMESTER_ID",
    "A valid semester is required.",
  );

  if (![1, 2].includes(termId)) {
    throw assessmentError(
      400,
      "INVALID_SEMESTER_ID",
      "Only regular semesters are supported.",
    );
  }

  if (lockForWrite && executor === db) {
    throw assessmentError(
      500,
      "ASSESSMENT_TRANSACTION_REQUIRED",
      "Assessment locking requires a transaction connection.",
    );
  }

  const lockClause = lockForWrite ? "FOR UPDATE" : "";

  // Retrieve student information
  const [studentRows] = await executor.execute(
    `
      SELECT
        s.student_id,
        s.student_number,
        s.first_name,
        s.middle_name,
        s.last_name,
        s.course_id,
        s.academic_year_id,
        s.semester_id,
        s.is_archived,

        c.course_code,
        c.course_name

      FROM students s

      LEFT JOIN courses c
        ON c.course_id = s.course_id

      WHERE s.student_id = ?

      LIMIT 1
      ${lockClause}
    `,
    [id],
  );

  const student = studentRows[0];

  if (!student) {
    throw assessmentError(
      404,
      "STUDENT_NOT_FOUND",
      "The selected student was not found.",
    );
  }

  if (Number(student.is_archived) !== 0) {
    throw assessmentError(
      409,
      "STUDENT_ARCHIVED",
      "An archived student cannot receive a new assessment.",
    );
  }

  // Prevent historical curriculum mismatches
  if (
    Number(student.academic_year_id) !== yearId ||
    Number(student.semester_id) !== termId
  ) {
    throw assessmentError(
      409,
      "ASSESSMENT_STUDENT_PERIOD_MISMATCH",
      "The selected period does not match the student's current academic profile.",
    );
  }

  // Retrieve approved semester enrollment
  const [enrollmentRows] = await executor.execute(
    `
      SELECT
        e.enrollment_id,
        e.student_id,
        e.academic_year_id,
        e.semester_id,
        e.enrollment_status,
        e.home_section_id,
        e.approved_at,

        ay.academic_year,
        sem.semester_name,

        sec.section_name,
        sec.course_id AS section_course_id,
        sec.year_level

      FROM enrollments e

      INNER JOIN academic_years ay
        ON ay.academic_year_id =
           e.academic_year_id

      INNER JOIN semesters sem
        ON sem.semester_id = e.semester_id

      LEFT JOIN sections sec
        ON sec.section_id = e.home_section_id
        AND sec.academic_year_id =
            e.academic_year_id

      WHERE e.student_id = ?
        AND e.academic_year_id = ?
        AND e.semester_id = ?
        AND e.enrollment_status = 'Approved'

      LIMIT 2
      ${lockClause}
    `,
    [id, yearId, termId],
  );

  if (enrollmentRows.length === 0) {
    throw assessmentError(
      409,
      "APPROVED_ENROLLMENT_REQUIRED",
      "An approved enrollment is required for this assessment.",
    );
  }

  if (enrollmentRows.length > 1) {
    throw assessmentError(
      409,
      "MULTIPLE_APPROVED_ENROLLMENTS",
      "Multiple approved enrollments were found.",
    );
  }

  const enrollment = enrollmentRows[0];

  const yearLevel = Number(enrollment.year_level);

  if (
    !Number.isInteger(yearLevel) ||
    yearLevel < 1 ||
    yearLevel > 4 ||
    !enrollment.home_section_id ||
    Number(enrollment.section_course_id) !== Number(student.course_id)
  ) {
    throw assessmentError(
      409,
      "INVALID_ASSESSMENT_ACADEMIC_RECORD",
      "The student's academic placement could not be confirmed.",
    );
  }

  // Retrieve assigned curriculum
  const [curriculumRows] = await executor.execute(
    `
      SELECT
        sc.student_curriculum_id,
        sc.curriculum_id,
        sc.status,

        cu.curriculum_name,
        cu.course_id

      FROM student_curriculum sc

      INNER JOIN curriculum cu
        ON cu.curriculum_id =
           sc.curriculum_id

      WHERE sc.student_id = ?
        AND sc.status = 'Active'

      LIMIT 2
      ${lockClause}
    `,
    [id],
  );

  if (curriculumRows.length === 0) {
    throw assessmentError(
      409,
      "ACTIVE_CURRICULUM_REQUIRED",
      "No active curriculum is assigned to this student.",
    );
  }

  if (curriculumRows.length > 1) {
    throw assessmentError(
      409,
      "MULTIPLE_ACTIVE_CURRICULA",
      "Multiple active curriculum assignments were found.",
    );
  }

  const curriculum = curriculumRows[0];

  if (Number(curriculum.course_id) !== Number(student.course_id)) {
    throw assessmentError(
      409,
      "ASSESSMENT_CURRICULUM_MISMATCH",
      "The assigned curriculum does not match the student's program.",
    );
  }

  const fullName = [student.first_name, student.middle_name, student.last_name]
    .filter(Boolean)
    .join(" ");

  return {
    student: {
      student_id: student.student_id,
      student_number: student.student_number,
      full_name: fullName,
      course_id: student.course_id,
      course_code: student.course_code,
      course_name: student.course_name,
    },

    academic_period: {
      academic_year_id: yearId,
      academic_year: enrollment.academic_year,
      semester_id: termId,
      semester_name: enrollment.semester_name,
    },

    enrollment: {
      enrollment_id: enrollment.enrollment_id,
      enrollment_status: enrollment.enrollment_status,
      home_section_id: enrollment.home_section_id,
      section_name: enrollment.section_name,
      year_level: yearLevel,
      approved_at: enrollment.approved_at,
    },

    curriculum: {
      student_curriculum_id: curriculum.student_curriculum_id,

      curriculum_id: curriculum.curriculum_id,

      curriculum_name: curriculum.curriculum_name,
    },
  };
}

// Tuition assessment preview
export async function getStudentAssessmentPreview({
  studentId,
  academicYearId,
  semesterId,
}) {
  const context = await getStudentAssessmentContext({
    studentId,
    academicYearId,
    semesterId,
  });

  const calculation = await calculateStudentSemesterTuition({
    studentId: context.student.student_id,

    curriculumId: context.curriculum.curriculum_id,

    academicYearId: context.academic_period.academic_year_id,

    semesterId: context.academic_period.semester_id,
  });

  // Confirm the application year level
  if (calculation.unifast.application_status === "Approved") {
    const [applicationRows] = await db.execute(
      `
        SELECT year_level

        FROM unifast_applications

        WHERE application_id = ?

        LIMIT 1
      `,
      [calculation.unifast.application_id],
    );

    if (
      !applicationRows[0] ||
      Number(applicationRows[0].year_level) !== context.enrollment.year_level
    ) {
      throw assessmentError(
        409,
        "UNIFAST_YEAR_LEVEL_MISMATCH",
        "The approved UniFAST application does not match the student's semester year level.",
      );
    }
  }

  // Detect additional configured fees
  const [feeRows] = await db.execute(
    `
      SELECT
        fee_id,
        fee_name,

        CAST(amount AS CHAR)
          AS amount

      FROM fees

      WHERE academic_year_id = ?
        AND semester_id = ?
        AND is_active = 1

        AND (
          course_id IS NULL
          OR course_id = ?
        )

        AND (
          year_level IS NULL
          OR year_level = ?
        )

      ORDER BY fee_id
    `,
    [
      context.academic_period.academic_year_id,
      context.academic_period.semester_id,
      context.student.course_id,
      context.enrollment.year_level,
    ],
  );

  // Preview tuition only until fee policy is confirmed
  const assessment = calculateSemesterAssessmentItems({
    tuitionRateId: calculation.tuition_configuration.tuition_rate_id,

    tuitionAmount: calculation.tuition_configuration.tuition_amount,

    coverageAmountForCalculation:
      calculation.unifast.coverage_amount_for_calculation,

    authorizedFees: [],
  });

  const [existingBillingRows] = await db.execute(
    `
      SELECT
        billing_id,
        billing_status,

        CAST(total_due AS CHAR)
          AS total_due

      FROM student_billing

      WHERE student_id = ?
        AND academic_year_id = ?
        AND semester_id = ?

      LIMIT 1
    `,
    [
      context.student.student_id,
      context.academic_period.academic_year_id,
      context.academic_period.semester_id,
    ],
  );

  const warnings = [];

  if (!assessment.calculation_ready) {
    warnings.push({
      code: "UNIFAST_COVERAGE_UNRESOLVED",
      message: "UniFAST coverage must be resolved before final calculation.",
    });
  }

  if (feeRows.length > 0) {
    warnings.push({
      code: "SCHOOL_FEE_POLICY_UNCONFIRMED",
      message:
        "Additional configured fees require authorization and coverage validation before inclusion.",
    });
  }

  if (existingBillingRows.length > 0) {
    warnings.push({
      code: "ASSESSMENT_ALREADY_EXISTS",
      message:
        "An official assessment already exists for this semester. This preview does not modify it.",
    });
  }

  return {
    ...context,

    preview_only: true,

    preview_scope: "Tuition Only",

    tuition_configuration: calculation.tuition_configuration,

    unifast: calculation.unifast,

    assessment,

    additional_fee_review: {
      detected_fees: feeRows.length,

      included_fees: 0,

      configurations: feeRows,

      requires_review: feeRows.length > 0,
    },

    existing_assessment: existingBillingRows[0] || null,

    assessment_generation_ready: false,

    warnings,
  };
}
// Prepare assessment records inside a transaction
export async function prepareStudentAssessmentForGeneration({
  studentId,
  academicYearId,
  semesterId,
  connection,
}) {
  if (
    !connection ||
    connection === db ||
    typeof connection.execute !== "function" ||
    typeof connection.beginTransaction !== "function"
  ) {
    throw assessmentError(
      500,
      "ASSESSMENT_TRANSACTION_REQUIRED",
      "Assessment generation requires a transaction connection.",
    );
  }

  await assertQaTuitionFinanceDatabase(connection);

  // Lock and validate academic records
  const context = await getStudentAssessmentContext({
    studentId,
    academicYearId,
    semesterId,
    executor: connection,
    lockForWrite: true,
  });

  const student = context.student;

  const period = context.academic_period;

  const enrollment = context.enrollment;

  const curriculum = context.curriculum;

  // Prevent duplicate semester assessments
  const [existingRows] = await connection.execute(
    `
      SELECT
        billing_id,
        billing_status

      FROM student_billing

      WHERE student_id = ?
        AND academic_year_id = ?
        AND semester_id = ?

      LIMIT 1
      FOR UPDATE
    `,
    [student.student_id, period.academic_year_id, period.semester_id],
  );

  if (existingRows.length > 0) {
    throw assessmentError(
      409,
      "ASSESSMENT_ALREADY_EXISTS",
      "An official assessment already exists for this semester.",
    );
  }

  // Resolve the latest tuition and coverage
  const calculation = await calculateStudentSemesterTuition({
    studentId: student.student_id,

    curriculumId: curriculum.curriculum_id,

    academicYearId: period.academic_year_id,

    semesterId: period.semester_id,

    executor: connection,

    lockForWrite: true,
  });

  const coverage = calculation.unifast;

  // Block unresolved UniFAST coverage
  if (coverage.coverage_resolution_ready !== true) {
    throw assessmentError(
      409,
      "UNIFAST_COVERAGE_UNRESOLVED",
      "UniFAST coverage must be resolved before generating an assessment.",
    );
  }

  // Confirm application academic placement
  if (coverage.application_id !== null) {
    const [applicationRows] = await connection.execute(
      `
          SELECT
            application_id,
            year_level

          FROM unifast_applications

          WHERE application_id = ?

          LIMIT 1
          FOR UPDATE
        `,
      [coverage.application_id],
    );

    if (
      !applicationRows[0] ||
      Number(applicationRows[0].year_level) !== enrollment.year_level
    ) {
      throw assessmentError(
        409,
        "UNIFAST_YEAR_LEVEL_MISMATCH",
        "The UniFAST application does not match the student's semester year level.",
      );
    }
  }

  // Block unconfirmed additional school fees
  const [feeRows] = await connection.execute(
    `
      SELECT fee_id

      FROM fees

      WHERE academic_year_id = ?
        AND semester_id = ?
        AND is_active = 1

        AND (
          course_id IS NULL
          OR course_id = ?
        )

        AND (
          year_level IS NULL
          OR year_level = ?
        )

      LIMIT 1
      FOR UPDATE
    `,
    [
      period.academic_year_id,
      period.semester_id,
      student.course_id,
      enrollment.year_level,
    ],
  );

  if (feeRows.length > 0) {
    throw assessmentError(
      409,
      "SCHOOL_FEE_POLICY_UNCONFIRMED",
      "Additional school fees require authorization before assessment generation.",
    );
  }

  // Block unresolved scholarship deductions
  const [scholarshipRows] = await connection.execute(
    `
        SELECT student_id

        FROM student_scholarships

        WHERE student_id = ?
          AND academic_year_id = ?
          AND semester_id = ?

        LIMIT 1
        FOR UPDATE
      `,
    [student.student_id, period.academic_year_id, period.semester_id],
  );

  if (scholarshipRows.length > 0) {
    throw assessmentError(
      409,
      "SCHOLARSHIP_POLICY_UNCONFIRMED",
      "Existing scholarship records require financial review before assessment generation.",
    );
  }

  // Prepare tuition-only assessment
  const assessment = calculateSemesterAssessmentItems({
    tuitionRateId: calculation.tuition_configuration.tuition_rate_id,

    tuitionAmount: calculation.tuition_configuration.tuition_amount,

    coverageAmountForCalculation: coverage.coverage_amount_for_calculation,

    authorizedFees: [],
  });

  if (
    assessment.calculation_ready !== true ||
    assessment.totals.total_due === null
  ) {
    throw assessmentError(
      409,
      "ASSESSMENT_CALCULATION_NOT_READY",
      "The assessment calculation is not ready.",
    );
  }

  // Prepare billing record
  const billing = {
    student_id: student.student_id,

    academic_year_id: period.academic_year_id,

    semester_id: period.semester_id,

    total_fees: assessment.totals.total_fees,

    unifast_amount: assessment.totals.unifast_amount,

    scholarship_amount: assessment.totals.scholarship_amount,

    discount_amount: assessment.totals.discount_amount,

    total_due: assessment.totals.total_due,
  };

  return {
    ...context,

    generation_ready: true,

    assessment_scope: "Tuition Only",

    tuition_configuration: calculation.tuition_configuration,

    unifast: coverage,

    assessment,

    billing,

    billing_items: assessment.items,

    financial_standing: assessment.fully_covered_by_unifast
      ? "Fully Covered"
      : assessment.totals.total_due === "0.00"
        ? "No Amount Due"
        : "Outstanding",
  };
}
// Generate an official semester assessment
export async function generateStudentSemesterAssessment({
  studentId,
  academicYearId,
  semesterId,
  performedBy,
}) {
  const actorId = validateAssessmentId(
    performedBy,
    "INVALID_FINANCE_USER_ID",
    "A valid Finance user is required.",
  );

  const connection = await db.getConnection();

  let transactionStarted = false;

  try {
    await assertQaTuitionFinanceDatabase(connection);

    await connection.beginTransaction();

    transactionStarted = true;

    // Revalidate and lock assessment sources
    const prepared = await prepareStudentAssessmentForGeneration({
      studentId,
      academicYearId,
      semesterId,
      connection,
    });

    const billing = prepared.billing;

    const billingStatus = billing.total_due === "0.00" ? "Paid" : "Pending";

    // Insert assessment totals
    let billingResult;

    try {
      [billingResult] = await connection.execute(
        `
          INSERT INTO student_billing (
            student_id,
            academic_year_id,
            semester_id,
            total_fees,
            unifast_amount,
            scholarship_amount,
            discount_amount,
            total_due,
            billing_date,
            billing_status
          )
          VALUES (
            ?, ?, ?, ?, ?, ?, ?, ?,
            CURRENT_DATE(),
            ?
          )
        `,
        [
          billing.student_id,
          billing.academic_year_id,
          billing.semester_id,
          billing.total_fees,
          billing.unifast_amount,
          billing.scholarship_amount,
          billing.discount_amount,
          billing.total_due,
          billingStatus,
        ],
      );
    } catch (error) {
      if (error.code === "ER_DUP_ENTRY") {
        throw assessmentError(
          409,
          "ASSESSMENT_ALREADY_EXISTS",
          "An official assessment already exists for this semester.",
        );
      }

      throw error;
    }

    if (billingResult.affectedRows !== 1) {
      throw assessmentError(
        500,
        "ASSESSMENT_INSERT_FAILED",
        "The assessment could not be saved.",
      );
    }

    const billingId = billingResult.insertId;

    // Insert individual assessment items
    const savedItems = [];

    for (const item of prepared.billing_items) {
      const [itemResult] = await connection.execute(
        `
            INSERT INTO student_billing_items (
              billing_id,
              item_type,
              tuition_rate_id,
              fee_id,
              item_name,
              category_name,
              gross_amount,
              unifast_amount,
              scholarship_amount,
              discount_amount,
              net_amount
            )
            VALUES (
              ?, ?, ?, ?, ?, ?,
              ?, ?, ?, ?, ?
            )
          `,
        [
          billingId,
          item.item_type,
          item.tuition_rate_id,
          item.fee_id,
          item.item_name,
          item.category_name,
          item.gross_amount,
          item.unifast_amount,
          item.scholarship_amount,
          item.discount_amount,
          item.net_amount,
        ],
      );

      if (itemResult.affectedRows !== 1) {
        throw assessmentError(
          500,
          "ASSESSMENT_ITEM_INSERT_FAILED",
          "An assessment item could not be saved.",
        );
      }

      savedItems.push({
        billing_item_id: itemResult.insertId,

        billing_id: billingId,

        ...item,
      });
    }

    // Retrieve the saved assessment date
    const [billingRows] = await connection.execute(
      `
          SELECT
            DATE_FORMAT(
              billing_date,
              '%Y-%m-%d'
            ) AS billing_date

          FROM student_billing

          WHERE billing_id = ?

          LIMIT 1
        `,
      [billingId],
    );

    if (!billingRows[0]) {
      throw assessmentError(
        500,
        "ASSESSMENT_RECORD_NOT_FOUND",
        "The generated assessment could not be retrieved.",
      );
    }

    const savedBilling = {
      billing_id: billingId,

      ...billing,

      billing_date: billingRows[0].billing_date,

      billing_status: billingStatus,
    };

    // Record assessment creation
    await recordTuitionFinanceAudit(connection, {
      entityType: "Assessment",

      entityId: billingId,

      eventType: "ASSESSMENT_CREATED",

      oldValues: null,

      newValues: {
        ...savedBilling,

        assessment_scope: prepared.assessment_scope,

        financial_standing: prepared.financial_standing,

        enrollment_id: prepared.enrollment.enrollment_id,

        year_level: prepared.enrollment.year_level,

        curriculum_id: prepared.curriculum.curriculum_id,

        student_curriculum_id: prepared.curriculum.student_curriculum_id,

        tuition_rate_id: prepared.tuition_configuration.tuition_rate_id,

        configured_tuition_amount:
          prepared.tuition_configuration.tuition_amount,

        unifast_application_id: prepared.unifast.application_id,

        unifast_application_status: prepared.unifast.application_status,

        verified_coverage_amount: prepared.unifast.verified_coverage_amount,

        unused_unifast_amount: prepared.assessment.unused_unifast_amount,

        beneficiary_reference: prepared.unifast.beneficiary_reference,

        billing_item_count: savedItems.length,
      },

      remarks:
        "Semester assessment generated from validated academic and financial records.",

      performedBy: actorId,
    });

    // Record assessment item snapshots
    for (const item of savedItems) {
      await recordTuitionFinanceAudit(connection, {
        entityType: "Assessment Item",

        entityId: item.billing_item_id,

        eventType: "ASSESSMENT_ITEM_CREATED",

        oldValues: null,

        newValues: item,

        remarks:
          "Assessment item created during semester assessment generation.",

        performedBy: actorId,
      });
    }

    // Commit assessment and audit records together
    await connection.commit();

    transactionStarted = false;

    return {
      generated: true,

      billing_id: billingId,

      student: prepared.student,

      academic_period: prepared.academic_period,

      enrollment: prepared.enrollment,

      curriculum: prepared.curriculum,

      billing: savedBilling,

      billing_items: savedItems,

      unifast: prepared.unifast,

      financial_standing: prepared.financial_standing,

      assessment_scope: prepared.assessment_scope,

      payment_created: false,

      receipt_generated: false,
    };
  } catch (error) {
    if (transactionStarted) {
      try {
        await connection.rollback();
      } catch (rollbackError) {
        console.error("ASSESSMENT ROLLBACK ERROR:", rollbackError);

        connection.destroy();

        throw rollbackError;
      }
    }

    if (["ER_LOCK_DEADLOCK", "ER_LOCK_WAIT_TIMEOUT"].includes(error.code)) {
      throw assessmentError(
        409,
        "ASSESSMENT_GENERATION_RETRY",
        "The assessment records are temporarily busy. Please reload and retry.",
      );
    }

    throw error;
  } finally {
    connection.release();
  }
}
// Retrieve a persisted semester assessment
export async function getOfficialStudentAssessment({ billingId }) {
  const id = validateAssessmentId(
    billingId,
    "INVALID_BILLING_ID",
    "A valid assessment ID is required.",
  );

  const connection = await db.getConnection();

  let transactionStarted = false;
  let discardConnection = false;

  // Financial amounts in integer cents
  const toCents = (value) => {
    if (typeof value !== "string" || !/^\d{1,10}\.\d{2}$/.test(value)) {
      throw assessmentError(
        409,
        "INVALID_ASSESSMENT_AMOUNT",
        "An assessment contains an invalid financial amount.",
      );
    }

    return BigInt(value.replace(".", ""));
  };

  const fromCents = (value) =>
    `${value / 100n}.${String(value % 100n).padStart(2, "0")}`;

  try {
    // Consistent read-only financial snapshot
    await connection.query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ");

    await connection.query("START TRANSACTION READ ONLY");

    transactionStarted = true;

    // Retrieve persisted assessment totals
    const [billingRows] = await connection.execute(
      `
        SELECT
          b.billing_id,
          b.student_id,
          b.academic_year_id,
          b.semester_id,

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

          DATE_FORMAT(
            b.billing_date,
            '%Y-%m-%d'
          ) AS billing_date,

          b.billing_status,

          s.student_number,
          s.first_name,
          s.middle_name,
          s.last_name,
          s.is_archived,

          ay.academic_year,
          sem.semester_name

        FROM student_billing b

        INNER JOIN students s
          ON s.student_id = b.student_id

        INNER JOIN academic_years ay
          ON ay.academic_year_id =
             b.academic_year_id

        INNER JOIN semesters sem
          ON sem.semester_id = b.semester_id

        WHERE b.billing_id = ?

        LIMIT 1
      `,
      [id],
    );

    const record = billingRows[0];

    if (!record) {
      throw assessmentError(
        404,
        "ASSESSMENT_NOT_FOUND",
        "The requested assessment was not found.",
      );
    }

    // Retrieve saved assessment items
    const [items] = await connection.execute(
      `
        SELECT
          billing_item_id,
          billing_id,
          item_type,
          tuition_rate_id,
          fee_id,
          item_name,
          category_name,

          CAST(gross_amount AS CHAR)
            AS gross_amount,

          CAST(unifast_amount AS CHAR)
            AS unifast_amount,

          CAST(scholarship_amount AS CHAR)
            AS scholarship_amount,

          CAST(discount_amount AS CHAR)
            AS discount_amount,

          CAST(net_amount AS CHAR)
            AS net_amount

        FROM student_billing_items

        WHERE billing_id = ?

        ORDER BY
          CASE
            WHEN item_type = 'Tuition'
            THEN 0
            ELSE 1
          END,
          billing_item_id
      `,
      [id],
    );

    // Retrieve actual payment and reversal records
    const [paymentRows] = await connection.execute(
      `
        SELECT
          p.payment_id,
          p.billing_id,
          p.receipt_number,

          CAST(p.amount_paid AS CHAR)
            AS amount_paid,

          p.payment_method,
          p.payment_date,
          p.received_by,
          p.remarks,
          p.posted_at,

          pr.reversal_id,
          pr.reason AS reversal_reason,
          pr.reversed_by,
          pr.reversed_at

        FROM payments p

        LEFT JOIN payment_reversals pr
          ON pr.payment_id = p.payment_id

        WHERE p.billing_id = ?

        ORDER BY
          p.payment_date DESC,
          p.payment_id DESC
      `,
      [id],
    );

    // Retrieve original generation snapshot
    const [auditRows] = await connection.execute(
      `
        SELECT
          CAST(audit_event_id AS CHAR)
            AS audit_event_id,

          CAST(new_values AS CHAR)
            AS new_values,

          performed_by,
          performed_at

        FROM tuition_finance_audit_events

        WHERE entity_type = 'Assessment'
          AND entity_id = ?
          AND event_type = 'ASSESSMENT_CREATED'

        ORDER BY
          tuition_finance_audit_events.audit_event_id ASC

        LIMIT 2
      `,
      [id],
    );

    const warnings = [];

    let generationSnapshot = null;

    if (auditRows.length === 1) {
      generationSnapshot = {
        audit_event_id: auditRows[0].audit_event_id,

        performed_by: auditRows[0].performed_by,

        performed_at: auditRows[0].performed_at,

        original_values: JSON.parse(auditRows[0].new_values),
      };
    } else {
      warnings.push({
        code: "ASSESSMENT_GENERATION_AUDIT_INVALID",
        message:
          "The original assessment generation audit could not be uniquely identified.",
      });
    }

    // Validate assessment item totals
    const totalFields = [
      ["gross_amount", "total_fees"],
      ["unifast_amount", "unifast_amount"],
      ["scholarship_amount", "scholarship_amount"],
      ["discount_amount", "discount_amount"],
      ["net_amount", "total_due"],
    ];

    const itemTotalsMatch =
      items.length > 0 &&
      totalFields.every(([itemField, billingField]) => {
        const itemTotal = items.reduce(
          (sum, item) => sum + toCents(item[itemField]),
          0n,
        );

        return itemTotal === toCents(record[billingField]);
      });

    if (!itemTotalsMatch) {
      warnings.push({
        code: "ASSESSMENT_ITEM_TOTAL_MISMATCH",
        message: "The saved assessment item totals require financial review.",
      });
    }

    // Separate active and reversed payments
    let recordedPaymentCents = 0n;
    let reversedPaymentCents = 0n;
    let effectivePaymentCents = 0n;

    let activePaymentCount = 0;
    let reversedPaymentCount = 0;

    const payments = paymentRows.map((payment) => {
      const amount = toCents(payment.amount_paid);

      const isReversed = payment.reversal_id !== null;

      recordedPaymentCents += amount;

      if (isReversed) {
        reversedPaymentCents += amount;
        reversedPaymentCount++;
      } else {
        effectivePaymentCents += amount;
        activePaymentCount++;
      }

      return {
        ...payment,

        is_reversed: isReversed,

        payment_status: isReversed ? "Reversed" : "Posted",

        effective_amount: isReversed ? "0.00" : payment.amount_paid,
      };
    });

    const grossCents = toCents(record.total_fees);

    const unifastCents = toCents(record.unifast_amount);

    const dueCents = toCents(record.total_due);

    const remainingCents =
      dueCents > effectivePaymentCents ? dueCents - effectivePaymentCents : 0n;

    const overpaymentCents =
      effectivePaymentCents > dueCents ? effectivePaymentCents - dueCents : 0n;

    // Determine financial standing
    let financialStanding;

    if (overpaymentCents > 0n) {
      financialStanding = "Overpaid - Requires Review";

      warnings.push({
        code: "ASSESSMENT_OVERPAYMENT",
        message: "Effective payments exceed the assessment amount due.",
      });
    } else if (dueCents === 0n) {
      financialStanding =
        grossCents > 0n && unifastCents === grossCents
          ? "Fully Covered"
          : "No Amount Due";
    } else if (effectivePaymentCents === 0n) {
      financialStanding = "Outstanding";
    } else if (remainingCents > 0n) {
      financialStanding = "Partially Paid";
    } else {
      financialStanding = "Paid";
    }

    // Compare persisted and calculated billing status
    const expectedBillingStatus =
      remainingCents === 0n
        ? "Paid"
        : effectivePaymentCents > 0n
          ? "Partially Paid"
          : "Pending";

    if (record.billing_status !== expectedBillingStatus) {
      warnings.push({
        code: "ASSESSMENT_BILLING_STATUS_MISMATCH",
        message: "The saved billing status requires financial reconciliation.",
      });
    }

    const fullName = [record.first_name, record.middle_name, record.last_name]
      .filter(Boolean)
      .join(" ");

    const result = {
      billing_id: record.billing_id,

      official_assessment: true,

      student: {
        student_id: record.student_id,
        student_number: record.student_number,
        full_name: fullName,
        is_archived: Boolean(record.is_archived),
      },

      academic_period: {
        academic_year_id: record.academic_year_id,

        academic_year: record.academic_year,

        semester_id: record.semester_id,

        semester_name: record.semester_name,
      },

      billing: {
        billing_id: record.billing_id,

        student_id: record.student_id,

        academic_year_id: record.academic_year_id,

        semester_id: record.semester_id,

        total_fees: record.total_fees,

        unifast_amount: record.unifast_amount,

        scholarship_amount: record.scholarship_amount,

        discount_amount: record.discount_amount,

        total_due: record.total_due,

        billing_date: record.billing_date,

        billing_status: record.billing_status,
      },

      billing_items: items,

      generation_snapshot: generationSnapshot,

      payment_summary: {
        recorded_payment_count: payments.length,

        active_payment_count: activePaymentCount,

        reversed_payment_count: reversedPaymentCount,

        total_recorded_payments: fromCents(recordedPaymentCents),

        total_reversed_payments: fromCents(reversedPaymentCents),

        total_paid: fromCents(effectivePaymentCents),

        remaining_balance: fromCents(remainingCents),

        overpayment_amount: fromCents(overpaymentCents),
      },

      payments,

      financial_standing: financialStanding,

      integrity: {
        item_totals_match: itemTotalsMatch,

        billing_status_matches: record.billing_status === expectedBillingStatus,

        requires_review: warnings.length > 0,
      },

      warnings,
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

        console.error("ASSESSMENT READ ROLLBACK ERROR:", rollbackError);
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
// Prepare printable assessment slip data
export async function getStudentAssessmentSlipData({ billingId }) {
  const official = await getOfficialStudentAssessment({
    billingId,
  });

  const billing = official.billing;

  const snapshot = official.generation_snapshot?.original_values;

  // Prevent printing inconsistent assessments
  if (
    official.integrity?.requires_review !== false ||
    official.integrity?.item_totals_match !== true ||
    official.integrity?.billing_status_matches !== true
  ) {
    throw assessmentError(
      409,
      "ASSESSMENT_SLIP_REVIEW_REQUIRED",
      "The assessment requires financial review before printing.",
    );
  }

  // Validate original generation information
  if (
    !snapshot ||
    snapshot.billing_id !== billing.billing_id ||
    snapshot.student_id !== billing.student_id ||
    snapshot.academic_year_id !== billing.academic_year_id ||
    snapshot.semester_id !== billing.semester_id ||
    !Number.isInteger(snapshot.curriculum_id) ||
    snapshot.curriculum_id <= 0 ||
    ![1, 2, 3, 4].includes(snapshot.year_level)
  ) {
    throw assessmentError(
      409,
      "ASSESSMENT_SLIP_SNAPSHOT_INVALID",
      "The original assessment information could not be verified.",
    );
  }

  // Convert financial values to integer cents
  const toCents = (value) => {
    if (typeof value !== "string" || !/^\d{1,10}\.\d{2}$/.test(value)) {
      throw assessmentError(
        409,
        "INVALID_ASSESSMENT_AMOUNT",
        "The assessment contains an invalid amount.",
      );
    }

    return BigInt(value.replace(".", ""));
  };

  const fromCents = (value) =>
    `${value / 100n}.${String(value % 100n).padStart(2, "0")}`;

  // Separate tuition and school fees
  let tuitionCents = 0n;

  let schoolFeeCents = 0n;

  const particulars = official.billing_items.map((item) => {
    const amount = toCents(item.gross_amount);

    if (item.item_type === "Tuition") {
      tuitionCents += amount;
    } else if (item.item_type === "School Fee") {
      schoolFeeCents += amount;
    } else {
      throw assessmentError(
        409,
        "INVALID_ASSESSMENT_ITEM_TYPE",
        "An assessment item has an invalid type.",
      );
    }

    return {
      billing_item_id: item.billing_item_id,

      item_type: item.item_type,

      item_name: item.item_name,

      category_name: item.category_name,

      gross_amount: item.gross_amount,

      unifast_amount: item.unifast_amount,

      scholarship_amount: item.scholarship_amount,

      discount_amount: item.discount_amount,

      net_amount: item.net_amount,
    };
  });

  // Prepare the assessment slip
  return {
    document_type: "Student Assessment Slip",

    institution: {
      name: "Pateros Technological College",
      office: "Finance Office",
    },

    assessment_reference: billing.billing_id,

    assessment_date: billing.billing_date,

    official_assessment: true,

    print_ready: true,

    student: {
      student_id: official.student.student_id,

      student_number: official.student.student_number,

      full_name: official.student.full_name,

      is_archived: official.student.is_archived,
    },

    academic_information: {
      academic_year_id: official.academic_period.academic_year_id,

      academic_year: official.academic_period.academic_year,

      semester_id: official.academic_period.semester_id,

      semester_name: official.academic_period.semester_name,

      enrollment_id: snapshot.enrollment_id,

      curriculum_id: snapshot.curriculum_id,

      year_level: snapshot.year_level,
    },

    particulars,

    financial_summary: {
      tuition_amount: fromCents(tuitionCents),

      school_fee_amount: fromCents(schoolFeeCents),

      total_fees: billing.total_fees,

      unifast_amount: billing.unifast_amount,

      scholarship_amount: billing.scholarship_amount,

      discount_amount: billing.discount_amount,

      total_due: billing.total_due,

      total_paid: official.payment_summary.total_paid,

      remaining_balance: official.payment_summary.remaining_balance,

      overpayment_amount: official.payment_summary.overpayment_amount,
    },

    unifast_information: {
      application_id: snapshot.unifast_application_id,

      application_status_at_generation: snapshot.unifast_application_status,

      verified_coverage_at_generation: snapshot.verified_coverage_amount,

      applied_coverage: billing.unifast_amount,
    },

    payment_summary: {
      active_payment_count: official.payment_summary.active_payment_count,

      reversed_payment_count: official.payment_summary.reversed_payment_count,

      total_paid: official.payment_summary.total_paid,
    },

    billing_status: official.billing.billing_status,

    financial_standing: official.financial_standing,

    generated_by: official.generation_snapshot.performed_by,

    generated_at: official.generation_snapshot.performed_at,

    is_payment_receipt: false,

    notice: "This assessment slip is not an official payment receipt.",
  };
}
