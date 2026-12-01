import express from "express";

import {
  getStudentAssessmentPreview,
  generateStudentSemesterAssessment,
  getOfficialStudentAssessment,
  getStudentAssessmentSlipData,
} from "../../services/tuitionAssessment.service.js";
import { getStudentFinancialSummary } from "../../services/studentFinancialSummary.service.js";
import {
  postTuitionPayment,
  getTuitionPaymentHistory,
  getTuitionPaymentReceiptData,
  reverseTuitionPayment,
  getTuitionPaymentAuditHistory,
} from "../../services/tuitionPayment.service.js";
import {
  getSemesterTuitionSummary,
  getSemesterUniFASTReport,
  getStudentTuitionBalanceReport,
  getAdditionalServiceReport,
  getFinanceReportPeriods,
} from "../../services/tuitionFinanceReport.service.js";
const router = express.Router();

// GET /api/finance/assessment/preview
router.get("/preview", async (req, res) => {
  try {
    const allowedFields = new Set([
      "student_id",
      "academic_year_id",
      "semester_id",
    ]);

    if (Object.keys(req.query).some((field) => !allowedFields.has(field))) {
      return res.status(400).json({
        success: false,
        code: "ASSESSMENT_FIELD_NOT_ALLOWED",
        message: "Only student and academic period identifiers are allowed.",
      });
    }

    const fields = [
      req.query.student_id,
      req.query.academic_year_id,
      req.query.semester_id,
    ];

    if (
      fields.some(
        (value) => typeof value !== "string" || !/^[1-9]\d{0,9}$/.test(value),
      )
    ) {
      return res.status(400).json({
        success: false,
        code: "INVALID_ASSESSMENT_PARAMETERS",
        message:
          "Valid student, academic year and semester identifiers are required.",
      });
    }

    const result = await getStudentAssessmentPreview({
      studentId: req.query.student_id,

      academicYearId: req.query.academic_year_id,

      semesterId: req.query.semester_id,
    });

    return res.status(200).json({
      success: true,
      code: "ASSESSMENT_PREVIEW_LOADED",
      message: "Tuition assessment preview loaded successfully.",

      ...result,
    });
  } catch (error) {
    if ([400, 401, 403, 404, 409].includes(error.status)) {
      return res.status(error.status).json({
        success: false,
        code: error.code,
        message: error.message,
      });
    }

    console.error("FINANCE ASSESSMENT PREVIEW ERROR:", error);

    return res.status(500).json({
      success: false,
      code: "ASSESSMENT_PREVIEW_FAILED",
      message: "Failed to calculate the assessment preview.",
    });
  }
});

// POST /api/finance/assessment/generate
router.post("/generate", async (req, res) => {
  try {
    const body = req.body;

    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return res.status(400).json({
        success: false,
        code: "INVALID_ASSESSMENT_BODY",
        message: "Valid assessment generation details are required.",
      });
    }

    const allowedFields = new Set([
      "student_id",
      "academic_year_id",
      "semester_id",
    ]);

    if (Object.keys(body).some((field) => !allowedFields.has(field))) {
      return res.status(400).json({
        success: false,
        code: "ASSESSMENT_FIELD_NOT_ALLOWED",
        message: "Only student and academic period identifiers are allowed.",
      });
    }

    const validId = (value) =>
      Number.isInteger(value) && value > 0 && value <= 2147483647;

    if (
      !validId(body.student_id) ||
      !validId(body.academic_year_id) ||
      ![1, 2].includes(body.semester_id)
    ) {
      return res.status(400).json({
        success: false,
        code: "INVALID_ASSESSMENT_PARAMETERS",
        message:
          "Valid student, academic year and semester identifiers are required.",
      });
    }

    // Get the authenticated Finance user
    const performedBy = Number(req.user?.user_id);

    if (!validId(performedBy)) {
      return res.status(401).json({
        success: false,
        code: "INVALID_FINANCE_USER_ID",
        message: "A valid authenticated Finance user is required.",
      });
    }

    // Generate assessment from validated records
    const result = await generateStudentSemesterAssessment({
      studentId: body.student_id,

      academicYearId: body.academic_year_id,

      semesterId: body.semester_id,

      performedBy,
    });

    return res.status(201).json({
      success: true,

      code: "ASSESSMENT_GENERATED",

      message: "The semester assessment has been generated successfully.",

      ...result,
    });
  } catch (error) {
    if ([400, 401, 403, 404, 409].includes(error.status)) {
      return res.status(error.status).json({
        success: false,
        code: error.code,
        message: error.message,
      });
    }

    console.error("FINANCE ASSESSMENT GENERATION ERROR:", error);

    return res.status(500).json({
      success: false,

      code: "ASSESSMENT_GENERATION_FAILED",

      message: "Failed to generate the semester assessment.",
    });
  }
});

// GET /api/finance/assessment/records/:billingId
router.get("/records/:billingId", async (req, res) => {
  try {
    const billingId = req.params.billingId;

    if (
      typeof billingId !== "string" ||
      !/^[1-9]\d{0,9}$/.test(billingId) ||
      Number(billingId) > 2147483647
    ) {
      return res.status(400).json({
        success: false,
        code: "INVALID_BILLING_ID",
        message: "A valid assessment ID is required.",
      });
    }

    const result = await getOfficialStudentAssessment({
      billingId,
    });

    return res.status(200).json({
      success: true,

      code: "OFFICIAL_ASSESSMENT_LOADED",

      message: "The official semester assessment was loaded successfully.",

      ...result,
    });
  } catch (error) {
    if ([400, 401, 403, 404, 409].includes(error.status)) {
      return res.status(error.status).json({
        success: false,
        code: error.code,
        message: error.message,
      });
    }

    console.error("FINANCE OFFICIAL ASSESSMENT ERROR:", error);

    return res.status(500).json({
      success: false,
      code: "OFFICIAL_ASSESSMENT_LOAD_FAILED",
      message: "Failed to load the official semester assessment.",
    });
  }
});

// GET /api/finance/assessment/records/:billingId/slip
router.get("/records/:billingId/slip", async (req, res) => {
  try {
    const billingId = req.params.billingId;

    if (
      typeof billingId !== "string" ||
      !/^[1-9]\d{0,9}$/.test(billingId) ||
      Number(billingId) > 2147483647
    ) {
      return res.status(400).json({
        success: false,

        code: "INVALID_BILLING_ID",

        message: "A valid assessment ID is required.",
      });
    }

    const result = await getStudentAssessmentSlipData({
      billingId,
    });

    res.set("Cache-Control", "no-store");

    return res.status(200).json({
      success: true,

      code: "ASSESSMENT_SLIP_LOADED",

      message: "The student assessment slip was loaded successfully.",

      ...result,
    });
  } catch (error) {
    if ([400, 401, 403, 404, 409].includes(error.status)) {
      return res.status(error.status).json({
        success: false,
        code: error.code,
        message: error.message,
      });
    }

    console.error("FINANCE ASSESSMENT SLIP ERROR:", error);

    return res.status(500).json({
      success: false,

      code: "ASSESSMENT_SLIP_LOAD_FAILED",

      message: "Failed to load the student assessment slip.",
    });
  }
});
// GET /api/finance/assessment/financial-summary
router.get("/financial-summary", async (req, res) => {
  try {
    const allowedFields = new Set([
      "student_id",
      "academic_year_id",
      "semester_id",
    ]);

    if (Object.keys(req.query).some((field) => !allowedFields.has(field))) {
      return res.status(400).json({
        success: false,

        code: "FINANCIAL_SUMMARY_FIELD_NOT_ALLOWED",

        message: "Only student and academic period identifiers are allowed.",
      });
    }

    const validId = (value) =>
      typeof value === "string" &&
      /^[1-9]\d{0,9}$/.test(value) &&
      Number(value) <= 2147483647;

    const { student_id, academic_year_id, semester_id } = req.query;

    if (
      !validId(student_id) ||
      !validId(academic_year_id) ||
      !["1", "2"].includes(semester_id)
    ) {
      return res.status(400).json({
        success: false,

        code: "INVALID_FINANCIAL_SUMMARY_PARAMETERS",

        message: "Valid student and academic period identifiers are required.",
      });
    }

    const result = await getStudentFinancialSummary({
      studentId: Number(student_id),

      academicYearId: Number(academic_year_id),

      semesterId: Number(semester_id),
    });

    res.set("Cache-Control", "no-store");

    return res.status(200).json({
      success: true,

      code: "FINANCIAL_SUMMARY_LOADED",

      message: "The student financial summary was loaded successfully.",

      ...result,
    });
  } catch (error) {
    if ([400, 401, 403, 404, 409].includes(error.status)) {
      return res.status(error.status).json({
        success: false,
        code: error.code,
        message: error.message,
      });
    }

    console.error("STUDENT FINANCIAL SUMMARY ERROR:", error);

    return res.status(500).json({
      success: false,

      code: "FINANCIAL_SUMMARY_LOAD_FAILED",

      message: "Failed to load the student financial summary.",
    });
  }
});

// Post tuition payment
router.post("/records/:billingId/payments", async (req, res) => {
  try {
    const rawBillingId = req.params.billingId;

    if (
      typeof rawBillingId !== "string" ||
      !/^[1-9]\d{0,9}$/.test(rawBillingId) ||
      Number(rawBillingId) > 2147483647
    ) {
      return res.status(400).json({
        success: false,
        code: "INVALID_BILLING_ID",
        message: "A valid billing ID is required.",
      });
    }

    const body = req.body;

    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return res.status(400).json({
        success: false,
        code: "INVALID_PAYMENT_REQUEST",
        message: "Valid payment information is required.",
      });
    }

    const allowedFields = new Set([
      "amount_paid",
      "payment_method",
      "receipt_number",
      "remarks",
    ]);

    const invalidFields = Object.keys(body).filter(
      (field) => !allowedFields.has(field),
    );

    if (invalidFields.length > 0) {
      return res.status(400).json({
        success: false,
        code: "INVALID_PAYMENT_REQUEST_FIELDS",
        message: "The payment request contains unsupported fields.",
      });
    }

    const performedBy = Number(req.user?.user_id);

    if (
      !Number.isInteger(performedBy) ||
      performedBy <= 0 ||
      performedBy > 2147483647
    ) {
      return res.status(401).json({
        success: false,
        code: "INVALID_FINANCE_USER",
        message: "A valid authenticated Finance account is required.",
      });
    }

    const result = await postTuitionPayment({
      billingId: Number(rawBillingId),

      amountPaid: body.amount_paid,

      paymentMethod: body.payment_method,

      receiptNumber: body.receipt_number,

      remarks: body.remarks ?? null,

      performedBy,
    });

    res.setHeader("Cache-Control", "no-store");

    return res.status(201).json({
      success: true,

      code: "TUITION_PAYMENT_POSTED",

      message: "Tuition payment recorded successfully.",

      ...result,
    });
  } catch (error) {
    if ([400, 401, 403, 404, 409].includes(error?.status)) {
      return res.status(error.status).json({
        success: false,

        code: error.code || "TUITION_PAYMENT_REJECTED",

        message: error.message,
      });
    }

    console.error("TUITION PAYMENT POSTING ERROR:", error);

    return res.status(500).json({
      success: false,

      code: "TUITION_PAYMENT_POSTING_FAILED",

      message: "The tuition payment could not be recorded.",
    });
  }
});

// Validate payment retrieval identifiers
function isValidPaymentRouteId(value) {
  return (
    typeof value === "string" &&
    /^[1-9]\d{0,9}$/.test(value) &&
    Number(value) <= 2147483647
  );
}

// Handle payment retrieval errors
function respondToPaymentReadError(res, error) {
  if ([400, 401, 403, 404, 409].includes(error?.status)) {
    return res.status(error.status).json({
      success: false,

      code: error.code || "TUITION_PAYMENT_RETRIEVAL_REJECTED",

      message: error.message,
    });
  }

  console.error("TUITION PAYMENT RETRIEVAL ERROR:", error);

  return res.status(500).json({
    success: false,

    code: "TUITION_PAYMENT_RETRIEVAL_FAILED",

    message:
      "The requested tuition payment information could not be retrieved.",
  });
}

// Tuition payment history
router.get("/records/:billingId/payments", async (req, res) => {
  try {
    if (!isValidPaymentRouteId(req.params.billingId)) {
      return res.status(400).json({
        success: false,

        code: "INVALID_BILLING_ID",

        message: "A valid billing ID is required.",
      });
    }

    const result = await getTuitionPaymentHistory({
      billingId: Number(req.params.billingId),
    });

    res.setHeader("Cache-Control", "no-store");

    return res.status(200).json({
      success: true,

      code: "TUITION_PAYMENT_HISTORY_LOADED",

      message: "Tuition payment history loaded successfully.",

      ...result,
    });
  } catch (error) {
    return respondToPaymentReadError(res, error);
  }
});

// Individual tuition payment receipt
router.get(
  "/records/:billingId/payments/:paymentId/receipt",
  async (req, res) => {
    try {
      if (
        !isValidPaymentRouteId(req.params.billingId) ||
        !isValidPaymentRouteId(req.params.paymentId)
      ) {
        return res.status(400).json({
          success: false,

          code: "INVALID_PAYMENT_IDENTIFIER",

          message: "Valid billing and payment IDs are required.",
        });
      }

      const result = await getTuitionPaymentReceiptData({
        billingId: Number(req.params.billingId),

        paymentId: Number(req.params.paymentId),
      });

      res.setHeader("Cache-Control", "no-store");

      return res.status(200).json({
        success: true,

        code: "TUITION_PAYMENT_RECEIPT_LOADED",

        message: "Tuition payment receipt loaded successfully.",

        ...result,
      });
    } catch (error) {
      return respondToPaymentReadError(res, error);
    }
  },
);

// Reverse tuition payment
router.post(
  "/records/:billingId/payments/:paymentId/reverse",
  async (req, res) => {
    try {
      const rawBillingId = req.params.billingId;
      const rawPaymentId = req.params.paymentId;

      if (
        !isValidPaymentRouteId(rawBillingId) ||
        !isValidPaymentRouteId(rawPaymentId)
      ) {
        return res.status(400).json({
          success: false,
          code: "INVALID_PAYMENT_IDENTIFIER",
          message: "Valid billing and payment IDs are required.",
        });
      }

      const body = req.body;

      if (!body || typeof body !== "object" || Array.isArray(body)) {
        return res.status(400).json({
          success: false,
          code: "INVALID_PAYMENT_REVERSAL_REQUEST",
          message: "Valid payment reversal information is required.",
        });
      }

      const allowedFields = new Set(["reason"]);

      const invalidFields = Object.keys(body).filter(
        (field) => !allowedFields.has(field),
      );

      if (invalidFields.length > 0) {
        return res.status(400).json({
          success: false,
          code: "INVALID_PAYMENT_REVERSAL_REQUEST_FIELDS",
          message: "The reversal request contains unsupported fields.",
        });
      }

      const performedBy = Number(req.user?.user_id);

      if (
        !Number.isInteger(performedBy) ||
        performedBy <= 0 ||
        performedBy > 2147483647
      ) {
        return res.status(401).json({
          success: false,
          code: "INVALID_FINANCE_USER",
          message: "A valid authenticated Finance account is required.",
        });
      }

      const result = await reverseTuitionPayment({
        billingId: Number(rawBillingId),

        paymentId: Number(rawPaymentId),

        reason: body.reason,

        performedBy,
      });

      res.setHeader("Cache-Control", "no-store");

      return res.status(201).json({
        success: true,

        code: "TUITION_PAYMENT_REVERSED",

        message: "Tuition payment reversed successfully.",

        ...result,
      });
    } catch (error) {
      if ([400, 401, 403, 404, 409].includes(error?.status)) {
        return res.status(error.status).json({
          success: false,

          code: error.code || "TUITION_PAYMENT_REVERSAL_REJECTED",

          message: error.message,
        });
      }

      console.error("TUITION PAYMENT REVERSAL ERROR:", error);

      return res.status(500).json({
        success: false,

        code: "TUITION_PAYMENT_REVERSAL_FAILED",

        message: "The tuition payment could not be reversed.",
      });
    }
  },
);

// Tuition payment audit history
router.get("/records/:billingId/payment-audit", async (req, res) => {
  try {
    if (!isValidPaymentRouteId(req.params.billingId)) {
      return res.status(400).json({
        success: false,

        code: "INVALID_BILLING_ID",

        message: "A valid billing ID is required.",
      });
    }

    const result = await getTuitionPaymentAuditHistory({
      billingId: Number(req.params.billingId),
    });

    res.setHeader("Cache-Control", "no-store");

    return res.status(200).json({
      success: true,

      code: "TUITION_PAYMENT_AUDIT_LOADED",

      message: "Tuition payment audit history loaded successfully.",

      ...result,
    });
  } catch (error) {
    return respondToPaymentReadError(res, error);
  }
});

// Semester tuition financial report
router.get("/reports/tuition-summary", async (req, res) => {
  try {
    res.setHeader("Cache-Control", "no-store");

    const allowedQueries = new Set(["academic_year_id", "semester_id"]);

    if (Object.keys(req.query).some((key) => !allowedQueries.has(key))) {
      return res.status(400).json({
        success: false,

        code: "INVALID_FINANCE_REPORT_QUERY",

        message:
          "The financial report request contains unsupported parameters.",
      });
    }

    const academicYearId = req.query.academic_year_id;

    const semesterId = req.query.semester_id;

    if (
      !isValidPaymentRouteId(academicYearId) ||
      !["1", "2"].includes(semesterId)
    ) {
      return res.status(400).json({
        success: false,

        code: "INVALID_FINANCE_REPORT_PERIOD",

        message: "A valid academic year and semester are required.",
      });
    }

    const result = await getSemesterTuitionSummary({
      academicYearId: Number(academicYearId),

      semesterId: Number(semesterId),
    });

    return res.status(200).json({
      success: true,

      code: "SEMESTER_TUITION_SUMMARY_LOADED",

      message: "Semester tuition financial summary loaded successfully.",

      ...result,
    });
  } catch (error) {
    if ([400, 401, 403, 404, 409].includes(error?.status)) {
      return res.status(error.status).json({
        success: false,

        code: error.code || "FINANCE_REPORT_REQUEST_REJECTED",

        message: error.message,
      });
    }

    console.error("SEMESTER TUITION REPORT ERROR:", error);

    return res.status(500).json({
      success: false,

      code: "SEMESTER_TUITION_SUMMARY_FAILED",

      message: "The semester tuition summary could not be loaded.",
    });
  }
});

// Validate complete report requests
function validateFinanceReportExport(req, res) {
  const rawExport = req.query.export_all;

  if (rawExport !== undefined && rawExport !== "1") {
    res.status(400).json({
      success: false,
      code: "INVALID_REPORT_EXPORT_MODE",
      message: "A valid report export mode is required.",
    });

    return null;
  }

  const exportAll = rawExport === "1";

  if (exportAll && req.query.page !== undefined && req.query.page !== "1") {
    res.status(400).json({
      success: false,
      code: "INVALID_REPORT_EXPORT_PAGE",
      message: "Complete report exports must start from page 1.",
    });

    return null;
  }

  return { exportAll };
}


// Semester UniFAST report
router.get("/reports/unifast-summary", async (req, res) => {
  try {
    res.setHeader("Cache-Control", "no-store");

    const allowedQueries = new Set([
      "academic_year_id",
      "semester_id",
      "page",
      "export_all",
    ]);

    if (Object.keys(req.query).some((key) => !allowedQueries.has(key))) {
      return res.status(400).json({
        success: false,
        code: "INVALID_FINANCE_REPORT_QUERY",
        message: "The UniFAST report request contains unsupported parameters.",
      });
    }

    const academicYearId = req.query.academic_year_id;

    const semesterId = req.query.semester_id;

    const rawPage = req.query.page ?? "1";

    if (
      !isValidPaymentRouteId(academicYearId) ||
      !["1", "2"].includes(semesterId)
    ) {
      return res.status(400).json({
        success: false,
        code: "INVALID_FINANCE_REPORT_PERIOD",
        message: "A valid academic year and semester are required.",
      });
    }

    if (!isValidPaymentRouteId(rawPage) || Number(rawPage) > 1000000) {
      return res.status(400).json({
        success: false,
        code: "INVALID_REPORT_PAGE",
        message: "A valid report page is required.",
      });
    }
    const exportOptions = validateFinanceReportExport(req, res);

    if (!exportOptions) {
      return;
    }
    const result = await getSemesterUniFASTReport({
      academicYearId: Number(academicYearId),

      semesterId: Number(semesterId),

      page: Number(rawPage),

      exportAll: exportOptions.exportAll,
    });

    return res.status(200).json({
      success: true,

      code: "SEMESTER_UNIFAST_REPORT_LOADED",

      message: "Semester UniFAST report loaded successfully.",

      ...result,
    });
  } catch (error) {
    if ([400, 401, 403, 404, 409].includes(error?.status)) {
      return res.status(error.status).json({
        success: false,

        code: error.code || "FINANCE_REPORT_REQUEST_REJECTED",

        message: error.message,
      });
    }

    console.error("SEMESTER UNIFAST REPORT ERROR:", error);

    return res.status(500).json({
      success: false,

      code: "SEMESTER_UNIFAST_REPORT_FAILED",

      message: "The semester UniFAST report could not be loaded.",
    });
  }
});

// Student tuition balance and collection report
router.get("/reports/student-balances", async (req, res) => {
  try {
    res.setHeader("Cache-Control", "no-store");

    const allowedQueries = new Set([
      "academic_year_id",
      "semester_id",
      "status",
      "search",
      "page",
      "export_all",
    ]);

    if (Object.keys(req.query).some((key) => !allowedQueries.has(key))) {
      return res.status(400).json({
        success: false,

        code: "INVALID_FINANCE_REPORT_QUERY",

        message: "The balance report request contains unsupported parameters.",
      });
    }

    const academicYearId = req.query.academic_year_id;

    const semesterId = req.query.semester_id;

    const status = req.query.status ?? "all";

    const search = req.query.search ?? "";

    const rawPage = req.query.page ?? "1";

    if (
      !isValidPaymentRouteId(academicYearId) ||
      !["1", "2"].includes(semesterId)
    ) {
      return res.status(400).json({
        success: false,

        code: "INVALID_FINANCE_REPORT_PERIOD",

        message: "A valid academic year and semester are required.",
      });
    }

    if (!isValidPaymentRouteId(rawPage) || Number(rawPage) > 1000000) {
      return res.status(400).json({
        success: false,

        code: "INVALID_REPORT_PAGE",

        message: "A valid report page is required.",
      });
    }

    const exportOptions = validateFinanceReportExport(req, res);

    if (!exportOptions) {
      return;
    }

    const result = await getStudentTuitionBalanceReport({
      academicYearId: Number(academicYearId),

      semesterId: Number(semesterId),

      status,

      search,

      page: Number(rawPage),

      exportAll: exportOptions.exportAll,
    });

    return res.status(200).json({
      success: true,

      code: "STUDENT_TUITION_BALANCE_REPORT_LOADED",

      message: "Student tuition balance report loaded successfully.",

      ...result,
    });
  } catch (error) {
    if ([400, 401, 403, 404, 409].includes(error?.status)) {
      return res.status(error.status).json({
        success: false,

        code: error.code || "FINANCE_REPORT_REQUEST_REJECTED",

        message: error.message,
      });
    }

    console.error("STUDENT TUITION BALANCE REPORT ERROR:", error);

    return res.status(500).json({
      success: false,

      code: "STUDENT_TUITION_BALANCE_REPORT_FAILED",

      message: "The student tuition balance report could not be loaded.",
    });
  }
});

// Additional service transaction report
router.get("/reports/additional-services", async (req, res) => {
  try {
    res.setHeader("Cache-Control", "no-store");

    const allowedQueries = new Set([
      "date_from",
      "date_to",
      "transaction_type_id",
      "status",
      "search",
      "page",
      "export_all",
    ]);

    if (Object.keys(req.query).some((key) => !allowedQueries.has(key))) {
      return res.status(400).json({
        success: false,

        code: "INVALID_FINANCE_REPORT_QUERY",

        message: "The service report request contains unsupported parameters.",
      });
    }

    const rawTypeId = req.query.transaction_type_id;

    const rawPage = req.query.page ?? "1";

    if (rawTypeId !== undefined && !isValidPaymentRouteId(rawTypeId)) {
      return res.status(400).json({
        success: false,

        code: "INVALID_TRANSACTION_TYPE",

        message: "A valid transaction type is required.",
      });
    }

    if (!isValidPaymentRouteId(rawPage) || Number(rawPage) > 1000000) {
      return res.status(400).json({
        success: false,

        code: "INVALID_REPORT_PAGE",

        message: "A valid report page is required.",
      });
    }

    const exportOptions = validateFinanceReportExport(req, res);

    if (!exportOptions) {
      return;
    }

    const result = await getAdditionalServiceReport({
      dateFrom: req.query.date_from,

      dateTo: req.query.date_to,

      transactionTypeId: rawTypeId === undefined ? null : Number(rawTypeId),

      status: req.query.status ?? "all",

      search: req.query.search ?? "",

      page: Number(rawPage),

      exportAll: exportOptions.exportAll,
    });

    return res.status(200).json({
      success: true,

      code: "ADDITIONAL_SERVICE_REPORT_LOADED",

      message: "Additional service transaction report loaded successfully.",

      ...result,
    });
  } catch (error) {
    if ([400, 401, 403, 404, 409].includes(error?.status)) {
      return res.status(error.status).json({
        success: false,

        code: error.code || "FINANCE_REPORT_REQUEST_REJECTED",

        message: error.message,
      });
    }

    console.error("ADDITIONAL SERVICE REPORT ERROR:", error);

    return res.status(500).json({
      success: false,

      code: "ADDITIONAL_SERVICE_REPORT_FAILED",

      message: "The additional service report could not be loaded.",
    });
  }
});

// Finance reporting periods
router.get("/reports/periods", async (req, res) => {
  try {
    res.setHeader("Cache-Control", "no-store");

    if (Object.keys(req.query).length > 0) {
      return res.status(400).json({
        success: false,
        code: "INVALID_FINANCE_REPORT_QUERY",
        message:
          "The reporting period request contains unsupported parameters.",
      });
    }

    const result = await getFinanceReportPeriods();

    return res.status(200).json({
      success: true,
      code: "FINANCE_REPORT_PERIODS_LOADED",
      ...result,
    });
  } catch (error) {
    console.error("FINANCE REPORT PERIODS ERROR:", error);

    return res.status(500).json({
      success: false,
      code: "FINANCE_REPORT_PERIODS_FAILED",
      message: "The reporting periods could not be loaded.",
    });
  }
});

export default router;
