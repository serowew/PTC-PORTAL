export function inspectOfficialSheetAudit(sheet, events, requests = []) {
  const invalid = () => ({
    valid: false,
    state: "INVALID",
    recorded: null,
    verified: null,
  });

  const present = (value) =>
    typeof value === "string" && value.trim().length > 0;

  const id = (value) => value != null && /^[1-9]\d*$/.test(String(value));

  const same = (a, b) => id(a) && id(b) && String(a) === String(b);

  const sourceMatches = (a, b) =>
    a.original_date === b.original_date &&
    a.official_submission_reference === b.official_submission_reference;

  if (!sheet || !id(sheet.sheet_id)) {
    return invalid();
  }

  let state = "BLANK";
  let version = 1;
  let recorded = null;
  let verified = null;

  const usedRequests = new Set();

  // Validate the complete submission event history.
  for (const event of events) {
    const first = recorded === null && version === 1 && state === "BLANK";

    if (
      !same(event.sheet_id, sheet.sheet_id) ||
      !id(event.event_id) ||
      !id(event.performed_by_user_id) ||
      !present(event.original_date) ||
      !present(event.official_submission_reference) ||
      (first
        ? event.previous_record_version !== null
        : Number(event.previous_record_version) !== version) ||
      Number(event.record_version_after) !== (first ? 1 : version + 1)
    ) {
      return invalid();
    }

    // Initial recording or recording after reopening.
    if (state === "BLANK" && event.event_type === "RECORDED") {
      recorded = event;
      state = "RECORDED";
    }

    // Only an unverified recording may be reopened.
    else if (state === "RECORDED" && event.event_type === "REOPENED") {
      const matches = requests.filter((request) =>
        same(request.reopened_event_id, event.event_id),
      );

      const request = matches[0];

      if (
        matches.length !== 1 ||
        request.request_status !== "APPROVED" ||
        !same(request.sheet_id, sheet.sheet_id) ||
        !id(request.reopen_request_id) ||
        !same(request.recording_event_id, recorded.event_id) ||
        Number(request.expected_sheet_version) !== version ||
        !same(request.reviewed_by_user_id, event.performed_by_user_id) ||
        !id(request.requested_by_user_id) ||
        same(request.requested_by_user_id, request.reviewed_by_user_id) ||
        !present(request.request_reason) ||
        !present(request.decision_reason) ||
        !request.reviewed_at ||
        !sourceMatches(event, recorded) ||
        usedRequests.has(String(request.reopen_request_id))
      ) {
        return invalid();
      }

      usedRequests.add(String(request.reopen_request_id));

      recorded = null;
      state = "BLANK";
    }

    // Verify the current active recording.
    else if (state === "RECORDED" && event.event_type === "VERIFIED") {
      if (
        !sourceMatches(event, recorded) ||
        same(event.performed_by_user_id, recorded.performed_by_user_id)
      ) {
        return invalid();
      }

      verified = event;
      state = "VERIFIED";
    } else {
      return invalid();
    }

    version = Number(event.record_version_after);
  }

  // Every approved reopening must have a matching event.
  if (
    requests.some(
      (request) =>
        request.request_status === "APPROVED" &&
        !usedRequests.has(String(request.reopen_request_id)),
    )
  ) {
    return invalid();
  }

  // Match the current sheet against its audit history.
  const finalized = sheet.sheet_status === "FINALIZED";

  if (!finalized && sheet.sheet_status !== "IN_PROGRESS") {
    return invalid();
  }

  if (Number(sheet.record_version) !== version + (finalized ? 1 : 0)) {
    return invalid();
  }

  if (
    finalized &&
    (state !== "VERIFIED" ||
      !sheet.finalized_at ||
      !id(sheet.finalized_by_user_id))
  ) {
    return invalid();
  }

  if (
    !finalized &&
    (sheet.finalized_at != null ||
      sheet.finalized_by_user_id != null ||
      sheet.finalized_roster_count != null)
  ) {
    return invalid();
  }

  // Reopened sheets must have no active submission evidence.
  if (state === "BLANK") {
    if (
      sheet.original_date != null ||
      sheet.official_submission_reference != null
    ) {
      return invalid();
    }
  } else if (!sourceMatches(recorded, sheet)) {
    return invalid();
  }

  // Verification must match the active recording.
  if (state === "VERIFIED") {
    if (
      !sheet.official_date_verified_at ||
      !same(
        sheet.official_date_verified_by_user_id,
        verified.performed_by_user_id,
      )
    ) {
      return invalid();
    }
  } else if (
    sheet.official_date_verified_at != null ||
    sheet.official_date_verified_by_user_id != null
  ) {
    return invalid();
  }

  return {
    valid: true,
    state: finalized ? "FINALIZED" : state,
    recorded,
    verified,
  };
}
export async function readOfficialSheetAudit(
  connection,
  sheetId,
  lock = false,
) {
  if (!/^[1-9]\d*$/.test(String(sheetId))) {
    throw new Error("Invalid official sheet ID.");
  }

  const suffix = lock ? " FOR UPDATE" : "";
  const params = [String(sheetId)];

  const [sheets] = await connection.execute(
    `SELECT CAST(sheet_id AS CHAR) AS sheet_id,
            config_id, sheet_status, record_version,
            DATE_FORMAT(original_official_submitted_on, '%Y-%m-%d') AS original_date,
            official_submission_reference,
            official_date_verified_by_user_id,
            official_date_verified_at,
            finalized_roster_count,
            finalized_by_user_id, finalized_at,
            finalization_remarks
       FROM gradebook_official_sheets
      WHERE sheet_id = ?${suffix}`,
    params,
  );

  if (sheets.length !== 1) {
    throw new Error("Expected exactly one official grading sheet.");
  }

  const sheet = sheets[0];

  const [events] = await connection.execute(
    `SELECT CAST(event_id AS CHAR) AS event_id,
            CAST(sheet_id AS CHAR) AS sheet_id,
            event_type, previous_record_version,
            record_version_after,
            DATE_FORMAT(original_official_submitted_on, '%Y-%m-%d') AS original_date,
            official_submission_reference,
            performed_by_user_id, event_at
       FROM gradebook_official_sheet_submission_events
      WHERE sheet_id = ?
      ORDER BY record_version_after, event_id${suffix}`,
    params,
  );

  const [requests] = await connection.execute(
    `SELECT CAST(reopen_request_id AS CHAR) AS reopen_request_id,
            CAST(sheet_id AS CHAR) AS sheet_id,
            CAST(recording_event_id AS CHAR) AS recording_event_id,
            expected_sheet_version, request_status,
            request_reason, requested_by_user_id, requested_at,
            decision_reason, reviewed_by_user_id, reviewed_at,
            CAST(reopened_event_id AS CHAR) AS reopened_event_id,
            record_version
       FROM gradebook_official_sheet_reopen_requests
      WHERE sheet_id = ?
      ORDER BY reopen_request_id${suffix}`,
    params,
  );

  return {
    sheet,
    events,
    requests,
    audit: inspectOfficialSheetAudit(sheet, events, requests),
  };
}

export async function readVerifiedOfficialSheetAudit(
  connection,
  source,
  { lock = false, requireFinalized = false } = {},
) {
  const result = await readOfficialSheetAudit(
    connection,
    source.sheet_id,
    lock,
  );

  const { sheet, requests, audit } = result;

  const originalDate =
    source.original_date ??
    source.original_on ??
    source.original_official_submitted_on;

  const verifiedAuditValid =
    audit.valid &&
    (requireFinalized
      ? audit.state === "FINALIZED"
      : ["VERIFIED", "FINALIZED"].includes(audit.state)) &&
    !requests.some((r) => r.request_status === "PENDING") &&
    Boolean(originalDate) &&
    sheet.original_date === originalDate &&
    sheet.official_submission_reference ===
      source.official_submission_reference &&
    String(sheet.official_date_verified_by_user_id) ===
      String(source.official_date_verified_by_user_id) &&
    (source.record_version == null ||
      Number(sheet.record_version) === Number(source.record_version)) &&
    (source.sheet_status == null ||
      sheet.sheet_status === source.sheet_status) &&
    (source.config_id == null ||
      String(sheet.config_id) === String(source.config_id));

  return {
    ...result,
    verifiedAuditValid,
  };
}
