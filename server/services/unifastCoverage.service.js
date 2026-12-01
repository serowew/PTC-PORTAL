import db from "../db.js";

// Coverage errors
function coverageError(status, code, message) {
  const error = new Error(message);

  error.status = status;
  error.code = code;

  return error;
}

// Resolve UniFAST coverage for an exact semester
export async function resolveSemesterUniFASTCoverage({
  studentId,
  academicYearId,
  semesterId,
  executor = db,
  lockForWrite = false,
}) {
  const validId = (value) =>
    Number.isInteger(value) && value > 0 && value <= 2147483647;

  if (!validId(studentId)) {
    throw coverageError(
      400,
      "INVALID_STUDENT_ID",
      "A valid student ID is required.",
    );
  }

  if (!validId(academicYearId)) {
    throw coverageError(
      400,
      "INVALID_ACADEMIC_YEAR_ID",
      "A valid academic year is required.",
    );
  }

  if (![1, 2].includes(semesterId)) {
    throw coverageError(
      400,
      "INVALID_SEMESTER_ID",
      "Only regular semesters are supported.",
    );
  }

  if (lockForWrite && executor === db) {
    throw coverageError(
      500,
      "COVERAGE_TRANSACTION_REQUIRED",
      "Coverage locking requires a transaction connection.",
    );
  }

  const lockClause = lockForWrite ? "FOR UPDATE" : "";

  const [rows] = await executor.execute(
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
        reviewed_by,
        reviewed_at

      FROM unifast_applications

      WHERE student_id = ?
        AND academic_year_id = ?
        AND semester_id = ?

      LIMIT 2
      ${lockClause}
    `,
    [studentId, academicYearId, semesterId],
  );

  if (rows.length > 1) {
    throw coverageError(
      409,
      "MULTIPLE_UNIFAST_APPLICATIONS",
      "Multiple UniFAST applications exist for the selected semester.",
    );
  }

  const application = rows[0] || null;

  const context = {
    student_id: studentId,
    academic_year_id: academicYearId,
    semester_id: semesterId,
  };

  // No semester application
  if (!application) {
    return {
      ...context,

      application_id: null,
      application_status: "Not Applied",

      coverage_status: "No Approved Coverage",

      verified_coverage_amount: null,

      coverage_amount_for_calculation: "0.00",

      coverage_resolution_ready: true,

      beneficiary_reference: null,

      reviewed_by: null,
      reviewed_at: null,

      message: "No UniFAST application was found for this semester.",
    };
  }

  const applicationContext = {
    ...context,

    application_id: application.application_id,

    application_status: application.status,

    beneficiary_reference: application.beneficiary_reference,

    reviewed_by: application.reviewed_by,

    reviewed_at: application.reviewed_at,
  };

  // Approved semester coverage
  if (application.status === "Approved") {
    const amount = application.coverage_amount;

    if (
      typeof amount !== "string" ||
      !/^\d{1,10}\.\d{2}$/.test(amount) ||
      BigInt(amount.replace(".", "")) <= 0n ||
      !validId(application.reviewed_by) ||
      !application.reviewed_at ||
      typeof application.beneficiary_reference !== "string" ||
      !application.beneficiary_reference.trim()
    ) {
      throw coverageError(
        409,
        "INVALID_APPROVED_UNIFAST_COVERAGE",
        "The approved UniFAST coverage record is incomplete or invalid.",
      );
    }

    return {
      ...applicationContext,

      coverage_status: "Verified",

      verified_coverage_amount: amount,

      coverage_amount_for_calculation: amount,

      coverage_resolution_ready: true,

      message: "Verified UniFAST coverage is available for this semester.",
    };
  }

  // Non-approved applications must not carry coverage
  if (application.coverage_amount !== null) {
    throw coverageError(
      409,
      "UNVERIFIED_UNIFAST_COVERAGE_FOUND",
      "An unapproved application contains a coverage amount.",
    );
  }

  // Rejected application
  if (application.status === "Rejected") {
    return {
      ...applicationContext,

      coverage_status: "No Approved Coverage",

      verified_coverage_amount: null,

      coverage_amount_for_calculation: "0.00",

      coverage_resolution_ready: true,

      message: "The UniFAST application was rejected for this semester.",
    };
  }

  // Application awaiting verification
  if (["Pending", "Under Review", "Returned"].includes(application.status)) {
    return {
      ...applicationContext,

      coverage_status: "Awaiting Verification",

      verified_coverage_amount: null,

      coverage_amount_for_calculation: null,

      coverage_resolution_ready: false,

      message: "UniFAST coverage has not yet been verified for this semester.",
    };
  }

  throw coverageError(
    409,
    "INVALID_UNIFAST_APPLICATION_STATUS",
    "The UniFAST application status is invalid.",
  );
}
