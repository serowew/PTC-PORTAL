import express from "express";
import db from "../db.js";

import { ticketAssessmentError } from "../services/ticketAssessment.service.js";

const router = express.Router();

const role = (req, res, expected) => {
  if (req.user?.role_name !== expected) {
    res.status(403).json({
      success: false,
      code: `${expected.toUpperCase()}_ACCESS_REQUIRED`,
      message: `${expected} access is required.`,
    });
    return false;
  }
  return true;
};

const paymentIntegrityFields = `
  ft.registrar_status,
  ft.paid_by,
  ftt.workflow_type,

  fta.assessment_id,
  fta.assessed_amount,
  fta.assessment_method,
  fta.assessed_by,
  fta.assessed_at,
  fta.officer_name_snapshot,
  fta.officer_position_snapshot
`;

const selectSql = `
  SELECT
    mv.verification_id,
    mv.ticket_id,
    mv.student_id,
    mv.verification_status,
    mv.verified_by,
    mv.verified_at,
    mv.verification_remarks,
    mv.created_at,
    mv.updated_at,

    ft.ticket_number,
    ft.amount_due,
    ft.amount_paid,
    ft.payment_status,
    ft.payment_method,
    ft.receipt_number,
    ft.paid_at,

    s.student_number,

    TRIM(
      CONCAT_WS(
        ' ',
        s.first_name,
        NULLIF(s.middle_name, ''),
        s.last_name
      )
    ) AS student_name,

    ftt.transaction_code,
    ftt.transaction_name,

    ${paymentIntegrityFields}

  FROM manual_payment_verifications mv

  INNER JOIN finance_tickets ft
    ON ft.ticket_id = mv.ticket_id
    AND ft.student_id = mv.student_id

  INNER JOIN students s
    ON s.student_id = mv.student_id

  INNER JOIN finance_transaction_types ftt
    ON ftt.transaction_type_id =
       ft.transaction_type_id

  LEFT JOIN finance_ticket_assessments fta
    ON fta.ticket_id = ft.ticket_id
`;

function getManualVerificationBlock(row) {
  if (row.workflow_type !== "FINANCE_ONLY") {
    return {
      code: "INVALID_MANUAL_VERIFICATION_WORKFLOW",
      message: "This transaction uses a separate verification workflow.",
    };
  }

  if (row.payment_status !== "Paid") {
    return {
      code: "PAYMENT_NOT_PAID",
      message: "Only paid manual transactions can be verified.",
    };
  }

  if (["Cancelled", "Rejected"].includes(row.registrar_status)) {
    return {
      code: "MANUAL_TRANSACTION_CLOSED",
      message: "This transaction is no longer eligible for verification.",
    };
  }

  if (row.assessment_id == null) {
    return {
      code: "ASSESSMENT_RECORD_REQUIRED",
      message: "This transaction requires Finance assessment verification.",
    };
  }

  const assessedAmount = Number(row.assessed_amount);

  const amountDue = Number(row.amount_due);

  const amountPaid = Number(row.amount_paid);

  const assessmentCompleted =
    row.assessment_method === "MANUAL" &&
    Number.isInteger(Number(row.assessed_by)) &&
    Number(row.assessed_by) > 0 &&
    Number.isFinite(assessedAmount) &&
    assessedAmount > 0 &&
    Boolean(row.assessed_at) &&
    Boolean(row.officer_name_snapshot?.trim()) &&
    Boolean(row.officer_position_snapshot?.trim());

  if (!assessmentCompleted) {
    return {
      code: "ASSESSMENT_NOT_COMPLETED",
      message: "The manual assessment is incomplete or invalid.",
    };
  }

  if (
    !Number.isFinite(amountDue) ||
    amountDue <= 0 ||
    Math.round(assessedAmount * 100) !== Math.round(amountDue * 100)
  ) {
    return {
      code: "ASSESSMENT_AMOUNT_MISMATCH",
      message: "The ticket amount does not match the completed assessment.",
    };
  }

  if (
    !Number.isFinite(amountPaid) ||
    Math.round(amountPaid * 100) !== Math.round(amountDue * 100) ||
    !row.receipt_number?.trim() ||
    !["Cash", "GCash", "Bank", "Online"].includes(row.payment_method) ||
    !Number.isInteger(Number(row.paid_by)) ||
    Number(row.paid_by) <= 0 ||
    !row.paid_at
  ) {
    return {
      code: "MANUAL_PAYMENT_INCONSISTENT",
      message: "The recorded payment requires Finance review.",
    };
  }

  return null;
}
function map(row) {
  const blocking = getManualVerificationBlock(row);

  return {
    verification_id: Number(row.verification_id),
    ticket_id: Number(row.ticket_id),
    ticket_number: row.ticket_number,
    student: {
      student_id: Number(row.student_id),
      student_number: row.student_number,
      student_name: row.student_name,
    },
    transaction: {
      transaction_code: row.transaction_code,
      transaction_name: row.transaction_name,
    },
    amount_due: row.amount_due == null ? null : Number(row.amount_due),
    amount_paid: Number(row.amount_paid || 0),
    payment_status: row.payment_status,
    assessment_id: row.assessment_id == null ? null : Number(row.assessment_id),

    assessment_method: row.assessment_method || null,

    assessed_amount:
      row.assessed_amount == null ? null : Number(row.assessed_amount),

    verification_validation: {
      blocking_code: blocking?.code ?? null,

      blocking_message: blocking?.message ?? null,
    },

    permissions: {
      can_verify: row.verification_status === "Pending" && blocking === null,
    },
    payment_method: row.payment_method,
    receipt_number: row.receipt_number,
    paid_at: row.paid_at,
    verification_status: row.verification_status,
    verification_remarks: row.verification_remarks,
    verified_by: row.verified_by == null ? null : Number(row.verified_by),
    verified_at: row.verified_at,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}
router.post("/", async (req, res) => {
  if (!role(req, res, "Finance")) return;

  const ticketNumber = String(
    req.body?.ticket_number ?? req.body?.ticketNumber ?? "",
  )
    .trim()
    .toUpperCase();

  if (!ticketNumber) {
    return res.status(400).json({
      success: false,
      code: "TICKET_NUMBER_REQUIRED",
      message: "Ticket number is required.",
    });
  }

  let connection;
  let transactionActive = false;

  try {
    connection = await db.getConnection();

    await connection.beginTransaction();

    transactionActive = true;

    // Lock the ticket before registering verification
    const [tickets] = await connection.execute(
      `
        SELECT
          ft.ticket_id,
          ft.student_id,
          ft.ticket_number,
          ft.source_type,
          ft.document_request_id,
          ft.amount_due,
          ft.amount_paid,
          ft.payment_status,
          ft.payment_method,
          ft.receipt_number,
          ft.paid_at,

          ${paymentIntegrityFields}

        FROM finance_tickets ft

        INNER JOIN finance_transaction_types ftt
          ON ftt.transaction_type_id =
             ft.transaction_type_id

        LEFT JOIN finance_ticket_assessments fta
          ON fta.ticket_id = ft.ticket_id

        WHERE ft.ticket_number = ?

        LIMIT 1

        FOR UPDATE
      `,
      [ticketNumber],
    );

    if (!tickets.length) {
      throw ticketAssessmentError(
        404,
        "FINANCE_TICKET_NOT_FOUND",
        "Finance ticket was not found.",
      );
    }

    const ticket = tickets[0];

    // Preserve Finance-manual workflow restriction
    if (
      ticket.source_type !== "FINANCE_MANUAL" ||
      ticket.document_request_id !== null
    ) {
      throw ticketAssessmentError(
        409,
        "MANUAL_TICKET_REQUIRED",
        "Only manual Finance tickets can be registered for verification.",
      );
    }

    if (ticket.payment_status !== "Paid") {
      throw ticketAssessmentError(
        409,
        "MANUAL_PAYMENT_NOT_PAID",
        "Only paid manual transactions can be registered for Registrar verification.",
      );
    }

    // Validate completed assessment and payment
    const blocking = getManualVerificationBlock(ticket);

    if (blocking) {
      throw ticketAssessmentError(409, blocking.code, blocking.message);
    }

    // Prevent duplicate verification registration
    const [existing] = await connection.execute(
      `
        SELECT
          verification_id,
          student_id

        FROM manual_payment_verifications

        WHERE ticket_id = ?

        LIMIT 1

        FOR UPDATE
      `,
      [ticket.ticket_id],
    );

    if (existing.length) {
      if (Number(existing[0].student_id) !== Number(ticket.student_id)) {
        throw ticketAssessmentError(
          409,
          "VERIFICATION_STUDENT_MISMATCH",
          "The existing verification record requires review.",
        );
      }

      const [existingRows] = await connection.execute(
        `
            ${selectSql}

            WHERE mv.verification_id = ?

            LIMIT 1
          `,
        [existing[0].verification_id],
      );

      if (!existingRows.length) {
        throw ticketAssessmentError(
          409,
          "VERIFICATION_RECORD_NOT_SAVED",
          "The existing verification record could not be retrieved.",
        );
      }

      await connection.commit();

      transactionActive = false;

      return res.status(200).json({
        success: true,

        code: "MANUAL_PAYMENT_VERIFICATION_EXISTS",

        message: "This manual payment is already registered for verification.",

        verification: map(existingRows[0]),
      });
    }

    // Register verified payment for Registrar review
    const [result] = await connection.execute(
      `
        INSERT INTO manual_payment_verifications (
          ticket_id,
          student_id,
          verification_status
        )

        VALUES (?, ?, 'Pending')
      `,
      [ticket.ticket_id, ticket.student_id],
    );

    const [created] = await connection.execute(
      `
        ${selectSql}

        WHERE mv.verification_id = ?

        LIMIT 1
      `,
      [result.insertId],
    );

    if (!created.length) {
      throw ticketAssessmentError(
        500,
        "VERIFICATION_RECORD_NOT_SAVED",
        "The verification record could not be retrieved.",
      );
    }

    await connection.commit();

    transactionActive = false;

    return res.status(201).json({
      success: true,

      code: "MANUAL_PAYMENT_VERIFICATION_CREATED",

      message: "Manual payment registered for verification.",

      verification: map(created[0]),
    });
  } catch (error) {
    if (connection && transactionActive) {
      try {
        await connection.rollback();
      } catch (rollbackError) {
        console.error("MANUAL VERIFICATION ROLLBACK ERROR:", rollbackError);
        connection.destroy();
        connection = null;
      }
    }

    console.error("CREATE MANUAL PAYMENT VERIFICATION ERROR:", error);

    if (
      Number.isInteger(error.status) &&
      error.status >= 400 &&
      error.status < 500
    ) {
      return res.status(error.status).json({
        success: false,
        code: error.code,
        message: error.message,
      });
    }

    return res.status(500).json({
      success: false,

      code: "MANUAL_PAYMENT_VERIFICATION_CREATE_FAILED",

      message: "Failed to register the manual payment for verification.",
    });
  } finally {
    connection?.release();
  }
});

// ============================================================
// GET STUDENT'S MANUAL PAYMENT VERIFICATIONS
//
// GET /api/manual-payment-verifications/student
//
// Returns only manual payment verification records belonging
// to the authenticated Student.
// ============================================================

router.get("/student", async (req, res) => {
  // 1. SECURITY: Student access only
  if (!role(req, res, "Student")) {
    return;
  }

  const userId = Number(req.user?.user_id);

  if (!Number.isInteger(userId) || userId <= 0) {
    return res.status(401).json({
      success: false,
      code: "INVALID_AUTHENTICATED_USER",
      message: "Authenticated user ID is invalid.",
    });
  }

  try {
    // 2. Load verifications belonging only to this student
    const [rows] = await db.execute(
      `
        ${selectSql}

        WHERE s.user_id = ?
          AND ft.source_type = 'FINANCE_MANUAL'
          AND ft.document_request_id IS NULL

        ORDER BY
          mv.created_at DESC,
          mv.verification_id DESC
      `,
      [userId],
    );

    // 3. Return records using the existing response mapper
    return res.status(200).json({
      success: true,
      code: "STUDENT_MANUAL_PAYMENT_VERIFICATIONS_RETRIEVED",
      verifications: rows.map(map),
    });
  } catch (error) {
    console.error("GET STUDENT MANUAL PAYMENT VERIFICATIONS ERROR:", error);

    return res.status(500).json({
      success: false,
      code: "STUDENT_MANUAL_PAYMENT_VERIFICATIONS_LOAD_FAILED",
      message: "Failed to load your manual payment verification status.",
    });
  }
});

router.get("/registrar", async (req, res) => {
  if (!role(req, res, "Registrar")) return;
  const userId = Number(req.user?.user_id);

  if (!Number.isInteger(userId) || userId <= 0) {
    return res.status(401).json({
      success: false,
      code: "INVALID_AUTHENTICATED_USER",
      message: "Authenticated Registrar user is invalid.",
    });
  }
  try {
    const [rows] = await db.execute(
      `${selectSql} WHERE ft.source_type = 'FINANCE_MANUAL' AND ft.document_request_id IS NULL AND ft.payment_status = 'Paid' AND mv.verification_status = 'Pending' ORDER BY mv.created_at ASC`,
    );
    return res.json({
      success: true,
      code: "MANUAL_PAYMENT_VERIFICATIONS_RETRIEVED",
      verifications: rows.map(map),
    });
  } catch (error) {
    console.error("GET REGISTRAR MANUAL PAYMENT VERIFICATIONS ERROR:", error);
    return res.status(500).json({
      success: false,
      code: "MANUAL_PAYMENT_VERIFICATIONS_LOAD_FAILED",
      message: "Failed to load manual payments for verification.",
    });
  }
});

router.patch("/:ticketNumber/verify", async (req, res) => {
  if (!role(req, res, "Registrar")) return;

  const userId = Number(req.user?.user_id);

  if (!Number.isInteger(userId) || userId <= 0) {
    return res.status(401).json({
      success: false,
      code: "INVALID_AUTHENTICATED_USER",
      message: "Authenticated Registrar user is invalid.",
    });
  }

  const ticketNumber = String(req.params.ticketNumber || "")
    .trim()
    .toUpperCase();

  if (!ticketNumber) {
    return res.status(400).json({
      success: false,
      code: "TICKET_NUMBER_REQUIRED",
      message: "Ticket number is required.",
    });
  }

  const remarks =
    req.body?.remarks == null
      ? null
      : String(req.body.remarks).trim().slice(0, 500) || null;

  let connection;
  let transactionActive = false;

  try {
    connection = await db.getConnection();
    await connection.beginTransaction();
    transactionActive = true;

    // Lock the Finance ticket before the verification record.
    await connection.execute(
      `
        SELECT ticket_id
        FROM finance_tickets
        WHERE ticket_number = ?
        LIMIT 1
        FOR UPDATE
      `,
      [ticketNumber],
    );

    const [rows] = await connection.execute(
      `
        ${selectSql}
        WHERE ft.ticket_number = ?
          AND ft.source_type = 'FINANCE_MANUAL'
          AND ft.document_request_id IS NULL
        LIMIT 1
        FOR UPDATE
      `,
      [ticketNumber],
    );

    if (!rows.length) {
      throw ticketAssessmentError(
        404,
        "MANUAL_PAYMENT_VERIFICATION_NOT_FOUND",
        "Manual payment verification record was not found.",
      );
    }

    const item = rows[0];

    if (item.payment_status !== "Paid") {
      await connection.rollback();
      transactionActive = false;

      return res.status(409).json({
        success: false,
        code: "PAYMENT_NOT_PAID",
        message: "Only Paid manual transactions can be verified.",
        payment_status: item.payment_status,
      });
    }

    if (item.verification_status === "Verified") {
      throw ticketAssessmentError(
        409,
        "MANUAL_PAYMENT_ALREADY_VERIFIED",
        "This manual payment is already verified.",
      );
    }

    if (item.verification_status !== "Pending") {
      throw ticketAssessmentError(
        409,
        "INVALID_MANUAL_VERIFICATION_STATUS",
        "Only pending verification records can be verified.",
      );
    }

    // Revalidate the assessment and payment before any update.
    const blocking = getManualVerificationBlock(item);

    if (blocking) {
      throw ticketAssessmentError(409, blocking.code, blocking.message);
    }

    await connection.execute(
      "UPDATE manual_payment_verifications SET verification_status = 'Verified', verified_by = ?, verified_at = NOW(), verification_remarks = ? WHERE verification_id = ?",
      [userId, remarks, item.verification_id],
    );

    await connection.execute(
      "UPDATE finance_tickets SET registrar_status = 'Done', registrar_remarks = ?, registrar_processed_by = ?, registrar_started_at = COALESCE(registrar_started_at, NOW()), registrar_completed_at = NOW() WHERE ticket_id = ?",
      [remarks, userId, item.ticket_id],
    );

    await connection.commit();
    transactionActive = false;

    return res.json({
      success: true,
      code: "MANUAL_PAYMENT_VERIFIED",
      message: "Manual payment verified successfully.",
      verification: {
        ticket_number: item.ticket_number,
        verification_status: "Verified",
        registrar_status: "Done",
        verified_by: userId,
        verification_remarks: remarks,
      },
    });
  } catch (error) {
    if (connection && transactionActive) {
      try {
        await connection.rollback();
      } catch (rollbackError) {
        console.error("VERIFY MANUAL PAYMENT ROLLBACK ERROR:", rollbackError);
        connection.destroy();
        connection = null;
      }
    }

    if (
      Number.isInteger(error.status) &&
      error.status >= 400 &&
      error.status < 500
    ) {
      return res.status(error.status).json({
        success: false,
        code: error.code,
        message: error.message,
      });
    }

    console.error("VERIFY MANUAL PAYMENT ERROR:", error);

    return res.status(500).json({
      success: false,
      code: "MANUAL_PAYMENT_VERIFICATION_FAILED",
      message: "Failed to verify the manual payment.",
    });
  } finally {
    connection?.release();
  }
});

export default router;
