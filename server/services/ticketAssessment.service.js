import db from "../db.js";

// Supported payment categories
const ASSESSMENT_CATEGORIES = new Set([
  "CERTIFICATION",
  "HONORABLE_DISMISSAL",
  "COG",
  "CAV",
  "CTC",
  "TOR",
  "COR",
  "OTHERS",
]);

// Assessment error handler
export function ticketAssessmentError(status, code, message) {
  const error = new Error(message);

  error.status = status;
  error.code = code;

  return error;
}

// Validate database identifiers
export function validateAssessmentId(
  value,
  code = "INVALID_ASSESSMENT_ID",
  message = "A valid identifier is required.",
) {
  const validType =
    typeof value === "number" ||
    (typeof value === "string" && /^[1-9]\d{0,9}$/.test(value));

  const id = Number(value);

  if (!validType || !Number.isInteger(id) || id <= 0 || id > 2147483647) {
    throw ticketAssessmentError(400, code, message);
  }

  return id;
}

// Validate required assessment text
function validateRequiredText(value, maxLength, code, fieldName) {
  if (typeof value !== "string") {
    throw ticketAssessmentError(400, code, `${fieldName} is required.`);
  }

  const text = value.trim();

  if (!text || [...text].length > maxLength) {
    throw ticketAssessmentError(
      400,
      code,
      `${fieldName} must contain 1 to ${maxLength} characters.`,
    );
  }

  return text;
}

// Validate Last Attendance at PTC
export function validateLastAttendance(value) {
  return validateRequiredText(
    value,
    100,
    "INVALID_LAST_ATTENDANCE",
    "Last Attendance at PTC",
  );
}

// Validate monetary amounts
export function validateAssessmentAmount(value) {
  const amount = String(value ?? "").trim();

  if (!/^\d{1,10}(\.\d{1,2})?$/.test(amount)) {
    throw ticketAssessmentError(
      400,
      "INVALID_ASSESSMENT_AMOUNT",
      "A valid assessment amount is required.",
    );
  }

  const numericAmount = Number(amount);

  if (
    !Number.isFinite(numericAmount) ||
    numericAmount <= 0 ||
    numericAmount > 9999999999.99
  ) {
    throw ticketAssessmentError(
      400,
      "INVALID_ASSESSMENT_AMOUNT",
      "The assessment amount must be greater than zero.",
    );
  }

  return numericAmount.toFixed(2);
}

// Resolve assessment method
export function resolveAssessmentMethod(transactionType) {
  if (!ASSESSMENT_CATEGORIES.has(transactionType.assessment_category)) {
    throw ticketAssessmentError(
      409,
      "ASSESSMENT_CATEGORY_NOT_CONFIGURED",
      "The transaction assessment category is not configured.",
    );
  }

  const autoAssessEnabled = Number(transactionType.auto_assess_enabled);

  if (autoAssessEnabled === 0) {
    return {
      assessment_method: "MANUAL",
      assessed_amount: null,
    };
  }

  if (
    autoAssessEnabled !== 1 ||
    Number(transactionType.allow_amount_override) !== 0
  ) {
    throw ticketAssessmentError(
      409,
      "INVALID_ASSESSMENT_CONFIGURATION",
      "The automatic assessment configuration is invalid.",
    );
  }

  let assessedAmount;

  try {
    assessedAmount = validateAssessmentAmount(transactionType.default_amount);
  } catch {
    throw ticketAssessmentError(
      409,
      "INVALID_AUTOMATIC_ASSESSMENT_AMOUNT",
      "The automatic assessment price is not configured correctly.",
    );
  }

  return {
    assessment_method: "AUTOMATIC",
    assessed_amount: assessedAmount,
  };
}

// Resolve payment description
export function resolvePaymentDescription(transactionType, customDescription) {
  if (transactionType.transaction_code === "OTHERS") {
    return validateRequiredText(
      customDescription,
      150,
      "PAYMENT_DESCRIPTION_REQUIRED",
      "Payment description",
    );
  }

  return validateRequiredText(
    transactionType.transaction_name,
    150,
    "INVALID_PAYMENT_DESCRIPTION",
    "Payment description",
  );
}

// Retrieve an eligible transaction type
export async function getAssessmentTransactionType({
  transactionTypeId,
  requester = "STUDENT",
  executor = db,
  lockForWrite = false,
}) {
  const id = validateAssessmentId(
    transactionTypeId,
    "INVALID_TRANSACTION_TYPE_ID",
    "A valid transaction type is required.",
  );

  if (!["STUDENT", "FINANCE"].includes(requester)) {
    throw ticketAssessmentError(
      400,
      "INVALID_ASSESSMENT_REQUESTER",
      "The assessment requester is invalid.",
    );
  }

  if (lockForWrite && executor === db) {
    throw ticketAssessmentError(
      500,
      "ASSESSMENT_TRANSACTION_REQUIRED",
      "Assessment locking requires a transaction connection.",
    );
  }

  const lockClause = lockForWrite ? "FOR UPDATE" : "";

  const [rows] = await executor.execute(
    `
      SELECT
        transaction_type_id,
        transaction_code,
        transaction_name,
        assessment_category,
        description,
        workflow_type,
        requires_grade_reference,
        allow_student_request,
        allow_manual_creation,
        allow_amount_override,
        default_amount,
        auto_assess_enabled,
        is_active

      FROM finance_transaction_types

      WHERE transaction_type_id = ?

      LIMIT 1
      ${lockClause}
    `,
    [id],
  );

  const transactionType = rows[0];

  if (!transactionType) {
    throw ticketAssessmentError(
      404,
      "TRANSACTION_TYPE_NOT_FOUND",
      "The requested transaction type was not found.",
    );
  }

  if (Number(transactionType.is_active) !== 1) {
    throw ticketAssessmentError(
      409,
      "TRANSACTION_TYPE_INACTIVE",
      "The requested transaction is currently unavailable.",
    );
  }

  if (
    requester === "STUDENT" &&
    Number(transactionType.allow_student_request) !== 1
  ) {
    throw ticketAssessmentError(
      403,
      "STUDENT_TRANSACTION_NOT_ALLOWED",
      "Students cannot request this transaction.",
    );
  }

  if (
    requester === "FINANCE" &&
    Number(transactionType.allow_manual_creation) !== 1
  ) {
    throw ticketAssessmentError(
      403,
      "MANUAL_TRANSACTION_NOT_ALLOWED",
      "This transaction cannot be manually created by Finance.",
    );
  }

  const assessment = resolveAssessmentMethod(transactionType);

  return {
    ...transactionType,
    assessment_method: assessment.assessment_method,
    assessed_amount: assessment.assessed_amount,
  };
}
// Normalize student information for assessment snapshots
function normalizeSnapshotText(value) {
  return value === null || value === undefined ? "" : String(value).trim();
}

// Retrieve authenticated student information
export async function getStudentAssessmentSnapshot({
  authenticatedUser,
  executor = db,
}) {
  if (!authenticatedUser) {
    throw ticketAssessmentError(
      401,
      "AUTHENTICATION_REQUIRED",
      "Authentication is required.",
    );
  }

  if (authenticatedUser.role_name !== "Student") {
    throw ticketAssessmentError(
      403,
      "STUDENT_ACCESS_REQUIRED",
      "Student access is required.",
    );
  }

  const userId = validateAssessmentId(
    authenticatedUser.user_id,
    "INVALID_AUTHENTICATED_USER",
    "Authenticated user ID is invalid.",
  );

  const [rows] = await executor.execute(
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

      WHERE s.user_id = ?

      LIMIT 1
    `,
    [userId],
  );

  const student = rows[0];

  if (!student) {
    throw ticketAssessmentError(
      404,
      "STUDENT_PROFILE_NOT_FOUND",
      "No Student profile is connected to this account.",
    );
  }

  return buildStudentAssessmentSnapshot(student);
}

// Build assessment snapshots from a database student record
export function buildStudentAssessmentSnapshot(student) {
  const studentId = validateAssessmentId(
    student.student_id,
    "INVALID_STUDENT_PROFILE",
    "The student profile is invalid.",
  );

  // Build the complete student name
  const studentName = [
    student.first_name,
    student.middle_name,
    student.last_name,
  ]
    .map(normalizeSnapshotText)
    .filter(Boolean)
    .join(" ");

  const studentNumber = normalizeSnapshotText(student.student_number);

  if (
    !studentName ||
    [...studentName].length > 305 ||
    !studentNumber ||
    [...studentNumber].length > 20
  ) {
    throw ticketAssessmentError(
      409,
      "INCOMPLETE_STUDENT_PROFILE",
      "Student identity information is incomplete or invalid.",
    );
  }

  // Retrieve the current academic information
  const program = normalizeSnapshotText(student.course_code) || "Not Assigned";

  const yearLevel = normalizeSnapshotText(student.year_level);

  const year = /^[1-9]\d*$/.test(yearLevel)
    ? `Year ${yearLevel}`
    : "Year Not Assigned";

  const section =
    normalizeSnapshotText(student.section_name) || "No Section Assigned";

  const programYearSection = [program, year, section].join(" / ");

  if ([...programYearSection].length > 255) {
    throw ticketAssessmentError(
      409,
      "INVALID_STUDENT_ACADEMIC_INFORMATION",
      "Student academic information exceeds the allowed length.",
    );
  }

  return {
    student_id: studentId,
    student_name_snapshot: studentName,
    student_number_snapshot: studentNumber,
    program_year_section_snapshot: programYearSection,
  };
}
// Create the assessment for a newly created student ticket
export async function createStudentTicketAssessment({
  connection,
  ticketId,
  authenticatedUser,
  lastAttendance,
  customDescription,
  automaticOfficer = null,
}) {
  // Require a dedicated database transaction connection
  if (
    !connection ||
    connection === db ||
    typeof connection.execute !== "function" ||
    typeof connection.rollback !== "function"
  ) {
    throw ticketAssessmentError(
      500,
      "ASSESSMENT_TRANSACTION_REQUIRED",
      "Assessment creation requires a database transaction.",
    );
  }

  const validTicketId = validateAssessmentId(
    ticketId,
    "INVALID_TICKET_ID",
    "A valid Finance ticket is required.",
  );

  const attendance = validateLastAttendance(lastAttendance);

  // Retrieve authenticated student information
  const student = await getStudentAssessmentSnapshot({
    authenticatedUser,
    executor: connection,
  });

  // Retrieve and lock the newly created Finance ticket
  const [ticketRows] = await connection.execute(
    `
      SELECT
        ticket_id,
        student_id,
        transaction_type_id,
        document_request_id,
        source_type,
        amount_due,
        amount_paid,
        payment_status
      FROM finance_tickets
      WHERE ticket_id = ?
      LIMIT 1
      FOR UPDATE
    `,
    [validTicketId],
  );

  const ticket = ticketRows[0];

  if (!ticket) {
    throw ticketAssessmentError(
      404,
      "FINANCE_TICKET_NOT_FOUND",
      "The Finance ticket was not found.",
    );
  }

  // Prevent assessment of another student's ticket
  if (
    Number(ticket.student_id) !== student.student_id ||
    ticket.source_type !== "STUDENT_REQUEST"
  ) {
    throw ticketAssessmentError(
      403,
      "ASSESSMENT_TICKET_ACCESS_DENIED",
      "You cannot create an assessment for this ticket.",
    );
  }

  // Only unpaid tickets with no assigned amount are eligible
  if (
    ticket.payment_status !== "Pending Payment" ||
    Number(ticket.amount_paid) !== 0 ||
    ticket.amount_due !== null
  ) {
    throw ticketAssessmentError(
      409,
      "TICKET_NOT_ELIGIBLE_FOR_ASSESSMENT",
      "The ticket is not eligible for assessment.",
    );
  }

  // Prevent duplicate assessment records
  const [existingAssessments] = await connection.execute(
    `
      SELECT assessment_id
      FROM finance_ticket_assessments
      WHERE ticket_id = ?
      LIMIT 1
      FOR UPDATE
    `,
    [validTicketId],
  );

  if (existingAssessments.length > 0) {
    throw ticketAssessmentError(
      409,
      "ASSESSMENT_ALREADY_EXISTS",
      "An assessment already exists for this ticket.",
    );
  }

  // Retrieve the authorized transaction configuration
  const transactionType = await getAssessmentTransactionType({
    transactionTypeId: ticket.transaction_type_id,
    requester: "STUDENT",
    executor: connection,
    lockForWrite: true,
  });

  // Document transactions must have a linked request
  if (
    transactionType.workflow_type === "DOCUMENT_REQUEST" &&
    !ticket.document_request_id
  ) {
    throw ticketAssessmentError(
      409,
      "DOCUMENT_REQUEST_REQUIRED",
      "A linked document request is required.",
    );
  }

  // Resolve the payment description
  const paymentDescription = resolvePaymentDescription(
    transactionType,
    customDescription,
  );

  const isAutomatic = transactionType.assessment_method === "AUTOMATIC";

  // Pending manual assessments have no completed method yet
  const assessmentMethod = isAutomatic ? "AUTOMATIC" : null;

  const assessedAmount = isAutomatic ? transactionType.assessed_amount : null;

  let officerName = null;
  let officerPosition = null;

  // Automatic assessments require authorized officer details
  if (isAutomatic) {
    officerName = validateRequiredText(
      automaticOfficer?.name,
      150,
      "ASSESSMENT_OFFICER_NOT_CONFIGURED",
      "Assessment officer name",
    );

    officerPosition = validateRequiredText(
      automaticOfficer?.position,
      150,
      "ASSESSMENT_OFFICER_POSITION_NOT_CONFIGURED",
      "Assessment officer position",
    );
  }

  // Create the official assessment record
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
        ?,
        NULL,
        CASE
          WHEN ? = 1 THEN NOW()
          ELSE NULL
        END,
        ?,
        ?
      )
    `,
    [
      validTicketId,
      attendance,
      student.student_name_snapshot,
      student.student_number_snapshot,
      student.program_year_section_snapshot,
      transactionType.assessment_category,
      paymentDescription,
      assessedAmount,
      assessmentMethod,
      isAutomatic ? 1 : 0,
      officerName,
      officerPosition,
    ],
  );

  // Synchronize the Finance ticket amount
  if (isAutomatic) {
    const [updateResult] = await connection.execute(
      `
        UPDATE finance_tickets
        SET amount_due = ?
        WHERE ticket_id = ?
          AND payment_status = 'Pending Payment'
          AND amount_paid = 0
          AND amount_due IS NULL
      `,
      [assessedAmount, validTicketId],
    );

    if (updateResult.affectedRows !== 1) {
      throw ticketAssessmentError(
        409,
        "ASSESSMENT_AMOUNT_SYNC_FAILED",
        "Failed to synchronize the assessment amount.",
      );
    }
  }

  // Return the created assessment information
  return {
    assessment_id: Number(assessmentResult.insertId),
    ticket_id: validTicketId,
    student_id: student.student_id,

    transaction_type_id: Number(transactionType.transaction_type_id),

    transaction_code: transactionType.transaction_code,

    transaction_name: transactionType.transaction_name,

    last_attendance_at_ptc: attendance,

    student_name_snapshot: student.student_name_snapshot,

    student_number_snapshot: student.student_number_snapshot,

    program_year_section_snapshot: student.program_year_section_snapshot,

    payment_category: transactionType.assessment_category,

    payment_description: paymentDescription,

    assessment_method: assessmentMethod,

    configured_assessment_method: transactionType.assessment_method,

    assessment_status: isAutomatic ? "ASSESSED" : "PENDING_ASSESSMENT",

    assessed_amount: assessedAmount,

    amount_due: assessedAmount,

    officer_name_snapshot: officerName,

    officer_position_snapshot: officerPosition,

    payment_status: "Pending Payment",

    can_proceed_to_payment: isAutomatic,
  };
}
// ============================================================
// COMPLETE MANUAL TICKET ASSESSMENT
// ============================================================

export async function completeManualTicketAssessment({
  assessmentId,
  authenticatedUser,
  requestedAmount,
  resolveFinanceOfficer,
}) {
  // 1. Validate authenticated Finance account
  if (!authenticatedUser || authenticatedUser.role_name !== "Finance") {
    throw ticketAssessmentError(
      403,
      "FINANCE_ACCESS_REQUIRED",
      "Finance access is required.",
    );
  }

  const userId = validateAssessmentId(
    authenticatedUser.user_id,
    "INVALID_AUTHENTICATED_USER",
    "Authenticated user ID is invalid.",
  );

  const validAssessmentId = validateAssessmentId(
    assessmentId,
    "INVALID_ASSESSMENT_ID",
    "A valid assessment ID is required.",
  );

  if (typeof resolveFinanceOfficer !== "function") {
    throw ticketAssessmentError(
      500,
      "FINANCE_OFFICER_RESOLVER_REQUIRED",
      "Finance officer verification is unavailable.",
    );
  }

  const connection = await db.getConnection();

  let transactionActive = false;

  try {
    await connection.beginTransaction();

    transactionActive = true;

    // 2. Locate the associated Finance ticket
    const [identityRows] = await connection.execute(
      `
        SELECT
          assessment_id,
          ticket_id

        FROM finance_ticket_assessments

        WHERE assessment_id = ?

        LIMIT 1
      `,
      [validAssessmentId],
    );

    if (identityRows.length === 0) {
      throw ticketAssessmentError(
        404,
        "ASSESSMENT_NOT_FOUND",
        "The requested assessment was not found.",
      );
    }

    const ticketId = Number(identityRows[0].ticket_id);

    // 3. Lock Finance ticket before assessment
    const [ticketRows] = await connection.execute(
      `
        SELECT
          ticket_id,
          ticket_number,
          student_id,
          transaction_type_id,
          document_request_id,
          amount_due,
          amount_paid,
          payment_status,
          registrar_status,
          receipt_number,
          paid_by,
          paid_at

        FROM finance_tickets

        WHERE ticket_id = ?

        FOR UPDATE
      `,
      [ticketId],
    );

    if (ticketRows.length === 0) {
      throw ticketAssessmentError(
        409,
        "ASSESSMENT_TICKET_NOT_FOUND",
        "The associated Finance ticket was not found.",
      );
    }

    const ticket = ticketRows[0];

    // 4. Lock assessment record
    const [assessmentRows] = await connection.execute(
      `
          SELECT
            assessment_id,
            ticket_id,
            payment_category,
            payment_description,
            assessment_method,
            assessed_amount,
            assessed_by,
            assessed_at,
            officer_name_snapshot,
            officer_position_snapshot

          FROM finance_ticket_assessments

          WHERE assessment_id = ?
            AND ticket_id = ?

          FOR UPDATE
        `,
      [validAssessmentId, ticketId],
    );

    if (assessmentRows.length === 0) {
      throw ticketAssessmentError(
        404,
        "ASSESSMENT_NOT_FOUND",
        "The requested assessment was not found.",
      );
    }

    const assessment = assessmentRows[0];

    // 5. Prevent repeated or completed assessments
    if (
      assessment.assessment_method !== null ||
      assessment.assessed_amount !== null ||
      assessment.assessed_by !== null ||
      assessment.assessed_at !== null ||
      assessment.officer_name_snapshot !== null ||
      assessment.officer_position_snapshot !== null
    ) {
      throw ticketAssessmentError(
        409,
        "ASSESSMENT_ALREADY_COMPLETED",
        "This assessment is already completed or contains existing assessment information.",
      );
    }

    // 6. Protect paid, cancelled and closed tickets
    if (
      ticket.payment_status !== "Pending Payment" ||
      Number(ticket.amount_paid) !== 0 ||
      ticket.receipt_number !== null ||
      ticket.paid_by !== null ||
      ticket.paid_at !== null ||
      ["Cancelled", "Rejected", "Done"].includes(ticket.registrar_status)
    ) {
      throw ticketAssessmentError(
        409,
        "TICKET_NOT_ELIGIBLE_FOR_ASSESSMENT",
        "This transaction is no longer eligible for assessment.",
      );
    }

    if (ticket.amount_due !== null) {
      throw ticketAssessmentError(
        409,
        "ASSESSMENT_AMOUNT_ALREADY_EXISTS",
        "The ticket already contains a payable amount.",
      );
    }

    // 7. Load current transaction pricing rules
    const [typeRows] = await connection.execute(
      `
        SELECT
          transaction_type_id,
          transaction_code,
          transaction_name,
          assessment_category,
          workflow_type,
          requires_grade_reference,
          default_amount,
          allow_amount_override,
          is_active

        FROM finance_transaction_types

        WHERE transaction_type_id = ?

        FOR UPDATE
      `,
      [ticket.transaction_type_id],
    );

    if (typeRows.length === 0) {
      throw ticketAssessmentError(
        409,
        "ASSESSMENT_TRANSACTION_TYPE_NOT_FOUND",
        "The transaction type could not be found.",
      );
    }

    const transactionType = typeRows[0];

    if (
      !["FINANCE_ONLY", "DOCUMENT_REQUEST"].includes(
        transactionType.workflow_type,
      ) ||
      Number(transactionType.requires_grade_reference) !== 0
    ) {
      throw ticketAssessmentError(
        409,
        "INVALID_ASSESSMENT_WORKFLOW",
        "This transaction uses an unsupported assessment workflow.",
      );
    }

    // 8. Verify linked document request
    if (transactionType.workflow_type === "DOCUMENT_REQUEST") {
      if (ticket.document_request_id === null) {
        throw ticketAssessmentError(
          409,
          "DOCUMENT_REQUEST_REQUIRED",
          "The linked document request is missing.",
        );
      }

      const [documentRows] = await connection.execute(
        `
            SELECT
              request_id,
              student_id,
              cancelled_at

            FROM student_document_requests

            WHERE request_id = ?

            FOR UPDATE
          `,
        [ticket.document_request_id],
      );

      const documentRequest = documentRows[0];

      if (
        !documentRequest ||
        Number(documentRequest.student_id) !== Number(ticket.student_id) ||
        documentRequest.cancelled_at !== null
      ) {
        throw ticketAssessmentError(
          409,
          "DOCUMENT_REQUEST_NOT_ELIGIBLE",
          "The linked document request is invalid or cancelled.",
        );
      }
    }

    // 9. Determine payable assessment amount
    const allowAmountOverride =
      Number(transactionType.allow_amount_override) === 1;

    const referenceAmount = transactionType.default_amount;

    const normalizeAmount = (value) => {
      if (
        !["number", "string"].includes(typeof value) ||
        !/^\d+(\.\d{1,2})?$/.test(String(value).trim())
      ) {
        throw ticketAssessmentError(
          400,
          "INVALID_ASSESSMENT_AMOUNT",
          "Enter a positive amount with up to two decimal places.",
        );
      }

      validateAssessmentAmount(value);

      const numeric = Number(value);

      if (
        !Number.isFinite(numeric) ||
        numeric <= 0 ||
        numeric > 9999999999.99
      ) {
        throw ticketAssessmentError(
          400,
          "INVALID_ASSESSMENT_AMOUNT",
          "The assessment amount is invalid.",
        );
      }

      return numeric.toFixed(2);
    };

    let finalAmount;

    if (allowAmountOverride) {
      finalAmount = normalizeAmount(requestedAmount);
    } else {
      if (referenceAmount === null || Number(referenceAmount) <= 0) {
        throw ticketAssessmentError(
          409,
          "ASSESSMENT_AMOUNT_NOT_CONFIGURED",
          "This transaction does not have a valid fixed amount.",
        );
      }

      finalAmount = normalizeAmount(referenceAmount);

      if (
        requestedAmount !== undefined &&
        requestedAmount !== null &&
        normalizeAmount(requestedAmount) !== finalAmount
      ) {
        throw ticketAssessmentError(
          409,
          "ASSESSMENT_AMOUNT_OVERRIDE_NOT_ALLOWED",
          "The configured transaction amount cannot be changed.",
        );
      }
    }

    // 10. Resolve authenticated Finance officer
    // The resolver will be implemented in Step 3.4.
    const officer = await resolveFinanceOfficer({
      connection,
      userId,
    });

    const officerName = String(officer?.officer_name ?? "").trim();

    const officerPosition = String(officer?.officer_position ?? "").trim();

    if (
      Number(officer?.user_id) !== userId ||
      !officerName ||
      !officerPosition ||
      officerName.length > 150 ||
      officerPosition.length > 150
    ) {
      throw ticketAssessmentError(
        409,
        "FINANCE_OFFICER_INFORMATION_REQUIRED",
        "Valid Finance officer information is required.",
      );
    }

    // 11. Complete assessment record
    const [assessmentUpdate] = await connection.execute(
      `
          UPDATE finance_ticket_assessments

          SET
            assessed_amount = ?,
            assessment_method = 'MANUAL',
            assessed_by = ?,
            assessed_at = NOW(),
            officer_name_snapshot = ?,
            officer_position_snapshot = ?

          WHERE assessment_id = ?
            AND assessment_method IS NULL
            AND assessed_amount IS NULL
            AND assessed_by IS NULL
            AND assessed_at IS NULL
        `,
      [finalAmount, userId, officerName, officerPosition, validAssessmentId],
    );

    if (assessmentUpdate.affectedRows !== 1) {
      throw ticketAssessmentError(
        409,
        "ASSESSMENT_UPDATE_CONFLICT",
        "The assessment could not be completed.",
      );
    }

    // 12. Synchronize Finance ticket amount
    const [ticketUpdate] = await connection.execute(
      `
          UPDATE finance_tickets

          SET amount_due = ?

          WHERE ticket_id = ?
            AND payment_status = 'Pending Payment'
            AND amount_due IS NULL
            AND amount_paid = 0
        `,
      [finalAmount, ticketId],
    );

    if (ticketUpdate.affectedRows !== 1) {
      throw ticketAssessmentError(
        409,
        "ASSESSMENT_TICKET_UPDATE_CONFLICT",
        "The Finance ticket amount could not be synchronized.",
      );
    }

    // 13. Read saved assessment
    const [savedRows] = await connection.execute(
      `
        SELECT
          assessment_id,
          ticket_id,
          assessed_amount,
          assessment_method,
          assessed_by,
          assessed_at,
          officer_name_snapshot,
          officer_position_snapshot

        FROM finance_ticket_assessments

        WHERE assessment_id = ?

        LIMIT 1
      `,
      [validAssessmentId],
    );

    const saved = savedRows[0];

    if (!saved) {
      throw ticketAssessmentError(
        500,
        "ASSESSMENT_VERIFICATION_FAILED",
        "The saved assessment could not be verified.",
      );
    }

    // 14. Commit both updates together
    await connection.commit();

    transactionActive = false;

    return {
      assessment_id: validAssessmentId,

      ticket_id: ticketId,

      ticket_number: ticket.ticket_number,

      payment_category: assessment.payment_category,

      payment_description: assessment.payment_description,

      assessment_status: "ASSESSED",

      assessment_method: saved.assessment_method,

      assessed_amount: Number(saved.assessed_amount),

      amount_due: Number(finalAmount),

      amount_paid: 0,

      assessed_by: Number(saved.assessed_by),

      assessed_at: saved.assessed_at,

      officer_name: saved.officer_name_snapshot,

      officer_position: saved.officer_position_snapshot,

      payment_status: "Pending Payment",

      can_proceed_to_payment: true,

      can_view_assessment_slip: true,

      can_print_assessment_slip: true,
    };
  } catch (error) {
    if (transactionActive) {
      await connection.rollback();
    }

    throw error;
  } finally {
    connection.release();
  }
}
// ============================================================
// RESOLVE AUTHENTICATED FINANCE OFFICER
// ============================================================

export async function resolveFinanceOfficer({ connection, userId }) {
  const validUserId = validateAssessmentId(
    userId,
    "INVALID_AUTHENTICATED_USER",
    "Authenticated user ID is invalid.",
  );

  if (!connection || typeof connection.execute !== "function") {
    throw ticketAssessmentError(
      500,
      "FINANCE_OFFICER_CONNECTION_REQUIRED",
      "A database transaction connection is required.",
    );
  }

  const [rows] = await connection.execute(
    `
      SELECT
        u.user_id,
        u.username,
        u.is_active,
        u.is_verified,
        u.is_archived,

        r.role_name,

        p.officer_name,
        p.officer_position,
        p.is_active AS profile_is_active

      FROM users u

      INNER JOIN roles r
        ON r.role_id = u.role_id

      INNER JOIN finance_officer_profiles p
        ON p.user_id = u.user_id

      WHERE u.user_id = ?

      FOR UPDATE
    `,
    [validUserId],
  );

  if (rows.length === 0) {
    throw ticketAssessmentError(
      409,
      "FINANCE_OFFICER_PROFILE_NOT_FOUND",
      "No Finance officer profile is connected to this account.",
    );
  }

  const officer = rows[0];

  // Verify current account authorization
  if (
    officer.role_name !== "Finance" ||
    Number(officer.is_active) !== 1 ||
    Number(officer.is_verified) !== 1 ||
    Number(officer.is_archived) !== 0
  ) {
    throw ticketAssessmentError(
      403,
      "FINANCE_OFFICER_NOT_AUTHORIZED",
      "This account is not authorized to assess transactions.",
    );
  }

  // Verify active officer profile
  if (Number(officer.profile_is_active) !== 1) {
    throw ticketAssessmentError(
      403,
      "FINANCE_OFFICER_PROFILE_INACTIVE",
      "The Finance officer profile is inactive.",
    );
  }

  const officerName = String(officer.officer_name ?? "").trim();

  const officerPosition = String(officer.officer_position ?? "").trim();

  if (
    !officerName ||
    !officerPosition ||
    officerName.length > 150 ||
    officerPosition.length > 150
  ) {
    throw ticketAssessmentError(
      409,
      "FINANCE_OFFICER_INFORMATION_REQUIRED",
      "Complete Finance officer information is required.",
    );
  }

  return {
    user_id: Number(officer.user_id),

    officer_name: officerName,

    officer_position: officerPosition,
  };
}

export function buildTransactionAssessment(row) {
  const hasAssessment =
    row.assessment_id !== null && row.assessment_id !== undefined;

  const requiresAssessment = ["FINANCE_ONLY", "DOCUMENT_REQUEST"].includes(
    row.workflow_type,
  );

  const assessedAmount =
    row.assessed_amount == null ? null : Number(row.assessed_amount);

  const amountDue = row.amount_due == null ? null : Number(row.amount_due);

  const amountPaid = Number(row.amount_paid ?? 0);

  const validMethod =
    (row.assessment_method === "AUTOMATIC" && row.assessed_by === null) ||
    (row.assessment_method === "MANUAL" && Number(row.assessed_by) > 0);

  const assessmentCompleted =
    hasAssessment &&
    validMethod &&
    assessedAmount !== null &&
    Number.isFinite(assessedAmount) &&
    assessedAmount > 0 &&
    Boolean(row.assessed_at) &&
    Boolean(row.officer_name_snapshot?.trim()) &&
    Boolean(row.officer_position_snapshot?.trim());

  const assessmentPending =
    hasAssessment &&
    row.assessment_method === null &&
    row.assessed_amount === null &&
    row.assessed_by === null &&
    row.assessed_at === null &&
    row.officer_name_snapshot === null &&
    row.officer_position_snapshot === null &&
    amountDue === null;

  const amountSynchronized =
    assessmentCompleted &&
    amountDue !== null &&
    Number.isFinite(amountDue) &&
    Math.round(assessedAmount * 100) === Math.round(amountDue * 100);

  const transactionClosed =
    ["Cancelled", "Rejected", "Done"].includes(row.registrar_status) ||
    Boolean(row.cancelled_at);

  const validRegistrarStatus =
    row.workflow_type === "FINANCE_ONLY"
      ? ["Pending", "In Process", "Not Applicable"].includes(
          row.registrar_status,
        )
      : row.registrar_status === "Pending";

  const validDocumentLink =
    row.workflow_type !== "DOCUMENT_REQUEST" ||
    (row.document_request_id != null && Boolean(row.request_number));

  const canProceedToPayment =
    assessmentCompleted &&
    amountSynchronized &&
    row.payment_status === "Pending Payment" &&
    amountPaid === 0 &&
    row.receipt_number === null &&
    row.paid_by === null &&
    row.paid_at === null &&
    validRegistrarStatus &&
    validDocumentLink &&
    !transactionClosed;

  const canViewAssessmentSlip =
    assessmentCompleted &&
    amountSynchronized &&
    ["Pending Payment", "Paid"].includes(row.payment_status) &&
    !["Cancelled", "Rejected"].includes(row.registrar_status) &&
    !row.cancelled_at;

  let assessmentStatus;
  let displayStatus = row.payment_status;

  // Determine student-facing transaction status
  if (!hasAssessment) {
    if (requiresAssessment && row.payment_status === "Pending Payment") {
      assessmentStatus = "MISSING_ASSESSMENT";
      displayStatus = "Assessment Required";
    } else {
      assessmentStatus = "LEGACY_TRANSACTION";
    }
  } else if (row.payment_status === "Cancelled") {
    assessmentStatus = "CANCELLED";
  } else if (row.payment_status === "Refunded") {
    assessmentStatus = "REFUNDED";
  } else if (row.payment_status === "Paid") {
    assessmentStatus = "PAID";
  } else if (assessmentPending && !transactionClosed) {
    assessmentStatus = "PENDING_ASSESSMENT";
    displayStatus = "Pending Assessment";
  } else if (canProceedToPayment) {
    assessmentStatus = "ASSESSED";
    displayStatus = "Pending Payment";
  } else {
    assessmentStatus = "ASSESSMENT_INCONSISTENT";
    displayStatus = "Requires Finance Review";
  }

  return {
    requires_assessment: requiresAssessment,

    assessment_status: assessmentStatus,

    display_status: displayStatus,

    assessment: hasAssessment
      ? {
          assessment_id: Number(row.assessment_id),

          assessment_status: assessmentStatus,

          assessment_method: row.assessment_method,

          payment_category: row.payment_category,

          payment_description: row.payment_description,

          student_name: row.student_name_snapshot,

          student_number: row.student_number_snapshot,

          program_year_section: row.program_year_section_snapshot,

          last_attendance_at_ptc: row.last_attendance_at_ptc,

          assessed_amount: assessedAmount,

          assessed_by:
            row.assessed_by === null ? null : Number(row.assessed_by),

          assessed_at: row.assessed_at,

          officer_name: row.officer_name_snapshot,

          officer_position: row.officer_position_snapshot,

          assessment_completed: assessmentCompleted,

          amount_synchronized: amountSynchronized,
        }
      : null,

    permissions: {
      can_proceed_to_payment: canProceedToPayment,

      can_view_assessment_slip: canViewAssessmentSlip,

      can_print_assessment_slip: canViewAssessmentSlip,
    },
  };
}
