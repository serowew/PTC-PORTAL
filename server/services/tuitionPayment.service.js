import db from "../db.js";

import { assertQaTuitionFinanceDatabase } from "./tuitionFinanceQaWriteGuard.service.js";

import {
  normalizeFinanceReceiptNumber,
  reserveFinanceReceipt,
} from "./financeReceiptRegistry.service.js";

import { recordTuitionFinanceAudit } from "./tuitionFinance.service.js";
const PAYMENT_METHODS = new Set(["Cash", "GCash", "Bank", "Online"]);

function paymentError(status, code, message) {
  const error = new Error(message);

  error.status = status;
  error.code = code;

  return error;
}

// Validate identifiers
function validatePaymentId(value, name) {
  if (!Number.isInteger(value) || value <= 0 || value > 2147483647) {
    throw paymentError(
      400,
      "INVALID_PAYMENT_IDENTIFIER",
      `A valid ${name} is required.`,
    );
  }

  return value;
}

// Exact currency calculations
function toCents(value) {
  if (typeof value !== "string" || !/^\d{1,10}\.\d{2}$/.test(value)) {
    throw paymentError(
      409,
      "INVALID_FINANCIAL_AMOUNT",
      "An invalid financial amount was detected.",
    );
  }

  const [whole, decimal] = value.split(".");

  return BigInt(whole) * 100n + BigInt(decimal);
}

function fromCents(value) {
  const whole = value / 100n;

  const decimal = String(value % 100n).padStart(2, "0");

  return `${whole}.${decimal}`;
}

// Validate payment amount
export function validateTuitionPaymentAmount(value) {
  if (typeof value !== "string" || !/^\d{1,10}(\.\d{1,2})?$/.test(value)) {
    throw paymentError(
      400,
      "INVALID_PAYMENT_AMOUNT",
      "Payment amount must be a valid positive monetary value with up to two decimal places.",
    );
  }

  const [whole, decimal = ""] = value.split(".");

  const cents = BigInt(whole) * 100n + BigInt(decimal.padEnd(2, "0"));

  if (cents <= 0n || cents > 999999999999n) {
    throw paymentError(
      400,
      "INVALID_PAYMENT_AMOUNT",
      "Payment amount must be greater than zero and within the supported amount limit.",
    );
  }

  return fromCents(cents);
}

// Calculate billing status
function determineBillingStatus(totalDue, totalPaid) {
  if (totalPaid >= totalDue) {
    return "Paid";
  }

  if (totalPaid > 0n) {
    return "Partially Paid";
  }

  return "Pending";
}

// Prepare and validate payment
export async function prepareTuitionPayment({
  billingId,
  amountPaid,
  paymentMethod,
  receiptNumber,
  remarks = null,
  performedBy,
  connection,
}) {
  if (
    !connection ||
    connection === db ||
    typeof connection.execute !== "function" ||
    typeof connection.beginTransaction !== "function"
  ) {
    throw paymentError(
      500,
      "PAYMENT_TRANSACTION_REQUIRED",
      "Payment validation requires a transaction connection.",
    );
  }

  const validBillingId = validatePaymentId(billingId, "billing ID");

  const validPerformedBy = validatePaymentId(performedBy, "Finance user ID");

  const normalizedAmount = validateTuitionPaymentAmount(amountPaid);

  const normalizedReceipt = normalizeFinanceReceiptNumber(receiptNumber);

  if (!PAYMENT_METHODS.has(paymentMethod)) {
    throw paymentError(
      400,
      "INVALID_PAYMENT_METHOD",
      "Select a valid payment method.",
    );
  }

  if (
    remarks !== null &&
    (typeof remarks !== "string" || remarks.length > 1000)
  ) {
    throw paymentError(
      400,
      "INVALID_PAYMENT_REMARKS",
      "Payment remarks must not exceed 1000 characters.",
    );
  }

  const normalizedRemarks =
    typeof remarks === "string" ? remarks.trim() || null : null;

  await assertQaTuitionFinanceDatabase(connection);

  // Lock the selected assessment
  const [billingRows] = await connection.execute(
    `
      SELECT
        billing_id,
        student_id,
        academic_year_id,
        semester_id,

        CAST(total_fees AS CHAR)
          AS total_fees,

        CAST(unifast_amount AS CHAR)
          AS unifast_amount,

        CAST(scholarship_amount AS CHAR)
          AS scholarship_amount,

        CAST(discount_amount AS CHAR)
          AS discount_amount,

        CAST(total_due AS CHAR)
          AS total_due,

        billing_status

      FROM student_billing

      WHERE billing_id = ?

      FOR UPDATE
    `,
    [validBillingId],
  );

  if (billingRows.length !== 1) {
    throw paymentError(
      404,
      "BILLING_NOT_FOUND",
      "The selected tuition assessment was not found.",
    );
  }

  const billing = billingRows[0];

  const totalFees = toCents(billing.total_fees);

  const unifastAmount = toCents(billing.unifast_amount);

  const scholarshipAmount = toCents(billing.scholarship_amount);

  const discountAmount = toCents(billing.discount_amount);

  const totalDue = toCents(billing.total_due);

  const requestedPayment = toCents(normalizedAmount);

  // Verify assessment totals
  const totalDeductions = unifastAmount + scholarshipAmount + discountAmount;

  if (totalDeductions > totalFees || totalFees - totalDeductions !== totalDue) {
    throw paymentError(
      409,
      "BILLING_REVIEW_REQUIRED",
      "The tuition assessment contains inconsistent financial totals.",
    );
  }

  // Retrieve existing payment history
  const [paymentRows] = await connection.execute(
    `
      SELECT
        p.payment_id,

        CAST(p.amount_paid AS CHAR)
          AS amount_paid,

        p.receipt_number,

        pr.reversal_id

      FROM payments p

      LEFT JOIN payment_reversals pr
        ON pr.payment_id = p.payment_id

      WHERE p.billing_id = ?

      ORDER BY p.payment_id ASC

      FOR UPDATE
    `,
    [validBillingId],
  );

  let totalRecordedPayments = 0n;
  let totalReversedPayments = 0n;
  let totalEffectivePaid = 0n;

  let activePaymentCount = 0;
  let reversedPaymentCount = 0;

  for (const payment of paymentRows) {
    const paidAmount = toCents(payment.amount_paid);

    if (paidAmount <= 0n) {
      throw paymentError(
        409,
        "PAYMENT_HISTORY_REVIEW_REQUIRED",
        "An invalid amount was detected in the payment history.",
      );
    }

    totalRecordedPayments += paidAmount;

    if (payment.reversal_id !== null) {
      totalReversedPayments += paidAmount;
      reversedPaymentCount += 1;
    } else {
      totalEffectivePaid += paidAmount;
      activePaymentCount += 1;
    }
  }

  // Reject inconsistent existing balances
  if (totalEffectivePaid > totalDue) {
    throw paymentError(
      409,
      "BILLING_OVERPAYMENT_REVIEW_REQUIRED",
      "The assessment contains an existing overpayment.",
    );
  }

  const expectedCurrentStatus = determineBillingStatus(
    totalDue,
    totalEffectivePaid,
  );

  if (billing.billing_status !== expectedCurrentStatus) {
    throw paymentError(
      409,
      "BILLING_STATUS_REVIEW_REQUIRED",
      "The billing status does not match the recorded payments.",
    );
  }

  const remainingBalance = totalDue - totalEffectivePaid;

  // Protect fully covered assessments
  if (totalDue === 0n) {
    throw paymentError(
      409,
      "NO_TUITION_PAYMENT_REQUIRED",
      "The tuition assessment has no payable amount.",
    );
  }

  // Prevent payments against settled assessments
  if (remainingBalance === 0n) {
    throw paymentError(
      409,
      "BILLING_ALREADY_SETTLED",
      "The tuition assessment has already been fully paid.",
    );
  }

  // Prevent overpayments
  if (requestedPayment > remainingBalance) {
    throw paymentError(
      409,
      "PAYMENT_EXCEEDS_BALANCE",
      `Payment cannot exceed the remaining balance of ${fromCents(
        remainingBalance,
      )}.`,
    );
  }

  // Preliminary shared receipt validation
  const [receiptRows] = await connection.execute(
    `
      SELECT
        receipt_registry_id,
        source_type,
        source_id

      FROM finance_receipt_registry

      WHERE receipt_number = ?

      LIMIT 1
    `,
    [normalizedReceipt],
  );

  if (receiptRows.length > 0) {
    throw paymentError(
      409,
      "DUPLICATE_RECEIPT_NUMBER",
      "That receipt number is already registered to another financial transaction.",
    );
  }

  // Calculate projected payment result
  const projectedTotalPaid = totalEffectivePaid + requestedPayment;

  const projectedRemainingBalance = totalDue - projectedTotalPaid;

  const projectedBillingStatus = determineBillingStatus(
    totalDue,
    projectedTotalPaid,
  );

  return {
    payment_ready: true,
    persisted: false,

    billing: {
      billing_id: validBillingId,

      student_id: Number(billing.student_id),

      academic_year_id: Number(billing.academic_year_id),

      semester_id: Number(billing.semester_id),

      total_fees: billing.total_fees,

      unifast_amount: billing.unifast_amount,

      scholarship_amount: billing.scholarship_amount,

      discount_amount: billing.discount_amount,

      total_due: billing.total_due,

      billing_status: billing.billing_status,
    },

    current_payment_summary: {
      recorded_payment_count: paymentRows.length,

      active_payment_count: activePaymentCount,

      reversed_payment_count: reversedPaymentCount,

      total_recorded_payments: fromCents(totalRecordedPayments),

      total_reversed_payments: fromCents(totalReversedPayments),

      total_paid: fromCents(totalEffectivePaid),

      remaining_balance: fromCents(remainingBalance),
    },

    proposed_payment: {
      billing_id: validBillingId,

      receipt_number: normalizedReceipt,

      amount_paid: normalizedAmount,

      payment_method: paymentMethod,

      received_by: validPerformedBy,

      remarks: normalizedRemarks,
    },

    projected_payment_summary: {
      total_paid: fromCents(projectedTotalPaid),

      remaining_balance: fromCents(projectedRemainingBalance),

      billing_status: projectedBillingStatus,
    },

    receipt_registered: false,
  };
}
// Verify assessment integrity before posting
async function assertTuitionAssessmentIntegrity(connection, billing) {
  const [items] = await connection.execute(
    `
      SELECT
        item_type,

        CAST(gross_amount AS CHAR)
          AS gross_amount,

        CAST(unifast_amount AS CHAR)
          AS unifast_amount,

        CAST(scholarship_amount AS CHAR)
          AS scholarship_amount,

        CAST(discount_amount AS CHAR)
          AS discount_amount,

        CAST(net_amount AS CHAR)
          AS net_amount

      FROM student_billing_items

      WHERE billing_id = ?

      FOR UPDATE
    `,
    [billing.billing_id],
  );

  if (
    items.length === 0 ||
    items.filter((item) => item.item_type === "Tuition").length !== 1
  ) {
    throw paymentError(
      409,
      "ASSESSMENT_ITEMS_REVIEW_REQUIRED",
      "The assessment does not contain a valid tuition item.",
    );
  }

  const totals = {
    gross: 0n,
    unifast: 0n,
    scholarship: 0n,
    discount: 0n,
    net: 0n,
  };

  for (const item of items) {
    const gross = toCents(item.gross_amount);

    const unifast = toCents(item.unifast_amount);

    const scholarship = toCents(item.scholarship_amount);

    const discount = toCents(item.discount_amount);

    const net = toCents(item.net_amount);

    const deductions = unifast + scholarship + discount;

    if (deductions > gross || gross - deductions !== net) {
      throw paymentError(
        409,
        "ASSESSMENT_ITEMS_REVIEW_REQUIRED",
        "An assessment item contains inconsistent financial amounts.",
      );
    }

    totals.gross += gross;
    totals.unifast += unifast;
    totals.scholarship += scholarship;
    totals.discount += discount;
    totals.net += net;
  }

  if (
    totals.gross !== toCents(billing.total_fees) ||
    totals.unifast !== toCents(billing.unifast_amount) ||
    totals.scholarship !== toCents(billing.scholarship_amount) ||
    totals.discount !== toCents(billing.discount_amount) ||
    totals.net !== toCents(billing.total_due)
  ) {
    throw paymentError(
      409,
      "ASSESSMENT_TOTALS_REVIEW_REQUIRED",
      "The assessment item totals do not match the official assessment.",
    );
  }

  // Verify original assessment generation record
  const [auditRows] = await connection.execute(
    `
      SELECT
        JSON_VALID(new_values)
          AS valid_snapshot

      FROM tuition_finance_audit_events

      WHERE entity_type = 'Assessment'
        AND entity_id = ?
        AND event_type = 'ASSESSMENT_CREATED'

      LIMIT 2
    `,
    [billing.billing_id],
  );

  if (auditRows.length !== 1 || Number(auditRows[0].valid_snapshot) !== 1) {
    throw paymentError(
      409,
      "ASSESSMENT_GENERATION_REVIEW_REQUIRED",
      "The original assessment generation record requires review.",
    );
  }

  // Verify existing payment receipt registrations
  const [invalidReceipts] = await connection.execute(
    `
      SELECT
        p.payment_id

      FROM payments p

      LEFT JOIN finance_receipt_registry rr
        ON rr.source_type = 'Tuition Payment'
       AND rr.source_id = p.payment_id

      WHERE p.billing_id = ?

        AND (
          p.receipt_number IS NULL
          OR rr.receipt_registry_id IS NULL
          OR BINARY rr.receipt_number
             <> BINARY p.receipt_number
        )

      LIMIT 1
    `,
    [billing.billing_id],
  );

  if (invalidReceipts.length > 0) {
    throw paymentError(
      409,
      "PAYMENT_RECEIPT_REVIEW_REQUIRED",
      "An existing payment receipt requires reconciliation.",
    );
  }

  return {
    item_totals_verified: true,
    generation_record_verified: true,
    receipt_history_verified: true,
  };
} // Post tuition payment
export async function postTuitionPayment({
  billingId,
  amountPaid,
  paymentMethod,
  receiptNumber,
  remarks = null,
  performedBy,
}) {
  let connection = null;
  let transactionStarted = false;

  try {
    connection = await db.getConnection();

    await assertQaTuitionFinanceDatabase(connection);

    await connection.query("SET TRANSACTION ISOLATION LEVEL READ COMMITTED");

    await connection.beginTransaction();

    transactionStarted = true;

    // Validate and lock assessment
    const prepared = await prepareTuitionPayment({
      billingId,
      amountPaid,
      paymentMethod,
      receiptNumber,
      remarks,
      performedBy,
      connection,
    });

    const billing = prepared.billing;

    const proposed = prepared.proposed_payment;

    const current = prepared.current_payment_summary;

    const projected = prepared.projected_payment_summary;

    // Verify official assessment integrity
    const integrity = await assertTuitionAssessmentIntegrity(
      connection,
      billing,
    );

    // Create payment record
    const [paymentResult] = await connection.execute(
      `
        INSERT INTO payments (
          billing_id,
          receipt_number,
          amount_paid,
          payment_method,
          payment_date,
          received_by,
          remarks
        )
        VALUES (
          ?, ?, ?, ?,
          CURRENT_TIMESTAMP,
          ?, ?
        )
      `,
      [
        billing.billing_id,
        proposed.receipt_number,
        proposed.amount_paid,
        proposed.payment_method,
        proposed.received_by,
        proposed.remarks,
      ],
    );

    const paymentId = Number(paymentResult.insertId);

    if (
      paymentResult.affectedRows !== 1 ||
      !Number.isInteger(paymentId) ||
      paymentId <= 0 ||
      paymentId > 2147483647
    ) {
      throw paymentError(
        500,
        "TUITION_PAYMENT_INSERT_FAILED",
        "The tuition payment could not be recorded.",
      );
    }

    // Register globally unique receipt
    const receiptRegistration = await reserveFinanceReceipt(connection, {
      receiptNumber: proposed.receipt_number,
      sourceType: "Tuition Payment",
      sourceId: paymentId,
    });

    // Update billing status only
    if (billing.billing_status !== projected.billing_status) {
      const [billingUpdate] = await connection.execute(
        `
            UPDATE student_billing

            SET billing_status = ?

            WHERE billing_id = ?
              AND billing_status = ?
          `,
        [projected.billing_status, billing.billing_id, billing.billing_status],
      );

      if (billingUpdate.affectedRows !== 1) {
        throw paymentError(
          409,
          "BILLING_STATUS_UPDATE_FAILED",
          "The assessment status could not be updated safely.",
        );
      }
    }

    // Retrieve persisted payment date
    const [paymentRows] = await connection.execute(
      `
          SELECT
            payment_id,

            DATE_FORMAT(
              payment_date,
              '%Y-%m-%d %H:%i:%s'
            ) AS payment_date

          FROM payments

          WHERE payment_id = ?
        `,
      [paymentId],
    );

    if (paymentRows.length !== 1) {
      throw paymentError(
        500,
        "TUITION_PAYMENT_RETRIEVAL_FAILED",
        "The recorded payment could not be retrieved.",
      );
    }

    const recordedPayment = {
      payment_id: paymentId,

      billing_id: billing.billing_id,

      student_id: billing.student_id,

      academic_year_id: billing.academic_year_id,

      semester_id: billing.semester_id,

      receipt_number: proposed.receipt_number,

      amount_paid: proposed.amount_paid,

      payment_method: proposed.payment_method,

      payment_date: paymentRows[0].payment_date,

      received_by: proposed.received_by,

      remarks: proposed.remarks,
    };

    // Record payment audit
    await recordTuitionFinanceAudit(connection, {
      entityType: "Payment",

      entityId: paymentId,

      eventType: "PAYMENT_POSTED",

      oldValues: null,

      newValues: {
        ...recordedPayment,

        receipt_registry_id: receiptRegistration.receipt_registry_id,

        previous_total_paid: current.total_paid,

        previous_remaining_balance: current.remaining_balance,

        previous_billing_status: billing.billing_status,

        updated_total_paid: projected.total_paid,

        updated_remaining_balance: projected.remaining_balance,

        updated_billing_status: projected.billing_status,
      },

      remarks: proposed.remarks,

      performedBy: proposed.received_by,
    });

    // Record assessment payment history
    await recordTuitionFinanceAudit(connection, {
      entityType: "Assessment",

      entityId: billing.billing_id,

      eventType: "ASSESSMENT_PAYMENT_UPDATED",

      oldValues: {
        total_due: billing.total_due,

        total_paid: current.total_paid,

        remaining_balance: current.remaining_balance,

        billing_status: billing.billing_status,
      },

      newValues: {
        payment_id: paymentId,

        receipt_number: proposed.receipt_number,

        payment_amount: proposed.amount_paid,

        total_due: billing.total_due,

        total_paid: projected.total_paid,

        remaining_balance: projected.remaining_balance,

        billing_status: projected.billing_status,
      },

      remarks: proposed.remarks,

      performedBy: proposed.received_by,
    });

    const response = {
      payment_posted: true,

      persisted: true,

      payment: recordedPayment,

      billing: {
        ...billing,

        billing_status: projected.billing_status,
      },

      previous_payment_summary: current,

      updated_payment_summary: {
        recorded_payment_count: current.recorded_payment_count + 1,

        active_payment_count: current.active_payment_count + 1,

        reversed_payment_count: current.reversed_payment_count,

        total_due: billing.total_due,

        total_paid: projected.total_paid,

        remaining_balance: projected.remaining_balance,

        billing_status: projected.billing_status,
      },

      receipt_registration: receiptRegistration,

      receipt_registered: true,

      assessment_amount_changed: false,

      audit_events_created: 2,

      integrity,
    };

    await connection.commit();

    transactionStarted = false;

    return response;
  } catch (error) {
    if (connection && transactionStarted) {
      try {
        await connection.rollback();
      } catch (rollbackError) {
        console.error("TUITION PAYMENT ROLLBACK ERROR:", rollbackError);

        connection.destroy();
        connection = null;
      }
    }

    if (error?.code === "ER_DUP_ENTRY") {
      throw paymentError(
        409,
        "DUPLICATE_RECEIPT_NUMBER",
        "The receipt number is already registered.",
      );
    }

    if (["ER_LOCK_DEADLOCK", "ER_LOCK_WAIT_TIMEOUT"].includes(error?.code)) {
      throw paymentError(
        409,
        "TUITION_PAYMENT_RETRY",
        "The financial records are temporarily busy. Reload the assessment and retry.",
      );
    }

    throw error;
  } finally {
    if (connection) {
      connection.release();
    }
  }
}
// Read historical payment snapshot
function readPaymentAuditSnapshot(payment, auditRows, totalDue) {
  const fail = () => {
    throw paymentError(
      409,
      "PAYMENT_AUDIT_REVIEW_REQUIRED",
      "The historical payment record requires reconciliation.",
    );
  };

  if (auditRows.length !== 1) {
    fail();
  }

  let snapshot;

  try {
    snapshot =
      typeof auditRows[0].new_values === "string"
        ? JSON.parse(auditRows[0].new_values)
        : auditRows[0].new_values;
  } catch {
    fail();
  }

  if (!snapshot || typeof snapshot !== "object" || Array.isArray(snapshot)) {
    fail();
  }

  // Match historical payment with persisted record
  if (
    Number(snapshot.payment_id) !== Number(payment.payment_id) ||
    Number(snapshot.billing_id) !== Number(payment.billing_id) ||
    snapshot.receipt_number !== payment.receipt_number ||
    snapshot.amount_paid !== payment.amount_paid ||
    snapshot.payment_method !== payment.payment_method ||
    Number(snapshot.received_by) !== Number(payment.received_by) ||
    String(snapshot.receipt_registry_id) !==
      String(payment.receipt_registry_id) ||
    Number(auditRows[0].performed_by) !== Number(payment.received_by)
  ) {
    fail();
  }

  const previousPaid = toCents(snapshot.previous_total_paid);

  const previousBalance = toCents(snapshot.previous_remaining_balance);

  const updatedPaid = toCents(snapshot.updated_total_paid);

  const updatedBalance = toCents(snapshot.updated_remaining_balance);

  const amount = toCents(payment.amount_paid);

  if (
    amount <= 0n ||
    previousPaid + previousBalance !== totalDue ||
    updatedPaid + updatedBalance !== totalDue ||
    previousPaid + amount !== updatedPaid ||
    previousBalance - amount !== updatedBalance ||
    snapshot.previous_billing_status !==
      determineBillingStatus(totalDue, previousPaid) ||
    snapshot.updated_billing_status !==
      determineBillingStatus(totalDue, updatedPaid)
  ) {
    fail();
  }

  return {
    previous_total_paid: snapshot.previous_total_paid,

    previous_remaining_balance: snapshot.previous_remaining_balance,

    previous_billing_status: snapshot.previous_billing_status,

    updated_total_paid: snapshot.updated_total_paid,

    updated_remaining_balance: snapshot.updated_remaining_balance,

    updated_billing_status: snapshot.updated_billing_status,
  };
}
// Retrieve tuition payment history
export async function getTuitionPaymentHistory({ billingId }) {
  const validBillingId = validatePaymentId(billingId, "billing ID");

  let connection = null;
  let transactionStarted = false;

  try {
    connection = await db.getConnection();

    await connection.query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ");

    await connection.query("START TRANSACTION READ ONLY");

    transactionStarted = true;

    // Retrieve assessment and student information
    const [billingRows] = await connection.execute(
      `
        SELECT
          b.billing_id,
          b.student_id,
          b.academic_year_id,
          b.semester_id,

          CAST(b.total_fees AS CHAR)
            AS total_fees,

          CAST(b.unifast_amount AS CHAR)
            AS unifast_amount,

          CAST(b.scholarship_amount AS CHAR)
            AS scholarship_amount,

          CAST(b.discount_amount AS CHAR)
            AS discount_amount,

          CAST(b.total_due AS CHAR)
            AS total_due,

          b.billing_status,

          s.student_number,
          s.first_name,
          s.middle_name,
          s.last_name,

          ay.academic_year,
          sem.semester_name

        FROM student_billing b

        INNER JOIN students s
          ON s.student_id = b.student_id

        INNER JOIN academic_years ay
          ON ay.academic_year_id =
             b.academic_year_id

        INNER JOIN semesters sem
          ON sem.semester_id = b.semester_id

        WHERE b.billing_id = ?
      `,
      [validBillingId],
    );

    if (billingRows.length !== 1) {
      throw paymentError(
        404,
        "BILLING_NOT_FOUND",
        "The selected tuition assessment was not found.",
      );
    }

    const billing = billingRows[0];

    const totalDue = toCents(billing.total_due);

    if (
      toCents(billing.total_fees) -
        toCents(billing.unifast_amount) -
        toCents(billing.scholarship_amount) -
        toCents(billing.discount_amount) !==
      totalDue
    ) {
      throw paymentError(
        409,
        "BILLING_REVIEW_REQUIRED",
        "The assessment contains inconsistent totals.",
      );
    }

    // Retrieve payments and receipt registrations
    const [paymentRows] = await connection.execute(
      `
        SELECT
          p.payment_id,
          p.billing_id,
          p.receipt_number,

          CAST(p.amount_paid AS CHAR)
            AS amount_paid,

          p.payment_method,

          DATE_FORMAT(
            p.payment_date,
            '%Y-%m-%d %H:%i:%s'
          ) AS payment_date,

          p.received_by,
          p.remarks,

          rr.receipt_registry_id,

          rr.receipt_number
            AS registered_receipt_number,

     pr.reversal_id,
pr.reason AS reversal_reason,
pr.reversed_by,

          DATE_FORMAT(
            pr.reversed_at,
            '%Y-%m-%d %H:%i:%s'
          ) AS reversed_at

        FROM payments p

        LEFT JOIN finance_receipt_registry rr
          ON rr.source_type = 'Tuition Payment'
         AND rr.source_id = p.payment_id

        LEFT JOIN payment_reversals pr
          ON pr.payment_id = p.payment_id

        WHERE p.billing_id = ?

        ORDER BY p.payment_id ASC
      `,
      [validBillingId],
    );

    // Retrieve original payment audit events
    const [auditRows] = await connection.execute(
      `
        SELECT
          a.entity_id,
          a.new_values,
          a.performed_by

        FROM tuition_finance_audit_events a

        INNER JOIN payments p
          ON p.payment_id = a.entity_id

        WHERE a.entity_type = 'Payment'
          AND a.event_type = 'PAYMENT_POSTED'
          AND p.billing_id = ?
      `,
      [validBillingId],
    );

    const auditMap = new Map();

    for (const audit of auditRows) {
      const key = Number(audit.entity_id);

      if (!auditMap.has(key)) {
        auditMap.set(key, []);
      }

      auditMap.get(key).push(audit);
    }

    let totalRecorded = 0n;
    let totalReversed = 0n;
    let totalPaid = 0n;

    let reversedCount = 0;
    let activeCount = 0;

    const payments = [];

    for (const payment of paymentRows) {
      // Verify shared receipt ownership
      if (
        !payment.receipt_registry_id ||
        !payment.receipt_number ||
        payment.receipt_number !== payment.registered_receipt_number
      ) {
        throw paymentError(
          409,
          "PAYMENT_RECEIPT_REVIEW_REQUIRED",
          "A recorded payment has an inconsistent receipt registration.",
        );
      }

      const amount = toCents(payment.amount_paid);

      const snapshot = readPaymentAuditSnapshot(
        payment,

        auditMap.get(Number(payment.payment_id)) || [],

        totalDue,
      );

      const isReversed = payment.reversal_id !== null;

      totalRecorded += amount;

      if (isReversed) {
        totalReversed += amount;
        reversedCount += 1;
      } else {
        totalPaid += amount;
        activeCount += 1;
      }

      payments.push({
        payment_id: Number(payment.payment_id),

        billing_id: validBillingId,

        receipt_number: payment.receipt_number,

        receipt_registry_id: payment.receipt_registry_id,

        amount_paid: payment.amount_paid,

        effective_amount: isReversed ? "0.00" : payment.amount_paid,

        payment_method: payment.payment_method,

        payment_date: payment.payment_date,

        received_by: Number(payment.received_by),

        remarks: payment.remarks,

        payment_status: isReversed ? "Reversed" : "Posted",

        is_reversed: isReversed,

        reversal: isReversed
          ? {
              reversal_id: Number(payment.reversal_id),

              reason: payment.reversal_reason,

              reversed_by: Number(payment.reversed_by),

              reversed_at: payment.reversed_at,
            }
          : null,

        balance_at_posting: snapshot,

        receipt_integrity_verified: true,
      });
    }

    if (
      totalPaid > totalDue ||
      billing.billing_status !== determineBillingStatus(totalDue, totalPaid)
    ) {
      throw paymentError(
        409,
        "PAYMENT_HISTORY_REVIEW_REQUIRED",
        "The current billing status or balance requires reconciliation.",
      );
    }

    const remainingBalance = totalDue - totalPaid;

    const result = {
      billing_id: validBillingId,

      student: {
        student_id: Number(billing.student_id),

        student_number: billing.student_number,

        first_name: billing.first_name,

        middle_name: billing.middle_name,

        last_name: billing.last_name,
      },

      academic_period: {
        academic_year_id: Number(billing.academic_year_id),

        academic_year: billing.academic_year,

        semester_id: Number(billing.semester_id),

        semester_name: billing.semester_name,
      },

      assessment: {
        total_fees: billing.total_fees,

        unifast_amount: billing.unifast_amount,

        scholarship_amount: billing.scholarship_amount,

        discount_amount: billing.discount_amount,

        total_due: billing.total_due,

        billing_status: billing.billing_status,
      },

      payment_summary: {
        recorded_payment_count: payments.length,

        active_payment_count: activeCount,

        reversed_payment_count: reversedCount,

        total_recorded_payments: fromCents(totalRecorded),

        total_reversed_payments: fromCents(totalReversed),

        total_paid: fromCents(totalPaid),

        remaining_balance: fromCents(remainingBalance),
      },

      payments,

      integrity: {
        receipts_verified: true,

        historical_snapshots_verified: true,

        billing_status_verified: true,

        requires_review: false,
      },

      scope: "Tuition Payments Only",

      identity_source: "Current Student Record",

      read_only: true,
    };

    await connection.commit();

    transactionStarted = false;

    return result;
  } catch (error) {
    if (connection && transactionStarted) {
      try {
        await connection.rollback();
      } catch (rollbackError) {
        console.error("PAYMENT HISTORY ROLLBACK ERROR:", rollbackError);

        connection.destroy();
        connection = null;
      }
    }

    throw error;
  } finally {
    if (connection) {
      connection.release();
    }
  }
}
// Retrieve recorded tuition payment receipt
export async function getTuitionPaymentReceiptData({ billingId, paymentId }) {
  const validPaymentId = validatePaymentId(paymentId, "payment ID");

  const history = await getTuitionPaymentHistory({
    billingId,
  });

  const payment = history.payments.find(
    (item) => item.payment_id === validPaymentId,
  );

  if (!payment) {
    throw paymentError(
      404,
      "TUITION_PAYMENT_NOT_FOUND",
      "The selected payment was not found in this assessment.",
    );
  }

  const snapshot = payment.balance_at_posting;

  return {
    document_type: "Tuition Payment Receipt Record",

    institution: {
      name: "Pateros Technological College",

      department: "Finance Office",
    },

    student: history.student,

    academic_period: history.academic_period,

    billing_id: history.billing_id,

    payment_id: payment.payment_id,

    receipt_number: payment.receipt_number,

    receipt_registry_id: payment.receipt_registry_id,

    payment_date: payment.payment_date,

    payment_method: payment.payment_method,

    received_by: payment.received_by,

    remarks: payment.remarks,

    particulars: [
      {
        description: "Tuition Payment",

        amount: payment.amount_paid,
      },
    ],

    financial_summary: {
      original_assessment: history.assessment.total_due,

      previous_total_paid: snapshot.previous_total_paid,

      previous_balance: snapshot.previous_remaining_balance,

      amount_paid: payment.amount_paid,

      total_paid_at_posting: snapshot.updated_total_paid,

      balance_after_payment: snapshot.updated_remaining_balance,

      billing_status_at_posting: snapshot.updated_billing_status,
    },

    current_financial_information: {
      total_paid: history.payment_summary.total_paid,

      remaining_balance: history.payment_summary.remaining_balance,

      billing_status: history.assessment.billing_status,
    },

    payment_status: payment.payment_status,

    is_reversed: payment.is_reversed,

    reversal: payment.reversal,

    receipt_integrity_verified: true,

    historical_snapshot_verified: true,

    receipt_data_ready: !payment.is_reversed,

    existing_receipt: true,

    new_receipt_generated: false,

    identity_source: history.identity_source,

    notice: payment.is_reversed
      ? "This payment has been reversed. This record is not valid proof of an active payment."
      : "Recorded tuition payment information. No new receipt number has been issued.",

    read_only: true,
  };
} // Reverse a recorded tuition payment
export async function reverseTuitionPayment({
  billingId,
  paymentId,
  reason,
  performedBy,
}) {
  const validBillingId = validatePaymentId(billingId, "billing ID");

  const validPaymentId = validatePaymentId(paymentId, "payment ID");

  const validPerformedBy = validatePaymentId(performedBy, "Finance user ID");

  if (
    typeof reason !== "string" ||
    !reason.trim() ||
    reason.trim().length > 1000
  ) {
    throw paymentError(
      400,
      "INVALID_PAYMENT_REVERSAL_REASON",
      "A reversal reason containing 1 to 1000 characters is required.",
    );
  }

  const reversalReason = reason.trim();

  let connection = null;
  let transactionStarted = false;

  try {
    connection = await db.getConnection();

    await assertQaTuitionFinanceDatabase(connection);

    await connection.query("SET TRANSACTION ISOLATION LEVEL READ COMMITTED");

    await connection.beginTransaction();

    transactionStarted = true;

    // Lock the assessment
    const [billingRows] = await connection.execute(
      `
        SELECT
          billing_id,
          student_id,
          academic_year_id,
          semester_id,

          CAST(total_fees AS CHAR)
            AS total_fees,

          CAST(unifast_amount AS CHAR)
            AS unifast_amount,

          CAST(scholarship_amount AS CHAR)
            AS scholarship_amount,

          CAST(discount_amount AS CHAR)
            AS discount_amount,

          CAST(total_due AS CHAR)
            AS total_due,

          billing_status

        FROM student_billing

        WHERE billing_id = ?

        FOR UPDATE
      `,
      [validBillingId],
    );

    if (billingRows.length !== 1) {
      throw paymentError(
        404,
        "BILLING_NOT_FOUND",
        "The selected tuition assessment was not found.",
      );
    }

    const billing = billingRows[0];

    const totalDue = toCents(billing.total_due);

    // Lock existing payment records
    const [paymentRows] = await connection.execute(
      `
        SELECT
          p.payment_id,
          p.billing_id,
          p.receipt_number,

          CAST(p.amount_paid AS CHAR)
            AS amount_paid,

          p.payment_method,
          p.received_by,

          rr.receipt_registry_id,

          pr.reversal_id

        FROM payments p

        LEFT JOIN payment_reversals pr
          ON pr.payment_id = p.payment_id

        LEFT JOIN finance_receipt_registry rr
          ON rr.source_type = 'Tuition Payment'
         AND rr.source_id = p.payment_id

        WHERE p.billing_id = ?

        ORDER BY p.payment_id ASC

        FOR UPDATE
      `,
      [validBillingId],
    );

    const targetPayment = paymentRows.find(
      (payment) => Number(payment.payment_id) === validPaymentId,
    );

    if (!targetPayment) {
      throw paymentError(
        404,
        "TUITION_PAYMENT_NOT_FOUND",
        "The selected payment was not found in this assessment.",
      );
    }

    if (targetPayment.reversal_id !== null) {
      throw paymentError(
        409,
        "PAYMENT_ALREADY_REVERSED",
        "The selected payment has already been reversed.",
      );
    }

    // Verify original assessment and receipt integrity
    await assertTuitionAssessmentIntegrity(connection, billing);

    // Verify original payment audit
    const [auditRows] = await connection.execute(
      `
        SELECT
          new_values,
          performed_by

        FROM tuition_finance_audit_events

        WHERE entity_type = 'Payment'
          AND entity_id = ?
          AND event_type = 'PAYMENT_POSTED'

        LIMIT 2
      `,
      [validPaymentId],
    );

    const historicalSnapshot = readPaymentAuditSnapshot(
      targetPayment,
      auditRows,
      totalDue,
    );

    // Calculate current payment totals
    let totalRecorded = 0n;
    let totalReversed = 0n;
    let totalEffectivePaid = 0n;

    let activeCount = 0;
    let reversedCount = 0;

    for (const payment of paymentRows) {
      const amount = toCents(payment.amount_paid);

      if (amount <= 0n) {
        throw paymentError(
          409,
          "PAYMENT_HISTORY_REVIEW_REQUIRED",
          "The payment history contains an invalid amount.",
        );
      }

      totalRecorded += amount;

      if (payment.reversal_id !== null) {
        totalReversed += amount;
        reversedCount += 1;
      } else {
        totalEffectivePaid += amount;
        activeCount += 1;
      }
    }

    const expectedCurrentStatus = determineBillingStatus(
      totalDue,
      totalEffectivePaid,
    );

    if (
      totalEffectivePaid > totalDue ||
      billing.billing_status !== expectedCurrentStatus
    ) {
      throw paymentError(
        409,
        "PAYMENT_HISTORY_REVIEW_REQUIRED",
        "The current payment balance or billing status requires reconciliation.",
      );
    }

    const reversalAmount = toCents(targetPayment.amount_paid);

    if (reversalAmount <= 0n || reversalAmount > totalEffectivePaid) {
      throw paymentError(
        409,
        "INVALID_PAYMENT_REVERSAL_AMOUNT",
        "The selected payment cannot be reversed safely.",
      );
    }

    // Calculate updated assessment balance
    const previousBalance = totalDue - totalEffectivePaid;

    const updatedEffectivePaid = totalEffectivePaid - reversalAmount;

    const updatedReversed = totalReversed + reversalAmount;

    const updatedBalance = totalDue - updatedEffectivePaid;

    const updatedBillingStatus = determineBillingStatus(
      totalDue,
      updatedEffectivePaid,
    );

    // Record reversal
    const [reversalResult] = await connection.execute(
      `
          INSERT INTO payment_reversals (
            payment_id,
            reason,
            reversed_by,
            reversed_at
          )
          VALUES (
            ?, ?, ?, CURRENT_TIMESTAMP
          )
        `,
      [validPaymentId, reversalReason, validPerformedBy],
    );

    const reversalId = Number(reversalResult.insertId);

    if (
      reversalResult.affectedRows !== 1 ||
      !Number.isInteger(reversalId) ||
      reversalId <= 0 ||
      reversalId > 2147483647
    ) {
      throw paymentError(
        500,
        "PAYMENT_REVERSAL_INSERT_FAILED",
        "The payment reversal could not be recorded.",
      );
    }

    // Update assessment status only
    if (billing.billing_status !== updatedBillingStatus) {
      const [billingUpdate] = await connection.execute(
        `
            UPDATE student_billing

            SET billing_status = ?

            WHERE billing_id = ?
              AND billing_status = ?
          `,
        [updatedBillingStatus, validBillingId, billing.billing_status],
      );

      if (billingUpdate.affectedRows !== 1) {
        throw paymentError(
          409,
          "BILLING_STATUS_UPDATE_FAILED",
          "The assessment status could not be updated safely.",
        );
      }
    }

    // Retrieve recorded reversal timestamp
    const [reversalRows] = await connection.execute(
      `
          SELECT
            DATE_FORMAT(
              reversed_at,
              '%Y-%m-%d %H:%i:%s'
            ) AS reversed_at

          FROM payment_reversals

          WHERE reversal_id = ?
        `,
      [reversalId],
    );

    if (reversalRows.length !== 1) {
      throw paymentError(
        500,
        "PAYMENT_REVERSAL_RETRIEVAL_FAILED",
        "The recorded reversal could not be retrieved.",
      );
    }

    const reversal = {
      reversal_id: reversalId,

      payment_id: validPaymentId,

      billing_id: validBillingId,

      student_id: Number(billing.student_id),

      receipt_number: targetPayment.receipt_number,

      reversed_amount: targetPayment.amount_paid,

      reason: reversalReason,

      reversed_by: validPerformedBy,

      reversed_at: reversalRows[0].reversed_at,
    };

    const previousSummary = {
      recorded_payment_count: paymentRows.length,

      active_payment_count: activeCount,

      reversed_payment_count: reversedCount,

      total_due: billing.total_due,

      total_recorded_payments: fromCents(totalRecorded),

      total_reversed_payments: fromCents(totalReversed),

      total_paid: fromCents(totalEffectivePaid),

      remaining_balance: fromCents(previousBalance),

      billing_status: billing.billing_status,
    };

    const updatedSummary = {
      recorded_payment_count: paymentRows.length,

      active_payment_count: activeCount - 1,

      reversed_payment_count: reversedCount + 1,

      total_due: billing.total_due,

      total_recorded_payments: fromCents(totalRecorded),

      total_reversed_payments: fromCents(updatedReversed),

      total_paid: fromCents(updatedEffectivePaid),

      remaining_balance: fromCents(updatedBalance),

      billing_status: updatedBillingStatus,
    };

    // Record reversal audit
    await recordTuitionFinanceAudit(connection, {
      entityType: "Payment Reversal",

      entityId: reversalId,

      eventType: "PAYMENT_REVERSED",

      oldValues: {
        payment_id: validPaymentId,

        billing_id: validBillingId,

        receipt_number: targetPayment.receipt_number,

        amount_paid: targetPayment.amount_paid,

        payment_status: "Posted",

        financial_summary: previousSummary,
      },

      newValues: {
        ...reversal,

        payment_status: "Reversed",

        receipt_remains_reserved: true,

        original_payment_preserved: true,

        historical_balance_at_posting: historicalSnapshot,

        financial_summary: updatedSummary,
      },

      remarks: reversalReason,

      performedBy: validPerformedBy,
    });

    // Record assessment balance adjustment
    await recordTuitionFinanceAudit(connection, {
      entityType: "Assessment",

      entityId: validBillingId,

      eventType: "ASSESSMENT_PAYMENT_REVERSED",

      oldValues: previousSummary,

      newValues: {
        ...updatedSummary,

        payment_id: validPaymentId,

        reversal_id: reversalId,

        reversed_amount: targetPayment.amount_paid,

        reason: reversalReason,
      },

      remarks: reversalReason,

      performedBy: validPerformedBy,
    });

    const response = {
      payment_reversed: true,

      persisted: true,

      reversal,

      previous_payment_summary: previousSummary,

      updated_payment_summary: updatedSummary,

      original_payment_preserved: true,

      original_receipt_preserved: true,

      receipt_remains_reserved: true,

      assessment_amount_changed: false,

      audit_events_created: 2,
    };

    await connection.commit();

    transactionStarted = false;

    return response;
  } catch (error) {
    if (connection && transactionStarted) {
      try {
        await connection.rollback();
      } catch (rollbackError) {
        console.error(
          "TUITION PAYMENT REVERSAL ROLLBACK ERROR:",
          rollbackError,
        );

        connection.destroy();
        connection = null;
      }
    }

    if (error?.code === "ER_DUP_ENTRY") {
      throw paymentError(
        409,
        "PAYMENT_ALREADY_REVERSED",
        "The selected payment has already been reversed.",
      );
    }

    if (["ER_LOCK_DEADLOCK", "ER_LOCK_WAIT_TIMEOUT"].includes(error?.code)) {
      throw paymentError(
        409,
        "PAYMENT_REVERSAL_RETRY",
        "The financial records are temporarily busy. Reload the assessment and retry.",
      );
    }

    throw error;
  } finally {
    if (connection) {
      connection.release();
    }
  }
}
// Parse stored financial audit values
function parsePaymentAuditValues(value) {
  if (value === null) {
    return null;
  }

  let parsed;

  try {
    parsed = typeof value === "string" ? JSON.parse(value) : value;
  } catch {
    throw paymentError(
      409,
      "INVALID_FINANCIAL_AUDIT_RECORD",
      "A financial audit record contains invalid data.",
    );
  }

  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw paymentError(
      409,
      "INVALID_FINANCIAL_AUDIT_RECORD",
      "A financial audit record requires reconciliation.",
    );
  }

  return parsed;
}

// Retrieve assessment payment audit history
export async function getTuitionPaymentAuditHistory({ billingId }) {
  const validBillingId = validatePaymentId(billingId, "billing ID");

  let connection = null;
  let transactionStarted = false;

  try {
    connection = await db.getConnection();

    await connection.query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ");

    await connection.query("START TRANSACTION READ ONLY");

    transactionStarted = true;

    // Verify assessment
    const [billingRows] = await connection.execute(
      `
        SELECT
          b.billing_id,
          b.student_id,
          b.academic_year_id,
          b.semester_id,

          CAST(b.total_due AS CHAR)
            AS total_due,

          b.billing_status,

          s.student_number,
          s.first_name,
          s.middle_name,
          s.last_name,

          ay.academic_year,
          sem.semester_name

        FROM student_billing b

        INNER JOIN students s
          ON s.student_id = b.student_id

        INNER JOIN academic_years ay
          ON ay.academic_year_id =
             b.academic_year_id

        INNER JOIN semesters sem
          ON sem.semester_id = b.semester_id

        WHERE b.billing_id = ?
      `,
      [validBillingId],
    );

    if (billingRows.length !== 1) {
      throw paymentError(
        404,
        "BILLING_NOT_FOUND",
        "The selected tuition assessment was not found.",
      );
    }

    const billing = billingRows[0];

    // Retrieve payment-related audit events
    const [auditRows] = await connection.execute(
      `
        SELECT
          a.entity_type,
          a.entity_id,
          a.event_type,
          a.old_values,
          a.new_values,
          a.remarks,
          a.performed_by,

          DATE_FORMAT(
            a.performed_at,
            '%Y-%m-%d %H:%i:%s'
          ) AS performed_at

        FROM tuition_finance_audit_events a

        WHERE
          (
            a.entity_type = 'Assessment'

            AND a.entity_id = ?

            AND a.event_type IN (
              'ASSESSMENT_PAYMENT_UPDATED',
              'ASSESSMENT_PAYMENT_REVERSED'
            )
          )

          OR

          (
            a.entity_type = 'Payment'

            AND a.event_type = 'PAYMENT_POSTED'

            AND EXISTS (
              SELECT 1
              FROM payments p
              WHERE p.payment_id = a.entity_id
                AND p.billing_id = ?
            )
          )

          OR

          (
            a.entity_type = 'Payment Reversal'

            AND a.event_type = 'PAYMENT_REVERSED'

            AND EXISTS (
              SELECT 1

              FROM payment_reversals pr

              INNER JOIN payments p
                ON p.payment_id = pr.payment_id

              WHERE pr.reversal_id = a.entity_id
                AND p.billing_id = ?
            )
          )

        ORDER BY
          a.performed_at ASC,
          a.entity_type ASC,
          a.entity_id ASC,
          a.event_type ASC
      `,
      [validBillingId, validBillingId, validBillingId],
    );

    const eventLabels = {
      PAYMENT_POSTED: "Tuition Payment Posted",

      ASSESSMENT_PAYMENT_UPDATED: "Assessment Payment Updated",

      PAYMENT_REVERSED: "Tuition Payment Reversed",

      ASSESSMENT_PAYMENT_REVERSED: "Assessment Balance Adjusted",
    };

    const counts = {
      payment_posted: 0,

      assessment_payment_updated: 0,

      payment_reversed: 0,

      assessment_payment_reversed: 0,
    };

    const events = auditRows.map((row) => {
      const oldValues = parsePaymentAuditValues(row.old_values);

      const newValues = parsePaymentAuditValues(row.new_values);

      if (newValues === null) {
        throw paymentError(
          409,
          "INVALID_FINANCIAL_AUDIT_RECORD",
          "A financial audit record is missing its updated values.",
        );
      }

      switch (row.event_type) {
        case "PAYMENT_POSTED":
          counts.payment_posted += 1;
          break;

        case "ASSESSMENT_PAYMENT_UPDATED":
          counts.assessment_payment_updated += 1;
          break;

        case "PAYMENT_REVERSED":
          counts.payment_reversed += 1;
          break;

        case "ASSESSMENT_PAYMENT_REVERSED":
          counts.assessment_payment_reversed += 1;
          break;
      }

      return {
        entity_type: row.entity_type,

        entity_id: Number(row.entity_id),

        event_type: row.event_type,

        event_label: eventLabels[row.event_type],

        old_values: oldValues,

        new_values: newValues,

        remarks: row.remarks,

        performed_by: Number(row.performed_by),

        performed_at: row.performed_at,
      };
    });

    const result = {
      billing_id: validBillingId,

      student: {
        student_id: Number(billing.student_id),

        student_number: billing.student_number,

        first_name: billing.first_name,

        middle_name: billing.middle_name,

        last_name: billing.last_name,
      },

      academic_period: {
        academic_year_id: Number(billing.academic_year_id),

        academic_year: billing.academic_year,

        semester_id: Number(billing.semester_id),

        semester_name: billing.semester_name,
      },

      assessment: {
        total_due: billing.total_due,

        billing_status: billing.billing_status,
      },

      audit_summary: {
        total_events: events.length,

        ...counts,
      },

      events,

      scope: "Tuition Payment and Reversal History",

      read_only: true,
    };

    await connection.commit();

    transactionStarted = false;

    return result;
  } catch (error) {
    if (connection && transactionStarted) {
      try {
        await connection.rollback();
      } catch (rollbackError) {
        console.error("FINANCIAL AUDIT HISTORY ROLLBACK ERROR:", rollbackError);

        connection.destroy();
        connection = null;
      }
    }

    throw error;
  } finally {
    if (connection) {
      connection.release();
    }
  }
}
