import db from "../db.js";
import { assertQaTuitionFinanceDatabase } from "./tuitionFinanceQaWriteGuard.service.js";

// Finance validation
function tuitionFinanceError(status, code, message) {
  const error = new Error(message);

  error.status = status;
  error.code = code;

  return error;
}

function validateTuitionAmount(value) {
  if (typeof value !== "string" && typeof value !== "number") {
    throw tuitionFinanceError(
      400,
      "INVALID_TUITION_AMOUNT",
      "A valid tuition amount is required.",
    );
  }

  const amount = String(value).trim();

  if (!/^\d{1,10}(\.\d{1,2})?$/.test(amount)) {
    throw tuitionFinanceError(
      400,
      "INVALID_TUITION_AMOUNT",
      "Tuition must be nonnegative with up to two decimal places.",
    );
  }

  const [whole, decimal = ""] = amount.split(".");

  return `${BigInt(whole)}.${decimal.padEnd(2, "0")}`;
}

function validateTuitionRemarks(value) {
  if (value === undefined || value === null) {
    return null;
  }

  if (typeof value !== "string") {
    throw tuitionFinanceError(
      400,
      "INVALID_TUITION_REMARKS",
      "Remarks must be text.",
    );
  }

  const remarks = value.trim();

  if (remarks.length > 500) {
    throw tuitionFinanceError(
      400,
      "INVALID_TUITION_REMARKS",
      "Remarks cannot exceed 500 characters.",
    );
  }

  return remarks || null;
}

// Financial audit
export async function recordTuitionFinanceAudit(
  connection,
  {
    entityType,
    entityId,
    eventType,
    oldValues = null,
    newValues = null,
    remarks = null,
    performedBy,
  },
) {
  await connection.execute(
    `
      INSERT INTO tuition_finance_audit_events (
        entity_type,
        entity_id,
        event_type,
        old_values,
        new_values,
        remarks,
        performed_by
      )
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `,
    [
      entityType,
      entityId,
      eventType,
      oldValues === null ? null : JSON.stringify(oldValues),
      newValues === null ? null : JSON.stringify(newValues),
      remarks,
      performedBy,
    ],
  );
}

// Tuition workspace status
export async function getTuitionWorkspaceStatus() {
  const [rows] = await db.execute(`
    SELECT
      COUNT(*) AS configured_curricula,
      COALESCE(
        SUM(
          CASE
            WHEN is_active = 1 THEN 1
            ELSE 0
          END
        ),
        0
      ) AS active_configurations
    FROM curriculum_tuition_rates
  `);

  const summary = rows[0] || {};

  return {
    configured_curricula: Number(summary.configured_curricula ?? 0),
    active_configurations: Number(summary.active_configurations ?? 0),
  };
}
// Curriculum tuition configurations
export async function getCurriculumTuitionConfigurations() {
  const [rows] = await db.execute(`
    SELECT
      cu.curriculum_id,
      cu.curriculum_name,
      c.course_id,
      c.course_code,

      tr.tuition_rate_id,
      CAST(tr.tuition_amount AS CHAR) AS tuition_amount,
      tr.is_active,
      tr.remarks,
      tr.created_by,
      tr.updated_by,
      tr.created_at,
      tr.updated_at,

      CASE
        WHEN tr.tuition_rate_id IS NULL
          THEN 'Not Configured'
        WHEN tr.is_active = 0
          THEN 'Inactive'
        ELSE 'Configured'
      END AS tuition_status

    FROM curriculum cu

    INNER JOIN courses c
      ON c.course_id = cu.course_id

    LEFT JOIN curriculum_tuition_rates tr
      ON tr.curriculum_id = cu.curriculum_id

    ORDER BY
      c.course_code ASC,
      cu.curriculum_id ASC
  `);

  const curricula = rows.map((row) => ({
    ...row,
    is_active: row.is_active === null ? null : Number(row.is_active) === 1,
  }));

  const summary = {
    total_curricula: curricula.length,

    configured_curricula: curricula.filter(
      (item) => item.tuition_rate_id !== null,
    ).length,

    active_configurations: curricula.filter(
      (item) => item.tuition_status === "Configured",
    ).length,

    inactive_configurations: curricula.filter(
      (item) => item.tuition_status === "Inactive",
    ).length,

    not_configured: curricula.filter(
      (item) => item.tuition_status === "Not Configured",
    ).length,
  };

  return {
    summary,
    curricula,
  };
}

// Create or update fixed tuition
export async function saveCurriculumTuitionRate({
  curriculumId,
  tuitionAmount,
  remarks,
  performedBy,
}) {
  const id = Number(curriculumId);
  const userId = Number(performedBy);

  if (!Number.isInteger(id) || id <= 0 || id > 2147483647) {
    throw tuitionFinanceError(
      400,
      "INVALID_CURRICULUM_ID",
      "A valid curriculum is required.",
    );
  }

  if (!Number.isInteger(userId) || userId <= 0 || userId > 2147483647) {
    throw tuitionFinanceError(
      401,
      "INVALID_FINANCE_USER",
      "A valid authenticated user is required.",
    );
  }

  const normalizedAmount = validateTuitionAmount(tuitionAmount);

  const normalizedRemarks = validateTuitionRemarks(remarks);

  const connection = await db.getConnection();

  try {
    await assertQaTuitionFinanceDatabase(connection);

    await connection.beginTransaction();

    // Lock the curriculum to prevent simultaneous configurations
    const [curriculumRows] = await connection.execute(
      `
        SELECT
          curriculum_id,
          curriculum_name,
          course_id
        FROM curriculum
        WHERE curriculum_id = ?
        FOR UPDATE
      `,
      [id],
    );

    if (curriculumRows.length === 0) {
      throw tuitionFinanceError(
        404,
        "CURRICULUM_NOT_FOUND",
        "The selected curriculum does not exist.",
      );
    }

    const [existingRows] = await connection.execute(
      `
        SELECT
          tuition_rate_id,
          curriculum_id,
          CAST(tuition_amount AS CHAR)
            AS tuition_amount,
          is_active,
          remarks,
          created_by,
          updated_by
        FROM curriculum_tuition_rates
        WHERE curriculum_id = ?
        FOR UPDATE
      `,
      [id],
    );

    const existing = existingRows[0] || null;

    let tuitionRateId;
    let eventType;
    let created = false;

    if (!existing) {
      const [insertResult] = await connection.execute(
        `
            INSERT INTO curriculum_tuition_rates (
              curriculum_id,
              tuition_amount,
              is_active,
              remarks,
              created_by
            )
            VALUES (?, ?, 1, ?, ?)
          `,
        [id, normalizedAmount, normalizedRemarks, userId],
      );

      tuitionRateId = insertResult.insertId;

      eventType = "TUITION_RATE_CREATED";
      created = true;
    } else {
      tuitionRateId = existing.tuition_rate_id;

      const amountUnchanged = existing.tuition_amount === normalizedAmount;

      const remarksUnchanged = (existing.remarks ?? null) === normalizedRemarks;

      if (amountUnchanged && remarksUnchanged) {
        await connection.commit();

        return {
          created: false,
          changed: false,
          configuration: {
            ...existing,
            is_active: Number(existing.is_active) === 1,
          },
        };
      }

      await connection.execute(
        `
          UPDATE curriculum_tuition_rates
          SET
            tuition_amount = ?,
            remarks = ?,
            updated_by = ?
          WHERE tuition_rate_id = ?
        `,
        [normalizedAmount, normalizedRemarks, userId, tuitionRateId],
      );

      eventType = "TUITION_RATE_UPDATED";
    }

    const [savedRows] = await connection.execute(
      `
        SELECT
          tuition_rate_id,
          curriculum_id,
          CAST(tuition_amount AS CHAR)
            AS tuition_amount,
          is_active,
          remarks,
          created_by,
          updated_by
        FROM curriculum_tuition_rates
        WHERE tuition_rate_id = ?
      `,
      [tuitionRateId],
    );

    const saved = savedRows[0];

    await recordTuitionFinanceAudit(connection, {
      entityType: "Tuition Rate",
      entityId: tuitionRateId,
      eventType,
      oldValues: existing,
      newValues: saved,
      remarks: normalizedRemarks,
      performedBy: userId,
    });

    await connection.commit();

    return {
      created,
      changed: true,
      configuration: {
        ...saved,
        is_active: Number(saved.is_active) === 1,
      },
    };
  } catch (error) {
    try {
      await connection.rollback();
    } catch (rollbackError) {
      console.error("TUITION RATE ROLLBACK ERROR:", rollbackError);
    }

    throw error;
  } finally {
    connection.release();
  }
}
// Activate or deactivate tuition configuration
export async function setCurriculumTuitionRateStatus({
  curriculumId,
  isActive,
  reason,
  performedBy,
}) {
  const id = Number(curriculumId);
  const userId = Number(performedBy);

  if (!Number.isInteger(id) || id <= 0 || id > 2147483647) {
    throw tuitionFinanceError(
      400,
      "INVALID_CURRICULUM_ID",
      "A valid curriculum is required.",
    );
  }

  if (!Number.isInteger(userId) || userId <= 0 || userId > 2147483647) {
    throw tuitionFinanceError(
      401,
      "INVALID_FINANCE_USER",
      "A valid authenticated user is required.",
    );
  }

  if (typeof isActive !== "boolean") {
    throw tuitionFinanceError(
      400,
      "INVALID_TUITION_STATUS",
      "The activation status must be true or false.",
    );
  }

  if (
    typeof reason !== "string" ||
    reason.trim().length === 0 ||
    reason.trim().length > 500
  ) {
    throw tuitionFinanceError(
      400,
      "INVALID_TUITION_STATUS_REASON",
      "A reason containing up to 500 characters is required.",
    );
  }

  const normalizedReason = reason.trim();
  const targetStatus = isActive ? 1 : 0;

  const connection = await db.getConnection();

  try {
    await assertQaTuitionFinanceDatabase(connection);

    await connection.beginTransaction();

    // Keep the same lock order as tuition rate updates
    const [curriculumRows] = await connection.execute(
      `
        SELECT curriculum_id
        FROM curriculum
        WHERE curriculum_id = ?
        FOR UPDATE
      `,
      [id],
    );

    if (curriculumRows.length === 0) {
      throw tuitionFinanceError(
        404,
        "CURRICULUM_NOT_FOUND",
        "The selected curriculum does not exist.",
      );
    }

    const [existingRows] = await connection.execute(
      `
        SELECT
          tuition_rate_id,
          curriculum_id,
          CAST(tuition_amount AS CHAR)
            AS tuition_amount,
          is_active,
          remarks,
          created_by,
          updated_by
        FROM curriculum_tuition_rates
        WHERE curriculum_id = ?
        FOR UPDATE
      `,
      [id],
    );

    const existing = existingRows[0];

    if (!existing) {
      throw tuitionFinanceError(
        404,
        "TUITION_RATE_NOT_CONFIGURED",
        "Configure the tuition rate before changing its status.",
      );
    }

    if (Number(existing.is_active) === targetStatus) {
      await connection.commit();

      return {
        changed: false,
        configuration: {
          ...existing,
          is_active: Number(existing.is_active) === 1,
        },
      };
    }

    await connection.execute(
      `
        UPDATE curriculum_tuition_rates
        SET
          is_active = ?,
          updated_by = ?
        WHERE tuition_rate_id = ?
      `,
      [targetStatus, userId, existing.tuition_rate_id],
    );

    const [updatedRows] = await connection.execute(
      `
        SELECT
          tuition_rate_id,
          curriculum_id,
          CAST(tuition_amount AS CHAR)
            AS tuition_amount,
          is_active,
          remarks,
          created_by,
          updated_by
        FROM curriculum_tuition_rates
        WHERE tuition_rate_id = ?
      `,
      [existing.tuition_rate_id],
    );

    const updated = updatedRows[0];

    await recordTuitionFinanceAudit(connection, {
      entityType: "Tuition Rate",
      entityId: existing.tuition_rate_id,
      eventType: isActive
        ? "TUITION_RATE_ACTIVATED"
        : "TUITION_RATE_DEACTIVATED",
      oldValues: existing,
      newValues: updated,
      remarks: normalizedReason,
      performedBy: userId,
    });

    await connection.commit();

    return {
      changed: true,
      configuration: {
        ...updated,
        is_active: Number(updated.is_active) === 1,
      },
    };
  } catch (error) {
    try {
      await connection.rollback();
    } catch (rollbackError) {
      console.error("TUITION STATUS ROLLBACK ERROR:", rollbackError);
    }

    throw error;
  } finally {
    connection.release();
  }
}
// Tuition rate audit history
export async function getCurriculumTuitionAuditHistory({
  curriculumId,
  before = null,
}) {
  const id = Number(curriculumId);

  if (!Number.isInteger(id) || id <= 0 || id > 2147483647) {
    throw tuitionFinanceError(
      400,
      "INVALID_CURRICULUM_ID",
      "A valid curriculum is required.",
    );
  }

  // Validate the optional pagination cursor
  if (
    before !== null &&
    (typeof before !== "string" ||
      !/^[1-9]\d{0,18}$/.test(before) ||
      BigInt(before) > 9223372036854775807n)
  ) {
    throw tuitionFinanceError(
      400,
      "INVALID_AUDIT_CURSOR",
      "The audit history cursor is invalid.",
    );
  }

  const [rows] = await db.execute(
    `
      SELECT
        cu.curriculum_id,
        cu.curriculum_name,
        c.course_code,

        tr.tuition_rate_id,
        CAST(tr.tuition_amount AS CHAR)
          AS tuition_amount,
        tr.is_active,

        CAST(a.audit_event_id AS CHAR)
          AS audit_event_id,

        a.event_type,

        CAST(a.old_values AS CHAR)
          AS old_values,

        CAST(a.new_values AS CHAR)
          AS new_values,

        a.remarks AS audit_remarks,
        a.performed_by,
        a.performed_at

      FROM curriculum cu

      INNER JOIN courses c
        ON c.course_id = cu.course_id

      LEFT JOIN curriculum_tuition_rates tr
        ON tr.curriculum_id = cu.curriculum_id

      LEFT JOIN tuition_finance_audit_events a
        ON a.entity_type = 'Tuition Rate'
        AND a.entity_id = tr.tuition_rate_id
        AND (
          ? IS NULL
          OR a.audit_event_id < CAST(? AS SIGNED)
        )

      WHERE cu.curriculum_id = ?

      ORDER BY a.audit_event_id DESC

      LIMIT 51
    `,
    [before, before, id],
  );

  if (rows.length === 0) {
    throw tuitionFinanceError(
      404,
      "CURRICULUM_NOT_FOUND",
      "The selected curriculum does not exist.",
    );
  }

  const curriculum = rows[0];

  const eventRows = rows.filter((row) => row.audit_event_id !== null);

  const hasMore = eventRows.length > 50;

  const history = eventRows.slice(0, 50).map((row) => ({
    audit_event_id: row.audit_event_id,

    event_type: row.event_type,

    old_values: row.old_values === null ? null : JSON.parse(row.old_values),

    new_values: row.new_values === null ? null : JSON.parse(row.new_values),

    remarks: row.audit_remarks,

    performed_by: row.performed_by,

    performed_at: row.performed_at,
  }));

  return {
    curriculum: {
      curriculum_id: curriculum.curriculum_id,
      curriculum_name: curriculum.curriculum_name,
      course_code: curriculum.course_code,
    },

    configuration:
      curriculum.tuition_rate_id === null
        ? null
        : {
            tuition_rate_id: curriculum.tuition_rate_id,

            tuition_amount: curriculum.tuition_amount,

            is_active: Number(curriculum.is_active) === 1,
          },

    history,

    pagination: {
      returned_records: history.length,
      has_more: hasMore,

      next_cursor: hasMore ? history[history.length - 1].audit_event_id : null,
    },
  };
}
