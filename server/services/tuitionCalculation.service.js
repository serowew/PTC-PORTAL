import db from "../db.js";

import { resolveSemesterUniFASTCoverage } from "./unifastCoverage.service.js";

// Tuition calculation errors
function calculationError(status, code, message) {
  const error = new Error(message);

  error.status = status;
  error.code = code;

  return error;
}

// Convert decimal amounts to integer cents
function toCents(value) {
  if (typeof value !== "string" || !/^\d{1,10}\.\d{2}$/.test(value)) {
    throw calculationError(
      409,
      "INVALID_CALCULATION_AMOUNT",
      "A financial calculation amount is invalid.",
    );
  }

  return BigInt(value.replace(".", ""));
}

// Convert integer cents to decimal amount
function fromCents(value) {
  return `${value / 100n}.${String(value % 100n).padStart(2, "0")}`;
}

// Calculate fixed tuition using verified coverage
export function calculateFixedTuition({
  tuitionAmount,
  coverageAmountForCalculation,
}) {
  const tuitionCents = toCents(tuitionAmount);

  // Coverage verification is still pending
  if (coverageAmountForCalculation === null) {
    return {
      gross_tuition_amount: fromCents(tuitionCents),

      applied_unifast_amount: null,
      unused_unifast_amount: null,
      net_tuition_amount: null,

      calculation_ready: false,
      fully_covered_by_unifast: null,
      tuition_fully_settled: null,

      calculation_status: "Awaiting Coverage Verification",
    };
  }

  const coverageCents = toCents(coverageAmountForCalculation);

  // Prevent deductions from exceeding tuition
  const appliedCents =
    coverageCents > tuitionCents ? tuitionCents : coverageCents;

  const unusedCents = coverageCents - appliedCents;

  const netCents = tuitionCents - appliedCents;

  const fullyCovered = tuitionCents > 0n && appliedCents === tuitionCents;

  let calculationStatus;

  if (tuitionCents === 0n) {
    calculationStatus = "No Tuition Charge";
  } else if (fullyCovered) {
    calculationStatus = "Fully Covered";
  } else if (appliedCents > 0n) {
    calculationStatus = "Partially Covered";
  } else {
    calculationStatus = "No Approved Coverage";
  }

  return {
    gross_tuition_amount: fromCents(tuitionCents),

    applied_unifast_amount: fromCents(appliedCents),

    unused_unifast_amount: fromCents(unusedCents),

    net_tuition_amount: fromCents(netCents),

    calculation_ready: true,

    fully_covered_by_unifast: fullyCovered,

    tuition_fully_settled: netCents === 0n,

    calculation_status: calculationStatus,
  };
}

// Retrieve configured tuition and calculate coverage
export async function calculateStudentSemesterTuition({
  studentId,
  curriculumId,
  academicYearId,
  semesterId,
  executor = db,
  lockForWrite = false,
}) {
  const validId = (value) =>
    Number.isInteger(value) && value > 0 && value <= 2147483647;

  if (!validId(studentId)) {
    throw calculationError(
      400,
      "INVALID_STUDENT_ID",
      "A valid student ID is required.",
    );
  }

  if (!validId(curriculumId)) {
    throw calculationError(
      400,
      "INVALID_CURRICULUM_ID",
      "A valid curriculum is required.",
    );
  }

  if (!validId(academicYearId)) {
    throw calculationError(
      400,
      "INVALID_ACADEMIC_YEAR_ID",
      "A valid academic year is required.",
    );
  }

  if (![1, 2].includes(semesterId)) {
    throw calculationError(
      400,
      "INVALID_SEMESTER_ID",
      "Only regular semesters are supported.",
    );
  }

  if (lockForWrite && executor === db) {
    throw calculationError(
      500,
      "TUITION_TRANSACTION_REQUIRED",
      "Tuition locking requires a transaction connection.",
    );
  }

  const lockClause = lockForWrite ? "FOR UPDATE" : "";

  // Validate curriculum
  const [curriculumRows] = await executor.execute(
    `
        SELECT
          curriculum_id,
          curriculum_name,
          course_id

        FROM curriculum

        WHERE curriculum_id = ?

        LIMIT 1
        ${lockClause}
      `,
    [curriculumId],
  );

  const curriculum = curriculumRows[0];

  if (!curriculum) {
    throw calculationError(
      404,
      "CURRICULUM_NOT_FOUND",
      "The selected curriculum does not exist.",
    );
  }

  // Retrieve the configured fixed tuition
  const [rateRows] = await executor.execute(
    `
        SELECT
          tuition_rate_id,
          curriculum_id,

          CAST(tuition_amount AS CHAR)
            AS tuition_amount,

          is_active

        FROM curriculum_tuition_rates

        WHERE curriculum_id = ?

        LIMIT 1
        ${lockClause}
      `,
    [curriculumId],
  );

  const tuitionRate = rateRows[0];

  if (!tuitionRate) {
    throw calculationError(
      409,
      "TUITION_RATE_NOT_CONFIGURED",
      "The curriculum tuition rate has not been configured.",
    );
  }

  if (Number(tuitionRate.is_active) !== 1) {
    throw calculationError(
      409,
      "TUITION_RATE_INACTIVE",
      "The curriculum tuition rate is inactive.",
    );
  }

  // Resolve coverage for the exact semester
  const coverage = await resolveSemesterUniFASTCoverage({
    studentId,
    academicYearId,
    semesterId,
    executor,
    lockForWrite,
  });

  const calculation = calculateFixedTuition({
    tuitionAmount: tuitionRate.tuition_amount,

    coverageAmountForCalculation: coverage.coverage_amount_for_calculation,
  });

  return {
    student_id: studentId,
    academic_year_id: academicYearId,
    semester_id: semesterId,

    curriculum: {
      curriculum_id: curriculum.curriculum_id,

      curriculum_name: curriculum.curriculum_name,

      course_id: curriculum.course_id,
    },

    tuition_configuration: {
      tuition_rate_id: tuitionRate.tuition_rate_id,

      tuition_amount: tuitionRate.tuition_amount,

      is_active: true,
    },

    unifast: coverage,

    tuition_calculation: calculation,
  };
}
// Calculate tuition and authorized school fees
export function calculateSemesterAssessmentItems({
  tuitionRateId,
  tuitionAmount,
  coverageAmountForCalculation,
  authorizedFees,
}) {
  const validId = (value) =>
    Number.isInteger(value) && value > 0 && value <= 2147483647;

  const maxAmountCents = 999999999999n;

  if (!validId(tuitionRateId)) {
    throw calculationError(
      400,
      "INVALID_TUITION_RATE_ID",
      "A valid tuition rate is required.",
    );
  }

  if (!Array.isArray(authorizedFees)) {
    throw calculationError(
      400,
      "INVALID_AUTHORIZED_FEES",
      "An authorized school fee list is required.",
    );
  }

  const tuition = calculateFixedTuition({
    tuitionAmount,
    coverageAmountForCalculation,
  });

  const calculationReady = tuition.calculation_ready;

  const tuitionCents = toCents(tuition.gross_tuition_amount);

  let grossTotalCents = tuitionCents;

  let totalAppliedCents = calculationReady
    ? toCents(tuition.applied_unifast_amount)
    : null;

  let remainingCoverageCents = calculationReady
    ? toCents(tuition.unused_unifast_amount)
    : null;

  const usedFeeIds = new Set();

  // Validate authorized school fees
  const validatedFees = authorizedFees.map((fee) => {
    if (
      !fee ||
      typeof fee !== "object" ||
      Array.isArray(fee) ||
      !validId(fee.fee_id)
    ) {
      throw calculationError(
        400,
        "INVALID_SCHOOL_FEE",
        "A valid school fee is required.",
      );
    }

    if (usedFeeIds.has(fee.fee_id)) {
      throw calculationError(
        409,
        "DUPLICATE_SCHOOL_FEE",
        "A school fee cannot be charged more than once.",
      );
    }

    usedFeeIds.add(fee.fee_id);

    if (
      typeof fee.item_name !== "string" ||
      fee.item_name.trim().length === 0 ||
      fee.item_name.trim().length > 150
    ) {
      throw calculationError(
        400,
        "INVALID_SCHOOL_FEE_NAME",
        "A valid school fee name is required.",
      );
    }

    if (
      typeof fee.category_name !== "string" ||
      fee.category_name.trim().length === 0 ||
      fee.category_name.trim().length > 100
    ) {
      throw calculationError(
        400,
        "INVALID_SCHOOL_FEE_CATEGORY",
        "A valid school fee category is required.",
      );
    }

    if (typeof fee.unifast_eligible !== "boolean") {
      throw calculationError(
        400,
        "INVALID_FEE_COVERAGE_ELIGIBILITY",
        "School fee coverage eligibility must be explicitly determined.",
      );
    }

    const grossCents = toCents(fee.gross_amount);

    grossTotalCents += grossCents;

    if (grossTotalCents > maxAmountCents) {
      throw calculationError(
        409,
        "ASSESSMENT_AMOUNT_LIMIT_EXCEEDED",
        "The total assessment exceeds the supported financial amount.",
      );
    }

    return {
      fee_id: fee.fee_id,
      item_name: fee.item_name.trim(),
      category_name: fee.category_name.trim(),
      grossCents,
      unifast_eligible: fee.unifast_eligible,
    };
  });

  // Keep allocation order consistent
  validatedFees.sort((a, b) => a.fee_id - b.fee_id);

  // Tuition assessment item
  const items = [
    {
      item_type: "Tuition",

      tuition_rate_id: tuitionRateId,
      fee_id: null,

      item_name: "Tuition Fee",
      category_name: "Tuition",

      gross_amount: tuition.gross_tuition_amount,

      unifast_amount: tuition.applied_unifast_amount,

      scholarship_amount: "0.00",
      discount_amount: "0.00",

      net_amount: tuition.net_tuition_amount,
    },
  ];

  // Allocate remaining coverage to eligible fees
  for (const fee of validatedFees) {
    let appliedCents = null;
    let netCents = null;

    if (calculationReady) {
      appliedCents = 0n;

      if (fee.unifast_eligible && remainingCoverageCents > 0n) {
        appliedCents =
          remainingCoverageCents > fee.grossCents
            ? fee.grossCents
            : remainingCoverageCents;
      }

      remainingCoverageCents -= appliedCents;
      totalAppliedCents += appliedCents;

      netCents = fee.grossCents - appliedCents;
    }

    items.push({
      item_type: "School Fee",

      tuition_rate_id: null,
      fee_id: fee.fee_id,

      item_name: fee.item_name,
      category_name: fee.category_name,

      gross_amount: fromCents(fee.grossCents),

      unifast_amount: calculationReady ? fromCents(appliedCents) : null,

      scholarship_amount: "0.00",
      discount_amount: "0.00",

      net_amount: calculationReady ? fromCents(netCents) : null,
    });
  }

  const netTotalCents = calculationReady
    ? grossTotalCents - totalAppliedCents
    : null;

  return {
    calculation_ready: calculationReady,

    calculation_status: calculationReady
      ? "Calculated"
      : "Awaiting Coverage Verification",

    tuition_amount: fromCents(tuitionCents),

    school_fee_amount: fromCents(grossTotalCents - tuitionCents),

    verified_coverage_amount: coverageAmountForCalculation,

    unused_unifast_amount: calculationReady
      ? fromCents(remainingCoverageCents)
      : null,

    totals: {
      total_fees: fromCents(grossTotalCents),

      unifast_amount: calculationReady ? fromCents(totalAppliedCents) : null,

      scholarship_amount: "0.00",
      discount_amount: "0.00",

      total_due: calculationReady ? fromCents(netTotalCents) : null,
    },

    fully_covered_by_unifast: calculationReady
      ? grossTotalCents > 0n && totalAppliedCents === grossTotalCents
      : null,

    items,
  };
}
