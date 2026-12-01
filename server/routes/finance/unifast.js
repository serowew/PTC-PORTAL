import express from "express";

import {
  getFinanceUniFASTApplications,
  getFinanceUniFASTApplicationDetails,
  beginFinanceUniFASTReview,
  returnFinanceUniFASTApplication,
  decideFinanceUniFASTApplication,
  getFinanceUniFASTApplicationAuditHistory,
} from "../../services/unifast.service.js";

const router = express.Router();

// GET /api/finance/unifast/applications
router.get("/applications", async (req, res) => {
  try {
    const result = await getFinanceUniFASTApplications({
      academicYearId: req.query.academic_year_id ?? null,

      semesterId: req.query.semester_id ?? null,

      status: req.query.status ?? null,

      search: req.query.search ?? null,

      before: req.query.before ?? null,
    });

    return res.status(200).json({
      success: true,

      code: "FINANCE_UNIFAST_APPLICATIONS_LOADED",

      message: "UniFAST applications loaded successfully.",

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

    console.error("FINANCE UNIFAST APPLICATION LIST ERROR:", error);

    return res.status(500).json({
      success: false,

      code: "FINANCE_UNIFAST_APPLICATIONS_LOAD_FAILED",

      message: "Failed to load UniFAST applications.",
    });
  }
});

// GET /api/finance/unifast/applications/:applicationId
router.get("/applications/:applicationId", async (req, res) => {
  try {
    const result = await getFinanceUniFASTApplicationDetails({
      applicationId: req.params.applicationId,
    });

    return res.status(200).json({
      success: true,

      code: "FINANCE_UNIFAST_APPLICATION_LOADED",

      message: "UniFAST application details loaded successfully.",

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

    console.error("FINANCE UNIFAST APPLICATION DETAILS ERROR:", error);

    return res.status(500).json({
      success: false,

      code: "FINANCE_UNIFAST_APPLICATION_LOAD_FAILED",

      message: "Failed to load UniFAST application details.",
    });
  }
});

// PATCH /api/finance/unifast/applications/:applicationId/review
router.patch("/applications/:applicationId/review", async (req, res) => {
  try {
    const result = await beginFinanceUniFASTReview({
      applicationId: req.params.applicationId,

      performedBy: req.user?.user_id,
    });

    return res.status(200).json({
      success: true,

      code: result.changed
        ? "UNIFAST_REVIEW_STARTED"
        : "UNIFAST_REVIEW_UNCHANGED",

      message: result.changed
        ? "UniFAST application review started successfully."
        : "The application is already under review.",

      changed: result.changed,

      application_id: result.application.application_id,

      application_status: result.application.status,

      application: result.application,
    });
  } catch (error) {
    if ([400, 401, 403, 404, 409].includes(error.status)) {
      return res.status(error.status).json({
        success: false,
        code: error.code,
        message: error.message,
      });
    }

    console.error("FINANCE UNIFAST BEGIN REVIEW ERROR:", error);

    return res.status(500).json({
      success: false,
      code: "UNIFAST_REVIEW_START_FAILED",
      message: "Failed to begin the UniFAST application review.",
    });
  }
});

// PATCH /api/finance/unifast/applications/:applicationId/return
router.patch("/applications/:applicationId/return", async (req, res) => {
  try {
    const result = await returnFinanceUniFASTApplication({
      applicationId: req.params.applicationId,

      performedBy: req.user?.user_id,

      body: req.body,
    });

    return res.status(200).json({
      success: true,

      code: "UNIFAST_APPLICATION_RETURNED",

      message:
        "The UniFAST application has been returned to the student for correction.",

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

    console.error("FINANCE UNIFAST RETURN ERROR:", error);

    return res.status(500).json({
      success: false,
      code: "UNIFAST_RETURN_FAILED",
      message: "Failed to return the UniFAST application.",
    });
  }
});

// PATCH /api/finance/unifast/applications/:applicationId/decision
router.patch("/applications/:applicationId/decision", async (req, res) => {
  try {
    const result = await decideFinanceUniFASTApplication({
      applicationId: req.params.applicationId,

      performedBy: req.user?.user_id,

      body: req.body,
    });

    const approved = result.application_status === "Approved";

    return res.status(200).json({
      success: true,

      code: approved
        ? "UNIFAST_APPLICATION_APPROVED"
        : "UNIFAST_APPLICATION_REJECTED",

      message: approved
        ? "The UniFAST application has been approved successfully."
        : "The UniFAST application has been rejected.",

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

    console.error("FINANCE UNIFAST DECISION ERROR:", error);

    return res.status(500).json({
      success: false,
      code: "UNIFAST_DECISION_FAILED",
      message: "Failed to process the UniFAST application decision.",
    });
  }
});

// GET /api/finance/unifast/applications/:applicationId/history
router.get("/applications/:applicationId/history", async (req, res) => {
  try {
    const result = await getFinanceUniFASTApplicationAuditHistory({
      applicationId: req.params.applicationId,

      before: req.query.before ?? null,
    });

    return res.status(200).json({
      success: true,

      code: "FINANCE_UNIFAST_AUDIT_HISTORY_LOADED",

      message: "UniFAST application audit history loaded successfully.",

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

    console.error("FINANCE UNIFAST AUDIT HISTORY ERROR:", error);

    return res.status(500).json({
      success: false,

      code: "FINANCE_UNIFAST_AUDIT_HISTORY_FAILED",

      message: "Failed to load UniFAST application audit history.",
    });
  }
});
export default router;
