import express from "express";

import {
  getStudentUniFASTAcademicContext,
  submitStudentUniFASTApplication,
  resubmitStudentUniFASTApplication,
  getStudentUniFASTApplicationHistory,
} from "../../services/unifast.service.js";
const router = express.Router();

// GET /api/student/unifast/eligibility
router.get("/eligibility", async (req, res) => {
  try {
    const result = await getStudentUniFASTAcademicContext(req.user?.user_id);

    return res.status(200).json({
      success: true,
      code: "UNIFAST_ACADEMIC_CONTEXT_LOADED",
      message: "UniFAST academic context loaded successfully.",
      ...result,
    });
  } catch (error) {
    if ([400, 401, 403, 404].includes(error.status)) {
      return res.status(error.status).json({
        success: false,
        code: error.code,
        message: error.message,
      });
    }

    console.error("UNIFAST ACADEMIC CONTEXT ERROR:", error);

    return res.status(500).json({
      success: false,
      code: "UNIFAST_ACADEMIC_CONTEXT_FAILED",
      message: "Failed to load UniFAST academic context.",
    });
  }
});
// GET /api/student/unifast/application
router.get("/application", async (req, res) => {
  try {
    const context = await getStudentUniFASTAcademicContext(req.user?.user_id);

    return res.status(200).json({
      success: true,
      code: "UNIFAST_APPLICATION_LOADED",

      message: context.application
        ? "UniFAST application loaded successfully."
        : context.academic_period
          ? "No UniFAST application has been submitted for this semester."
          : "No applicable academic period could be determined.",

      student: context.student,

      academic_period: context.academic_period,

      enrollment: context.enrollment,

      application_id: context.application_id ?? null,

      application_status: context.application_status,

      application: context.application ?? null,

      academic_context_ready: context.academic_context_ready,

      context_code: context.context_code,

      context_message: context.context_message,
    });
  } catch (error) {
    if ([400, 401, 403, 404].includes(error.status)) {
      return res.status(error.status).json({
        success: false,
        code: error.code,
        message: error.message,
      });
    }

    console.error("UNIFAST APPLICATION RETRIEVAL ERROR:", error);

    return res.status(500).json({
      success: false,
      code: "UNIFAST_APPLICATION_LOAD_FAILED",
      message: "Failed to load your UniFAST application.",
    });
  }
});
// POST /api/student/unifast/application
router.post("/application", async (req, res) => {
  try {
    const result = await submitStudentUniFASTApplication({
      authenticatedUserId: req.user?.user_id,
      body: req.body,
    });

    return res.status(201).json({
      success: true,
      code: "UNIFAST_APPLICATION_SUBMITTED",
      message:
        "Your UniFAST application has been submitted and is awaiting Finance verification.",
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

    console.error("UNIFAST APPLICATION SUBMISSION ERROR:", error);

    return res.status(500).json({
      success: false,
      code: "UNIFAST_APPLICATION_SUBMIT_FAILED",
      message: "Failed to submit your UniFAST application.",
    });
  }
});
// PATCH /api/student/unifast/application/:applicationId/resubmit
router.patch("/application/:applicationId/resubmit", async (req, res) => {
  try {
    const result = await resubmitStudentUniFASTApplication({
      authenticatedUserId: req.user?.user_id,
      applicationId: req.params.applicationId,
      body: req.body,
    });

    return res.status(200).json({
      success: true,
      code: "UNIFAST_APPLICATION_RESUBMITTED",
      message:
        "Your corrected UniFAST application has been resubmitted for Finance verification.",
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

    console.error("UNIFAST RESUBMISSION ERROR:", error);

    return res.status(500).json({
      success: false,
      code: "UNIFAST_RESUBMISSION_FAILED",
      message: "Failed to resubmit your UniFAST application.",
    });
  }
});

// GET /api/student/unifast/history
router.get("/history", async (req, res) => {
  try {
    const result = await getStudentUniFASTApplicationHistory({
      authenticatedUserId: req.user?.user_id,
      before: req.query.before ?? null,
    });

    return res.status(200).json({
      success: true,
      code: "UNIFAST_HISTORY_LOADED",
      message: "UniFAST application history loaded successfully.",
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

    console.error("UNIFAST APPLICATION HISTORY ERROR:", error);

    return res.status(500).json({
      success: false,
      code: "UNIFAST_HISTORY_LOAD_FAILED",
      message: "Failed to load your UniFAST application history.",
    });
  }
});

export default router;
