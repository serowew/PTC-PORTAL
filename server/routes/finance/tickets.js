import express from "express";
import db from "../../db.js";

import { reserveFinanceReceipt } from "../../services/financeReceiptRegistry.service.js";
import {
  ticketAssessmentError,
  validateAssessmentId,
  validateLastAttendance,
  validateAssessmentAmount,
  getAssessmentTransactionType,
  resolvePaymentDescription,
  resolveFinanceOfficer,
  buildStudentAssessmentSnapshot,
} from "../../services/ticketAssessment.service.js";
const router = express.Router();

const ALLOWED_PAYMENT_METHODS = new Set(["Cash", "GCash", "Bank", "Online"]);

// ============================================================
// HELPERS
// ============================================================

function getFinanceUserId(req, res) {
  if (!req.user || req.user.role_name !== "Finance") {
    res.status(403).json({
      success: false,
      code: "FINANCE_ACCESS_REQUIRED",
      message: "Finance access is required.",
    });

    return null;
  }

  const userId = Number(req.user.user_id);

  if (!Number.isInteger(userId) || userId <= 0) {
    res.status(401).json({
      success: false,
      code: "INVALID_AUTHENTICATED_USER",
      message: "Authenticated Finance user ID is invalid.",
    });

    return null;
  }

  return userId;
}

function cleanTicketNumber(value) {
  return String(value || "")
    .trim()
    .toUpperCase();
}

function cleanRequiredText(value, maxLength) {
  const cleaned = String(value || "").trim();

  if (!cleaned) {
    return null;
  }

  return cleaned.slice(0, maxLength);
}

function cleanOptionalText(value, maxLength) {
  if (value === undefined || value === null) {
    return null;
  }

  const cleaned = String(value).trim();

  if (!cleaned) {
    return null;
  }

  return cleaned.slice(0, maxLength);
}

function toMoney(value) {
  if (value === undefined || value === null || value === "") {
    return null;
  }

  const amount = Number(value);

  if (!Number.isFinite(amount)) {
    return null;
  }

  return Number(amount.toFixed(2));
}

function moneyEquals(first, second) {
  return Math.abs(Number(first) - Number(second)) < 0.005;
}

// ============================================================
// SEARCH / LIST FINANCE TICKETS
//
// GET /api/finance/tickets
// GET /api/finance/tickets?q=FIN-COR-2026-000003
//
// Search supports:
// - Finance ticket number
// - Student document request number
// - Student number
// - Student name
// - Transaction code
// - Transaction name
//
// IMPORTANT:
// This route MUST be declared before "/:ticketNumber".
// ============================================================

router.get("/", async (req, res) => {
  const financeUserId = getFinanceUserId(req, res);

  if (!financeUserId) {
    return;
  }

  const query = typeof req.query?.q === "string" ? req.query.q.trim() : "";

  const likeQuery = `%${query}%`;

  try {
    const params = [];

    let searchWhere = "";

    if (query) {
      searchWhere = `
        WHERE (
          ft.ticket_number LIKE ?
          OR sdr.request_number LIKE ?
          OR s.student_number LIKE ?
          OR CONCAT_WS(
            ' ',
            s.first_name,
            NULLIF(s.middle_name, ''),
            s.last_name
          ) LIKE ?
          OR ftt.transaction_code LIKE ?
          OR ftt.transaction_name LIKE ?
        )
      `;

      params.push(
        likeQuery,
        likeQuery,
        likeQuery,
        likeQuery,
        likeQuery,
        likeQuery,
      );
    }

    const [rows] = await db.execute(
      `
        SELECT
          ft.ticket_id,
          ft.ticket_number,
          ft.source_type,

          ft.student_id,
          s.student_number,

          CONCAT_WS(
            ' ',
            s.first_name,
            NULLIF(s.middle_name, ''),
            s.last_name
          ) AS student_name,

          ftt.transaction_type_id,
          ftt.transaction_code,
          ftt.transaction_name,
          ftt.workflow_type,

          ft.document_request_id,

          sdr.request_number,
          sdr.document_type,

          sdr.enrollment_id,
          e.academic_year_id,
          ay.academic_year,
          e.semester_id,
          sem.semester_name,
          e.enrollment_status,

          sdr.purpose,
          sdr.copies,
          sdr.requested_at,
          sdr.cancelled_at,
          sdr.cancellation_reason,

          ft.grade_id,

          ft.amount_due,
          ft.amount_paid,
          ft.payment_method,
          ft.receipt_number,
          ft.payment_status,
          ft.registrar_status,
          ft.finance_remarks,
          ft.registrar_remarks,
          ft.paid_by,
          ft.paid_at,
          ft.registrar_processed_by,
          ft.registrar_started_at,
          ft.registrar_completed_at,
          ft.created_at,
          ft.updated_at

        FROM finance_tickets ft

        INNER JOIN students s
          ON s.student_id = ft.student_id

        INNER JOIN finance_transaction_types ftt
          ON ftt.transaction_type_id = ft.transaction_type_id

        LEFT JOIN student_document_requests sdr
          ON sdr.request_id = ft.document_request_id

        LEFT JOIN enrollments e
          ON e.enrollment_id = sdr.enrollment_id

        LEFT JOIN academic_years ay
          ON ay.academic_year_id = e.academic_year_id

        LEFT JOIN semesters sem
          ON sem.semester_id = e.semester_id

        ${searchWhere}

        ORDER BY ft.ticket_id DESC
        LIMIT 50
      `,
      params,
    );

    const tickets = rows.map((ticket) => ({
      ticket_id: Number(ticket.ticket_id),
      ticket_number: ticket.ticket_number,
      source_type: ticket.source_type,

      student: {
        student_id: Number(ticket.student_id),
        student_number: ticket.student_number,
        student_name: ticket.student_name,
      },

      transaction: {
        transaction_type_id: Number(ticket.transaction_type_id),
        transaction_code: ticket.transaction_code,
        transaction_name: ticket.transaction_name,
        workflow_type: ticket.workflow_type,
      },

      document_request:
        ticket.document_request_id !== null
          ? {
              request_id: Number(ticket.document_request_id),
              request_number: ticket.request_number,
              document_type: ticket.document_type,

              enrollment_id:
                ticket.enrollment_id === null ||
                ticket.enrollment_id === undefined
                  ? null
                  : Number(ticket.enrollment_id),

              academic_period:
                ticket.enrollment_id === null ||
                ticket.enrollment_id === undefined
                  ? null
                  : {
                      academic_year_id:
                        ticket.academic_year_id === null ||
                        ticket.academic_year_id === undefined
                          ? null
                          : Number(ticket.academic_year_id),

                      academic_year: ticket.academic_year || null,

                      semester_id:
                        ticket.semester_id === null ||
                        ticket.semester_id === undefined
                          ? null
                          : Number(ticket.semester_id),

                      semester_name: ticket.semester_name || null,

                      enrollment_status: ticket.enrollment_status || null,
                    },

              purpose: ticket.purpose,
              copies: Number(ticket.copies ?? 1),
              requested_at: ticket.requested_at,
              cancelled_at: ticket.cancelled_at,
              cancellation_reason: ticket.cancellation_reason,
            }
          : null,

      grade_id:
        ticket.grade_id === null || ticket.grade_id === undefined
          ? null
          : Number(ticket.grade_id),

      payment: {
        amount_due:
          ticket.amount_due === null ? null : Number(ticket.amount_due),

        amount_paid: Number(ticket.amount_paid ?? 0),
        payment_method: ticket.payment_method,
        receipt_number: ticket.receipt_number,
        payment_status: ticket.payment_status,
        finance_remarks: ticket.finance_remarks,

        paid_by:
          ticket.paid_by === null || ticket.paid_by === undefined
            ? null
            : Number(ticket.paid_by),

        paid_at: ticket.paid_at,
      },

      registrar: {
        status: ticket.registrar_status,
        remarks: ticket.registrar_remarks,

        processed_by:
          ticket.registrar_processed_by === null ||
          ticket.registrar_processed_by === undefined
            ? null
            : Number(ticket.registrar_processed_by),

        started_at: ticket.registrar_started_at,
        completed_at: ticket.registrar_completed_at,
      },

      created_at: ticket.created_at,
      updated_at: ticket.updated_at,
    }));

    return res.status(200).json({
      success: true,
      code: "FINANCE_TICKETS_RETRIEVED",
      query: query || null,
      count: tickets.length,
      tickets,
    });
  } catch (error) {
    console.error("GET FINANCE TICKETS ERROR:", error);

    return res.status(500).json({
      success: false,
      code: "FINANCE_TICKETS_LOAD_FAILED",
      message: "Failed to load Finance tickets.",
    });
  }
});

// ============================================================
// GET FINANCE TRANSACTION TYPES / DEFAULT AMOUNTS
// GET /api/finance/tickets/transaction-types
// ============================================================

router.get("/transaction-types", async (req, res) => {
  const financeUserId = getFinanceUserId(req, res);

  if (!financeUserId) {
    return;
  }

  try {
    const [rows] = await db.execute(
      `
      SELECT
  transaction_type_id,
  transaction_code,
  transaction_name,
  description,
  requires_grade_reference,

 workflow_type,
assessment_category,
allow_manual_creation,
allow_student_request,
allow_amount_override,
auto_assess_enabled,

  default_amount,
  is_active,
  created_at,
  updated_at

FROM finance_transaction_types

ORDER BY transaction_type_id ASC
      `,
    );

    const transactionTypes = rows.map((row) => ({
      transaction_type_id: Number(row.transaction_type_id),

      transaction_code: row.transaction_code,

      transaction_name: row.transaction_name,

      description: row.description,

      requires_grade_reference: Boolean(row.requires_grade_reference),

      workflow_type: row.workflow_type,

      assessment_category: row.assessment_category || null,

      allow_student_request: Number(row.allow_student_request) === 1,

      auto_assess_enabled: Number(row.auto_assess_enabled) === 1,

      assessment_method:
        Number(row.auto_assess_enabled) === 1 ? "AUTOMATIC" : "MANUAL",

      allow_manual_creation: Boolean(row.allow_manual_creation),

      allow_amount_override: Boolean(row.allow_amount_override),

      default_amount:
        row.default_amount === null || row.default_amount === undefined
          ? null
          : Number(row.default_amount),

      is_active: Boolean(row.is_active),

      created_at: row.created_at,

      updated_at: row.updated_at,
    }));

    return res.status(200).json({
      success: true,

      code: "FINANCE_TRANSACTION_TYPES_RETRIEVED",

      transaction_types: transactionTypes,
    });
  } catch (error) {
    console.error("GET FINANCE TRANSACTION TYPES ERROR:", error);

    return res.status(500).json({
      success: false,

      code: "FINANCE_TRANSACTION_TYPES_LOAD_FAILED",

      message: "Failed to load Finance transaction amount settings.",
    });
  }
});
// ============================================================
// CREATE NEW FINANCE TRANSACTION TYPE
//
// POST /api/finance/tickets/transaction-types
//
// Finance-created transaction types are FINANCE_ONLY.
// ============================================================

router.post("/transaction-types", async (req, res) => {
  const financeUserId = getFinanceUserId(req, res);

  if (!financeUserId) {
    return;
  }

  const transactionCode = cleanRequiredText(req.body?.transaction_code, 50);

  const transactionName = cleanRequiredText(req.body?.transaction_name, 150);

  const description = cleanOptionalText(req.body?.description, 255);

  if (!transactionCode) {
    return res.status(400).json({
      success: false,
      code: "TRANSACTION_CODE_REQUIRED",
      message: "Transaction code is required.",
    });
  }

  if (!transactionName) {
    return res.status(400).json({
      success: false,
      code: "TRANSACTION_NAME_REQUIRED",
      message: "Transaction name is required.",
    });
  }

  const normalizedCode = transactionCode
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");

  if (!normalizedCode) {
    return res.status(400).json({
      success: false,
      code: "INVALID_TRANSACTION_CODE",
      message: "Transaction code is invalid.",
    });
  }

  try {
    // Validate transaction configuration switches
    const readConfigFlag = (value, fallback, fieldName) => {
      if (value === undefined) {
        return fallback;
      }

      if (value === true || value === 1 || value === "1") {
        return true;
      }

      if (value === false || value === 0 || value === "0") {
        return false;
      }

      throw ticketAssessmentError(
        400,
        "INVALID_TRANSACTION_CONFIGURATION",
        `${fieldName} must be enabled or disabled.`,
      );
    };

    const allowAmountOverride = readConfigFlag(
      req.body?.allow_amount_override,
      true,
      "Allow amount override",
    );

    const allowStudentRequest = readConfigFlag(
      req.body?.allow_student_request,
      false,
      "Allow student request",
    );

    const autoAssessEnabled = readConfigFlag(
      req.body?.auto_assess_enabled,
      false,
      "Automatic assessment",
    );

    // New Finance-only transactions use OTHERS.
    // Official document categories use their separate workflow.
    const assessmentCategory = req.body?.assessment_category ?? "OTHERS";

    if (assessmentCategory !== "OTHERS") {
      throw ticketAssessmentError(
        400,
        "INVALID_FINANCE_ASSESSMENT_CATEGORY",
        "New Finance-only transactions must use the OTHERS assessment category.",
      );
    }

    // Validate configured amount
    const rawDefaultAmount = req.body?.default_amount;

    const hasDefaultAmount =
      rawDefaultAmount !== undefined &&
      rawDefaultAmount !== null &&
      rawDefaultAmount !== "";

    let defaultAmount = null;

    if (hasDefaultAmount) {
      if (!["number", "string"].includes(typeof rawDefaultAmount)) {
        throw ticketAssessmentError(
          400,
          "INVALID_DEFAULT_AMOUNT",
          "A valid default amount is required.",
        );
      }

      try {
        defaultAmount = validateAssessmentAmount(rawDefaultAmount);
      } catch {
        throw ticketAssessmentError(
          400,
          "INVALID_DEFAULT_AMOUNT",
          "Default amount must be positive and contain no more than two decimal places.",
        );
      }
    }

    // Fixed-price transactions require a valid price
    if (!allowAmountOverride && defaultAmount === null) {
      throw ticketAssessmentError(
        400,
        "FIXED_AMOUNT_REQUIRED",
        "A fixed-price transaction requires a default amount.",
      );
    }

    // Automatic assessment cannot allow price overrides
    if (autoAssessEnabled && allowAmountOverride) {
      throw ticketAssessmentError(
        400,
        "INVALID_AUTOMATIC_ASSESSMENT_CONFIGURATION",
        "Automatic assessment requires a fixed amount without overrides.",
      );
    }

    if (autoAssessEnabled && defaultAmount === null) {
      throw ticketAssessmentError(
        400,
        "AUTOMATIC_ASSESSMENT_AMOUNT_REQUIRED",
        "Automatic assessment requires a configured default amount.",
      );
    }

    const [existingRows] = await db.execute(
      `
        SELECT
          transaction_type_id

        FROM finance_transaction_types

        WHERE transaction_code = ?

        LIMIT 1
      `,
      [normalizedCode],
    );

    if (existingRows.length > 0) {
      return res.status(409).json({
        success: false,
        code: "TRANSACTION_CODE_EXISTS",
        message: "A Finance transaction type with that code already exists.",
      });
    }

    const [result] = await db.execute(
      `
    INSERT INTO finance_transaction_types (
      transaction_code,
      transaction_name,
      description,

      requires_grade_reference,

      workflow_type,
      assessment_category,

      allow_manual_creation,
      allow_student_request,
      allow_amount_override,

      default_amount,
      auto_assess_enabled,

      is_active
    )

    VALUES (
      ?,
      ?,
      ?,

      0,

      'FINANCE_ONLY',
      ?,

      1,
      ?,
      ?,

      ?,
      ?,

      1
    )
  `,
      [
        normalizedCode,
        transactionName,
        description,

        assessmentCategory,

        allowStudentRequest ? 1 : 0,

        allowAmountOverride ? 1 : 0,

        defaultAmount,

        autoAssessEnabled ? 1 : 0,
      ],
    );
    return res.status(201).json({
      success: true,

      code: "FINANCE_TRANSACTION_TYPE_CREATED",

      message: "Finance transaction type created successfully.",

      transaction_type: {
        transaction_type_id: Number(result.insertId),

        transaction_code: normalizedCode,

        transaction_name: transactionName,

        description,

        requires_grade_reference: false,

        workflow_type: "FINANCE_ONLY",

        assessment_category: assessmentCategory,

        allow_student_request: allowStudentRequest,

        auto_assess_enabled: autoAssessEnabled,

        assessment_method: autoAssessEnabled ? "AUTOMATIC" : "MANUAL",

        allow_manual_creation: true,

        allow_amount_override: allowAmountOverride,

        default_amount: defaultAmount === null ? null : Number(defaultAmount),

        is_active: true,
      },
    });
  } catch (error) {
    console.error("CREATE FINANCE TRANSACTION TYPE ERROR:", error);

    if (error?.code === "ER_DUP_ENTRY") {
      return res.status(409).json({
        success: false,

        code: "TRANSACTION_CODE_EXISTS",

        message: "A Finance transaction type with that code already exists.",
      });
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
    return res.status(500).json({
      success: false,

      code: "FINANCE_TRANSACTION_TYPE_CREATE_FAILED",

      message: "Failed to create the Finance transaction type.",
    });
  }
});
// ============================================================
// UPDATE FINANCE TRANSACTION CONFIGURATION
// ============================================================

async function updateTransactionConfiguration(req, res, amountOnly = false) {
  const financeUserId = getFinanceUserId(req, res);

  if (!financeUserId) {
    return;
  }

  let connection;
  let transactionActive = false;

  try {
    // 1. Validate transaction code
    const transactionCode = String(req.params.transactionCode || "")
      .trim()
      .toUpperCase();

    if (!transactionCode) {
      throw ticketAssessmentError(
        400,
        "TRANSACTION_CODE_REQUIRED",
        "Transaction code is required.",
      );
    }

    // 2. Validate request body
    const body = req.body;

    if (!body || typeof body !== "object" || Array.isArray(body)) {
      throw ticketAssessmentError(
        400,
        "INVALID_TRANSACTION_CONFIGURATION",
        "A valid configuration is required.",
      );
    }

    const allowedFields = new Set(
      amountOnly
        ? ["default_amount"]
        : [
            "default_amount",
            "assessment_category",
            "allow_amount_override",
            "allow_student_request",
            "allow_manual_creation",
            "auto_assess_enabled",
            "is_active",
          ],
    );

    const fields = Object.keys(body);

    if (
      fields.length === 0 ||
      fields.some((field) => !allowedFields.has(field))
    ) {
      throw ticketAssessmentError(
        400,
        "UNSUPPORTED_CONFIGURATION_FIELDS",
        "The request contains missing or unsupported configuration fields.",
      );
    }

    const hasField = (field) =>
      Object.prototype.hasOwnProperty.call(body, field);

    // 3. Configuration validators
    const readFlag = (field, currentValue) => {
      if (!hasField(field)) {
        return Number(currentValue) === 1;
      }

      const value = body[field];

      if (value === true || value === 1 || value === "1") {
        return true;
      }

      if (value === false || value === 0 || value === "0") {
        return false;
      }

      throw ticketAssessmentError(
        400,
        "INVALID_TRANSACTION_CONFIGURATION",
        `${field} must be enabled or disabled.`,
      );
    };

    const readDefaultAmount = (value) => {
      if (value === null) {
        return null;
      }

      if (!["number", "string"].includes(typeof value)) {
        throw ticketAssessmentError(
          400,
          "INVALID_DEFAULT_AMOUNT",
          "A valid default amount is required.",
        );
      }

      try {
        return validateAssessmentAmount(value);
      } catch {
        throw ticketAssessmentError(
          400,
          "INVALID_DEFAULT_AMOUNT",
          "Default amount must be positive and contain no more than two decimal places.",
        );
      }
    };

    // 4. Start transaction
    connection = await db.getConnection();

    await connection.beginTransaction();

    transactionActive = true;

    // 5. Lock existing transaction configuration
    const [rows] = await connection.execute(
      `
        SELECT
          transaction_type_id,
          transaction_code,
          transaction_name,
          description,
          workflow_type,
          requires_grade_reference,
          assessment_category,
          allow_manual_creation,
          allow_student_request,
          allow_amount_override,
          default_amount,
          auto_assess_enabled,
          is_active

        FROM finance_transaction_types

        WHERE transaction_code = ?

        LIMIT 1

        FOR UPDATE
      `,
      [transactionCode],
    );

    if (rows.length === 0) {
      throw ticketAssessmentError(
        404,
        "FINANCE_TRANSACTION_TYPE_NOT_FOUND",
        "Finance transaction type was not found.",
      );
    }

    const current = rows[0];

    // Preserve the original amount endpoint restriction
    if (amountOnly && Number(current.is_active) !== 1) {
      throw ticketAssessmentError(
        409,
        "FINANCE_TRANSACTION_TYPE_INACTIVE",
        "Inactive transaction types cannot be updated through the amount endpoint.",
      );
    }

    // 6. Determine requested amount
    const defaultAmount = hasField("default_amount")
      ? readDefaultAmount(body.default_amount)
      : readDefaultAmount(current.default_amount);

    if (amountOnly && defaultAmount === null) {
      throw ticketAssessmentError(
        400,
        "INVALID_DEFAULT_AMOUNT",
        "Default amount must be greater than zero.",
      );
    }

    // 7. Check supported assessment workflows
    const supportedWorkflow =
      ["FINANCE_ONLY", "DOCUMENT_REQUEST"].includes(current.workflow_type) &&
      Number(current.requires_grade_reference) === 0;

    // Preserve separate legacy workflows through
    // the original amount-only endpoint.
    if (!supportedWorkflow) {
      if (!amountOnly) {
        throw ticketAssessmentError(
          409,
          "UNSUPPORTED_ASSESSMENT_WORKFLOW",
          "This transaction requires a separate configuration workflow.",
        );
      }

      await connection.execute(
        `
          UPDATE finance_transaction_types

          SET default_amount = ?

          WHERE transaction_type_id = ?
        `,
        [defaultAmount, current.transaction_type_id],
      );

      await connection.commit();

      transactionActive = false;

      return res.status(200).json({
        success: true,

        code: "FINANCE_DEFAULT_AMOUNT_UPDATED",

        message: "Default amount updated successfully.",

        transaction_type: {
          transaction_type_id: Number(current.transaction_type_id),

          transaction_code: current.transaction_code,

          transaction_name: current.transaction_name,

          default_amount: Number(defaultAmount),
        },
      });
    }

    // 8. Merge requested configuration
    const allowAmountOverride = readFlag(
      "allow_amount_override",
      current.allow_amount_override,
    );

    const allowStudentRequest = readFlag(
      "allow_student_request",
      current.allow_student_request,
    );

    const allowManualCreation = readFlag(
      "allow_manual_creation",
      current.allow_manual_creation,
    );

    const autoAssessEnabled = readFlag(
      "auto_assess_enabled",
      current.auto_assess_enabled,
    );

    const isActive = readFlag("is_active", current.is_active);

    // 9. Resolve the official assessment category
    const documentCategories = {
      COR: "COR",
      COG: "COG",
      CERTIFICATION: "CERTIFICATION",
      HD: "HONORABLE_DISMISSAL",
      CAV: "CAV",
      CTC: "CTC",
      TOR: "TOR",
    };

    const supportedCategories = new Set([
      "CERTIFICATION",
      "HONORABLE_DISMISSAL",
      "COG",
      "CAV",
      "CTC",
      "TOR",
      "COR",
      "OTHERS",
    ]);

    let expectedCategory;

    if (current.workflow_type === "DOCUMENT_REQUEST") {
      expectedCategory = documentCategories[current.transaction_code];
    } else {
      const legacyCategories = {
        COR_REQ: "COR",
        COG_REQ: "COG",
      };

      expectedCategory =
        current.assessment_category ??
        legacyCategories[current.transaction_code] ??
        "OTHERS";
    }

    if (!supportedCategories.has(expectedCategory)) {
      throw ticketAssessmentError(
        409,
        "ASSESSMENT_CATEGORY_NOT_CONFIGURED",
        "The transaction assessment category requires review.",
      );
    }

    const assessmentCategory = hasField("assessment_category")
      ? body.assessment_category
      : (current.assessment_category ?? expectedCategory);

    // Prevent changing official classifications
    if (assessmentCategory !== expectedCategory) {
      throw ticketAssessmentError(
        409,
        "ASSESSMENT_CATEGORY_CHANGE_NOT_ALLOWED",
        "The official assessment category cannot be changed.",
      );
    }

    // Preserve the existing document creation workflow
    if (
      current.workflow_type === "DOCUMENT_REQUEST" &&
      allowManualCreation !== (Number(current.allow_manual_creation) === 1)
    ) {
      throw ticketAssessmentError(
        409,
        "DOCUMENT_WORKFLOW_CHANGE_NOT_ALLOWED",
        "Document request creation must use its existing workflow.",
      );
    }

    // 10. Validate combined pricing rules
    if (!allowAmountOverride && defaultAmount === null) {
      throw ticketAssessmentError(
        400,
        "FIXED_AMOUNT_REQUIRED",
        "A fixed-price transaction requires a default amount.",
      );
    }

    if (autoAssessEnabled && allowAmountOverride) {
      throw ticketAssessmentError(
        400,
        "INVALID_AUTOMATIC_ASSESSMENT_CONFIGURATION",
        "Automatic assessment requires a fixed amount without overrides.",
      );
    }

    if (autoAssessEnabled && defaultAmount === null) {
      throw ticketAssessmentError(
        400,
        "AUTOMATIC_ASSESSMENT_AMOUNT_REQUIRED",
        "Automatic assessment requires a configured default amount.",
      );
    }

    // 11. Update transaction configuration only
    await connection.execute(
      `
        UPDATE finance_transaction_types

        SET
          assessment_category = ?,

          default_amount = ?,

          allow_amount_override = ?,

          allow_student_request = ?,

          allow_manual_creation = ?,

          auto_assess_enabled = ?,

          is_active = ?

        WHERE transaction_type_id = ?
      `,
      [
        assessmentCategory,
        defaultAmount,
        allowAmountOverride ? 1 : 0,
        allowStudentRequest ? 1 : 0,
        allowManualCreation ? 1 : 0,
        autoAssessEnabled ? 1 : 0,
        isActive ? 1 : 0,
        current.transaction_type_id,
      ],
    );

    // 12. Commit configuration changes
    await connection.commit();

    transactionActive = false;

    return res.status(200).json({
      success: true,

      code: amountOnly
        ? "FINANCE_DEFAULT_AMOUNT_UPDATED"
        : "FINANCE_TRANSACTION_CONFIGURATION_UPDATED",

      message: "Finance transaction configuration updated successfully.",

      transaction_type: {
        transaction_type_id: Number(current.transaction_type_id),

        transaction_code: current.transaction_code,

        transaction_name: current.transaction_name,

        workflow_type: current.workflow_type,

        assessment_category: assessmentCategory,

        default_amount: defaultAmount === null ? null : Number(defaultAmount),

        allow_amount_override: allowAmountOverride,

        allow_student_request: allowStudentRequest,

        allow_manual_creation: allowManualCreation,

        auto_assess_enabled: autoAssessEnabled,

        assessment_method: autoAssessEnabled ? "AUTOMATIC" : "MANUAL",

        is_active: isActive,
      },
    });
  } catch (error) {
    if (connection && transactionActive) {
      try {
        await connection.rollback();
      } catch (rollbackError) {
        console.error(
          "TRANSACTION CONFIGURATION ROLLBACK ERROR:",
          rollbackError,
        );
      }
    }

    console.error("UPDATE FINANCE TRANSACTION CONFIGURATION ERROR:", error);

    const isKnownError =
      Number.isInteger(error.status) &&
      error.status >= 400 &&
      error.status < 500;

    return res.status(isKnownError ? error.status : 500).json({
      success: false,

      code: isKnownError
        ? error.code
        : "FINANCE_TRANSACTION_CONFIGURATION_UPDATE_FAILED",

      message: isKnownError
        ? error.message
        : "Failed to update Finance transaction configuration.",
    });
  } finally {
    if (connection) {
      connection.release();
    }
  }
}

// Preserve existing frontend endpoint
router.patch("/transaction-types/:transactionCode/amount", (req, res) =>
  updateTransactionConfiguration(req, res, true),
);

// Full assessment configuration endpoint
router.patch("/transaction-types/:transactionCode/configuration", (req, res) =>
  updateTransactionConfiguration(req, res, false),
);
// ============================================================
// SEARCH STUDENTS FOR FINANCE
//
// GET /api/finance/tickets/students?q=christine
// GET /api/finance/tickets/students?q=26BSIT
//
// Used by Finance when assigning a manual student transaction.
// ============================================================

router.get("/students", async (req, res) => {
  const financeUserId = getFinanceUserId(req, res);

  if (!financeUserId) {
    return;
  }

  const query = typeof req.query?.q === "string" ? req.query.q.trim() : "";

  if (query.length < 2) {
    return res.status(200).json({
      success: true,
      code: "FINANCE_STUDENT_SEARCH_RESULTS",
      query: query || null,
      count: 0,
      students: [],
    });
  }

  const likeQuery = `%${query}%`;

  try {
    const [rows] = await db.execute(
      `
        SELECT
          student_id,
          student_number,
          first_name,
          middle_name,
          last_name

        FROM students

        WHERE
          student_number LIKE ?

          OR CONCAT_WS(
            ' ',
            first_name,
            NULLIF(middle_name, ''),
            last_name
          ) LIKE ?

          OR first_name LIKE ?

          OR middle_name LIKE ?

          OR last_name LIKE ?

        ORDER BY
          student_number ASC,
          last_name ASC,
          first_name ASC

        LIMIT 20
      `,
      [likeQuery, likeQuery, likeQuery, likeQuery, likeQuery],
    );

    const students = rows.map((student) => ({
      student_id: Number(student.student_id),

      student_number: student.student_number,

      student_name: [student.first_name, student.middle_name, student.last_name]
        .filter(Boolean)
        .join(" "),
    }));

    return res.status(200).json({
      success: true,

      code: "FINANCE_STUDENT_SEARCH_RESULTS",

      query,

      count: students.length,

      students,
    });
  } catch (error) {
    console.error("FINANCE STUDENT SEARCH ERROR:", error);

    return res.status(500).json({
      success: false,

      code: "FINANCE_STUDENT_SEARCH_FAILED",

      message: "Failed to search students.",
    });
  }
});

// ============================================================
// FINANCE REPORT SUMMARY
//
// GET /api/finance/tickets/reports/summary
//
// Provides aggregate Finance information without relying on
// the 50-ticket limit used by the normal transaction queue.
// ============================================================

router.get("/reports/summary", async (req, res) => {
  const financeUserId = getFinanceUserId(req, res);

  if (!financeUserId) {
    return;
  }

  try {
    // --------------------------------------------------------
    // 1. Overall Finance summary
    // --------------------------------------------------------

    const [summaryRows] = await db.execute(`
      SELECT
        COUNT(*) AS total_tickets,

        SUM(
          CASE
            WHEN payment_status = 'Pending Payment'
            THEN 1
            ELSE 0
          END
        ) AS pending_tickets,

        SUM(
          CASE
            WHEN payment_status = 'Paid'
            THEN 1
            ELSE 0
          END
        ) AS paid_tickets,

        SUM(
          CASE
            WHEN payment_status = 'Cancelled'
            THEN 1
            ELSE 0
          END
        ) AS cancelled_tickets,

        SUM(
          CASE
            WHEN payment_status = 'Refunded'
            THEN 1
            ELSE 0
          END
        ) AS refunded_tickets,

        COALESCE(
          SUM(
            CASE
              WHEN payment_status = 'Paid'
              THEN amount_paid
              ELSE 0
            END
          ),
          0
        ) AS total_collected,

        COALESCE(
          SUM(
            CASE
              WHEN payment_status = 'Paid'
               AND DATE(paid_at) = CURDATE()
              THEN amount_paid
              ELSE 0
            END
          ),
          0
        ) AS collected_today,

        COALESCE(
          SUM(
            CASE
              WHEN payment_status = 'Paid'
               AND YEAR(paid_at) = YEAR(CURDATE())
               AND MONTH(paid_at) = MONTH(CURDATE())
              THEN amount_paid
              ELSE 0
            END
          ),
          0
        ) AS collected_this_month

      FROM finance_tickets
    `);

    const rawSummary = summaryRows[0];

    // --------------------------------------------------------
    // 2. Breakdown by transaction type
    // --------------------------------------------------------

    const [transactionRows] = await db.execute(`
      SELECT
        ftt.transaction_type_id,
        ftt.transaction_code,
        ftt.transaction_name,
        ftt.workflow_type,

        COUNT(ft.ticket_id) AS total_tickets,

        SUM(
          CASE
            WHEN ft.payment_status = 'Paid'
            THEN 1
            ELSE 0
          END
        ) AS paid_tickets,

        SUM(
          CASE
            WHEN ft.payment_status = 'Pending Payment'
            THEN 1
            ELSE 0
          END
        ) AS pending_tickets,

        COALESCE(
          SUM(
            CASE
              WHEN ft.payment_status = 'Paid'
              THEN ft.amount_paid
              ELSE 0
            END
          ),
          0
        ) AS total_collected

      FROM finance_transaction_types ftt

      LEFT JOIN finance_tickets ft
        ON ft.transaction_type_id =
           ftt.transaction_type_id

      GROUP BY
        ftt.transaction_type_id,
        ftt.transaction_code,
        ftt.transaction_name,
        ftt.workflow_type

      ORDER BY
        total_collected DESC,
        ftt.transaction_name ASC
    `);

    // --------------------------------------------------------
    // 3. Breakdown by payment method
    // --------------------------------------------------------

    const [paymentMethodRows] = await db.execute(`
      SELECT
        payment_method,

        COUNT(*) AS payment_count,

        COALESCE(
          SUM(amount_paid),
          0
        ) AS total_collected

      FROM finance_tickets

      WHERE payment_status = 'Paid'
        AND payment_method IS NOT NULL

      GROUP BY payment_method

      ORDER BY total_collected DESC
    `);

    // --------------------------------------------------------
    // 4. Collections for the latest 30 calendar days
    // --------------------------------------------------------

    const [dailyRows] = await db.execute(`
      SELECT
        DATE(paid_at) AS payment_date,

        COUNT(*) AS payment_count,

        COALESCE(
          SUM(amount_paid),
          0
        ) AS total_collected

      FROM finance_tickets

      WHERE payment_status = 'Paid'
        AND paid_at IS NOT NULL
        AND paid_at >= DATE_SUB(CURDATE(), INTERVAL 29 DAY)

      GROUP BY DATE(paid_at)

      ORDER BY payment_date ASC
    `);

    const summary = {
      total_tickets: Number(rawSummary?.total_tickets ?? 0),

      pending_tickets: Number(rawSummary?.pending_tickets ?? 0),

      paid_tickets: Number(rawSummary?.paid_tickets ?? 0),

      cancelled_tickets: Number(rawSummary?.cancelled_tickets ?? 0),

      refunded_tickets: Number(rawSummary?.refunded_tickets ?? 0),

      total_collected: Number(rawSummary?.total_collected ?? 0),

      collected_today: Number(rawSummary?.collected_today ?? 0),

      collected_this_month: Number(rawSummary?.collected_this_month ?? 0),
    };

    const byTransaction = transactionRows.map((row) => ({
      transaction_type_id: Number(row.transaction_type_id),

      transaction_code: row.transaction_code,

      transaction_name: row.transaction_name,

      workflow_type: row.workflow_type,

      total_tickets: Number(row.total_tickets ?? 0),

      paid_tickets: Number(row.paid_tickets ?? 0),

      pending_tickets: Number(row.pending_tickets ?? 0),

      total_collected: Number(row.total_collected ?? 0),
    }));

    const byPaymentMethod = paymentMethodRows.map((row) => ({
      payment_method: row.payment_method,

      payment_count: Number(row.payment_count ?? 0),

      total_collected: Number(row.total_collected ?? 0),
    }));

    const dailyCollections = dailyRows.map((row) => ({
      payment_date: row.payment_date,

      payment_count: Number(row.payment_count ?? 0),

      total_collected: Number(row.total_collected ?? 0),
    }));

    return res.status(200).json({
      success: true,

      code: "FINANCE_REPORT_SUMMARY_RETRIEVED",

      generated_at: new Date().toISOString(),

      summary,

      by_transaction: byTransaction,

      by_payment_method: byPaymentMethod,

      daily_collections: dailyCollections,
    });
  } catch (error) {
    console.error("FINANCE REPORT SUMMARY ERROR:", error);

    return res.status(500).json({
      success: false,

      code: "FINANCE_REPORT_SUMMARY_FAILED",

      message: "Failed to generate the Finance report summary.",
    });
  }
});

// ============================================================
// FINANCE PAYMENT HISTORY
//
// GET /api/finance/tickets/payment-history
//
// Examples:
//
// /payment-history
// /payment-history?page=1&limit=25
// /payment-history?q=christine
// /payment-history?payment_method=Cash
// /payment-history?transaction_code=COR
//
// IMPORTANT:
// - Returns only PAID Finance tickets.
// - Does not use the Transaction Queue LIMIT 50.
// - Supports pagination for long-term payment history.
// ============================================================

router.get("/payment-history", async (req, res) => {
  const financeUserId = getFinanceUserId(req, res);

  if (!financeUserId) {
    return;
  }

  // ==========================================================
  // 1. PAGINATION
  // ==========================================================

  const requestedPage = Number(req.query?.page);
  const requestedLimit = Number(req.query?.limit);

  const page =
    Number.isInteger(requestedPage) && requestedPage > 0 ? requestedPage : 1;

  const limit =
    Number.isInteger(requestedLimit) &&
    requestedLimit > 0 &&
    requestedLimit <= 100
      ? requestedLimit
      : 25;

  const offset = (page - 1) * limit;

  // ==========================================================
  // 2. FILTERS
  // ==========================================================

  const query = typeof req.query?.q === "string" ? req.query.q.trim() : "";

  const paymentMethod =
    typeof req.query?.payment_method === "string"
      ? req.query.payment_method.trim()
      : "";

  const transactionCode =
    typeof req.query?.transaction_code === "string"
      ? req.query.transaction_code.trim().toUpperCase()
      : "";

  if (paymentMethod && !ALLOWED_PAYMENT_METHODS.has(paymentMethod)) {
    return res.status(400).json({
      success: false,

      code: "INVALID_PAYMENT_METHOD_FILTER",

      message: "Payment method filter must be Cash, GCash, Bank, or Online.",
    });
  }

  try {
    // ========================================================
    // 3. BUILD WHERE CLAUSE
    // ========================================================

    const whereParts = ["ft.payment_status = 'Paid'"];

    const params = [];

    if (query) {
      const likeQuery = `%${query}%`;

      whereParts.push(`
        (
          ft.ticket_number LIKE ?
          OR ft.receipt_number LIKE ?
          OR sdr.request_number LIKE ?
          OR s.student_number LIKE ?
          OR CONCAT_WS(
            ' ',
            s.first_name,
            NULLIF(s.middle_name, ''),
            s.last_name
          ) LIKE ?
          OR ftt.transaction_code LIKE ?
          OR ftt.transaction_name LIKE ?
        )
      `);

      params.push(
        likeQuery,
        likeQuery,
        likeQuery,
        likeQuery,
        likeQuery,
        likeQuery,
        likeQuery,
      );
    }

    if (paymentMethod) {
      whereParts.push("ft.payment_method = ?");

      params.push(paymentMethod);
    }

    if (transactionCode) {
      whereParts.push("ftt.transaction_code = ?");

      params.push(transactionCode);
    }

    const whereClause = `WHERE ${whereParts.join(" AND ")}`;

    // ========================================================
    // 4. COUNT ALL MATCHING PAID TICKETS
    //
    // This is separate from pagination so Finance knows the
    // true number of payment-history records.
    // ========================================================

    const [countRows] = await db.execute(
      `
        SELECT
          COUNT(*) AS total_records

        FROM finance_tickets ft

        INNER JOIN students s
          ON s.student_id = ft.student_id

        INNER JOIN finance_transaction_types ftt
          ON ftt.transaction_type_id =
             ft.transaction_type_id

        LEFT JOIN student_document_requests sdr
          ON sdr.request_id =
             ft.document_request_id

        ${whereClause}
      `,
      params,
    );

    const totalRecords = Number(countRows[0]?.total_records ?? 0);

    const totalPages = totalRecords === 0 ? 0 : Math.ceil(totalRecords / limit);

    // ========================================================
    // 5. LOAD CURRENT PAGE
    // ========================================================

    const [rows] = await db.execute(
      `
        SELECT
          ft.ticket_id,
          ft.ticket_number,

          ft.student_id,
          s.student_number,

          CONCAT_WS(
            ' ',
            s.first_name,
            NULLIF(s.middle_name, ''),
            s.last_name
          ) AS student_name,

          ftt.transaction_type_id,
          ftt.transaction_code,
          ftt.transaction_name,
          ftt.workflow_type,

          ft.source_type,

          ft.document_request_id,

          sdr.request_number,
          sdr.document_type,

          sdr.enrollment_id,

          e.academic_year_id,
          ay.academic_year,

          e.semester_id,
          sem.semester_name,

          e.enrollment_status,

          sdr.purpose,
          sdr.copies,
          sdr.requested_at,
          sdr.cancelled_at,
          sdr.cancellation_reason,

          ft.grade_id,

          ft.amount_due,
          ft.amount_paid,

          ft.payment_method,
          ft.receipt_number,
          ft.payment_status,

          ft.finance_remarks,

          ft.paid_by,
          ft.paid_at,

          ft.registrar_status,
          ft.registrar_remarks,
          ft.registrar_processed_by,
          ft.registrar_started_at,
          ft.registrar_completed_at,

          ft.created_at,
          ft.updated_at

        FROM finance_tickets ft

        INNER JOIN students s
          ON s.student_id =
             ft.student_id

        INNER JOIN finance_transaction_types ftt
          ON ftt.transaction_type_id =
             ft.transaction_type_id

        LEFT JOIN student_document_requests sdr
          ON sdr.request_id =
             ft.document_request_id

        LEFT JOIN enrollments e
          ON e.enrollment_id =
             sdr.enrollment_id

        LEFT JOIN academic_years ay
          ON ay.academic_year_id =
             e.academic_year_id

        LEFT JOIN semesters sem
          ON sem.semester_id =
             e.semester_id

        ${whereClause}

        ORDER BY
          ft.paid_at DESC,
          ft.ticket_id DESC

        LIMIT ${limit}
        OFFSET ${offset}
      `,
      params,
    );

    // ========================================================
    // 6. MAP RESPONSE
    // ========================================================

    const tickets = rows.map((ticket) => ({
      ticket_id: Number(ticket.ticket_id),

      ticket_number: ticket.ticket_number,

      source_type: ticket.source_type,

      student: {
        student_id: Number(ticket.student_id),

        student_number: ticket.student_number,

        student_name: ticket.student_name,
      },

      transaction: {
        transaction_type_id: Number(ticket.transaction_type_id),

        transaction_code: ticket.transaction_code,

        transaction_name: ticket.transaction_name,

        workflow_type: ticket.workflow_type,
      },

      document_request:
        ticket.document_request_id !== null
          ? {
              request_id: Number(ticket.document_request_id),

              request_number: ticket.request_number,

              document_type: ticket.document_type,

              enrollment_id:
                ticket.enrollment_id === null ||
                ticket.enrollment_id === undefined
                  ? null
                  : Number(ticket.enrollment_id),

              academic_period:
                ticket.enrollment_id === null ||
                ticket.enrollment_id === undefined
                  ? null
                  : {
                      academic_year_id:
                        ticket.academic_year_id === null ||
                        ticket.academic_year_id === undefined
                          ? null
                          : Number(ticket.academic_year_id),

                      academic_year: ticket.academic_year || null,

                      semester_id:
                        ticket.semester_id === null ||
                        ticket.semester_id === undefined
                          ? null
                          : Number(ticket.semester_id),

                      semester_name: ticket.semester_name || null,

                      enrollment_status: ticket.enrollment_status || null,
                    },

              purpose: ticket.purpose,

              copies: Number(ticket.copies ?? 1),

              requested_at: ticket.requested_at,

              cancelled_at: ticket.cancelled_at,

              cancellation_reason: ticket.cancellation_reason,
            }
          : null,

      grade_id:
        ticket.grade_id === null || ticket.grade_id === undefined
          ? null
          : Number(ticket.grade_id),

      payment: {
        amount_due:
          ticket.amount_due === null ? null : Number(ticket.amount_due),

        amount_paid: Number(ticket.amount_paid ?? 0),

        payment_method: ticket.payment_method,

        receipt_number: ticket.receipt_number,

        payment_status: ticket.payment_status,

        finance_remarks: ticket.finance_remarks,

        paid_by:
          ticket.paid_by === null || ticket.paid_by === undefined
            ? null
            : Number(ticket.paid_by),

        paid_at: ticket.paid_at,
      },

      registrar: {
        status: ticket.registrar_status,

        remarks: ticket.registrar_remarks,

        processed_by:
          ticket.registrar_processed_by === null ||
          ticket.registrar_processed_by === undefined
            ? null
            : Number(ticket.registrar_processed_by),

        started_at: ticket.registrar_started_at,

        completed_at: ticket.registrar_completed_at,
      },

      created_at: ticket.created_at,

      updated_at: ticket.updated_at,
    }));

    // ========================================================
    // 7. RESPONSE
    // ========================================================

    return res.status(200).json({
      success: true,

      code: "FINANCE_PAYMENT_HISTORY_RETRIEVED",

      query: query || null,

      filters: {
        payment_method: paymentMethod || null,

        transaction_code: transactionCode || null,
      },

      pagination: {
        page,

        limit,

        total_records: totalRecords,

        total_pages: totalPages,

        has_previous_page: page > 1,

        has_next_page: page < totalPages,
      },

      count: tickets.length,

      tickets,
    });
  } catch (error) {
    console.error("FINANCE PAYMENT HISTORY ERROR:", error);

    return res.status(500).json({
      success: false,

      code: "FINANCE_PAYMENT_HISTORY_FAILED",

      message: "Failed to load Finance payment history.",
    });
  }
});

router.get("/:ticketNumber", async (req, res) => {
  const financeUserId = getFinanceUserId(req, res);

  if (!financeUserId) {
    return;
  }

  const ticketNumber = cleanTicketNumber(req.params.ticketNumber);

  if (!ticketNumber) {
    return res.status(400).json({
      success: false,
      code: "TICKET_NUMBER_REQUIRED",
      message: "Ticket number is required.",
    });
  }

  try {
    const [rows] = await db.execute(
      `
        SELECT
          ft.ticket_id,
          ft.ticket_number,
          ft.source_type,
          ft.student_id,
          s.student_number,

          CONCAT_WS(
            ' ',
            s.first_name,
            NULLIF(s.middle_name, ''),
            s.last_name
          ) AS student_name,

          ftt.transaction_type_id,
          ftt.transaction_code,
          ftt.transaction_name,
          ftt.workflow_type,

          ft.document_request_id,
          sdr.request_number,
          sdr.document_type,
          sdr.enrollment_id,

          e.academic_year_id,
          ay.academic_year,
          e.semester_id,
          sem.semester_name,
          e.enrollment_status,

          sdr.purpose,
          sdr.copies,
          sdr.requested_at,
          sdr.cancelled_at,
          sdr.cancellation_reason,

          ft.grade_id,
          ft.amount_due,
          ft.amount_paid,
          ft.payment_method,
          ft.receipt_number,
          ft.payment_status,
          ft.finance_remarks,

          ft.registrar_remarks,
          ft.paid_by,
          ft.paid_at,
          ft.registrar_processed_by,
          ft.registrar_started_at,
          ft.registrar_completed_at,
          ft.created_at,
          ft.updated_at

        FROM finance_tickets ft

        INNER JOIN students s
          ON s.student_id = ft.student_id

        INNER JOIN finance_transaction_types ftt
          ON ftt.transaction_type_id = ft.transaction_type_id

        LEFT JOIN student_document_requests sdr
          ON sdr.request_id = ft.document_request_id

        LEFT JOIN enrollments e
          ON e.enrollment_id = sdr.enrollment_id

        LEFT JOIN academic_years ay
          ON ay.academic_year_id = e.academic_year_id

        LEFT JOIN semesters sem
          ON sem.semester_id = e.semester_id

        WHERE ft.ticket_number = ?

        LIMIT 1
      `,
      [ticketNumber],
    );

    if (rows.length === 0) {
      return res.status(404).json({
        success: false,
        code: "FINANCE_TICKET_NOT_FOUND",
        message: "Finance ticket was not found.",
      });
    }

    const row = rows[0];

    const ticket = {
      ticket_id: Number(row.ticket_id),
      ticket_number: row.ticket_number,
      source_type: row.source_type,

      student: {
        student_id: Number(row.student_id),
        student_number: row.student_number,
        student_name: row.student_name,
      },

      transaction: {
        transaction_type_id: Number(row.transaction_type_id),
        transaction_code: row.transaction_code,
        transaction_name: row.transaction_name,
        workflow_type: row.workflow_type,
      },

      document_request:
        row.document_request_id !== null
          ? {
              request_id: Number(row.document_request_id),
              request_number: row.request_number,
              document_type: row.document_type,
              enrollment_id:
                row.enrollment_id === null ? null : Number(row.enrollment_id),
              academic_period:
                row.enrollment_id !== null
                  ? {
                      academic_year_id: row.academic_year_id
                        ? Number(row.academic_year_id)
                        : null,
                      academic_year: row.academic_year || null,
                      semester_id: row.semester_id
                        ? Number(row.semester_id)
                        : null,
                      semester_name: row.semester_name || null,
                      enrollment_status: row.enrollment_status || null,
                    }
                  : null,
              purpose: row.purpose,
              copies: Number(row.copies ?? 1),
              requested_at: row.requested_at,
              cancelled_at: row.cancelled_at,
              cancellation_reason: row.cancellation_reason,
            }
          : null,

      grade_id: row.grade_id === null ? null : Number(row.grade_id),

      payment: {
        amount_due: row.amount_due === null ? null : Number(row.amount_due),
        amount_paid: Number(row.amount_paid ?? 0),
        payment_method: row.payment_method,
        receipt_number: row.receipt_number,
        payment_status: row.payment_status,
        finance_remarks: row.finance_remarks,
        paid_by: row.paid_by === null ? null : Number(row.paid_by),
        paid_at: row.paid_at,
      },

      registrar: {
        status: row.registrar_status,
        remarks: row.registrar_remarks,
        processed_by:
          row.registrar_processed_by === null
            ? null
            : Number(row.registrar_processed_by),
        started_at: row.registrar_started_at,
        completed_at: row.registrar_completed_at,
      },

      created_at: row.created_at,
      updated_at: row.updated_at,
    };

    return res.status(200).json({
      success: true,
      code: "FINANCE_TICKET_RETRIEVED",
      ticket,
    });
  } catch (error) {
    console.error("GET FINANCE TICKET ERROR:", error);

    return res.status(500).json({
      success: false,
      code: "FINANCE_TICKET_LOAD_FAILED",
      message: "Failed to load the Finance ticket.",
    });
  }
});

router.post("/manual", async (req, res) => {
  const financeUserId = getFinanceUserId(req, res);

  if (!financeUserId) {
    return;
  }

  let connection;
  let transactionActive = false;

  try {
    // 1. Validate request fields
    const body = req.body;

    if (!body || typeof body !== "object" || Array.isArray(body)) {
      throw ticketAssessmentError(
        400,
        "INVALID_MANUAL_TRANSACTION_REQUEST",
        "A valid transaction request is required.",
      );
    }

    const allowedFields = new Set([
      "student_id",
      "transaction_code",
      "amount_due",
      "remarks",
      "last_attendance_at_ptc",
      "payment_description",
    ]);

    const unsupportedFields = Object.keys(body).filter(
      (field) => !allowedFields.has(field),
    );

    if (unsupportedFields.length > 0) {
      throw ticketAssessmentError(
        400,
        "UNSUPPORTED_ASSESSMENT_FIELDS",
        "The request contains unsupported transaction fields.",
      );
    }

    const studentId = validateAssessmentId(
      body.student_id,
      "INVALID_STUDENT_ID",
      "A valid student ID is required.",
    );

    const transactionCode =
      typeof body.transaction_code === "string"
        ? body.transaction_code.trim().toUpperCase()
        : "";

    if (!transactionCode || transactionCode.length > 50) {
      throw ticketAssessmentError(
        400,
        "TRANSACTION_CODE_REQUIRED",
        "A valid transaction code is required.",
      );
    }

    const lastAttendance = validateLastAttendance(body.last_attendance_at_ptc);

    const financeRemarks = cleanOptionalText(body.remarks, 500);

    // 2. Validate optional requested amount
    const hasRequestedAmount =
      body.amount_due !== undefined &&
      body.amount_due !== null &&
      body.amount_due !== "";

    let requestedAmount = null;

    if (hasRequestedAmount) {
      if (!["number", "string"].includes(typeof body.amount_due)) {
        throw ticketAssessmentError(
          400,
          "INVALID_ASSESSMENT_AMOUNT",
          "A valid assessment amount is required.",
        );
      }

      requestedAmount = validateAssessmentAmount(body.amount_due);
    }

    // 3. Start database transaction
    connection = await db.getConnection();

    await connection.beginTransaction();

    transactionActive = true;

    // 4. Retrieve student information
    const [studentRows] = await connection.execute(
      `
        SELECT
          s.student_id,
          s.student_number,
          s.first_name,
          s.middle_name,
          s.last_name,
          s.course_id,
          c.course_code,
          s.year_level,
          s.section_id,
          sec.section_name

        FROM students s

        LEFT JOIN courses c
          ON c.course_id = s.course_id

        LEFT JOIN sections sec
          ON sec.section_id = s.section_id

        WHERE s.student_id = ?

        LIMIT 1

        FOR UPDATE
      `,
      [studentId],
    );

    if (studentRows.length === 0) {
      throw ticketAssessmentError(
        404,
        "STUDENT_NOT_FOUND",
        "Student was not found.",
      );
    }

    const student = buildStudentAssessmentSnapshot(studentRows[0]);

    // 5. Retrieve transaction type
    const [typeRows] = await connection.execute(
      `
        SELECT
          transaction_type_id

        FROM finance_transaction_types

        WHERE transaction_code = ?

        LIMIT 1

        FOR UPDATE
      `,
      [transactionCode],
    );

    if (typeRows.length === 0) {
      throw ticketAssessmentError(
        404,
        "FINANCE_TRANSACTION_TYPE_NOT_FOUND",
        "Finance transaction type was not found.",
      );
    }

    const transactionType = await getAssessmentTransactionType({
      transactionTypeId: typeRows[0].transaction_type_id,

      requester: "FINANCE",

      executor: connection,

      lockForWrite: true,
    });

    // Preserve existing manual ticket workflow restrictions
    if (
      transactionType.workflow_type !== "FINANCE_ONLY" ||
      Number(transactionType.requires_grade_reference) !== 0
    ) {
      throw ticketAssessmentError(
        403,
        "MANUAL_TRANSACTION_NOT_ALLOWED",
        "This transaction requires a different request workflow.",
      );
    }

    // 6. Determine payment description
    const paymentDescription = resolvePaymentDescription(
      transactionType,
      body.payment_description,
    );

    // 7. Determine authorized assessment amount
    const allowAmountOverride =
      Number(transactionType.allow_amount_override) === 1;

    const defaultAmount =
      transactionType.default_amount === null
        ? null
        : validateAssessmentAmount(transactionType.default_amount);

    let finalAmountDue;

    if (allowAmountOverride) {
      finalAmountDue = requestedAmount ?? defaultAmount;

      if (finalAmountDue === null) {
        throw ticketAssessmentError(
          400,
          "AMOUNT_DUE_REQUIRED",
          "Finance must provide an assessment amount.",
        );
      }
    } else {
      if (defaultAmount === null) {
        throw ticketAssessmentError(
          409,
          "ASSESSMENT_AMOUNT_NOT_CONFIGURED",
          "This transaction has no configured fixed amount.",
        );
      }

      if (
        requestedAmount !== null &&
        !moneyEquals(requestedAmount, defaultAmount)
      ) {
        throw ticketAssessmentError(
          409,
          "AMOUNT_OVERRIDE_NOT_ALLOWED",
          "The configured transaction amount cannot be changed.",
        );
      }

      finalAmountDue = defaultAmount;
    }

    // 8. Resolve authenticated Finance officer
    const officer = await resolveFinanceOfficer({
      connection,
      userId: financeUserId,
    });

    // 9. Create Finance ticket
    const [insertResult] = await connection.execute(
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
          finance_remarks,
          created_by
        )

        VALUES (
          CONCAT('TMP-', UUID()),
          ?,
          ?,
          NULL,
          NULL,
          'FINANCE_MANUAL',
          ?,
          0.00,
          'Pending Payment',
          'Pending',
          ?,
          ?
        )
      `,
      [
        student.student_id,
        Number(transactionType.transaction_type_id),
        finalAmountDue,
        financeRemarks,
        financeUserId,
      ],
    );

    const ticketId = Number(insertResult.insertId);

    const year = new Date().getFullYear();

    const ticketNumber = `FIN-${transactionType.transaction_code.slice(0, 24)}-${year}-${String(
      ticketId,
    ).padStart(6, "0")}`;

    const [ticketNumberUpdate] = await connection.execute(
      `
          UPDATE finance_tickets

          SET ticket_number = ?

          WHERE ticket_id = ?
        `,
      [ticketNumber, ticketId],
    );

    if (ticketNumberUpdate.affectedRows !== 1) {
      throw ticketAssessmentError(
        409,
        "FINANCE_TICKET_NUMBER_UPDATE_FAILED",
        "Failed to assign the Finance ticket number.",
      );
    }

    // 10. Create completed manual assessment
    const [assessmentResult] = await connection.execute(
      `
          INSERT INTO finance_ticket_assessments (
            ticket_id,
            last_attendance_at_ptc,
            student_name_snapshot,
            student_number_snapshot,
            program_year_section_snapshot,
            payment_category,
            payment_description,
            assessed_amount,
            assessment_method,
            assessed_by,
            assessed_at,
            officer_name_snapshot,
            officer_position_snapshot
          )

          VALUES (
            ?,
            ?,
            ?,
            ?,
            ?,
            ?,
            ?,
            ?,
            'MANUAL',
            ?,
            NOW(),
            ?,
            ?
          )
        `,
      [
        ticketId,

        lastAttendance,

        student.student_name_snapshot,

        student.student_number_snapshot,

        student.program_year_section_snapshot,

        transactionType.assessment_category,

        paymentDescription,

        finalAmountDue,

        financeUserId,

        officer.officer_name,

        officer.officer_position,
      ],
    );

    const assessmentId = Number(assessmentResult.insertId);

    // 11. Read the persisted assessment timestamp
    const [savedRows] = await connection.execute(
      `
        SELECT
          assessment_id,
          assessed_at

        FROM finance_ticket_assessments

        WHERE assessment_id = ?
          AND ticket_id = ?

        LIMIT 1
      `,
      [assessmentId, ticketId],
    );

    if (savedRows.length !== 1) {
      throw ticketAssessmentError(
        500,
        "ASSESSMENT_VERIFICATION_FAILED",
        "The created assessment could not be verified.",
      );
    }

    // 12. Commit ticket and assessment together
    await connection.commit();

    transactionActive = false;

    // 13. Return existing response structure
    // with additional assessment information
    return res.status(201).json({
      success: true,

      code: "FINANCE_MANUAL_TRANSACTION_CREATED",

      message:
        "Student Finance transaction and assessment created successfully.",

      ticket: {
        ticket_id: ticketId,

        ticket_number: ticketNumber,

        source_type: "FINANCE_MANUAL",

        student: {
          student_id: student.student_id,

          student_number: student.student_number_snapshot,

          student_name: student.student_name_snapshot,
        },

        transaction: {
          transaction_type_id: Number(transactionType.transaction_type_id),

          transaction_code: transactionType.transaction_code,

          transaction_name: transactionType.transaction_name,

          workflow_type: transactionType.workflow_type,
        },

        assessment: {
          assessment_id: assessmentId,

          assessment_status: "ASSESSED",

          assessment_method: "MANUAL",

          payment_category: transactionType.assessment_category,

          payment_description: paymentDescription,

          last_attendance_at_ptc: lastAttendance,

          program_year_section: student.program_year_section_snapshot,

          assessed_amount: Number(finalAmountDue),

          assessed_by: financeUserId,

          assessed_at: savedRows[0].assessed_at,

          officer_name: officer.officer_name,

          officer_position: officer.officer_position,

          can_proceed_to_payment: true,

          can_view_assessment_slip: true,

          can_print_assessment_slip: true,
        },

        payment: {
          amount_due: Number(finalAmountDue),

          amount_paid: 0,

          payment_status: "Pending Payment",
        },

        registrar: {
          status: "Pending",
        },

        remarks: financeRemarks,
      },
    });
  } catch (error) {
    if (connection && transactionActive) {
      try {
        await connection.rollback();
      } catch (rollbackError) {
        console.error(
          "MANUAL FINANCE TRANSACTION ROLLBACK ERROR:",
          rollbackError,
        );
      }
    }

    console.error("CREATE MANUAL FINANCE TRANSACTION ERROR:", error);

    const isKnownError =
      Number.isInteger(error.status) &&
      error.status >= 400 &&
      error.status < 500;

    return res.status(isKnownError ? error.status : 500).json({
      success: false,

      code: isKnownError
        ? error.code
        : "FINANCE_MANUAL_TRANSACTION_CREATE_FAILED",

      message: isKnownError
        ? error.message
        : "Failed to create the student Finance transaction.",
    });
  } finally {
    if (connection) {
      connection.release();
    }
  }
});

// ============================================================
// DECLINE A WRONG FINANCE TRANSACTION
//
// PATCH /api/finance/tickets/:ticketNumber/decline
//
// Finance may decline only unpaid Pending Payment tickets.
// Declined tickets use the existing Cancelled status.
// ============================================================

router.patch("/:ticketNumber/decline", async (req, res) => {
  const financeUserId = getFinanceUserId(req, res);

  if (!financeUserId) {
    return;
  }

  const ticketNumber = cleanTicketNumber(req.params.ticketNumber);
  const declineReason = cleanRequiredText(
    req.body?.reason ?? req.body?.remarks,
    500,
  );

  if (!ticketNumber) {
    return res.status(400).json({
      success: false,
      code: "TICKET_NUMBER_REQUIRED",
      message: "Ticket number is required.",
    });
  }

  if (!declineReason) {
    return res.status(400).json({
      success: false,
      code: "DECLINE_REASON_REQUIRED",
      message: "A reason is required when declining a transaction.",
    });
  }

  let connection;
  let transactionActive = false;

  try {
    connection = await db.getConnection();

    await connection.beginTransaction();
    transactionActive = true;

    const [ticketRows] = await connection.execute(
      `
        SELECT
          ft.ticket_id,
          ft.ticket_number,
          ft.source_type,
          ft.document_request_id,
          ft.payment_status,
          ft.registrar_status,
          ftt.workflow_type
        FROM finance_tickets ft
        INNER JOIN finance_transaction_types ftt
          ON ftt.transaction_type_id = ft.transaction_type_id
        WHERE ft.ticket_number = ?
        LIMIT 1
        FOR UPDATE
      `,
      [ticketNumber],
    );

    if (ticketRows.length === 0) {
      await connection.rollback();
      transactionActive = false;

      return res.status(404).json({
        success: false,
        code: "FINANCE_TICKET_NOT_FOUND",
        message: "Finance ticket was not found.",
      });
    }

    const ticket = ticketRows[0];

    if (ticket.payment_status === "Paid") {
      await connection.rollback();
      transactionActive = false;

      return res.status(409).json({
        success: false,
        code: "PAID_TICKET_CANNOT_BE_DECLINED",
        message:
          "A paid transaction cannot be declined. Use the appropriate refund process instead.",
      });
    }

    if (
      ticket.payment_status === "Cancelled" ||
      ticket.payment_status === "Refunded"
    ) {
      await connection.rollback();
      transactionActive = false;

      return res.status(409).json({
        success: false,
        code: "TICKET_ALREADY_CLOSED",
        message: `This transaction is already ${ticket.payment_status}.`,
      });
    }

    if (ticket.payment_status !== "Pending Payment") {
      await connection.rollback();
      transactionActive = false;

      return res.status(409).json({
        success: false,
        code: "INVALID_DECLINE_STATUS",
        message:
          "Only transactions with Pending Payment status can be declined.",
        payment_status: ticket.payment_status,
      });
    }

    const nextRegistrarStatus =
      ticket.workflow_type === "FINANCE_ONLY" ? "Not Applicable" : "Cancelled";

    await connection.execute(
      `
        UPDATE finance_tickets
        SET
          payment_status = 'Cancelled',
          registrar_status = ?,
          finance_remarks = ?,
          paid_by = NULL,
          paid_at = NULL
        WHERE ticket_id = ?
      `,
      [nextRegistrarStatus, declineReason, Number(ticket.ticket_id)],
    );

    if (ticket.document_request_id !== null) {
      await connection.execute(
        `
          UPDATE student_document_requests
          SET
            cancelled_at = COALESCE(cancelled_at, NOW()),
            cancellation_reason = ?
          WHERE request_id = ?
        `,
        [declineReason, Number(ticket.document_request_id)],
      );
    }

    await connection.commit();
    transactionActive = false;

    return res.status(200).json({
      success: true,
      code: "FINANCE_TICKET_DECLINED",
      message: "Finance transaction declined successfully.",
      ticket: {
        ticket_id: Number(ticket.ticket_id),
        ticket_number: ticket.ticket_number,
        payment_status: "Cancelled",
        registrar_status: nextRegistrarStatus,
        declined_by: financeUserId,
        decline_reason: declineReason,
      },
    });
  } catch (error) {
    if (connection && transactionActive) {
      try {
        await connection.rollback();
      } catch (rollbackError) {
        console.error("DECLINE FINANCE TICKET ROLLBACK ERROR:", rollbackError);
      }
    }

    console.error("DECLINE FINANCE TICKET ERROR:", error);

    return res.status(500).json({
      success: false,
      code: "FINANCE_TICKET_DECLINE_FAILED",
      message: "Failed to decline the Finance transaction.",
    });
  } finally {
    if (connection) {
      connection.release();
    }
  }
});

router.patch("/:ticketNumber/pay", async (req, res) => {
  const financeUserId = getFinanceUserId(req, res);

  if (!financeUserId) {
    return;
  }

  const ticketNumber = cleanTicketNumber(req.params.ticketNumber);

  if (!ticketNumber) {
    return res.status(400).json({
      success: false,
      code: "TICKET_NUMBER_REQUIRED",
      message: "Ticket number is required.",
    });
  }

  // ==========================================================
  // PAYMENT METHOD
  // ==========================================================

  const paymentMethod = cleanRequiredText(req.body?.payment_method, 30);

  if (!paymentMethod || !ALLOWED_PAYMENT_METHODS.has(paymentMethod)) {
    return res.status(400).json({
      success: false,
      code: "INVALID_PAYMENT_METHOD",
      message: "Payment method must be Cash, GCash, Bank, or Online.",
    });
  }

  // ==========================================================
  // RECEIPT NUMBER
  // ==========================================================

  const receiptNumber =
    typeof req.body?.receipt_number === "string"
      ? req.body.receipt_number.trim()
      : "";

  if (!receiptNumber) {
    return res.status(400).json({
      success: false,
      code: "RECEIPT_NUMBER_REQUIRED",
      message: "Receipt number is required.",
    });
  }
  if (receiptNumber.length > 50) {
    return res.status(400).json({
      success: false,

      code: "INVALID_RECEIPT_NUMBER",

      message: "Receipt number must not exceed 50 characters.",
    });
  }
  // ==========================================================
  // AMOUNT PAID
  // ==========================================================

  const amountPaid = toMoney(req.body?.amount_paid);

  if (amountPaid === null || amountPaid <= 0) {
    return res.status(400).json({
      success: false,
      code: "INVALID_AMOUNT_PAID",
      message: "Amount paid must be greater than zero.",
    });
  }

  // ==========================================================
  // OPTIONAL AMOUNT DUE
  // ==========================================================

  const requestedAmountDue =
    req.body?.amount_due === undefined ? null : toMoney(req.body.amount_due);

  if (
    req.body?.amount_due !== undefined &&
    (requestedAmountDue === null || requestedAmountDue <= 0)
  ) {
    return res.status(400).json({
      success: false,
      code: "INVALID_AMOUNT_DUE",
      message: "Amount due must be greater than zero.",
    });
  }

  const financeRemarks = cleanOptionalText(req.body?.remarks, 500);

  let connection;
  let transactionActive = false;

  try {
    // ========================================================
    // 1. START DATABASE TRANSACTION
    // ========================================================

    connection = await db.getConnection();

    await connection.beginTransaction();

    transactionActive = true;

    // ========================================================
    // 2. LOCK TICKET
    // ========================================================

    const [ticketRows] = await connection.execute(
      `
          SELECT
            ft.ticket_id,
            ft.ticket_number,

            ft.student_id,

            ft.transaction_type_id,

            ftt.transaction_code,
            ftt.transaction_name,
            ftt.workflow_type,

            ft.source_type,

            ft.document_request_id,
            ft.grade_id,

            ft.amount_due,
            ft.amount_paid,

            ft.payment_method,
            ft.receipt_number,

            ft.payment_status,
            ft.registrar_status,

            s.student_number,

            CONCAT_WS(
              ' ',
              s.first_name,
              NULLIF(s.middle_name, ''),
              s.last_name
            ) AS student_name,

            sdr.request_number,
            sdr.document_type,

            sdr.enrollment_id,

            e.academic_year_id,
            ay.academic_year,

            e.semester_id,
            sem.semester_name,

            e.enrollment_status,

            sdr.purpose,
            sdr.copies,
            sdr.requested_at,
            sdr.cancelled_at

          FROM finance_tickets ft

          INNER JOIN students s
            ON s.student_id =
               ft.student_id

          INNER JOIN finance_transaction_types ftt
            ON ftt.transaction_type_id =
               ft.transaction_type_id

          LEFT JOIN student_document_requests sdr
            ON sdr.request_id =
               ft.document_request_id

          LEFT JOIN enrollments e
            ON e.enrollment_id =
               sdr.enrollment_id

          LEFT JOIN academic_years ay
            ON ay.academic_year_id =
               e.academic_year_id

          LEFT JOIN semesters sem
            ON sem.semester_id =
               e.semester_id

          WHERE ft.ticket_number = ?

          LIMIT 1

          FOR UPDATE
        `,
      [ticketNumber],
    );

    if (ticketRows.length === 0) {
      await connection.rollback();

      transactionActive = false;

      return res.status(404).json({
        success: false,
        code: "FINANCE_TICKET_NOT_FOUND",
        message: "Finance ticket was not found.",
      });
    }

    const ticket = ticketRows[0];

    // ========================================================
    // 3. CHECK DOCUMENT REQUEST CANCELLATION
    // ========================================================

    if (ticket.document_request_id !== null && ticket.cancelled_at !== null) {
      await connection.rollback();

      transactionActive = false;

      return res.status(409).json({
        success: false,
        code: "DOCUMENT_REQUEST_CANCELLED",
        message:
          "Payment cannot be accepted because this document request has been cancelled.",
      });
    }

    // ========================================================
    // 4. CHECK PAYMENT STATUS
    // ========================================================

    if (ticket.payment_status === "Paid") {
      await connection.rollback();

      transactionActive = false;

      return res.status(409).json({
        success: false,
        code: "TICKET_ALREADY_PAID",
        message: "This Finance ticket has already been paid.",

        ticket: {
          ticket_number: ticket.ticket_number,

          payment_status: ticket.payment_status,

          registrar_status: ticket.registrar_status,

          amount_due:
            ticket.amount_due === null ? null : Number(ticket.amount_due),

          amount_paid: Number(ticket.amount_paid ?? 0),

          receipt_number: ticket.receipt_number,
        },
      });
    }

    if (
      ticket.payment_status === "Cancelled" ||
      ticket.payment_status === "Refunded"
    ) {
      await connection.rollback();

      transactionActive = false;

      return res.status(409).json({
        success: false,
        code: "TICKET_NOT_PAYABLE",
        message: `This ticket cannot be paid because its payment status is ${ticket.payment_status}.`,
      });
    }

    if (ticket.payment_status !== "Pending Payment") {
      await connection.rollback();

      transactionActive = false;

      return res.status(409).json({
        success: false,
        code: "INVALID_PAYMENT_STATUS",
        message: "This ticket is not currently waiting for payment.",
      });
    }

    // ========================================================
    // 5. VALIDATE WORKFLOW STATUS
    // ========================================================
    if (ticket.workflow_type === "FINANCE_ONLY") {
      if (
        !["In Process", "Not Applicable", "Pending"].includes(
          ticket.registrar_status,
        )
      ) {
        await connection.rollback();
        transactionActive = false;

        return res.status(409).json({
          success: false,
          code: "INVALID_REGISTRAR_STATUS",
          message:
            "Finance-only transactions must have Registrar status In Process.",
        });
      }
    } else {
      if (ticket.registrar_status !== "Pending") {
        await connection.rollback();
        transactionActive = false;

        return res.status(409).json({
          success: false,
          code: "INVALID_REGISTRAR_STATUS",
          message: "The Registrar status is not valid for a new payment.",
        });
      }
    }

    // ========================================================
    // 5A. VALIDATE TRANSACTION ASSESSMENT BEFORE PAYMENT
    // ========================================================

    const [assessmentRows] = await connection.execute(
      `
    SELECT
      assessment_id,
      ticket_id,
      assessment_method,
      assessed_amount,
      assessed_at,
      assessed_by,
      officer_name_snapshot,
      officer_position_snapshot

    FROM finance_ticket_assessments

    WHERE ticket_id = ?

    LIMIT 1
    FOR UPDATE
  `,
      [ticket.ticket_id],
    );
    const assessment = assessmentRows[0] ?? null;

    // Require an assessment for supported transaction workflows
    const requiresAssessment = ["FINANCE_ONLY", "DOCUMENT_REQUEST"].includes(
      ticket.workflow_type,
    );

    // Prevent payment without an assessment record
    if (requiresAssessment && !assessment) {
      await connection.rollback();

      transactionActive = false;

      return res.status(409).json({
        success: false,

        code: "ASSESSMENT_RECORD_REQUIRED",

        message:
          "This transaction requires a valid assessment record before payment can be recorded.",

        assessment_status: "MISSING_ASSESSMENT",

        ticket_number: ticket.ticket_number,
      });
    }

    // Existing assessment-based transactions
    if (assessment) {
      const isCompletedAssessment =
        ["AUTOMATIC", "MANUAL"].includes(assessment.assessment_method) &&
        assessment.assessed_amount !== null &&
        Number.isFinite(Number(assessment.assessed_amount)) &&
        Number(assessment.assessed_amount) > 0 &&
        assessment.assessed_at !== null &&
        Boolean(assessment.officer_name_snapshot?.trim()) &&
        Boolean(assessment.officer_position_snapshot?.trim()) &&
        ((assessment.assessment_method === "AUTOMATIC" &&
          assessment.assessed_by === null) ||
          (assessment.assessment_method === "MANUAL" &&
            assessment.assessed_by !== null));

      // Block payment while assessment is incomplete
      if (!isCompletedAssessment) {
        await connection.rollback();

        transactionActive = false;

        return res.status(409).json({
          success: false,

          code: "ASSESSMENT_REQUIRED_BEFORE_PAYMENT",

          message:
            "This transaction must be assessed before payment can be recorded.",

          assessment_status: "PENDING_ASSESSMENT",
        });
      }

      // Ensure the ticket amount matches the completed assessment
      if (
        ticket.amount_due === null ||
        !moneyEquals(
          Number(ticket.amount_due),
          Number(assessment.assessed_amount),
        )
      ) {
        await connection.rollback();

        transactionActive = false;

        return res.status(409).json({
          success: false,

          code: "ASSESSMENT_AMOUNT_MISMATCH",

          message: "The ticket amount does not match the completed assessment.",

          assessed_amount: Number(assessment.assessed_amount),

          amount_due:
            ticket.amount_due === null ? null : Number(ticket.amount_due),
        });
      }
    }
    // ========================================================
    // 6. DETERMINE AMOUNT DUE
    // ========================================================

    const currentAmountDue =
      ticket.amount_due === null ? null : Number(ticket.amount_due);

    let finalAmountDue = currentAmountDue;

    if (finalAmountDue === null) {
      if (requestedAmountDue === null || requestedAmountDue <= 0) {
        await connection.rollback();

        transactionActive = false;

        return res.status(400).json({
          success: false,
          code: "AMOUNT_DUE_REQUIRED",
          message:
            "This ticket does not have an amount due yet. Finance must provide amount_due before completing payment.",
        });
      }

      finalAmountDue = requestedAmountDue;
    }

    // ========================================================
    // 7. DO NOT CHANGE EXISTING AMOUNT DUE
    // ========================================================

    if (
      currentAmountDue !== null &&
      requestedAmountDue !== null &&
      !moneyEquals(currentAmountDue, requestedAmountDue)
    ) {
      await connection.rollback();

      transactionActive = false;

      return res.status(409).json({
        success: false,
        code: "AMOUNT_DUE_MISMATCH",
        message:
          "The submitted amount_due does not match the amount already assigned to this ticket.",

        amount_due: currentAmountDue,
      });
    }

    // ========================================================
    // 8. FULL PAYMENT REQUIRED
    // ========================================================

    if (!moneyEquals(amountPaid, finalAmountDue)) {
      await connection.rollback();

      transactionActive = false;

      return res.status(400).json({
        success: false,
        code: "FULL_PAYMENT_REQUIRED",
        message:
          "Amount paid must exactly match the amount due before the ticket can be marked Paid.",

        amount_due: finalAmountDue,

        amount_paid: amountPaid,
      });
    }

    // ========================================================
    // 9. DETERMINE NEXT REGISTRAR STATUS
    // ========================================================

    const nextRegistrarStatus =
      ticket.workflow_type === "FINANCE_ONLY"
        ? "Not Applicable"
        : "Ready for Processing";

    // Reserve the shared receipt number
    await reserveFinanceReceipt(connection, {
      receiptNumber,
      sourceType: "Service Ticket",
      sourceId: Number(ticket.ticket_id),
    });
    // ========================================================
    // 10. MARK PAYMENT AS PAID
    // ========================================================

    await connection.execute(
      `
        UPDATE finance_tickets

        SET
          amount_due = ?,
          amount_paid = ?,

          payment_method = ?,
          receipt_number = ?,

          payment_status = 'Paid',

          registrar_status = ?,

          finance_remarks = ?,

          paid_by = ?,
          paid_at = NOW()

        WHERE ticket_id = ?
      `,
      [
        finalAmountDue,
        amountPaid,
        paymentMethod,
        receiptNumber,
        nextRegistrarStatus,
        financeRemarks,
        financeUserId,
        Number(ticket.ticket_id),
      ],
    );

    // ========================================================
    // 11. COMMIT
    // ========================================================

    await connection.commit();

    transactionActive = false;

    // ========================================================
    // 12. SUCCESS RESPONSE
    // ========================================================

    return res.status(200).json({
      success: true,

      code: "FINANCE_TICKET_PAID",

      message:
        ticket.workflow_type === "FINANCE_ONLY"
          ? "Payment completed successfully."
          : "Payment completed successfully. The request is now ready for Registrar processing.",

      ticket: {
        ticket_id: Number(ticket.ticket_id),

        ticket_number: ticket.ticket_number,

        source_type: ticket.source_type,

        student: {
          student_id: Number(ticket.student_id),

          student_number: ticket.student_number,

          student_name: ticket.student_name,
        },

        transaction: {
          transaction_code: ticket.transaction_code,

          transaction_name: ticket.transaction_name,

          workflow_type: ticket.workflow_type,
        },

        document_request:
          ticket.document_request_id !== null
            ? {
                request_id: Number(ticket.document_request_id),

                request_number: ticket.request_number,

                document_type: ticket.document_type,

                enrollment_id:
                  ticket.enrollment_id === null ||
                  ticket.enrollment_id === undefined
                    ? null
                    : Number(ticket.enrollment_id),

                academic_period:
                  ticket.enrollment_id === null ||
                  ticket.enrollment_id === undefined
                    ? null
                    : {
                        academic_year_id:
                          ticket.academic_year_id === null ||
                          ticket.academic_year_id === undefined
                            ? null
                            : Number(ticket.academic_year_id),

                        academic_year: ticket.academic_year || null,

                        semester_id:
                          ticket.semester_id === null ||
                          ticket.semester_id === undefined
                            ? null
                            : Number(ticket.semester_id),

                        semester_name: ticket.semester_name || null,

                        enrollment_status: ticket.enrollment_status || null,
                      },

                purpose: ticket.purpose,

                copies: Number(ticket.copies ?? 1),

                requested_at: ticket.requested_at,
              }
            : null,

        payment: {
          amount_due: finalAmountDue,

          amount_paid: amountPaid,

          payment_method: paymentMethod,

          receipt_number: receiptNumber,

          payment_status: "Paid",

          paid_by: financeUserId,
        },

        registrar: {
          status: nextRegistrarStatus,
        },
      },
    });
  } catch (error) {
    if (connection && transactionActive) {
      try {
        await connection.rollback();
      } catch (rollbackError) {
        console.error("FINANCE PAYMENT ROLLBACK ERROR:", rollbackError);

        connection.destroy();
        connection = null;
      }
    }

    console.error("FINANCE PAYMENT ERROR:", error);

    if (
      error?.code === "ER_DUP_ENTRY" ||
      error?.code === "DUPLICATE_RECEIPT_NUMBER"
    ) {
      return res.status(409).json({
        success: false,

        code: "DUPLICATE_RECEIPT_NUMBER",

        message:
          "That receipt number or financial source has already been registered.",
      });
    }
    if ([400, 403].includes(error?.status)) {
      return res.status(error.status).json({
        success: false,
        code: error.code,
        message: error.message,
      });
    }

    if (["ER_LOCK_DEADLOCK", "ER_LOCK_WAIT_TIMEOUT"].includes(error?.code)) {
      return res.status(409).json({
        success: false,
        code: "FINANCE_PAYMENT_RETRY",
        message:
          "The financial records are temporarily busy. Please reload and retry.",
      });
    }
    return res.status(500).json({
      success: false,

      code: "FINANCE_PAYMENT_FAILED",

      message: "Failed to complete the Finance payment.",
    });
  } finally {
    if (connection) {
      connection.release();
    }
  }
});

export default router;
