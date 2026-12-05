import express from "express";
import db from "../../db.js";

import {
  ticketAssessmentError,
  validateAssessmentId,
  completeManualTicketAssessment,
  resolveFinanceOfficer,
} from "../../services/ticketAssessment.service.js";

const router = express.Router();

// ============================================================
// GET FINANCE PENDING ASSESSMENTS
//
// GET /api/finance/ticket-assessments/pending
// ============================================================

router.get(["/pending", "/pending/:assessmentId"], async (req, res) => {
  try {
    // 1. Verify Finance authorization
    if (!req.user || req.user.role_name !== "Finance") {
      throw ticketAssessmentError(
        403,
        "FINANCE_ACCESS_REQUIRED",
        "Finance access is required.",
      );
    }

    validateAssessmentId(
      req.user.user_id,
      "INVALID_AUTHENTICATED_USER",
      "Authenticated user ID is invalid.",
    );

    // Validate optional assessment ID
    const assessmentId =
      req.params.assessmentId === undefined
        ? null
        : validateAssessmentId(
            req.params.assessmentId,
            "INVALID_ASSESSMENT_ID",
            "A valid assessment ID is required.",
          );

    // 2. Retrieve pending assessment requests
    const [rows] = await db.execute(
      `
        SELECT
          fta.assessment_id,
          fta.ticket_id,

          ft.ticket_number,
          ft.student_id,
          ft.transaction_type_id,
          ft.document_request_id,
          ft.source_type,

          ftt.transaction_code,
          ftt.transaction_name,
          ftt.workflow_type,
          ftt.default_amount,
          ftt.allow_amount_override,
          ftt.is_active,

          fta.student_name_snapshot,
          fta.student_number_snapshot,
          fta.program_year_section_snapshot,
          fta.last_attendance_at_ptc,

          fta.payment_category,
          fta.payment_description,

          fta.assessment_method,
          fta.assessed_amount,
          fta.assessed_by,
          fta.assessed_at,

          ft.amount_due,
          ft.amount_paid,
          ft.payment_status,
          ft.registrar_status,

          sdr.request_number,
          sdr.document_type,
          sdr.enrollment_id,
          sdr.purpose,
          sdr.copies,

          ay.academic_year,
          sem.semester_name,

          fta.created_at,
          fta.updated_at

        FROM finance_ticket_assessments fta

        INNER JOIN finance_tickets ft
          ON ft.ticket_id = fta.ticket_id

        INNER JOIN finance_transaction_types ftt
          ON ftt.transaction_type_id =
             ft.transaction_type_id

        LEFT JOIN student_document_requests sdr
          ON sdr.request_id = ft.document_request_id

        LEFT JOIN enrollments e
          ON e.enrollment_id = sdr.enrollment_id

        LEFT JOIN academic_years ay
          ON ay.academic_year_id = e.academic_year_id

        LEFT JOIN semesters sem
          ON sem.semester_id = e.semester_id

        WHERE fta.assessment_method IS NULL
          AND fta.assessed_amount IS NULL
          AND fta.assessed_by IS NULL
          AND fta.assessed_at IS NULL
          AND fta.officer_name_snapshot IS NULL
          AND fta.officer_position_snapshot IS NULL

          AND ft.payment_status = 'Pending Payment'
          AND ft.amount_paid = 0
          AND ft.amount_due IS NULL

          AND ft.registrar_status NOT IN (
            'Cancelled',
            'Rejected',
            'Done'
          )

                 AND sdr.cancelled_at IS NULL

          AND (
            ? IS NULL
            OR fta.assessment_id = ?
          )

        ORDER BY
          fta.created_at ASC,
          fta.assessment_id ASC
      `,
      [assessmentId, assessmentId],
    );

    // 3. Normalize pending assessment records
    const assessments = rows.map((row) => ({
      assessment_id: Number(row.assessment_id),

      ticket_id: Number(row.ticket_id),

      ticket_number: row.ticket_number,

      student_id: Number(row.student_id),

      student_name: row.student_name_snapshot,

      student_number: row.student_number_snapshot,

      program_year_section: row.program_year_section_snapshot,

      last_attendance_at_ptc: row.last_attendance_at_ptc,

      transaction_type_id: Number(row.transaction_type_id),

      transaction_code: row.transaction_code,

      transaction_name: row.transaction_name,

      workflow_type: row.workflow_type,

      source_type: row.source_type,

      payment_category: row.payment_category,

      payment_description: row.payment_description,

      assessment_status: "PENDING_ASSESSMENT",

      assessment_method: null,

      assessed_amount: null,

      reference_amount:
        row.default_amount === null ? null : Number(row.default_amount),

      allow_amount_override: Number(row.allow_amount_override) === 1,

      transaction_type_active: Number(row.is_active) === 1,

      amount_due: null,

      amount_paid: Number(row.amount_paid),

      payment_status: row.payment_status,

      registrar_status: row.registrar_status,

      document_request:
        row.document_request_id === null
          ? null
          : {
              request_id: Number(row.document_request_id),

              request_number: row.request_number,

              document_type: row.document_type,

              enrollment_id:
                row.enrollment_id === null ? null : Number(row.enrollment_id),

              academic_year: row.academic_year ?? null,

              semester_name: row.semester_name ?? null,

              purpose: row.purpose ?? null,

              copies: Number(row.copies ?? 1),
            },

      can_proceed_to_payment: false,

      created_at: row.created_at,

      updated_at: row.updated_at,
    }));

    // ========================================================
    // RETURN INDIVIDUAL PENDING ASSESSMENT
    // ========================================================

    if (assessmentId !== null) {
      const assessment = assessments[0];

      if (!assessment) {
        return res.status(404).json({
          success: false,

          code: "FINANCE_PENDING_ASSESSMENT_NOT_FOUND",

          message:
            "The requested pending assessment was not found or is no longer eligible for assessment.",
        });
      }

      const hasReferenceAmount =
        assessment.reference_amount !== null &&
        Number.isFinite(assessment.reference_amount) &&
        assessment.reference_amount > 0;

      return res.status(200).json({
        success: true,

        code: "FINANCE_PENDING_ASSESSMENT_RETRIEVED",

        message: "Pending assessment details retrieved successfully.",

        data: {
          assessment,

          amount_configuration: {
            reference_amount: assessment.reference_amount,

            has_reference_amount: hasReferenceAmount,

            allow_amount_override: assessment.allow_amount_override,

            suggested_amount: hasReferenceAmount
              ? assessment.reference_amount
              : null,

            requires_finance_input:
              assessment.allow_amount_override || !hasReferenceAmount,
          },

          permissions: {
            can_complete_assessment:
              assessment.allow_amount_override || hasReferenceAmount,

            can_edit_amount: assessment.allow_amount_override,

            can_proceed_to_payment: false,

            can_print_assessment_slip: false,
          },
        },
      });
    }

    // 4. Build queue summary
    const summary = {
      total: assessments.length,

      finance_only: assessments.filter(
        (item) => item.workflow_type === "FINANCE_ONLY",
      ).length,

      document_requests: assessments.filter(
        (item) => item.workflow_type === "DOCUMENT_REQUEST",
      ).length,
    };

    // 5. Return pending assessment queue
    return res.status(200).json({
      success: true,

      code: "FINANCE_PENDING_ASSESSMENTS_RETRIEVED",

      message: "Pending assessment requests retrieved successfully.",

      data: {
        summary,
        assessments,
      },
    });
  } catch (error) {
    console.error("FINANCE PENDING ASSESSMENTS ERROR:", error);

    const isKnownError =
      Number.isInteger(error.status) &&
      error.status >= 400 &&
      error.status < 500;

    return res.status(isKnownError ? error.status : 500).json({
      success: false,

      code: isKnownError
        ? error.code
        : "FINANCE_PENDING_ASSESSMENTS_LOAD_FAILED",

      message: isKnownError
        ? error.message
        : "Failed to retrieve pending assessment requests.",
    });
  }
});

// ============================================================
// COMPLETE MANUAL ASSESSMENT
//
// PATCH /api/finance/ticket-assessments/:assessmentId/complete
// ============================================================

router.patch("/:assessmentId/complete", async (req, res) => {
  try {
    // Verify Finance authorization
    if (!req.user || req.user.role_name !== "Finance") {
      throw ticketAssessmentError(
        403,
        "FINANCE_ACCESS_REQUIRED",
        "Finance access is required.",
      );
    }

    const assessmentId = validateAssessmentId(
      req.params.assessmentId,
      "INVALID_ASSESSMENT_ID",
      "A valid assessment ID is required.",
    );

    // Validate request body
    const body = req.body;

    if (!body || typeof body !== "object" || Array.isArray(body)) {
      throw ticketAssessmentError(
        400,
        "INVALID_ASSESSMENT_REQUEST",
        "A valid assessment request is required.",
      );
    }

    // Only the assessment amount may be supplied
    const allowedFields = new Set(["assessed_amount"]);

    const unsupportedFields = Object.keys(body).filter(
      (field) => !allowedFields.has(field),
    );

    if (unsupportedFields.length > 0) {
      return res.status(400).json({
        success: false,

        code: "UNSUPPORTED_ASSESSMENT_FIELDS",

        message: "Only the assessment amount may be supplied.",

        unsupported_fields: unsupportedFields,
      });
    }

    // Complete assessment using authenticated officer
    const assessment = await completeManualTicketAssessment({
      assessmentId,

      authenticatedUser: req.user,

      requestedAmount: body.assessed_amount,

      resolveFinanceOfficer,
    });

    return res.status(200).json({
      success: true,

      code: "FINANCE_MANUAL_ASSESSMENT_COMPLETED",

      message: "Manual assessment completed successfully.",

      data: {
        assessment,
      },
    });
  } catch (error) {
    console.error("FINANCE MANUAL ASSESSMENT ERROR:", error);

    const isKnownError =
      Number.isInteger(error.status) &&
      error.status >= 400 &&
      error.status < 500;

    return res.status(isKnownError ? error.status : 500).json({
      success: false,

      code: isKnownError ? error.code : "FINANCE_MANUAL_ASSESSMENT_FAILED",

      message: isKnownError
        ? error.message
        : "Failed to complete the manual assessment.",
    });
  }
});

// ============================================================
// FINANCE ASSESSMENT HISTORY AND DETAILS
// ============================================================

router.get(["/history", "/history/:assessmentId"], async (req, res) => {
  try {
    // 1. Verify Finance authorization
    if (!req.user || req.user.role_name !== "Finance") {
      throw ticketAssessmentError(
        403,
        "FINANCE_ACCESS_REQUIRED",
        "Finance access is required.",
      );
    }

    validateAssessmentId(
      req.user.user_id,
      "INVALID_AUTHENTICATED_USER",
      "Authenticated user ID is invalid.",
    );

    const assessmentId =
      req.params.assessmentId === undefined
        ? null
        : validateAssessmentId(
            req.params.assessmentId,
            "INVALID_ASSESSMENT_ID",
            "A valid assessment ID is required.",
          );

    // 2. Retrieve assessment history
    const [rows] = await db.execute(
      `
          SELECT
            fta.assessment_id,
            fta.ticket_id,

            ft.ticket_number,
            ft.student_id,
            ft.transaction_type_id,
            ft.document_request_id,
            ft.source_type,

            ftt.transaction_code,
            ftt.transaction_name,
            ftt.workflow_type,

            fta.student_name_snapshot,
            fta.student_number_snapshot,
            fta.program_year_section_snapshot,
            fta.last_attendance_at_ptc,

            fta.payment_category,
            fta.payment_description,

            fta.assessed_amount,
            fta.assessment_method,
            fta.assessed_by,
            fta.assessed_at,

            fta.officer_name_snapshot,
            fta.officer_position_snapshot,

            ft.amount_due,
            ft.amount_paid,
            ft.payment_status,
            ft.payment_method,
            ft.receipt_number,
            ft.paid_by,
            ft.paid_at,
            ft.registrar_status,

            sdr.request_number,
            sdr.document_type,
            sdr.enrollment_id,
            sdr.purpose,
            sdr.copies,
            sdr.cancelled_at AS document_cancelled_at,

            ay.academic_year,
            sem.semester_name,

            fta.created_at,
            fta.updated_at

          FROM finance_ticket_assessments fta

          INNER JOIN finance_tickets ft
            ON ft.ticket_id = fta.ticket_id

          INNER JOIN finance_transaction_types ftt
            ON ftt.transaction_type_id =
               ft.transaction_type_id

          LEFT JOIN student_document_requests sdr
            ON sdr.request_id = ft.document_request_id

          LEFT JOIN enrollments e
            ON e.enrollment_id = sdr.enrollment_id

          LEFT JOIN academic_years ay
            ON ay.academic_year_id = e.academic_year_id

          LEFT JOIN semesters sem
            ON sem.semester_id = e.semester_id

          WHERE (
            ? IS NULL
            OR fta.assessment_id = ?
          )

          ORDER BY
            fta.created_at DESC,
            fta.assessment_id DESC
        `,
      [assessmentId, assessmentId],
    );

    // 3. Normalize assessment history
    const assessments = rows.map((row) => {
      const assessedAmount =
        row.assessed_amount === null ? null : Number(row.assessed_amount);

      const amountDue = row.amount_due === null ? null : Number(row.amount_due);

      const amountPaid = Number(row.amount_paid);

      const validOfficer =
        Boolean(String(row.officer_name_snapshot ?? "").trim()) &&
        Boolean(String(row.officer_position_snapshot ?? "").trim());

      const validMethod =
        (row.assessment_method === "AUTOMATIC" && row.assessed_by === null) ||
        (row.assessment_method === "MANUAL" && Number(row.assessed_by) > 0);

      const assessmentCompleted =
        validMethod &&
        validOfficer &&
        Boolean(row.assessed_at) &&
        assessedAmount !== null &&
        Number.isFinite(assessedAmount) &&
        assessedAmount > 0;

      const assessmentPending =
        row.assessment_method === null &&
        row.assessed_amount === null &&
        row.assessed_by === null &&
        row.assessed_at === null &&
        row.officer_name_snapshot === null &&
        row.officer_position_snapshot === null;

      const amountSynchronized =
        assessmentCompleted &&
        amountDue !== null &&
        Number.isFinite(amountDue) &&
        Math.round(assessedAmount * 100) === Math.round(amountDue * 100);

      // 4. Determine assessment status
      let assessmentStatus;

      if (row.payment_status === "Cancelled") {
        assessmentStatus = "CANCELLED";
      } else if (row.payment_status === "Refunded") {
        assessmentStatus = "REFUNDED";
      } else if (row.payment_status === "Paid") {
        assessmentStatus = "PAID";
      } else if (assessmentCompleted) {
        assessmentStatus = "ASSESSED";
      } else if (assessmentPending) {
        assessmentStatus = "PENDING_ASSESSMENT";
      } else {
        assessmentStatus = "ASSESSMENT_INCONSISTENT";
      }

      const transactionClosed =
        ["Cancelled", "Rejected", "Done"].includes(row.registrar_status) ||
        row.document_cancelled_at !== null;

      const canProceedToPayment =
        assessmentCompleted &&
        amountSynchronized &&
        row.payment_status === "Pending Payment" &&
        amountPaid === 0 &&
        row.receipt_number === null &&
        row.paid_by === null &&
        row.paid_at === null &&
        !transactionClosed;

      const canViewAssessmentSlip =
        assessmentCompleted &&
        amountSynchronized &&
        ["Pending Payment", "Paid"].includes(row.payment_status) &&
        !["Cancelled", "Rejected"].includes(row.registrar_status) &&
        row.document_cancelled_at === null;

      return {
        assessment_id: Number(row.assessment_id),

        ticket_id: Number(row.ticket_id),

        ticket_number: row.ticket_number,

        student_id: Number(row.student_id),

        student_name: row.student_name_snapshot,

        student_number: row.student_number_snapshot,

        program_year_section: row.program_year_section_snapshot,

        last_attendance_at_ptc: row.last_attendance_at_ptc,

        transaction_type_id: Number(row.transaction_type_id),

        transaction_code: row.transaction_code,

        transaction_name: row.transaction_name,

        workflow_type: row.workflow_type,

        source_type: row.source_type,

        payment_category: row.payment_category,

        payment_description: row.payment_description,

        assessment_status: assessmentStatus,

        assessment_method: row.assessment_method,

        assessed_amount: assessedAmount,

        assessed_by: row.assessed_by === null ? null : Number(row.assessed_by),

        assessed_at: row.assessed_at,

        officer_name: row.officer_name_snapshot,

        officer_position: row.officer_position_snapshot,

        amount_due: amountDue,

        amount_paid: amountPaid,

        payment_status: row.payment_status,

        payment_method: row.payment_method,

        receipt_number: row.receipt_number,

        paid_by: row.paid_by === null ? null : Number(row.paid_by),

        paid_at: row.paid_at,

        registrar_status: row.registrar_status,

        assessment_completed: assessmentCompleted,

        amount_synchronized: amountSynchronized,

        can_proceed_to_payment: canProceedToPayment,

        can_view_assessment_slip: canViewAssessmentSlip,

        can_print_assessment_slip: canViewAssessmentSlip,

        document_request:
          row.document_request_id === null
            ? null
            : {
                request_id: Number(row.document_request_id),

                request_number: row.request_number,

                document_type: row.document_type,

                enrollment_id:
                  row.enrollment_id === null ? null : Number(row.enrollment_id),

                academic_year: row.academic_year ?? null,

                semester_name: row.semester_name ?? null,

                purpose: row.purpose ?? null,

                copies: Number(row.copies ?? 1),

                cancelled_at: row.document_cancelled_at,
              },

        created_at: row.created_at,

        updated_at: row.updated_at,
      };
    });

    // 5. Return individual assessment details
    if (assessmentId !== null) {
      const assessment = assessments[0];

      if (!assessment) {
        return res.status(404).json({
          success: false,

          code: "FINANCE_ASSESSMENT_NOT_FOUND",

          message: "The requested assessment was not found.",
        });
      }

      const assessmentSlip = assessment.can_view_assessment_slip
        ? {
            assessment_id: assessment.assessment_id,

            ticket_number: assessment.ticket_number,

            student_name: assessment.student_name,

            student_number: assessment.student_number,

            program_year_section: assessment.program_year_section,

            last_attendance_at_ptc: assessment.last_attendance_at_ptc,

            payment_category: assessment.payment_category,

            payment_description: assessment.payment_description,

            assessed_amount: assessment.assessed_amount,

            assessment_method: assessment.assessment_method,

            assessed_at: assessment.assessed_at,

            officer_name: assessment.officer_name,

            officer_position: assessment.officer_position,

            document_request: assessment.document_request,
          }
        : null;

      return res.status(200).json({
        success: true,

        code: "FINANCE_ASSESSMENT_RETRIEVED",

        message: "Assessment details retrieved successfully.",

        data: {
          assessment,

          assessment_slip: assessmentSlip,

          permissions: {
            can_proceed_to_payment: assessment.can_proceed_to_payment,

            can_view_assessment_slip: assessment.can_view_assessment_slip,

            can_print_assessment_slip: assessment.can_print_assessment_slip,
          },
        },
      });
    }

    // 6. Build history summary
    const countStatus = (status) =>
      assessments.filter((item) => item.assessment_status === status).length;

    const summary = {
      total: assessments.length,

      pending_assessment: countStatus("PENDING_ASSESSMENT"),

      assessed: countStatus("ASSESSED"),

      paid: countStatus("PAID"),

      cancelled: countStatus("CANCELLED"),

      refunded: countStatus("REFUNDED"),

      inconsistent: countStatus("ASSESSMENT_INCONSISTENT"),

      automatic_assessments: assessments.filter(
        (item) => item.assessment_method === "AUTOMATIC",
      ).length,

      manual_assessments: assessments.filter(
        (item) => item.assessment_method === "MANUAL",
      ).length,
    };

    // 7. Return assessment history
    return res.status(200).json({
      success: true,

      code: "FINANCE_ASSESSMENT_HISTORY_RETRIEVED",

      message: "Assessment history retrieved successfully.",

      data: {
        summary,
        assessments,
      },
    });
  } catch (error) {
    console.error("FINANCE ASSESSMENT HISTORY ERROR:", error);

    const isKnownError =
      Number.isInteger(error.status) &&
      error.status >= 400 &&
      error.status < 500;

    return res.status(isKnownError ? error.status : 500).json({
      success: false,

      code: isKnownError
        ? error.code
        : "FINANCE_ASSESSMENT_HISTORY_LOAD_FAILED",

      message: isKnownError
        ? error.message
        : "Failed to retrieve assessment history.",
    });
  }
});
export default router;
