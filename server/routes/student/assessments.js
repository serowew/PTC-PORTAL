import express from "express";
import db from "../../db.js";

import {
  ticketAssessmentError,
  validateAssessmentId,
  validateLastAttendance,
  resolveAssessmentMethod,
  resolvePaymentDescription,
  getAssessmentTransactionType,
  getStudentAssessmentSnapshot,
  createStudentTicketAssessment,
} from "../../services/ticketAssessment.service.js";

const router = express.Router();

// ============================================================
// GET STUDENT ASSESSMENT TRANSACTION TYPES
//
// GET /api/student/assessments/transaction-types
// ============================================================

router.get("/transaction-types", async (req, res) => {
  try {
    // 1. Verify student authorization
    if (!req.user || req.user.role_name !== "Student") {
      return res.status(403).json({
        success: false,
        code: "STUDENT_ACCESS_REQUIRED",
        message: "Student access is required.",
      });
    }

    validateAssessmentId(
      req.user.user_id,
      "INVALID_AUTHENTICATED_USER",
      "Authenticated user ID is invalid.",
    );

    // 2. Retrieve available transaction types
    const [rows] = await db.execute(
      `
        SELECT
          transaction_type_id,
          transaction_code,
          transaction_name,
          assessment_category,
          description,
          workflow_type,
          requires_grade_reference,
          default_amount,
          allow_amount_override,
          auto_assess_enabled

        FROM finance_transaction_types

        WHERE is_active = 1
          AND allow_student_request = 1
          AND assessment_category IS NOT NULL
          AND requires_grade_reference = 0
          AND workflow_type IN (
            'FINANCE_ONLY',
            'DOCUMENT_REQUEST'
          )

        ORDER BY
          CASE
            WHEN transaction_code = 'OTHERS' THEN 1
            ELSE 0
          END,
          transaction_name ASC
      `,
    );

    // 3. Build the student transaction catalog
    const transactionTypes = [];

    for (const row of rows) {
      let assessment;

      try {
        assessment = resolveAssessmentMethod(row);
      } catch (error) {
        // Hide incorrectly configured transaction types
        if (error.status !== 409) {
          throw error;
        }

        console.warn(
          "[Student Assessment Catalog]",
          row.transaction_code,
          error.code,
        );

        continue;
      }

      const isAutomatic = assessment.assessment_method === "AUTOMATIC";

      transactionTypes.push({
        transaction_type_id: Number(row.transaction_type_id),

        transaction_code: row.transaction_code,

        transaction_name: row.transaction_name,

        assessment_category: row.assessment_category,

        description: row.description,

        workflow_type: row.workflow_type,

        assessment_method: assessment.assessment_method,

        default_amount:
          row.default_amount === null ? null : Number(row.default_amount),

        assessed_amount: isAutomatic
          ? Number(assessment.assessed_amount)
          : null,

        requires_custom_description: row.transaction_code === "OTHERS",

        requires_last_attendance: true,

        requires_finance_review: !isAutomatic,

        is_document_request: row.workflow_type === "DOCUMENT_REQUEST",
      });
    }

    // 4. Return the authorized transaction catalog
    return res.status(200).json({
      success: true,
      code: "ASSESSMENT_TRANSACTION_TYPES_RETRIEVED",
      message: "Available assessment transaction types retrieved successfully.",

      data: {
        total: transactionTypes.length,

        automatic_count: transactionTypes.filter(
          (item) => item.assessment_method === "AUTOMATIC",
        ).length,

        manual_count: transactionTypes.filter(
          (item) => item.assessment_method === "MANUAL",
        ).length,

        transaction_types: transactionTypes,
      },
    });
  } catch (error) {
    console.error("Student assessment transaction catalog error:", error);

    const isKnownError =
      Number.isInteger(error.status) &&
      error.status >= 400 &&
      error.status < 500;

    return res.status(isKnownError ? error.status : 500).json({
      success: false,

      code: isKnownError
        ? error.code
        : "ASSESSMENT_TRANSACTION_TYPES_LOAD_FAILED",

      message: isKnownError
        ? error.message
        : "Failed to retrieve assessment transaction types.",
    });
  }
});

// ============================================================
// SUBMIT STUDENT ASSESSMENT REQUEST
//
// POST /api/student/assessments
// ============================================================

router.post("/", async (req, res) => {
  let connection = null;
  let transactionActive = false;

  try {
    // 1. Validate authenticated student
    if (!req.user || req.user.role_name !== "Student") {
      throw ticketAssessmentError(
        403,
        "STUDENT_ACCESS_REQUIRED",
        "Student access is required.",
      );
    }

    const userId = validateAssessmentId(
      req.user.user_id,
      "INVALID_AUTHENTICATED_USER",
      "Authenticated user ID is invalid.",
    );

    // 2. Validate request body
    const body = req.body;

    if (!body || typeof body !== "object" || Array.isArray(body)) {
      throw ticketAssessmentError(
        400,
        "INVALID_ASSESSMENT_REQUEST",
        "A valid assessment request is required.",
      );
    }

    const allowedFields = new Set([
      "transaction_type_id",
      "last_attendance_at_ptc",
      "payment_description",
    ]);

    const unexpectedFields = Object.keys(body).filter(
      (key) => !allowedFields.has(key),
    );

    if (unexpectedFields.length > 0) {
      throw ticketAssessmentError(
        400,
        "UNSUPPORTED_ASSESSMENT_FIELDS",
        "The request contains unsupported fields.",
      );
    }

    const transactionTypeId = validateAssessmentId(
      body.transaction_type_id,
      "INVALID_TRANSACTION_TYPE_ID",
      "A valid transaction type is required.",
    );

    const lastAttendance = validateLastAttendance(body.last_attendance_at_ptc);

    // 3. Begin database transaction
    connection = await db.getConnection();

    await connection.beginTransaction();

    transactionActive = true;

    // 4. Retrieve authenticated student
    const student = await getStudentAssessmentSnapshot({
      authenticatedUser: req.user,
      executor: connection,
    });

    // 5. Retrieve and lock transaction configuration
    const transactionType = await getAssessmentTransactionType({
      transactionTypeId,
      requester: "STUDENT",
      executor: connection,
      lockForWrite: true,
    });

    // Document requests will be integrated separately
    if (transactionType.workflow_type === "DOCUMENT_REQUEST") {
      throw ticketAssessmentError(
        409,
        "DOCUMENT_ASSESSMENT_REQUIRED",
        "This transaction requires a document assessment request.",
      );
    }

    // Protect existing grade-related workflows
    if (
      transactionType.workflow_type !== "FINANCE_ONLY" ||
      Number(transactionType.requires_grade_reference) !== 0
    ) {
      throw ticketAssessmentError(
        409,
        "ASSESSMENT_WORKFLOW_NOT_SUPPORTED",
        "This transaction requires a separate workflow.",
      );
    }

    // 6. Validate payment description
    const paymentDescription = resolvePaymentDescription(
      transactionType,
      body.payment_description,
    );

    // 7. Create Finance ticket
    const [ticketResult] = await connection.execute(
      `
        INSERT INTO finance_tickets (
          ticket_number,
          student_id,
          transaction_type_id,
          document_request_id,
          grade_id,
          source_type,
          amount_due,
          amount_paid,
          payment_status,
          registrar_status,
          created_by
        )
        VALUES (
          CONCAT('TMP-', UUID()),
          ?,
          ?,
          NULL,
          NULL,
          'STUDENT_REQUEST',
          NULL,
          0.00,
          'Pending Payment',
          'Pending',
          ?
        )
      `,
      [student.student_id, transactionTypeId, userId],
    );

    const ticketId = Number(ticketResult.insertId);

    // 8. Generate official ticket number
    const year = new Date().getFullYear();

    const transactionCode = String(transactionType.transaction_code).slice(
      0,
      24,
    );

    const ticketNumber = `FIN-${transactionCode}-${year}-${String(
      ticketId,
    ).padStart(6, "0")}`;

    await connection.execute(
      `
        UPDATE finance_tickets
        SET ticket_number = ?
        WHERE ticket_id = ?
      `,
      [ticketNumber, ticketId],
    );

    // 9. Create associated assessment
    const assessment = await createStudentTicketAssessment({
      connection,
      ticketId,
      authenticatedUser: req.user,
      lastAttendance,
      customDescription: paymentDescription,

      automaticOfficer: {
        name: process.env.TICKET_ASSESSMENT_OFFICER_NAME,
        position: process.env.TICKET_ASSESSMENT_OFFICER_POSITION,
      },
    });

    // 10. Commit ticket and assessment together
    await connection.commit();

    transactionActive = false;

    // 11. Return successful assessment request
    return res.status(201).json({
      success: true,

      code: "STUDENT_ASSESSMENT_CREATED",

      message:
        assessment.assessment_status === "ASSESSED"
          ? "Your assessment has been generated successfully."
          : "Your assessment request has been submitted for Finance review.",

      data: {
        ...assessment,

        ticket_number: ticketNumber,

        source_type: "STUDENT_REQUEST",

        workflow_type: transactionType.workflow_type,

        registrar_status: "Pending",

        document_request_id: null,
      },
    });
  } catch (error) {
    // Roll back both ticket and assessment
    if (connection && transactionActive) {
      try {
        await connection.rollback();

        transactionActive = false;
      } catch (rollbackError) {
        console.error("Student assessment rollback failed:", rollbackError);

        connection.destroy();
        connection = null;
      }
    }

    console.error("Student assessment submission error:", error);

    const isKnownError =
      Number.isInteger(error.status) &&
      error.status >= 400 &&
      error.status < 500;

    return res.status(isKnownError ? error.status : 500).json({
      success: false,

      code: isKnownError ? error.code : "STUDENT_ASSESSMENT_CREATION_FAILED",

      message: isKnownError
        ? error.message
        : "Failed to submit the assessment request.",
    });
  } finally {
    if (connection) {
      connection.release();
    }
  }
});

// ============================================================
// GET STUDENT ASSESSMENT HISTORY
//
// GET /api/student/assessments
// ============================================================

router.get(["/", "/:assessmentId"], async (req, res) => {
  try {
    // 1. Verify student authorization
    if (!req.user || req.user.role_name !== "Student") {
      throw ticketAssessmentError(
        403,
        "STUDENT_ACCESS_REQUIRED",
        "Student access is required.",
      );
    }

    // 2. Resolve authenticated student
    const student = await getStudentAssessmentSnapshot({
      authenticatedUser: req.user,
      executor: db,
    });

    // Validate optional assessment ID
    const assessmentId =
      req.params.assessmentId === undefined
        ? null
        : validateAssessmentId(
            req.params.assessmentId,
            "INVALID_ASSESSMENT_ID",
            "A valid assessment ID is required.",
          );

    // 3. Retrieve student-owned assessment records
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

          fta.last_attendance_at_ptc,

          fta.student_name_snapshot,
          fta.student_number_snapshot,
          fta.program_year_section_snapshot,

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
          ft.paid_at,

          ft.registrar_status,

          sdr.request_number,
          sdr.document_type,
          sdr.enrollment_id,
          sdr.purpose,
          sdr.copies,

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

     WHERE ft.student_id = ?
  AND (
    ? IS NULL
    OR fta.assessment_id = ?
  )

ORDER BY
  fta.created_at DESC,
  fta.assessment_id DESC
      `,
      [student.student_id, assessmentId, assessmentId],
    );

    // 4. Normalize assessment records
    const assessments = rows.map((row) => {
      const assessedAmount =
        row.assessed_amount === null ? null : Number(row.assessed_amount);

      const amountDue = row.amount_due === null ? null : Number(row.amount_due);

      const amountPaid = Number(row.amount_paid ?? 0);

      const isAssessmentCompleted =
        ["AUTOMATIC", "MANUAL"].includes(row.assessment_method) &&
        assessedAmount !== null &&
        Number.isFinite(assessedAmount) &&
        assessedAmount > 0 &&
        Boolean(row.assessed_at) &&
        Boolean(row.officer_name_snapshot?.trim()) &&
        Boolean(row.officer_position_snapshot?.trim()) &&
        ((row.assessment_method === "AUTOMATIC" && row.assessed_by === null) ||
          (row.assessment_method === "MANUAL" && row.assessed_by !== null));

      const amountMatches =
        assessedAmount !== null &&
        amountDue !== null &&
        Math.round(assessedAmount * 100) === Math.round(amountDue * 100);

      // Determine assessment lifecycle status
      let assessmentStatus;

      if (row.payment_status === "Cancelled") {
        assessmentStatus = "CANCELLED";
      } else if (row.payment_status === "Refunded") {
        assessmentStatus = "REFUNDED";
      } else if (row.payment_status === "Paid") {
        assessmentStatus = "PAID";
      } else if (isAssessmentCompleted) {
        assessmentStatus = "ASSESSED";
      } else {
        assessmentStatus = "PENDING_ASSESSMENT";
      }

      const canProceedToPayment =
        isAssessmentCompleted &&
        amountMatches &&
        row.payment_status === "Pending Payment";

      const canViewAssessmentSlip =
        isAssessmentCompleted &&
        amountMatches &&
        ["Pending Payment", "Paid"].includes(row.payment_status);

      const outstandingAmount =
        amountDue === null
          ? null
          : Math.max(0, Math.round((amountDue - amountPaid) * 100) / 100);

      return {
        assessment_id: Number(row.assessment_id),

        ticket_id: Number(row.ticket_id),

        ticket_number: row.ticket_number,

        transaction_type_id: Number(row.transaction_type_id),

        transaction_code: row.transaction_code,

        transaction_name: row.transaction_name,

        workflow_type: row.workflow_type,

        source_type: row.source_type,

        student_name: row.student_name_snapshot,

        student_number: row.student_number_snapshot,

        program_year_section: row.program_year_section_snapshot,

        last_attendance_at_ptc: row.last_attendance_at_ptc,

        payment_category: row.payment_category,

        payment_description: row.payment_description,

        assessment_status: assessmentStatus,

        assessment_method: row.assessment_method,

        assessment_completed: isAssessmentCompleted,

        assessed_amount: assessedAmount,

        assessed_at: row.assessed_at ?? null,

        officer_name: row.officer_name_snapshot ?? null,

        officer_position: row.officer_position_snapshot ?? null,

        amount_due: amountDue,

        amount_paid: amountPaid,

        outstanding_amount: outstandingAmount,

        payment_status: row.payment_status,

        payment_method: row.payment_method ?? null,

        receipt_number: row.receipt_number ?? null,

        paid_at: row.paid_at ?? null,

        registrar_status: row.registrar_status,

        document_request:
          row.document_request_id !== null
            ? {
                request_id: Number(row.document_request_id),

                request_number: row.request_number,

                document_type: row.document_type,

                enrollment_id:
                  row.enrollment_id === null ? null : Number(row.enrollment_id),

                purpose: row.purpose ?? null,

                copies: Number(row.copies ?? 1),
              }
            : null,

        can_proceed_to_payment: canProceedToPayment,

        can_view_assessment_slip: canViewAssessmentSlip,

        created_at: row.created_at,

        updated_at: row.updated_at,
      };
    });

    // ========================================================
    // RETURN INDIVIDUAL ASSESSMENT DETAILS
    // ========================================================

    if (assessmentId !== null) {
      const assessment = assessments[0];

      if (!assessment) {
        return res.status(404).json({
          success: false,

          code: "ASSESSMENT_NOT_FOUND",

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

            payment_status: assessment.payment_status,

            document_request: assessment.document_request,
          }
        : null;

      return res.status(200).json({
        success: true,

        code: "STUDENT_ASSESSMENT_RETRIEVED",

        message: "Assessment details retrieved successfully.",

        data: {
          assessment,

          assessment_slip: assessmentSlip,

          permissions: {
            can_proceed_to_payment: assessment.can_proceed_to_payment,

            can_view_assessment_slip: assessment.can_view_assessment_slip,

            can_print_assessment_slip: assessment.can_view_assessment_slip,
          },
        },
      });
    }

    // 5. Build assessment summary
    const summary = {
      total: assessments.length,

      pending_assessment: assessments.filter(
        (item) => item.assessment_status === "PENDING_ASSESSMENT",
      ).length,

      assessed: assessments.filter(
        (item) => item.assessment_status === "ASSESSED",
      ).length,

      paid: assessments.filter((item) => item.assessment_status === "PAID")
        .length,

      cancelled: assessments.filter(
        (item) => item.assessment_status === "CANCELLED",
      ).length,

      refunded: assessments.filter(
        (item) => item.assessment_status === "REFUNDED",
      ).length,
    };

    // 6. Return assessment history
    return res.status(200).json({
      success: true,

      code: "STUDENT_ASSESSMENTS_RETRIEVED",

      message: "Assessment history retrieved successfully.",

      data: {
        summary,
        assessments,
      },
    });
  } catch (error) {
    console.error("Student assessment history error:", error);

    const isKnownError =
      Number.isInteger(error.status) &&
      error.status >= 400 &&
      error.status < 500;

    return res.status(isKnownError ? error.status : 500).json({
      success: false,

      code: isKnownError ? error.code : "STUDENT_ASSESSMENTS_LOAD_FAILED",

      message: isKnownError
        ? error.message
        : "Failed to retrieve assessment history.",
    });
  }
});
export default router;
