import db from "../db.js";
import { assertQaGradingDatabase } from "../services/gradebookQaWriteGuard.service.js";
import { readOfficialSheetAudit } from "../services/gradebookOfficialSheetAudit.service.js";

function fail(code, message, status = 409) {
  throw Object.assign(new Error(message), { code, status });
}

function validVersion(value) {
  return Number.isSafeInteger(value) && value >= 1 && value <= 4294967295;
}

function readBody(req, fields) {
  const body = req.body;

  if (
    !body ||
    typeof body !== "object" ||
    Array.isArray(body) ||
    Object.keys(body).some((key) => !fields.includes(key)) ||
    typeof body.dry_run !== "boolean" ||
    !validVersion(body.expected_sheet_version)
  ) {
    fail(
      "REOPEN_BODY_INVALID",
      "Invalid request fields or sheet version.",
      400,
    );
  }

  return body;
}

function readReason(value) {
  const reason = typeof value === "string" ? value.trim() : "";

  if (reason.length < 8 || reason.length > 1000) {
    fail("REOPEN_REASON_INVALID", "Provide an 8–1000 character reason.", 400);
  }

  return reason;
}

async function readState(connection, configId, lock) {
  const [rows] = await connection.execute(
    `SELECT CAST(sheet_id AS CHAR) AS sheet_id
       FROM gradebook_official_sheets
      WHERE config_id = ?
      ${lock ? "FOR UPDATE" : ""}`,
    [configId],
  );

  if (rows.length > 1) {
    fail("REOPEN_DUPLICATE_SHEET", "Multiple official sheets exist.");
  }

  if (!rows.length) return null;

  return readOfficialSheetAudit(connection, rows[0].sheet_id, lock);
}

async function eligible(connection, result, lock) {
  if (
    !result?.audit.valid ||
    result.audit.state !== "RECORDED" ||
    result.sheet.sheet_status !== "IN_PROGRESS" ||
    result.sheet.finalization_remarks != null ||
    Number(result.sheet.record_version) > 4294967291
  ) {
    return false;
  }

  const [rows] = await connection.execute(
    `SELECT sheet_id
       FROM gradebook_finalized_roster
      WHERE sheet_id = ?
      LIMIT 1
      ${lock ? "FOR UPDATE" : ""}`,
    [result.sheet.sheet_id],
  );

  return rows.length === 0;
}

async function lastId(connection) {
  const [[row]] = await connection.execute(
    "SELECT CAST(LAST_INSERT_ID() AS CHAR) AS id",
  );

  return row.id;
}

export function registerOfficialSheetReopenRoutes(router, role, authorize) {
  const base = "/gradebook/official-sheets/:offeringId/reopen-requests";

  const enabled = () =>
    process.env.GRADEBOOK_OFFICIAL_SHEET_REOPEN_WRITES_ENABLED === "true";

  // Shared transaction and authorization
  const handle = (write, action) => async (req, res) => {
    let connection;
    let transaction = false;

    try {
      const offeringId = Number(req.params.offeringId);

      if (
        !/^[1-9]\d*$/.test(req.params.offeringId) ||
        !Number.isSafeInteger(offeringId) ||
        Object.keys(req.query ?? {}).length
      ) {
        fail(
          "REOPEN_SCOPE_INVALID",
          "Invalid offering or query parameters.",
          400,
        );
      }

      connection = await db.getConnection();

      await connection.beginTransaction();
      transaction = true;

      await assertQaGradingDatabase(connection);

      if (write && !enabled()) {
        fail("REOPEN_WRITES_DISABLED", "Sheet reopening is disabled.", 403);
      }

      const scope = await authorize(connection, req, offeringId, write);

      const result = await readState(connection, scope.configId, write);

      const data = await action(connection, req, scope, result);

      if (write && req.body.dry_run === false) {
        await connection.commit();
      } else {
        await connection.rollback();
      }

      transaction = false;

      res.set("Cache-Control", "no-store");

      return res.json({
        success: true,
        offering_id: offeringId,
        ...data,
      });
    } catch (error) {
      if (transaction) {
        try {
          await connection.rollback();
        } catch (rollbackError) {
          console.error("REOPEN ROLLBACK ERROR:", rollbackError);
        }
      }

      const duplicate = error.code === "ER_DUP_ENTRY";

      const status = duplicate
        ? 409
        : Number.isInteger(error.status) &&
            error.status >= 400 &&
            error.status < 500
          ? error.status
          : 500;

      if (status === 500) {
        console.error("OFFICIAL SHEET REOPEN ERROR:", error);
      }

      return res.status(status).json({
        success: false,
        code:
          status === 500
            ? "REOPEN_INTERNAL_ERROR"
            : duplicate
              ? "REOPEN_CONFLICT"
              : error.code,
        message:
          status === 500
            ? "Could not process reopening."
            : duplicate
              ? "A reopening record already exists. Reload."
              : error.message,
      });
    } finally {
      connection?.release();
    }
  };

  // Reopening status and history
  router.get(
    base,
    handle(false, async (connection, req, scope, result) => {
      const pending =
        result?.requests.some((r) => r.request_status === "PENDING") ?? false;

      const allowed = enabled() && (await eligible(connection, result, false));

      return {
        sheet_id: result?.sheet.sheet_id ?? null,
        sheet_version: result ? Number(result.sheet.record_version) : null,
        audit_state: result?.audit.state ?? null,
        can_request: allowed && role === "Registrar" && !pending,
        can_review: allowed && role === "Program Head" && pending,
        requests: result?.requests ?? [],
      };
    }),
  );

  // Registrar request
  if (role === "Registrar") {
    router.post(
      base,
      handle(true, async (connection, req, scope, result) => {
        const body = readBody(req, [
          "expected_sheet_version",
          "request_reason",
          "dry_run",
        ]);

        const reason = readReason(body.request_reason);
        const expected = body.expected_sheet_version;

        if (
          !(await eligible(connection, result, true)) ||
          Number(result.sheet.record_version) !== expected
        ) {
          fail(
            "REOPEN_SHEET_NOT_ELIGIBLE",
            "Only the current recorded, unverified sheet may be reopened.",
          );
        }

        if (result.requests.some((r) => r.request_status === "PENDING")) {
          fail("REOPEN_ALREADY_PENDING", "A reopening request already exists.");
        }

        await connection.execute(
          `INSERT INTO gradebook_official_sheet_reopen_requests
           (
             sheet_id,
             recording_event_id,
             expected_sheet_version,
             request_reason,
             requested_by_user_id
           )
           VALUES (?, ?, ?, ?, ?)`,
          [
            result.sheet.sheet_id,
            result.audit.recorded.event_id,
            expected,
            reason,
            scope.userId,
          ],
        );

        return {
          persisted: !body.dry_run,
          dry_run: body.dry_run,
          reopen_request_id: await lastId(connection),
          request_status: "PENDING",
          sheet_version: expected,
        };
      }),
    );
  }

  // Program Head decision
  if (role === "Program Head") {
    router.post(
      `${base}/:requestId/review`,
      handle(true, async (connection, req, scope, result) => {
        const body = readBody(req, [
          "expected_sheet_version",
          "expected_request_version",
          "decision",
          "decision_reason",
          "dry_run",
        ]);

        const reason = readReason(body.decision_reason);
        const expected = body.expected_sheet_version;

        if (
          !validVersion(body.expected_request_version) ||
          !["APPROVED", "REJECTED"].includes(body.decision) ||
          !/^[1-9]\d*$/.test(req.params.requestId)
        ) {
          fail("REOPEN_DECISION_INVALID", "Invalid reopening decision.", 400);
        }

        if (
          !(await eligible(connection, result, true)) ||
          Number(result.sheet.record_version) !== expected
        ) {
          fail(
            "REOPEN_SHEET_NOT_ELIGIBLE",
            "The sheet changed or cannot be reopened.",
          );
        }

        const request = result.requests.find(
          (r) => r.reopen_request_id === req.params.requestId,
        );

        if (
          !request ||
          request.request_status !== "PENDING" ||
          Number(request.record_version) !== body.expected_request_version ||
          Number(request.expected_sheet_version) !== expected ||
          request.recording_event_id !== result.audit.recorded.event_id ||
          String(request.requested_by_user_id) === String(scope.userId)
        ) {
          fail(
            "REOPEN_REQUEST_CONFLICT",
            "The request is stale or cannot be reviewed by this user.",
          );
        }

        const approved = body.decision === "APPROVED";
        const sheetId = result.sheet.sheet_id;

        let eventId = null;

        if (approved) {
          // Release active submission lock.
          const [updated] = await connection.execute(
            `UPDATE gradebook_official_sheets
                SET original_official_submitted_on = NULL,
                    official_submission_reference = NULL,
                    updated_by_user_id = ?,
                    record_version = record_version + 1
              WHERE sheet_id = ?
                AND record_version = ?
                AND sheet_status = 'IN_PROGRESS'
                AND official_date_verified_at IS NULL
                AND official_date_verified_by_user_id IS NULL
                AND finalized_at IS NULL
                AND finalized_by_user_id IS NULL
                AND finalized_roster_count IS NULL`,
            [scope.userId, sheetId, expected],
          );

          if (updated.affectedRows !== 1) {
            fail("REOPEN_SHEET_CONFLICT", "Sheet update failed.");
          }

          // Preserve original submission evidence.
          await connection.execute(
            `INSERT INTO gradebook_official_sheet_submission_events
             (
               sheet_id,
               event_type,
               previous_record_version,
               record_version_after,
               original_official_submitted_on,
               official_submission_reference,
               performed_by_user_id
             )
             VALUES (?, 'REOPENED', ?, ?, ?, ?, ?)`,
            [
              sheetId,
              expected,
              expected + 1,
              result.audit.recorded.original_date,
              result.audit.recorded.official_submission_reference,
              scope.userId,
            ],
          );

          eventId = await lastId(connection);
        }

        const [updated] = await connection.execute(
          `UPDATE gradebook_official_sheet_reopen_requests
              SET request_status = ?,
                  decision_reason = ?,
                  reviewed_by_user_id = ?,
                  reviewed_at = NOW(6),
                  reopened_event_id = ?,
                  record_version = record_version + 1
            WHERE reopen_request_id = ?
              AND sheet_id = ?
              AND request_status = 'PENDING'
              AND record_version = ?`,
          [
            body.decision,
            reason,
            scope.userId,
            eventId,
            request.reopen_request_id,
            sheetId,
            body.expected_request_version,
          ],
        );

        if (updated.affectedRows !== 1) {
          fail("REOPEN_REQUEST_CONFLICT", "Decision update failed.");
        }

        // Validate audit history before committing.
        const { audit } = await readOfficialSheetAudit(
          connection,
          sheetId,
          true,
        );

        if (!audit.valid || audit.state !== (approved ? "BLANK" : "RECORDED")) {
          fail(
            "REOPEN_AUDIT_INVALID",
            "The resulting audit history is invalid.",
          );
        }

        return {
          persisted: !body.dry_run,
          dry_run: body.dry_run,
          reopen_request_id: request.reopen_request_id,
          request_status: body.decision,
          sheet_version: expected + (approved ? 1 : 0),
          reopened_event_id: eventId,
        };
      }),
    );
  }
}
