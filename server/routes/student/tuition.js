import express from "express";

import {
  getStudentTuitionOverview,
  getStudentTuitionAssessmentSlip,
  getStudentTuitionPaymentHistory,
  getStudentTuitionPaymentReceipt,
  getStudentTuitionPeriods,
} from "../../services/studentTuition.service.js";
const router = express.Router();

function isValidTuitionQueryId(value) {
  return (
    typeof value === "string" &&
    /^[1-9]\d{0,9}$/.test(value) &&
    Number(value) <= 2147483647
  );
}

// Student tuition overview
router.get("/", async (req, res) => {
  try {
    if (!req.user) {
      return res.status(401).json({
        success: false,
        code: "AUTHENTICATION_REQUIRED",
        message: "Authentication is required.",
      });
    }

    if (req.user.role_name !== "Student") {
      return res.status(403).json({
        success: false,
        code: "STUDENT_ACCESS_REQUIRED",
        message: "Student access is required.",
      });
    }

    const allowedQueries = new Set(["academic_year_id", "semester_id"]);

    const invalidQueries = Object.keys(req.query).filter(
      (key) => !allowedQueries.has(key),
    );

    if (invalidQueries.length > 0) {
      return res.status(400).json({
        success: false,
        code: "INVALID_STUDENT_TUITION_QUERY",
        message: "The tuition request contains unsupported parameters.",
      });
    }

    const rawAcademicYearId = req.query.academic_year_id;

    const rawSemesterId = req.query.semester_id;

    const hasAcademicYear = rawAcademicYearId !== undefined;

    const hasSemester = rawSemesterId !== undefined;

    if (
      hasAcademicYear !== hasSemester ||
      (hasAcademicYear && !isValidTuitionQueryId(rawAcademicYearId)) ||
      (hasSemester && !["1", "2"].includes(rawSemesterId))
    ) {
      return res.status(400).json({
        success: false,
        code: "INVALID_STUDENT_TUITION_PERIOD",
        message: "Valid academic year and semester identifiers are required.",
      });
    }

    const result = await getStudentTuitionOverview({
      userId: Number(req.user.user_id),

      academicYearId: hasAcademicYear ? Number(rawAcademicYearId) : null,

      semesterId: hasSemester ? Number(rawSemesterId) : null,
    });

    res.setHeader("Cache-Control", "no-store");

    return res.status(200).json({
      success: true,

      code: "STUDENT_TUITION_LOADED",

      message: "Student tuition information loaded successfully.",

      ...result,
    });
  } catch (error) {
    if ([400, 401, 403, 404, 409].includes(error?.status)) {
      return res.status(error.status).json({
        success: false,

        code: error.code || "STUDENT_TUITION_REJECTED",

        message: error.message,
      });
    }

    console.error("STUDENT TUITION ERROR:", error);

    return res.status(500).json({
      success: false,

      code: "STUDENT_TUITION_LOAD_FAILED",

      message: "Your tuition information could not be loaded.",
    });
  }
});

// Student assessment slip
router.get("/records/:billingId/slip", async (req, res) => {
  try {
    if (!req.user) {
      return res.status(401).json({
        success: false,
        code: "AUTHENTICATION_REQUIRED",
        message: "Authentication is required.",
      });
    }

    if (req.user.role_name !== "Student") {
      return res.status(403).json({
        success: false,
        code: "STUDENT_ACCESS_REQUIRED",
        message: "Student access is required.",
      });
    }

    if (!isValidTuitionQueryId(req.params.billingId)) {
      return res.status(400).json({
        success: false,
        code: "INVALID_BILLING_ID",
        message: "A valid billing ID is required.",
      });
    }

    if (Object.keys(req.query).length > 0) {
      return res.status(400).json({
        success: false,
        code: "INVALID_STUDENT_TUITION_QUERY",
        message: "The assessment slip request contains unsupported parameters.",
      });
    }

    const result = await getStudentTuitionAssessmentSlip({
      userId: Number(req.user.user_id),

      billingId: Number(req.params.billingId),
    });

    res.setHeader("Cache-Control", "no-store");

    return res.status(200).json({
      success: true,

      code: "STUDENT_ASSESSMENT_SLIP_LOADED",

      message: "Your assessment slip was loaded successfully.",

      ...result,
    });
  } catch (error) {
    if (error?.status === 409) {
      return res.status(409).json({
        success: false,

        code: "STUDENT_ASSESSMENT_REVIEW_REQUIRED",

        message: "Please contact the Finance Office to review your assessment.",
      });
    }

    if (error?.status === 404) {
      return res.status(404).json({
        success: false,

        code: "STUDENT_ASSESSMENT_NOT_FOUND",

        message: "The requested tuition assessment was not found.",
      });
    }

    if ([400, 401, 403].includes(error?.status)) {
      return res.status(error.status).json({
        success: false,

        code: error.code || "STUDENT_ASSESSMENT_SLIP_REJECTED",

        message: error.message,
      });
    }

    console.error("STUDENT ASSESSMENT SLIP ERROR:", error);

    return res.status(500).json({
      success: false,

      code: "STUDENT_ASSESSMENT_SLIP_LOAD_FAILED",

      message: "Your assessment slip could not be loaded.",
    });
  }
});

// Validate Student payment requests
function validateStudentPaymentRequest(req, res) {
  if (!req.user) {
    res.status(401).json({
      success: false,
      code: "AUTHENTICATION_REQUIRED",
      message: "Authentication is required.",
    });

    return false;
  }

  if (req.user.role_name !== "Student") {
    res.status(403).json({
      success: false,
      code: "STUDENT_ACCESS_REQUIRED",
      message: "Student access is required.",
    });

    return false;
  }

  if (
    !isValidTuitionQueryId(req.params.billingId) ||
    (req.params.paymentId !== undefined &&
      !isValidTuitionQueryId(req.params.paymentId))
  ) {
    res.status(400).json({
      success: false,
      code: "INVALID_PAYMENT_IDENTIFIER",
      message: "Valid billing and payment identifiers are required.",
    });

    return false;
  }

  if (Object.keys(req.query).length > 0) {
    res.status(400).json({
      success: false,
      code: "INVALID_STUDENT_TUITION_QUERY",
      message: "The payment request contains unsupported parameters.",
    });

    return false;
  }

  return true;
}

// Handle Student payment retrieval errors
function respondToStudentPaymentError(res, error) {
  if (error?.status === 404) {
    return res.status(404).json({
      success: false,
      code: "STUDENT_PAYMENT_NOT_FOUND",
      message: "The requested tuition payment information was not found.",
    });
  }

  if (error?.status === 409) {
    return res.status(409).json({
      success: false,
      code: "STUDENT_PAYMENT_REVIEW_REQUIRED",
      message:
        "Please contact the Finance Office to review your payment records.",
    });
  }

  if ([400, 401, 403].includes(error?.status)) {
    return res.status(error.status).json({
      success: false,
      code: error.code || "STUDENT_PAYMENT_REQUEST_REJECTED",
      message: "The payment information request was rejected.",
    });
  }

  console.error("STUDENT PAYMENT RETRIEVAL ERROR:", error);

  return res.status(500).json({
    success: false,
    code: "STUDENT_PAYMENT_LOAD_FAILED",
    message: "Your payment information could not be loaded.",
  });
}

// Student tuition payment history
router.get("/records/:billingId/payments", async (req, res) => {
  try {
    res.setHeader("Cache-Control", "no-store");

    if (!validateStudentPaymentRequest(req, res)) {
      return;
    }

    const result = await getStudentTuitionPaymentHistory({
      userId: Number(req.user.user_id),

      billingId: Number(req.params.billingId),
    });

    return res.status(200).json({
      success: true,

      code: "STUDENT_PAYMENT_HISTORY_LOADED",

      message: "Your tuition payment history was loaded successfully.",

      ...result,
    });
  } catch (error) {
    return respondToStudentPaymentError(res, error);
  }
});

// Student tuition receipt record
router.get(
  "/records/:billingId/payments/:paymentId/receipt",
  async (req, res) => {
    try {
      res.setHeader("Cache-Control", "no-store");

      if (!validateStudentPaymentRequest(req, res)) {
        return;
      }

      const result = await getStudentTuitionPaymentReceipt({
        userId: Number(req.user.user_id),

        billingId: Number(req.params.billingId),

        paymentId: Number(req.params.paymentId),
      });

      return res.status(200).json({
        success: true,

        code: "STUDENT_PAYMENT_RECEIPT_LOADED",

        message: "Your tuition payment receipt was loaded successfully.",

        ...result,
      });
    } catch (error) {
      return respondToStudentPaymentError(res, error);
    }
  },
);

// Available academic periods
router.get("/periods", async (req, res) => {
  try {
    res.setHeader("Cache-Control", "no-store");

    if (!req.user) {
      return res.status(401).json({
        success: false,
        code: "AUTHENTICATION_REQUIRED",
        message: "Authentication is required.",
      });
    }

    if (req.user.role_name !== "Student") {
      return res.status(403).json({
        success: false,
        code: "STUDENT_ACCESS_REQUIRED",
        message: "Student access is required.",
      });
    }

    if (Object.keys(req.query).length > 0) {
      return res.status(400).json({
        success: false,
        code: "INVALID_STUDENT_TUITION_QUERY",
        message: "The academic period request contains unsupported parameters.",
      });
    }

    const result = await getStudentTuitionPeriods({
      userId: Number(req.user.user_id),
    });

    return res.status(200).json({
      success: true,
      code: "STUDENT_TUITION_PERIODS_LOADED",
      ...result,
    });
  } catch (error) {
    return respondToStudentPaymentError(res, error);
  }
});
export default router;
