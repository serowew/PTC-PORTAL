import express from "express";

import {
  getTuitionWorkspaceStatus,
  getCurriculumTuitionConfigurations,
  saveCurriculumTuitionRate,
  setCurriculumTuitionRateStatus,
  getCurriculumTuitionAuditHistory,
} from "../../services/tuitionFinance.service.js";

const router = express.Router();

// GET /api/finance/tuition/status
router.get("/status", async (req, res) => {
  try {
    const summary = await getTuitionWorkspaceStatus();

    return res.status(200).json({
      success: true,
      code: "TUITION_WORKSPACE_READY",
      message: "Tuition management workspace is ready.",
      summary,
    });
  } catch (error) {
    console.error("TUITION WORKSPACE STATUS ERROR:", error);

    return res.status(500).json({
      success: false,
      code: "TUITION_WORKSPACE_FAILED",
      message: "Failed to load the tuition workspace.",
    });
  }
});

// GET /api/finance/tuition/configurations
router.get("/configurations", async (req, res) => {
  try {
    const result = await getCurriculumTuitionConfigurations();

    return res.status(200).json({
      success: true,
      code: "TUITION_CONFIGURATIONS_LOADED",
      message: "Curriculum tuition configurations loaded successfully.",
      summary: result.summary,
      curricula: result.curricula,
    });
  } catch (error) {
    console.error("TUITION CONFIGURATIONS ERROR:", error);

    return res.status(500).json({
      success: false,
      code: "TUITION_CONFIGURATIONS_FAILED",
      message: "Failed to load curriculum tuition configurations.",
    });
  }
});
// PUT /api/finance/tuition/configurations/:curriculumId
router.put("/configurations/:curriculumId", async (req, res) => {
  try {
    const result = await saveCurriculumTuitionRate({
      curriculumId: req.params.curriculumId,
      tuitionAmount: req.body?.tuition_amount,
      remarks: req.body?.remarks,
      performedBy: req.user?.user_id,
    });

    const code = result.created
      ? "TUITION_RATE_CREATED"
      : result.changed
        ? "TUITION_RATE_UPDATED"
        : "TUITION_RATE_UNCHANGED";

    const message = result.created
      ? "Tuition rate configured successfully."
      : result.changed
        ? "Tuition rate updated successfully."
        : "No tuition configuration changes were needed.";

    return res.status(result.created ? 201 : 200).json({
      success: true,
      code,
      message,
      configuration: result.configuration,
    });
  } catch (error) {
    if ([400, 401, 403, 404, 409].includes(error.status)) {
      return res.status(error.status).json({
        success: false,
        code: error.code,
        message: error.message,
      });
    }

    console.error("SAVE TUITION RATE ERROR:", error);

    return res.status(500).json({
      success: false,
      code: "TUITION_RATE_SAVE_FAILED",
      message: "Failed to save the tuition configuration.",
    });
  }
});

// PATCH /api/finance/tuition/configurations/:curriculumId/status
router.patch("/configurations/:curriculumId/status", async (req, res) => {
  try {
    const result = await setCurriculumTuitionRateStatus({
      curriculumId: req.params.curriculumId,
      isActive: req.body?.is_active,
      reason: req.body?.reason,
      performedBy: req.user?.user_id,
    });

    const code = !result.changed
      ? "TUITION_RATE_STATUS_UNCHANGED"
      : result.configuration.is_active
        ? "TUITION_RATE_ACTIVATED"
        : "TUITION_RATE_DEACTIVATED";

    const message = !result.changed
      ? "The tuition configuration already has the requested status."
      : result.configuration.is_active
        ? "Tuition rate activated successfully."
        : "Tuition rate deactivated successfully.";

    return res.status(200).json({
      success: true,
      code,
      message,
      configuration: result.configuration,
    });
  } catch (error) {
    if ([400, 401, 403, 404, 409].includes(error.status)) {
      return res.status(error.status).json({
        success: false,
        code: error.code,
        message: error.message,
      });
    }

    console.error("TUITION RATE STATUS ERROR:", error);

    return res.status(500).json({
      success: false,
      code: "TUITION_RATE_STATUS_FAILED",
      message: "Failed to update the tuition rate status.",
    });
  }
});

// GET /api/finance/tuition/configurations/:curriculumId/history
router.get("/configurations/:curriculumId/history", async (req, res) => {
  try {
    const result = await getCurriculumTuitionAuditHistory({
      curriculumId: req.params.curriculumId,
      before: req.query.before ?? null,
    });

    return res.status(200).json({
      success: true,
      code: "TUITION_AUDIT_HISTORY_LOADED",
      message: "Tuition rate audit history loaded successfully.",
      ...result,
    });
  } catch (error) {
    if ([400, 404].includes(error.status)) {
      return res.status(error.status).json({
        success: false,
        code: error.code,
        message: error.message,
      });
    }

    console.error("TUITION AUDIT HISTORY ERROR:", error);

    return res.status(500).json({
      success: false,
      code: "TUITION_AUDIT_HISTORY_FAILED",
      message: "Failed to load tuition rate audit history.",
    });
  }
});
export default router;
