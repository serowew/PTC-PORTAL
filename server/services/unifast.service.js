import db from "../db.js";
import { assertQaTuitionFinanceDatabase } from "./tuitionFinanceQaWriteGuard.service.js";

import { recordTuitionFinanceAudit } from "./tuitionFinance.service.js";

// UniFAST errors
function unifastError(status, code, message) {
  const error = new Error(message);

  error.status = status;
  error.code = code;

  return error;
}

// Student academic context
export async function getStudentUniFASTAcademicContext(
  authenticatedUserId,
  { executor = db, lockForWrite = false } = {},
) {
  const lockClause = lockForWrite ? "FOR UPDATE" : "";
  const userId = Number(authenticatedUserId);

  if (!Number.isInteger(userId) || userId <= 0 || userId > 2147483647) {
    throw unifastError(
      401,
      "INVALID_AUTHENTICATED_USER",
      "A valid authenticated student is required.",
    );
  }

  // Authenticated student
  const [studentRows] = await executor.execute(
    `
      SELECT
        s.student_id,
        s.student_number,
        s.course_id,
        s.year_level AS profile_year_level,
        c.course_code,
        c.course_name

      FROM students s

      LEFT JOIN courses c
        ON c.course_id = s.course_id

     WHERE s.user_id = ?
  AND s.is_archived = 0

LIMIT 1
${lockClause}
    `,
    [userId],
  );

  const student = studentRows[0];

  if (!student) {
    throw unifastError(
      404,
      "STUDENT_PROFILE_NOT_FOUND",
      "An active student profile was not found.",
    );
  }

  const studentResponse = {
    student_id: student.student_id,
    student_number: student.student_number,
    course_id: student.course_id,
    course_code: student.course_code,
    course_name: student.course_name,

    profile_year_level:
      student.profile_year_level === null
        ? null
        : Number(student.profile_year_level),
  };

  // Current regular enrollment period
  const [openPeriods] = await executor.execute(`
    SELECT
      ep.enrollment_period_id,
      ep.academic_year_id,
      ay.academic_year,
      ep.semester_id,
      sem.semester_name,
      ep.status,
      ep.opened_at

    FROM enrollment_periods ep

    INNER JOIN academic_years ay
      ON ay.academic_year_id =
         ep.academic_year_id

    INNER JOIN semesters sem
      ON sem.semester_id = ep.semester_id

    WHERE ep.status = 'Open'
      AND ep.semester_id IN (1, 2)

    ORDER BY ep.enrollment_period_id DESC

  LIMIT 2
${lockClause}
  `);

  if (openPeriods.length > 1) {
    return {
      student: studentResponse,
      academic_period: null,
      enrollment: null,
      application_id: null,
      application_status: null,
      application: null,
      academic_context_ready: false,
      context_code: "MULTIPLE_OPEN_PERIODS",
      context_message:
        "Multiple regular enrollment periods are open. Contact the Registrar.",
    };
  }

  let period = openPeriods[0] || null;

  let periodSource = period ? "Open Enrollment Period" : null;

  // Retain term context after enrollment closes
  if (!period) {
    const [previousPeriods] = await executor.execute(`
      SELECT
        ep.enrollment_period_id,
        ep.academic_year_id,
        ay.academic_year,
        ep.semester_id,
        sem.semester_name,
        ep.status,
        ep.opened_at

      FROM enrollment_periods ep

      INNER JOIN academic_years ay
        ON ay.academic_year_id =
           ep.academic_year_id

      INNER JOIN semesters sem
        ON sem.semester_id = ep.semester_id

      WHERE ay.is_current = 1
        AND ep.semester_id IN (1, 2)
        AND ep.opened_at IS NOT NULL

      ORDER BY
        ep.opened_at DESC,
        ep.enrollment_period_id DESC

      LIMIT 1
    `);

    period = previousPeriods[0] || null;

    if (period) {
      periodSource = "Last Opened Regular Period";
    }
  }

  if (!period) {
    return {
      student: studentResponse,
      academic_period: null,
      enrollment: null,
      application_id: null,
      application_status: null,
      application: null,
      academic_context_ready: false,
      context_code: "NO_REGULAR_ACADEMIC_PERIOD",
      context_message: "No applicable regular academic period was found.",
    };
  }

  const academicPeriod = {
    enrollment_period_id: period.enrollment_period_id,

    academic_year_id: period.academic_year_id,

    academic_year: period.academic_year,

    semester_id: period.semester_id,

    semester_name: period.semester_name,

    enrollment_period_status: period.status,

    period_source: periodSource,
  };

  // Semester enrollment
  const [enrollmentRows] = await executor.execute(
    `
      SELECT
        e.enrollment_id,
        e.enrollment_status,
        e.home_section_id,
        e.approved_at,

        sec.section_name,
        sec.year_level

      FROM enrollments e

      LEFT JOIN sections sec
        ON sec.section_id = e.home_section_id

        AND sec.academic_year_id =
            e.academic_year_id

        AND sec.course_id = ?

      WHERE e.student_id = ?
        AND e.academic_year_id = ?
        AND e.semester_id = ?

      ORDER BY
        CASE
          WHEN e.enrollment_status = 'Approved'
            THEN 0

          WHEN e.enrollment_status = 'Pending'
            THEN 1

          WHEN e.enrollment_status = 'Draft'
            THEN 2

          ELSE 3
        END,

        e.created_at DESC,
        e.enrollment_id DESC

      LIMIT 2
${lockClause}
    `,
    [
      student.course_id,
      student.student_id,
      period.academic_year_id,
      period.semester_id,
    ],
  );

  const enrollment = enrollmentRows[0] || null;

  const approvedCount = enrollmentRows.filter(
    (item) => item.enrollment_status === "Approved",
  ).length;

  const yearLevel =
    enrollment?.year_level == null ? null : Number(enrollment.year_level);

  const validYearLevel =
    Number.isInteger(yearLevel) && yearLevel >= 1 && yearLevel <= 4;

  // Existing semester application
  const [applicationRows] = await db.execute(
    `
    SELECT
      application_id,
      student_id,
      academic_year_id,
      semester_id,
      year_level,
      status,

      CAST(coverage_amount AS CHAR)
        AS coverage_amount,

      beneficiary_reference,
      application_remarks,
      review_remarks,
      reviewed_at,
      submitted_at,
      created_at,
      updated_at

    FROM unifast_applications

    WHERE student_id = ?
      AND academic_year_id = ?
      AND semester_id = ?

    LIMIT 1
  `,
    [student.student_id, period.academic_year_id, period.semester_id],
  );
  const application = applicationRows[0] || null;

  let contextCode = "ACADEMIC_CONTEXT_READY";

  let contextMessage =
    "Academic records are available for UniFAST application processing.";

  let contextReady = true;

  if (approvedCount > 1) {
    contextReady = false;

    contextCode = "MULTIPLE_APPROVED_ENROLLMENTS";

    contextMessage =
      "Multiple approved enrollments were found for this semester.";
  } else if (!enrollment) {
    contextReady = false;

    contextCode = "ENROLLMENT_NOT_FOUND";

    contextMessage = "No enrollment record was found for this semester.";
  } else if (enrollment.enrollment_status !== "Approved") {
    contextReady = false;

    contextCode = "ENROLLMENT_NOT_APPROVED";

    contextMessage = "Your semester enrollment has not yet been approved.";
  } else if (!validYearLevel) {
    contextReady = false;

    contextCode = "INVALID_ENROLLMENT_YEAR_LEVEL";

    contextMessage = "Your semester year level could not be confirmed.";
  }

  return {
    student: studentResponse,

    academic_period: academicPeriod,

    enrollment: enrollment
      ? {
          enrollment_id: enrollment.enrollment_id,

          enrollment_status: enrollment.enrollment_status,

          home_section_id: enrollment.home_section_id,

          section_name: enrollment.section_name,

          year_level: validYearLevel ? yearLevel : null,

          approved_at: enrollment.approved_at,
        }
      : null,

    application_id: application?.application_id ?? null,

    application_status: application?.status ?? "Not Applied",

    application: application
      ? {
          application_id: application.application_id,

          academic_year_id: application.academic_year_id,

          semester_id: application.semester_id,

          year_level: Number(application.year_level),

          status: application.status,

          coverage_amount: application.coverage_amount,

          beneficiary_reference: application.beneficiary_reference,

          application_remarks: application.application_remarks,

          review_remarks: application.review_remarks,

          reviewed_at: application.reviewed_at,

          submitted_at: application.submitted_at,

          created_at: application.created_at,

          updated_at: application.updated_at,
        }
      : null,

    academic_context_ready: contextReady,

    context_code: contextCode,

    context_message: contextMessage,
  };
}
// Submit semester UniFAST application
export async function submitStudentUniFASTApplication({
  authenticatedUserId,
  body,
}) {
  const userId = Number(authenticatedUserId);

  if (!Number.isInteger(userId) || userId <= 0 || userId > 2147483647) {
    throw unifastError(
      401,
      "INVALID_AUTHENTICATED_USER",
      "A valid authenticated student is required.",
    );
  }

  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw unifastError(
      400,
      "INVALID_UNIFAST_APPLICATION",
      "Valid application information is required.",
    );
  }

  const allowedFields = new Set([
    "academic_year_id",
    "semester_id",
    "application_remarks",
  ]);

  const invalidFields = Object.keys(body).filter(
    (field) => !allowedFields.has(field),
  );

  if (invalidFields.length > 0) {
    throw unifastError(
      400,
      "UNIFAST_FIELD_NOT_ALLOWED",
      "The application contains fields that cannot be submitted by students.",
    );
  }

  const academicYearId = body.academic_year_id;
  const semesterId = body.semester_id;

  if (
    !Number.isInteger(academicYearId) ||
    academicYearId <= 0 ||
    academicYearId > 2147483647 ||
    !Number.isInteger(semesterId) ||
    ![1, 2].includes(semesterId)
  ) {
    throw unifastError(
      400,
      "INVALID_UNIFAST_ACADEMIC_PERIOD",
      "A valid regular academic period is required.",
    );
  }

  let applicationRemarks = null;

  if (
    body.application_remarks !== undefined &&
    body.application_remarks !== null
  ) {
    if (typeof body.application_remarks !== "string") {
      throw unifastError(
        400,
        "INVALID_UNIFAST_REMARKS",
        "Application remarks must be text.",
      );
    }

    applicationRemarks = body.application_remarks.trim() || null;

    if (applicationRemarks && applicationRemarks.length > 1000) {
      throw unifastError(
        400,
        "INVALID_UNIFAST_REMARKS",
        "Application remarks cannot exceed 1000 characters.",
      );
    }
  }

  const connection = await db.getConnection();

  let transactionStarted = false;

  try {
    await assertQaTuitionFinanceDatabase(connection);

    await connection.beginTransaction();

    transactionStarted = true;

    // Validate academic records within the transaction
    const context = await getStudentUniFASTAcademicContext(userId, {
      executor: connection,
      lockForWrite: true,
    });

    if (!context.academic_period) {
      throw unifastError(409, context.context_code, context.context_message);
    }

    const period = context.academic_period;

    // Confirm the semester shown to the student
    if (
      Number(period.academic_year_id) !== academicYearId ||
      Number(period.semester_id) !== semesterId
    ) {
      throw unifastError(
        409,
        "UNIFAST_ACADEMIC_PERIOD_CHANGED",
        "The applicable academic period has changed. Reload your application before submitting.",
      );
    }

    if (!context.academic_context_ready) {
      throw unifastError(409, context.context_code, context.context_message);
    }

    if (context.application_id !== null) {
      throw unifastError(
        409,
        "UNIFAST_APPLICATION_ALREADY_EXISTS",
        "You already have a UniFAST application for this semester.",
      );
    }

    const studentId = context.student.student_id;
    const yearLevel = context.enrollment.year_level;

    let insertResult;

    try {
      [insertResult] = await connection.execute(
        `
          INSERT INTO unifast_applications (
            student_id,
            academic_year_id,
            semester_id,
            year_level,
            status,
            application_remarks
          )
          VALUES (?, ?, ?, ?, 'Pending', ?)
        `,
        [
          studentId,
          period.academic_year_id,
          period.semester_id,
          yearLevel,
          applicationRemarks,
        ],
      );
    } catch (error) {
      if (error.code === "ER_DUP_ENTRY") {
        throw unifastError(
          409,
          "UNIFAST_APPLICATION_ALREADY_EXISTS",
          "You already have a UniFAST application for this semester.",
        );
      }

      throw error;
    }

    const applicationId = insertResult.insertId;

    const [applicationRows] = await connection.execute(
      `
          SELECT
            application_id,
            student_id,
            academic_year_id,
            semester_id,
            year_level,
            status,

            CAST(coverage_amount AS CHAR)
              AS coverage_amount,

            beneficiary_reference,
            application_remarks,
            review_remarks,
            reviewed_at,
            submitted_at,
            created_at,
            updated_at

          FROM unifast_applications

          WHERE application_id = ?
        `,
      [applicationId],
    );

    const application = applicationRows[0];

    if (!application) {
      throw new Error("Submitted UniFAST application could not be retrieved.");
    }

    // Preserve the original submission
    await recordTuitionFinanceAudit(connection, {
      entityType: "UniFAST Application",
      entityId: applicationId,
      eventType: "UNIFAST_SUBMITTED",
      oldValues: null,
      newValues: application,
      remarks: "Student submitted a semester UniFAST application.",
      performedBy: userId,
    });

    await connection.commit();

    transactionStarted = false;

    return {
      application_id: applicationId,
      application_status: application.status,
      application,
    };
  } catch (error) {
    if (transactionStarted) {
      try {
        await connection.rollback();
      } catch (rollbackError) {
        console.error("UNIFAST SUBMISSION ROLLBACK ERROR:", rollbackError);
      }
    }

    if (
      error.code === "ER_LOCK_DEADLOCK" ||
      error.code === "ER_LOCK_WAIT_TIMEOUT"
    ) {
      throw unifastError(
        409,
        "UNIFAST_SUBMISSION_RETRY",
        "Academic records are being updated. Please try again.",
      );
    }

    throw error;
  } finally {
    connection.release();
  }
}
// Resubmit returned UniFAST application
export async function resubmitStudentUniFASTApplication({
  authenticatedUserId,
  applicationId,
  body,
}) {
  const userId = Number(authenticatedUserId);
  const id = Number(applicationId);

  if (!Number.isInteger(userId) || userId <= 0 || userId > 2147483647) {
    throw unifastError(
      401,
      "INVALID_AUTHENTICATED_USER",
      "A valid authenticated student is required.",
    );
  }

  if (!Number.isInteger(id) || id <= 0 || id > 2147483647) {
    throw unifastError(
      400,
      "INVALID_UNIFAST_APPLICATION_ID",
      "A valid application ID is required.",
    );
  }

  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw unifastError(
      400,
      "INVALID_UNIFAST_APPLICATION",
      "Valid application information is required.",
    );
  }

  const allowedFields = new Set([
    "academic_year_id",
    "semester_id",
    "application_remarks",
  ]);

  if (Object.keys(body).some((field) => !allowedFields.has(field))) {
    throw unifastError(
      400,
      "UNIFAST_FIELD_NOT_ALLOWED",
      "The application contains fields that cannot be modified by students.",
    );
  }

  const academicYearId = body.academic_year_id;
  const semesterId = body.semester_id;

  if (
    !Number.isInteger(academicYearId) ||
    academicYearId <= 0 ||
    academicYearId > 2147483647 ||
    !Number.isInteger(semesterId) ||
    ![1, 2].includes(semesterId)
  ) {
    throw unifastError(
      400,
      "INVALID_UNIFAST_ACADEMIC_PERIOD",
      "A valid regular academic period is required.",
    );
  }

  if (
    typeof body.application_remarks !== "string" ||
    body.application_remarks.trim().length === 0 ||
    body.application_remarks.trim().length > 1000
  ) {
    throw unifastError(
      400,
      "INVALID_UNIFAST_REMARKS",
      "Provide correction remarks containing up to 1000 characters.",
    );
  }

  const applicationRemarks = body.application_remarks.trim();

  const connection = await db.getConnection();

  let transactionStarted = false;

  try {
    await assertQaTuitionFinanceDatabase(connection);

    await connection.beginTransaction();

    transactionStarted = true;

    const context = await getStudentUniFASTAcademicContext(userId, {
      executor: connection,
      lockForWrite: true,
    });

    if (!context.academic_period) {
      throw unifastError(409, context.context_code, context.context_message);
    }

    const period = context.academic_period;

    if (
      Number(period.academic_year_id) !== academicYearId ||
      Number(period.semester_id) !== semesterId
    ) {
      throw unifastError(
        409,
        "UNIFAST_ACADEMIC_PERIOD_CHANGED",
        "The applicable academic period has changed.",
      );
    }

    if (!context.academic_context_ready) {
      throw unifastError(409, context.context_code, context.context_message);
    }

    // Retrieve only the authenticated student's application
    const [applicationRows] = await connection.execute(
      `
          SELECT
            application_id,
            student_id,
            academic_year_id,
            semester_id,
            year_level,
            status,

            CAST(coverage_amount AS CHAR)
              AS coverage_amount,

            beneficiary_reference,
            application_remarks,
            review_remarks,
            reviewed_by,
            reviewed_at,
            submitted_at,
            created_at,
            updated_at

          FROM unifast_applications

          WHERE application_id = ?
            AND student_id = ?
            AND academic_year_id = ?
            AND semester_id = ?

          FOR UPDATE
        `,
      [id, context.student.student_id, academicYearId, semesterId],
    );

    const existing = applicationRows[0];

    if (!existing) {
      throw unifastError(
        404,
        "UNIFAST_APPLICATION_NOT_FOUND",
        "The requested UniFAST application was not found.",
      );
    }

    if (existing.status !== "Returned") {
      throw unifastError(
        409,
        "UNIFAST_APPLICATION_NOT_RETURNED",
        "Only returned UniFAST applications can be resubmitted.",
      );
    }

    if (Number(existing.year_level) !== Number(context.enrollment.year_level)) {
      throw unifastError(
        409,
        "UNIFAST_YEAR_LEVEL_CHANGED",
        "Your academic year level has changed. Contact Finance before resubmitting.",
      );
    }

    // Reset the application for another review
    const [updateResult] = await connection.execute(
      `
          UPDATE unifast_applications

          SET
            status = 'Pending',
            application_remarks = ?,
            coverage_amount = NULL,
            beneficiary_reference = NULL,
            review_remarks = NULL,
            reviewed_by = NULL,
            reviewed_at = NULL,
            submitted_at = CURRENT_TIMESTAMP

          WHERE application_id = ?
            AND student_id = ?
            AND status = 'Returned'
        `,
      [applicationRemarks, id, context.student.student_id],
    );

    if (updateResult.affectedRows !== 1) {
      throw unifastError(
        409,
        "UNIFAST_APPLICATION_STATUS_CHANGED",
        "The application status has changed. Please reload.",
      );
    }

    const [updatedRows] = await connection.execute(
      `
          SELECT
            application_id,
            student_id,
            academic_year_id,
            semester_id,
            year_level,
            status,

            CAST(coverage_amount AS CHAR)
              AS coverage_amount,

            beneficiary_reference,
            application_remarks,
            review_remarks,
            reviewed_by,
            reviewed_at,
            submitted_at,
            created_at,
            updated_at

          FROM unifast_applications

          WHERE application_id = ?
        `,
      [id],
    );

    const updated = updatedRows[0];

    if (!updated) {
      throw new Error("Resubmitted application could not be retrieved.");
    }

    // Preserve the previous review and corrected application
    await recordTuitionFinanceAudit(connection, {
      entityType: "UniFAST Application",
      entityId: id,
      eventType: "UNIFAST_RESUBMITTED",
      oldValues: existing,
      newValues: updated,
      remarks:
        "Student corrected and resubmitted a returned UniFAST application.",
      performedBy: userId,
    });

    await connection.commit();

    transactionStarted = false;

    return {
      application_id: id,
      application_status: updated.status,

      application: {
        application_id: updated.application_id,
        academic_year_id: updated.academic_year_id,
        semester_id: updated.semester_id,
        year_level: updated.year_level,
        status: updated.status,
        coverage_amount: updated.coverage_amount,
        beneficiary_reference: updated.beneficiary_reference,
        application_remarks: updated.application_remarks,
        review_remarks: updated.review_remarks,
        reviewed_at: updated.reviewed_at,
        submitted_at: updated.submitted_at,
        created_at: updated.created_at,
        updated_at: updated.updated_at,
      },
    };
  } catch (error) {
    if (transactionStarted) {
      try {
        await connection.rollback();
      } catch (rollbackError) {
        console.error("UNIFAST RESUBMISSION ROLLBACK ERROR:", rollbackError);
      }
    }

    if (
      error.code === "ER_LOCK_DEADLOCK" ||
      error.code === "ER_LOCK_WAIT_TIMEOUT"
    ) {
      throw unifastError(
        409,
        "UNIFAST_RESUBMISSION_RETRY",
        "The application is currently being updated. Please try again.",
      );
    }

    throw error;
  } finally {
    connection.release();
  }
}
// Student UniFAST application history
export async function getStudentUniFASTApplicationHistory({
  authenticatedUserId,
  before = null,
}) {
  const userId = Number(authenticatedUserId);

  if (!Number.isInteger(userId) || userId <= 0 || userId > 2147483647) {
    throw unifastError(
      401,
      "INVALID_AUTHENTICATED_USER",
      "A valid authenticated student is required.",
    );
  }

  // Validate pagination cursor
  if (
    before !== null &&
    (typeof before !== "string" ||
      !/^[1-9]\d{0,9}$/.test(before) ||
      Number(before) > 2147483647)
  ) {
    throw unifastError(
      400,
      "INVALID_UNIFAST_HISTORY_CURSOR",
      "The application history cursor is invalid.",
    );
  }

  const cursor = before === null ? null : Number(before);

  // Resolve authenticated student
  const [studentRows] = await db.execute(
    `
      SELECT
        s.student_id,
        s.student_number,
        s.course_id,
        c.course_code

      FROM students s

      LEFT JOIN courses c
        ON c.course_id = s.course_id

      WHERE s.user_id = ?
        AND s.is_archived = 0

      LIMIT 2
    `,
    [userId],
  );

  if (studentRows.length === 0) {
    throw unifastError(
      404,
      "STUDENT_PROFILE_NOT_FOUND",
      "An active student profile was not found.",
    );
  }

  if (studentRows.length > 1) {
    throw unifastError(
      409,
      "MULTIPLE_STUDENT_PROFILES",
      "Multiple active student profiles were found.",
    );
  }

  const student = studentRows[0];

  // Application summary across all semesters
  const [summaryRows] = await db.execute(
    `
      SELECT
        COUNT(*) AS total_applications,

        COALESCE(SUM(status = 'Pending'), 0)
          AS pending_applications,

        COALESCE(SUM(status = 'Under Review'), 0)
          AS under_review_applications,

        COALESCE(SUM(status = 'Returned'), 0)
          AS returned_applications,

        COALESCE(SUM(status = 'Approved'), 0)
          AS approved_applications,

        COALESCE(SUM(status = 'Rejected'), 0)
          AS rejected_applications

      FROM unifast_applications

      WHERE student_id = ?
    `,
    [student.student_id],
  );

  const summary = Object.fromEntries(
    Object.entries(summaryRows[0]).map(([key, value]) => [
      key,
      Number(value ?? 0),
    ]),
  );

  // Retrieve semester application records
  const [rows] = await db.execute(
    `
      SELECT
        a.application_id,
        a.academic_year_id,
        ay.academic_year,
        a.semester_id,
        sem.semester_name,
        a.year_level,
        a.status,

        CAST(a.coverage_amount AS CHAR)
          AS coverage_amount,

        a.beneficiary_reference,
        a.application_remarks,
        a.review_remarks,
        a.reviewed_at,
        a.submitted_at,
        a.created_at,
        a.updated_at

      FROM unifast_applications a

      INNER JOIN academic_years ay
        ON ay.academic_year_id =
           a.academic_year_id

      INNER JOIN semesters sem
        ON sem.semester_id =
           a.semester_id

      WHERE a.student_id = ?

        AND (
          ? IS NULL
          OR a.application_id < ?
        )

      ORDER BY a.application_id DESC

      LIMIT 51
    `,
    [student.student_id, cursor, cursor],
  );

  const hasMore = rows.length > 50;

  const applications = rows.slice(0, 50).map((row) => ({
    ...row,
    year_level: Number(row.year_level),
  }));

  return {
    student: {
      student_id: student.student_id,
      student_number: student.student_number,
      course_id: student.course_id,
      course_code: student.course_code,
    },

    summary,

    applications,

    pagination: {
      returned_records: applications.length,
      has_more: hasMore,

      next_cursor: hasMore
        ? String(applications[applications.length - 1].application_id)
        : null,
    },
  };
}
// Finance UniFAST application list
export async function getFinanceUniFASTApplications({
  academicYearId = null,
  semesterId = null,
  status = null,
  search = null,
  before = null,
} = {}) {
  function validateOptionalId(value, code, message) {
    if (value === null) {
      return null;
    }

    if (
      typeof value !== "string" ||
      !/^[1-9]\d{0,9}$/.test(value) ||
      Number(value) > 2147483647
    ) {
      throw unifastError(400, code, message);
    }

    return Number(value);
  }

  const yearId = validateOptionalId(
    academicYearId,
    "INVALID_ACADEMIC_YEAR_ID",
    "A valid academic year is required.",
  );

  const termId = validateOptionalId(
    semesterId,
    "INVALID_SEMESTER_ID",
    "A valid semester is required.",
  );

  if (termId !== null && ![1, 2].includes(termId)) {
    throw unifastError(
      400,
      "INVALID_SEMESTER_ID",
      "Only regular semesters are supported.",
    );
  }

  const cursor = validateOptionalId(
    before,
    "INVALID_UNIFAST_LIST_CURSOR",
    "The application list cursor is invalid.",
  );

  const allowedStatuses = [
    "Pending",
    "Under Review",
    "Returned",
    "Approved",
    "Rejected",
  ];

  if (status !== null && !allowedStatuses.includes(status)) {
    throw unifastError(
      400,
      "INVALID_UNIFAST_STATUS_FILTER",
      "The application status filter is invalid.",
    );
  }

  if (
    search !== null &&
    (typeof search !== "string" || search.trim().length > 100)
  ) {
    throw unifastError(
      400,
      "INVALID_UNIFAST_SEARCH",
      "Search text cannot exceed 100 characters.",
    );
  }

  const searchText = search === null ? null : search.trim() || null;

  const conditions = ["1 = 1"];
  const params = [];

  if (yearId !== null) {
    conditions.push("a.academic_year_id = ?");
    params.push(yearId);
  }

  if (termId !== null) {
    conditions.push("a.semester_id = ?");
    params.push(termId);
  }

  if (searchText !== null) {
    conditions.push("LOCATE(?, s.student_number) > 0");

    params.push(searchText);
  }

  const baseFrom = `
    FROM unifast_applications a

    INNER JOIN students s
      ON s.student_id = a.student_id

    LEFT JOIN courses c
      ON c.course_id = s.course_id

    INNER JOIN academic_years ay
      ON ay.academic_year_id =
         a.academic_year_id

    INNER JOIN semesters sem
      ON sem.semester_id = a.semester_id
  `;

  // Summary across selected academic filters
  const [summaryRows] = await db.execute(
    `
      SELECT
        COUNT(*) AS total_applications,

        COALESCE(
          SUM(a.status = 'Pending'), 0
        ) AS pending_applications,

        COALESCE(
          SUM(a.status = 'Under Review'), 0
        ) AS under_review_applications,

        COALESCE(
          SUM(a.status = 'Returned'), 0
        ) AS returned_applications,

        COALESCE(
          SUM(a.status = 'Approved'), 0
        ) AS approved_applications,

        COALESCE(
          SUM(a.status = 'Rejected'), 0
        ) AS rejected_applications

      ${baseFrom}

      WHERE ${conditions.join(" AND ")}
    `,
    params,
  );

  const summary = Object.fromEntries(
    Object.entries(summaryRows[0]).map(([key, value]) => [
      key,
      Number(value ?? 0),
    ]),
  );

  // Apply list-specific filters
  const listConditions = [...conditions];
  const listParams = [...params];

  if (status !== null) {
    listConditions.push("a.status = ?");
    listParams.push(status);
  }

  if (cursor !== null) {
    listConditions.push("a.application_id < ?");

    listParams.push(cursor);
  }

  const [rows] = await db.execute(
    `
      SELECT
        a.application_id,
        a.student_id,
        s.student_number,

        s.course_id,
        c.course_code,
        c.course_name,

        s.is_archived AS student_is_archived,

        a.academic_year_id,
        ay.academic_year,

        a.semester_id,
        sem.semester_name,

        a.year_level,
        a.status,

        CAST(a.coverage_amount AS CHAR)
          AS coverage_amount,

        a.reviewed_by,
        a.reviewed_at,
        a.submitted_at,
        a.created_at,
        a.updated_at

      ${baseFrom}

      WHERE ${listConditions.join(" AND ")}

      ORDER BY a.application_id DESC

      LIMIT 51
    `,
    listParams,
  );

  const hasMore = rows.length > 50;

  const applications = rows.slice(0, 50).map((row) => ({
    ...row,

    year_level: Number(row.year_level),

    student_is_archived: Number(row.student_is_archived) === 1,
  }));

  return {
    filters: {
      academic_year_id: yearId,
      semester_id: termId,
      status,
      search: searchText,
    },

    summary,

    applications,

    pagination: {
      returned_records: applications.length,

      has_more: hasMore,

      next_cursor: hasMore
        ? String(applications[applications.length - 1].application_id)
        : null,
    },
  };
}
// Finance UniFAST application details
export async function getFinanceUniFASTApplicationDetails({
  applicationId,
  executor = db,
  lockForWrite = false,
}) {
  const lockClause = lockForWrite ? "FOR UPDATE" : "";
  const id = Number(applicationId);

  if (!Number.isInteger(id) || id <= 0 || id > 2147483647) {
    throw unifastError(
      400,
      "INVALID_UNIFAST_APPLICATION_ID",
      "A valid application ID is required.",
    );
  }

  // Application and student information
  const [applicationRows] = await executor.execute(
    `
      SELECT
        a.application_id,
        a.student_id,

        s.student_number,
        s.course_id,
        s.is_archived AS student_is_archived,

        c.course_code,
        c.course_name,

        a.academic_year_id,
        ay.academic_year,

        a.semester_id,
        sem.semester_name,

        a.year_level,
        a.status,

        CAST(a.coverage_amount AS CHAR)
          AS coverage_amount,

        a.beneficiary_reference,
        a.application_remarks,
        a.review_remarks,

        a.reviewed_by,
        a.reviewed_at,
        a.submitted_at,
        a.created_at,
        a.updated_at

      FROM unifast_applications a

      INNER JOIN students s
        ON s.student_id = a.student_id

      LEFT JOIN courses c
        ON c.course_id = s.course_id

      INNER JOIN academic_years ay
        ON ay.academic_year_id =
           a.academic_year_id

      INNER JOIN semesters sem
        ON sem.semester_id = a.semester_id

      WHERE a.application_id = ?

     LIMIT 1
${lockClause}
    `,
    [id],
  );

  const application = applicationRows[0];

  if (!application) {
    throw unifastError(
      404,
      "UNIFAST_APPLICATION_NOT_FOUND",
      "The requested UniFAST application was not found.",
    );
  }

  // Current review token
  let reviewToken = null;

  if (application.status === "Under Review") {
    const [reviewTokenRows] = await executor.execute(
      `
      SELECT
        CAST(audit_event_id AS CHAR) AS review_token

      FROM tuition_finance_audit_events

      WHERE entity_type = 'UniFAST Application'
        AND entity_id = ?
        AND event_type = 'UNIFAST_REVIEW_STARTED'

      ORDER BY audit_event_id DESC

      LIMIT 1
      ${lockClause}
    `,
      [application.application_id],
    );

    reviewToken = reviewTokenRows[0]?.review_token ?? null;
  }

  // Enrollment for the application's academic period
  const [enrollmentRows] = await executor.execute(
    `
      SELECT
        e.enrollment_id,
        e.enrollment_status,
        e.home_section_id,
        e.approved_at,

        sec.section_name,
        sec.year_level,
        sec.course_id AS section_course_id

      FROM enrollments e

      LEFT JOIN sections sec
        ON sec.section_id = e.home_section_id

        AND sec.academic_year_id =
            e.academic_year_id

      WHERE e.student_id = ?
        AND e.academic_year_id = ?
        AND e.semester_id = ?

      ORDER BY
        CASE
          WHEN e.enrollment_status = 'Approved'
            THEN 0

          WHEN e.enrollment_status = 'Pending'
            THEN 1

          WHEN e.enrollment_status = 'Draft'
            THEN 2

          ELSE 3
        END,

        e.created_at DESC,
        e.enrollment_id DESC

      LIMIT 2
${lockClause}
    `,
    [
      application.student_id,
      application.academic_year_id,
      application.semester_id,
    ],
  );

  const enrollment = enrollmentRows[0] || null;

  const approvedCount = enrollmentRows.filter(
    (row) => row.enrollment_status === "Approved",
  ).length;

  const enrollmentYearLevel =
    enrollment?.year_level == null ? null : Number(enrollment.year_level);

  const validYearLevel =
    Number.isInteger(enrollmentYearLevel) &&
    enrollmentYearLevel >= 1 &&
    enrollmentYearLevel <= 4;

  const yearLevelMatches =
    validYearLevel && enrollmentYearLevel === Number(application.year_level);

  const studentArchived = Number(application.student_is_archived) === 1;

  // Identify academic record concerns
  const academicIssues = [];

  if (studentArchived) {
    academicIssues.push({
      code: "STUDENT_ARCHIVED",
      message: "The student profile is archived.",
    });
  }

  if (approvedCount > 1) {
    academicIssues.push({
      code: "MULTIPLE_APPROVED_ENROLLMENTS",
      message: "Multiple approved enrollments were found for this semester.",
    });
  }

  if (!enrollment) {
    academicIssues.push({
      code: "ENROLLMENT_NOT_FOUND",
      message:
        "No enrollment record was found for the application's academic period.",
    });
  } else {
    if (enrollment.enrollment_status !== "Approved") {
      academicIssues.push({
        code: "ENROLLMENT_NOT_APPROVED",
        message: "The student's enrollment has not been approved.",
      });
    }

    if (!validYearLevel) {
      academicIssues.push({
        code: "INVALID_ENROLLMENT_YEAR_LEVEL",
        message: "The student's semester year level could not be confirmed.",
      });
    } else if (!yearLevelMatches) {
      academicIssues.push({
        code: "UNIFAST_YEAR_LEVEL_MISMATCH",
        message:
          "The application year level does not match the semester enrollment.",
      });
    }
  }

  return {
    student: {
      student_id: application.student_id,

      student_number: application.student_number,

      course_id: application.course_id,

      course_code: application.course_code,

      course_name: application.course_name,

      is_archived: studentArchived,
    },

    academic_period: {
      academic_year_id: application.academic_year_id,

      academic_year: application.academic_year,

      semester_id: application.semester_id,

      semester_name: application.semester_name,
    },

    enrollment: enrollment
      ? {
          enrollment_id: enrollment.enrollment_id,

          enrollment_status: enrollment.enrollment_status,

          home_section_id: enrollment.home_section_id,

          section_name: enrollment.section_name,

          section_course_id: enrollment.section_course_id,

          year_level: validYearLevel ? enrollmentYearLevel : null,

          approved_at: enrollment.approved_at,
        }
      : null,

    application: {
      review_token: reviewToken,

      application_id: application.application_id,

      student_id: application.student_id,

      academic_year_id: application.academic_year_id,

      semester_id: application.semester_id,

      year_level: Number(application.year_level),

      status: application.status,

      coverage_amount: application.coverage_amount,

      beneficiary_reference: application.beneficiary_reference,

      application_remarks: application.application_remarks,

      review_remarks: application.review_remarks,

      reviewed_by: application.reviewed_by,

      reviewed_at: application.reviewed_at,

      submitted_at: application.submitted_at,

      created_at: application.created_at,

      updated_at: application.updated_at,
    },

    academic_validation: {
      academic_context_ready: academicIssues.length === 0,

      enrollment_approved: approvedCount === 1,

      year_level_matches: yearLevelMatches,

      student_is_archived: studentArchived,

      issues: academicIssues,
    },
  };
}
// Retrieve and lock an application for Finance processing
async function lockUniFASTApplication(connection, applicationId) {
  const [rows] = await connection.execute(
    `
      SELECT
        application_id,
        student_id,
        academic_year_id,
        semester_id,
        year_level,
        status,

        CAST(coverage_amount AS CHAR)
          AS coverage_amount,

        beneficiary_reference,
        application_remarks,
        review_remarks,
        reviewed_by,
        reviewed_at,
        submitted_at,
        created_at,
        updated_at

      FROM unifast_applications

      WHERE application_id = ?

      FOR UPDATE
    `,
    [applicationId],
  );

  return rows[0] || null;
}

// Begin Finance review
export async function beginFinanceUniFASTReview({
  applicationId,
  performedBy,
}) {
  const id = Number(applicationId);
  const userId = Number(performedBy);

  if (!Number.isInteger(id) || id <= 0 || id > 2147483647) {
    throw unifastError(
      400,
      "INVALID_UNIFAST_APPLICATION_ID",
      "A valid application ID is required.",
    );
  }

  if (!Number.isInteger(userId) || userId <= 0 || userId > 2147483647) {
    throw unifastError(
      401,
      "INVALID_FINANCE_USER",
      "A valid authenticated Finance user is required.",
    );
  }

  const connection = await db.getConnection();

  let transactionStarted = false;

  try {
    await assertQaTuitionFinanceDatabase(connection);

    await connection.beginTransaction();

    transactionStarted = true;

    const existing = await lockUniFASTApplication(connection, id);

    if (!existing) {
      throw unifastError(
        404,
        "UNIFAST_APPLICATION_NOT_FOUND",
        "The requested UniFAST application was not found.",
      );
    }

    // Prevent duplicate review events
    if (existing.status === "Under Review") {
      await connection.commit();

      transactionStarted = false;

      return {
        changed: false,
        application: existing,
      };
    }

    if (existing.status !== "Pending") {
      throw unifastError(
        409,
        "UNIFAST_REVIEW_STATUS_INVALID",
        "Only pending UniFAST applications can begin review.",
      );
    }

    const [updateResult] = await connection.execute(
      `
          UPDATE unifast_applications

          SET
            status = 'Under Review',
            reviewed_by = ?,
            reviewed_at = NULL

          WHERE application_id = ?
            AND status = 'Pending'
        `,
      [userId, id],
    );

    if (updateResult.affectedRows !== 1) {
      throw unifastError(
        409,
        "UNIFAST_APPLICATION_STATUS_CHANGED",
        "The application status has changed. Please reload.",
      );
    }

    const updated = await lockUniFASTApplication(connection, id);

    if (!updated) {
      throw new Error("Updated UniFAST application could not be retrieved.");
    }

    await recordTuitionFinanceAudit(connection, {
      entityType: "UniFAST Application",
      entityId: id,
      eventType: "UNIFAST_REVIEW_STARTED",
      oldValues: existing,
      newValues: updated,
      remarks: "Finance started reviewing the UniFAST application.",
      performedBy: userId,
    });

    await connection.commit();

    transactionStarted = false;

    return {
      changed: true,
      application: updated,
    };
  } catch (error) {
    if (transactionStarted) {
      try {
        await connection.rollback();
      } catch (rollbackError) {
        console.error("UNIFAST REVIEW ROLLBACK ERROR:", rollbackError);
      }
    }

    if (
      error.code === "ER_LOCK_DEADLOCK" ||
      error.code === "ER_LOCK_WAIT_TIMEOUT"
    ) {
      throw unifastError(
        409,
        "UNIFAST_REVIEW_RETRY",
        "The application is currently being updated. Please try again.",
      );
    }

    throw error;
  } finally {
    connection.release();
  }
}
// Return UniFAST application for correction
export async function returnFinanceUniFASTApplication({
  applicationId,
  performedBy,
  body,
}) {
  const id = Number(applicationId);
  const userId = Number(performedBy);

  if (!Number.isInteger(id) || id <= 0 || id > 2147483647) {
    throw unifastError(
      400,
      "INVALID_UNIFAST_APPLICATION_ID",
      "A valid application ID is required.",
    );
  }

  if (!Number.isInteger(userId) || userId <= 0 || userId > 2147483647) {
    throw unifastError(
      401,
      "INVALID_FINANCE_USER",
      "A valid authenticated Finance user is required.",
    );
  }

  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw unifastError(
      400,
      "INVALID_UNIFAST_APPLICATION",
      "Valid review information is required.",
    );
  }

  if (Object.keys(body).some((field) => field !== "review_remarks")) {
    throw unifastError(
      400,
      "UNIFAST_FIELD_NOT_ALLOWED",
      "Only correction instructions can be submitted when returning an application.",
    );
  }

  if (
    typeof body.review_remarks !== "string" ||
    body.review_remarks.trim().length === 0 ||
    body.review_remarks.trim().length > 1000
  ) {
    throw unifastError(
      400,
      "INVALID_UNIFAST_RETURN_REMARKS",
      "Provide correction instructions containing up to 1000 characters.",
    );
  }

  const reviewRemarks = body.review_remarks.trim();

  const connection = await db.getConnection();

  let transactionStarted = false;

  try {
    await assertQaTuitionFinanceDatabase(connection);

    await connection.beginTransaction();

    transactionStarted = true;

    const existing = await lockUniFASTApplication(connection, id);

    if (!existing) {
      throw unifastError(
        404,
        "UNIFAST_APPLICATION_NOT_FOUND",
        "The requested UniFAST application was not found.",
      );
    }

    if (existing.status !== "Under Review") {
      throw unifastError(
        409,
        "UNIFAST_RETURN_STATUS_INVALID",
        "Only applications under review can be returned for correction.",
      );
    }

    const [updateResult] = await connection.execute(
      `
          UPDATE unifast_applications

          SET
            status = 'Returned',
            coverage_amount = NULL,
            beneficiary_reference = NULL,
            review_remarks = ?,
            reviewed_by = ?,
            reviewed_at = CURRENT_TIMESTAMP

          WHERE application_id = ?
            AND status = 'Under Review'
        `,
      [reviewRemarks, userId, id],
    );

    if (updateResult.affectedRows !== 1) {
      throw unifastError(
        409,
        "UNIFAST_APPLICATION_STATUS_CHANGED",
        "The application status has changed. Please reload.",
      );
    }

    const updated = await lockUniFASTApplication(connection, id);

    if (!updated) {
      throw new Error("Returned UniFAST application could not be retrieved.");
    }

    // Preserve the Finance return decision
    await recordTuitionFinanceAudit(connection, {
      entityType: "UniFAST Application",
      entityId: id,
      eventType: "UNIFAST_RETURNED",
      oldValues: existing,
      newValues: updated,
      remarks: reviewRemarks,
      performedBy: userId,
    });

    await connection.commit();

    transactionStarted = false;

    return {
      application_id: id,
      application_status: updated.status,
      application: updated,
    };
  } catch (error) {
    if (transactionStarted) {
      try {
        await connection.rollback();
      } catch (rollbackError) {
        console.error("UNIFAST RETURN ROLLBACK ERROR:", rollbackError);
      }
    }

    if (
      error.code === "ER_LOCK_DEADLOCK" ||
      error.code === "ER_LOCK_WAIT_TIMEOUT"
    ) {
      throw unifastError(
        409,
        "UNIFAST_RETURN_RETRY",
        "The application is currently being updated. Please try again.",
      );
    }

    throw error;
  } finally {
    connection.release();
  }
}
// Approve or reject UniFAST application
export async function decideFinanceUniFASTApplication({
  applicationId,
  performedBy,
  body,
}) {
  const id = Number(applicationId);
  const userId = Number(performedBy);

  if (!Number.isInteger(id) || id <= 0 || id > 2147483647) {
    throw unifastError(
      400,
      "INVALID_UNIFAST_APPLICATION_ID",
      "A valid application ID is required.",
    );
  }

  if (!Number.isInteger(userId) || userId <= 0 || userId > 2147483647) {
    throw unifastError(
      401,
      "INVALID_FINANCE_USER",
      "A valid authenticated Finance user is required.",
    );
  }

  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw unifastError(
      400,
      "INVALID_UNIFAST_APPLICATION",
      "Valid decision information is required.",
    );
  }

  const allowedFields = new Set([
    "decision",
    "review_token",
    "coverage_amount",
    "beneficiary_reference",
    "review_remarks",
  ]);

  if (Object.keys(body).some((field) => !allowedFields.has(field))) {
    throw unifastError(
      400,
      "UNIFAST_FIELD_NOT_ALLOWED",
      "The decision contains unsupported fields.",
    );
  }

  const decision = body.decision;

  if (!["Approved", "Rejected"].includes(decision)) {
    throw unifastError(
      400,
      "INVALID_UNIFAST_DECISION",
      "The decision must be Approved or Rejected.",
    );
  }

  const reviewToken = body.review_token;

  if (
    typeof reviewToken !== "string" ||
    !/^[1-9]\d{0,18}$/.test(reviewToken) ||
    BigInt(reviewToken) > 9223372036854775807n
  ) {
    throw unifastError(
      400,
      "INVALID_UNIFAST_REVIEW_TOKEN",
      "A valid review token is required.",
    );
  }

  if (
    typeof body.review_remarks !== "string" ||
    body.review_remarks.trim().length === 0 ||
    body.review_remarks.trim().length > 1000
  ) {
    throw unifastError(
      400,
      "INVALID_UNIFAST_DECISION_REMARKS",
      "Provide review remarks containing up to 1000 characters.",
    );
  }

  const reviewRemarks = body.review_remarks.trim();

  let coverageAmount = null;
  let beneficiaryReference = null;

  if (decision === "Approved") {
    // Validate verified coverage
    if (
      typeof body.coverage_amount !== "string" &&
      typeof body.coverage_amount !== "number"
    ) {
      throw unifastError(
        400,
        "INVALID_UNIFAST_COVERAGE_AMOUNT",
        "A valid verified coverage amount is required.",
      );
    }

    const amount = String(body.coverage_amount).trim();

    if (!/^\d{1,10}(\.\d{1,2})?$/.test(amount)) {
      throw unifastError(
        400,
        "INVALID_UNIFAST_COVERAGE_AMOUNT",
        "Coverage must be a positive amount with up to two decimal places.",
      );
    }

    const [whole, fraction = ""] = amount.split(".");

    const cents = BigInt(whole) * 100n + BigInt(fraction.padEnd(2, "0"));

    if (cents <= 0n) {
      throw unifastError(
        400,
        "INVALID_UNIFAST_COVERAGE_AMOUNT",
        "Approved coverage must be greater than zero.",
      );
    }

    coverageAmount = `${cents / 100n}.${String(cents % 100n).padStart(2, "0")}`;

    // Validate beneficiary reference
    if (
      typeof body.beneficiary_reference !== "string" ||
      body.beneficiary_reference.trim().length === 0 ||
      body.beneficiary_reference.trim().length > 150
    ) {
      throw unifastError(
        400,
        "INVALID_UNIFAST_BENEFICIARY_REFERENCE",
        "Provide a beneficiary reference containing up to 150 characters.",
      );
    }

    beneficiaryReference = body.beneficiary_reference.trim();
  } else {
    if (body.coverage_amount != null || body.beneficiary_reference != null) {
      throw unifastError(
        400,
        "UNIFAST_REJECTION_COVERAGE_NOT_ALLOWED",
        "Rejected applications cannot contain approved coverage or a beneficiary reference.",
      );
    }
  }

  const connection = await db.getConnection();

  let transactionStarted = false;

  try {
    await assertQaTuitionFinanceDatabase(connection);

    await connection.beginTransaction();

    transactionStarted = true;

    const existing = await lockUniFASTApplication(connection, id);

    if (!existing) {
      throw unifastError(
        404,
        "UNIFAST_APPLICATION_NOT_FOUND",
        "The requested UniFAST application was not found.",
      );
    }

    if (existing.status !== "Under Review") {
      throw unifastError(
        409,
        "UNIFAST_DECISION_STATUS_INVALID",
        "Only applications under review can be approved or rejected.",
      );
    }

    // Prevent decisions from outdated review cycles
    const [reviewRows] = await connection.execute(
      `
          SELECT
            CAST(audit_event_id AS CHAR)
              AS review_token

          FROM tuition_finance_audit_events

          WHERE entity_type = 'UniFAST Application'
            AND entity_id = ?
            AND event_type = 'UNIFAST_REVIEW_STARTED'

          ORDER BY audit_event_id DESC

          LIMIT 1

          FOR UPDATE
        `,
      [id],
    );

    const currentReviewToken = reviewRows[0]?.review_token ?? null;

    if (currentReviewToken !== reviewToken) {
      throw unifastError(
        409,
        "UNIFAST_REVIEW_CHANGED",
        "The application review has changed. Reload the application before making a decision.",
      );
    }

    // Revalidate academic records before approval
    if (decision === "Approved") {
      const details = await getFinanceUniFASTApplicationDetails({
        applicationId: id,
        executor: connection,
        lockForWrite: true,
      });

      if (!details.academic_validation.academic_context_ready) {
        throw unifastError(
          409,
          "UNIFAST_ACADEMIC_VALIDATION_FAILED",
          "Resolve the student's academic record issues before approving coverage.",
        );
      }
    }

    const [updateResult] = await connection.execute(
      `
          UPDATE unifast_applications

          SET
            status = ?,
            coverage_amount = ?,
            beneficiary_reference = ?,
            review_remarks = ?,
            reviewed_by = ?,
            reviewed_at = CURRENT_TIMESTAMP

          WHERE application_id = ?
            AND status = 'Under Review'
        `,
      [
        decision,
        coverageAmount,
        beneficiaryReference,
        reviewRemarks,
        userId,
        id,
      ],
    );

    if (updateResult.affectedRows !== 1) {
      throw unifastError(
        409,
        "UNIFAST_APPLICATION_STATUS_CHANGED",
        "The application status has changed. Please reload.",
      );
    }

    const updated = await lockUniFASTApplication(connection, id);

    if (!updated) {
      throw new Error("Decided UniFAST application could not be retrieved.");
    }

    // Record the final verification decision
    await recordTuitionFinanceAudit(connection, {
      entityType: "UniFAST Application",

      entityId: id,

      eventType:
        decision === "Approved" ? "UNIFAST_APPROVED" : "UNIFAST_REJECTED",

      oldValues: existing,
      newValues: updated,
      remarks: reviewRemarks,
      performedBy: userId,
    });

    await connection.commit();

    transactionStarted = false;

    return {
      application_id: id,
      application_status: updated.status,
      application: updated,
    };
  } catch (error) {
    if (transactionStarted) {
      try {
        await connection.rollback();
      } catch (rollbackError) {
        console.error("UNIFAST DECISION ROLLBACK ERROR:", rollbackError);
      }
    }

    if (
      error.code === "ER_LOCK_DEADLOCK" ||
      error.code === "ER_LOCK_WAIT_TIMEOUT"
    ) {
      throw unifastError(
        409,
        "UNIFAST_DECISION_RETRY",
        "The application or academic records are currently being updated. Please try again.",
      );
    }

    throw error;
  } finally {
    connection.release();
  }
}
// Finance UniFAST application audit history
export async function getFinanceUniFASTApplicationAuditHistory({
  applicationId,
  before = null,
}) {
  const id = Number(applicationId);

  if (!Number.isInteger(id) || id <= 0 || id > 2147483647) {
    throw unifastError(
      400,
      "INVALID_UNIFAST_APPLICATION_ID",
      "A valid application ID is required.",
    );
  }

  // Validate audit pagination cursor
  if (
    before !== null &&
    (typeof before !== "string" ||
      !/^[1-9]\d{0,18}$/.test(before) ||
      BigInt(before) > 9223372036854775807n)
  ) {
    throw unifastError(
      400,
      "INVALID_UNIFAST_AUDIT_CURSOR",
      "The application audit history cursor is invalid.",
    );
  }

  const [rows] = await db.execute(
    `
      SELECT
        a.application_id,
        a.student_id,
        s.student_number,

        a.academic_year_id,
        ay.academic_year,

        a.semester_id,
        sem.semester_name,

        a.year_level,
        a.status AS application_status,

        CAST(a.coverage_amount AS CHAR)
          AS coverage_amount,

        CAST(ae.audit_event_id AS CHAR)
          AS audit_event_id,

        ae.event_type,

        CAST(ae.old_values AS CHAR)
          AS old_values,

        CAST(ae.new_values AS CHAR)
          AS new_values,

        ae.remarks AS audit_remarks,
        ae.performed_by,
        ae.performed_at

      FROM unifast_applications a

      INNER JOIN students s
        ON s.student_id = a.student_id

      INNER JOIN academic_years ay
        ON ay.academic_year_id =
           a.academic_year_id

      INNER JOIN semesters sem
        ON sem.semester_id = a.semester_id

      LEFT JOIN tuition_finance_audit_events ae
        ON ae.entity_type = 'UniFAST Application'

        AND ae.entity_id = a.application_id

        AND (
          ? IS NULL
          OR ae.audit_event_id < CAST(? AS SIGNED)
        )

      WHERE a.application_id = ?

      ORDER BY ae.audit_event_id DESC

      LIMIT 51
    `,
    [before, before, id],
  );

  if (rows.length === 0) {
    throw unifastError(
      404,
      "UNIFAST_APPLICATION_NOT_FOUND",
      "The requested UniFAST application was not found.",
    );
  }

  const application = rows[0];

  const eventRows = rows.filter((row) => row.audit_event_id !== null);

  const hasMore = eventRows.length > 50;

  const history = eventRows.slice(0, 50).map((row) => ({
    audit_event_id: row.audit_event_id,

    event_type: row.event_type,

    old_values: row.old_values === null ? null : JSON.parse(row.old_values),

    new_values: row.new_values === null ? null : JSON.parse(row.new_values),

    remarks: row.audit_remarks,

    performed_by: row.performed_by,

    performed_at: row.performed_at,
  }));

  return {
    student: {
      student_id: application.student_id,

      student_number: application.student_number,
    },

    academic_period: {
      academic_year_id: application.academic_year_id,

      academic_year: application.academic_year,

      semester_id: application.semester_id,

      semester_name: application.semester_name,
    },

    application: {
      application_id: application.application_id,

      year_level: Number(application.year_level),

      status: application.application_status,

      coverage_amount: application.coverage_amount,
    },

    history,

    pagination: {
      returned_records: history.length,

      has_more: hasMore,

      next_cursor: hasMore ? history[history.length - 1].audit_event_id : null,
    },
  };
}
