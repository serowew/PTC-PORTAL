import db from "../db.js";

import { assertQaTuitionFinanceDatabase } from "./tuitionFinanceQaWriteGuard.service.js";

function receiptError(status, code, message) {
  const error = new Error(message);

  error.status = status;
  error.code = code;

  return error;
}

// Validate receipt number
export function normalizeFinanceReceiptNumber(value) {
  if (typeof value !== "string") {
    throw receiptError(
      400,
      "INVALID_RECEIPT_NUMBER",
      "A valid receipt number is required.",
    );
  }

  const receiptNumber = value.trim();

  if (receiptNumber.length === 0 || receiptNumber.length > 50) {
    throw receiptError(
      400,
      "INVALID_RECEIPT_NUMBER",
      "Receipt number must contain 1 to 50 characters.",
    );
  }

  return receiptNumber;
}

// Reserve a receipt inside the caller's transaction
export async function reserveFinanceReceipt(
  connection,
  { receiptNumber, sourceType, sourceId },
) {
  if (
    !connection ||
    connection === db ||
    typeof connection.execute !== "function" ||
    typeof connection.beginTransaction !== "function"
  ) {
    throw receiptError(
      500,
      "RECEIPT_TRANSACTION_REQUIRED",
      "Receipt reservation requires a transaction connection.",
    );
  }

  const normalizedReceipt = normalizeFinanceReceiptNumber(receiptNumber);

  if (!["Tuition Payment", "Service Ticket"].includes(sourceType)) {
    throw receiptError(
      400,
      "INVALID_RECEIPT_SOURCE",
      "Invalid receipt source type.",
    );
  }

  if (!Number.isInteger(sourceId) || sourceId <= 0 || sourceId > 2147483647) {
    throw receiptError(
      400,
      "INVALID_RECEIPT_SOURCE_ID",
      "A valid receipt source ID is required.",
    );
  }

  await assertQaTuitionFinanceDatabase(connection);

  try {
    const [result] = await connection.execute(
      `
        INSERT INTO finance_receipt_registry (
          receipt_number,
          source_type,
          source_id
        )
        VALUES (?, ?, ?)
      `,
      [normalizedReceipt, sourceType, sourceId],
    );

    if (result.affectedRows !== 1) {
      throw receiptError(
        500,
        "RECEIPT_RESERVATION_FAILED",
        "The receipt number could not be registered.",
      );
    }

    return {
      receipt_registry_id: result.insertId,
      receipt_number: normalizedReceipt,
      source_type: sourceType,
      source_id: sourceId,
    };
  } catch (error) {
    if (error.code === "ER_DUP_ENTRY") {
      throw receiptError(
        409,
        "DUPLICATE_RECEIPT_NUMBER",
        "The receipt number or financial source has already been registered.",
      );
    }

    throw error;
  }
}
