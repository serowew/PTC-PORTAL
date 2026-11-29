import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { apiUrl } from "../../services/api";
import { authService } from "../../services/auth.service";

type Status = "PENDING" | "APPROVED" | "REJECTED";
type Decision = Exclude<Status, "PENDING">;

interface ReopenRequest {
  reopen_request_id: string;
  expected_sheet_version: number;
  request_status: Status;
  request_reason: string;
  requested_at: string;
  decision_reason: string | null;
  reviewed_at: string | null;
  record_version: number;
  reopened_event_id: string | null;
}

interface ReopenState {
  offering_id: number;
  sheet_id: string | null;
  sheet_version: number | null;
  can_request: boolean;
  can_review: boolean;
  requests: ReopenRequest[];
}

type ResponseData = Partial<ReopenState> & {
  success?: boolean;
  code?: string;
  message?: string;
  persisted?: boolean;
  dry_run?: boolean;
  reopen_request_id?: string;
  request_status?: Status;
  reopened_event_id?: string | null;
};

interface Props {
  role: "registrar" | "program-head";
  offeringId: number;
  refreshKey: string | number;
  disabled: boolean;
  onBusyChange: (busy: boolean) => void;
  onChanged: () => void;
  onPendingChange?: (offeringId: number | null) => void;
}

export default function OfficialSheetReopening({
  role,
  offeringId,
  refreshKey,
  disabled,
  onBusyChange,
  onChanged,
  onPendingChange,
}: Props) {
  const navigate = useNavigate();

  const [data, setData] = useState<ReopenState | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [reload, setReload] = useState(0);
  const [reason, setReason] = useState("");
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [actionError, setActionError] = useState("");

  const registrar = role === "registrar";

  const base = apiUrl(
    `/api/${role}/gradebook/official-sheets/${offeringId}/reopen-requests`,
  );

  const pending = data?.requests.find((r) => r.request_status === "PENDING");

  const buttonClass = registrar
    ? "registrar-grade-change-process"
    : "program-head-approve-button";

  const fieldClass = registrar
    ? "registrar-grade-change-modal-field"
    : "program-head-return-field";

  // Load reopening status and history.
  useEffect(() => {
    const controller = new AbortController();

    setLoading(true);
    setData(null);
    setError("");

    const load = async () => {
      try {
        const response = await authService.authFetch(base, {
          signal: controller.signal,
        });

        if (controller.signal.aborted) return;

        if (response.status === 401) {
          navigate("/login", { replace: true });
          return;
        }

        const value = (await response.json()) as ResponseData;

        if (controller.signal.aborted) return;

        if (
          !response.ok ||
          !value.success ||
          value.offering_id !== offeringId ||
          !Array.isArray(value.requests) ||
          typeof value.can_request !== "boolean" ||
          typeof value.can_review !== "boolean" ||
          (value.sheet_version !== null &&
            !Number.isSafeInteger(value.sheet_version))
        ) {
          throw new Error(value.message || "Could not load reopening status.");
        }

        setData(value as ReopenState);

        onPendingChange?.(
          value.requests.some((r) => r.request_status === "PENDING")
            ? offeringId
            : null,
        );
      } catch (caught) {
        if (!controller.signal.aborted) {
          setError(
            caught instanceof Error
              ? caught.message
              : "Could not load reopening status.",
          );
        }
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      }
    };

    void load();

    return () => controller.abort();
  }, [base, offeringId, refreshKey, reload, navigate, onPendingChange]);

  const why = reason.trim();

  const canRequest = registrar && data?.can_request === true && !pending;

  const canReview = !registrar && data?.can_review === true && !!pending;

  const canAct =
    !disabled &&
    !loading &&
    !busy &&
    (canRequest || canReview) &&
    why.length >= 8 &&
    why.length <= 1000;

  // Request or review a reopening.
  async function submit(decision?: Decision) {
    if (
      !canAct ||
      !data ||
      data.sheet_version === null ||
      (registrar
        ? !canRequest || decision !== undefined
        : !canReview || !decision || !pending)
    ) {
      return;
    }

    const expectedVersion = data.sheet_version;

    const url = registrar
      ? base
      : `${base}/${pending!.reopen_request_id}/review`;

    const expectedStatus = registrar ? "PENDING" : decision;

    setBusy(true);
    onBusyChange(true);
    setError("");
    setNotice("");
    setActionError("");

    let committed = false;

    try {
      const send = async (dryRun: boolean) => {
        const response = await authService.authFetch(url, {
          method: "POST",
          body: JSON.stringify(
            registrar
              ? {
                  expected_sheet_version: expectedVersion,
                  request_reason: why,
                  dry_run: dryRun,
                }
              : {
                  expected_sheet_version: expectedVersion,
                  expected_request_version: pending!.record_version,
                  decision,
                  decision_reason: why,
                  dry_run: dryRun,
                },
          ),
        });

        if (response.status === 401) {
          navigate("/login", { replace: true });

          throw new Error("Your session expired.");
        }

        const result = (await response.json()) as ResponseData;

        if (
          !response.ok ||
          !result.success ||
          result.offering_id !== offeringId ||
          result.dry_run !== dryRun ||
          result.persisted !== !dryRun ||
          result.request_status !== expectedStatus ||
          result.sheet_version !==
            expectedVersion + (decision === "APPROVED" ? 1 : 0) ||
          !/^[1-9]\d*$/.test(result.reopen_request_id ?? "") ||
          (!registrar &&
            result.reopen_request_id !== pending!.reopen_request_id) ||
          (decision === "APPROVED" &&
            !/^[1-9]\d*$/.test(result.reopened_event_id ?? "")) ||
          (decision === "REJECTED" && result.reopened_event_id !== null)
        ) {
          throw new Error(
            result.message ||
              "The server did not confirm the reopening operation.",
          );
        }
      };

      await send(true);

      const prompt = registrar
        ? "Request reopening of this official sheet?"
        : decision === "APPROVED"
          ? "Approve reopening? Active submission evidence will be cleared; original audit events and published grades remain."
          : "Reject this request? The official sheet remains locked.";

      if (!window.confirm(prompt)) return;

      committed = true;

      await send(false);

      setReason("");

      setNotice(
        registrar
          ? "Reopening request submitted. Awaiting Program Head review."
          : decision === "APPROVED"
            ? "Reopening approved. Faculty may resume grading subject to existing permissions."
            : "Reopening request rejected. The sheet remains locked.",
      );
    } catch (caught) {
      setActionError(
        caught instanceof Error
          ? caught.message
          : "Reopening operation failed.",
      );
    } finally {
      setBusy(false);
      onBusyChange(false);

      if (committed) onChanged();

      setReload((n) => n + 1);
    }
  }

  return (
    <section
      style={{
        display: "grid",
        gap: 10,
        padding: "12px 0",
      }}
      aria-label="Official sheet reopening"
    >
      <strong>Official Sheet Reopening</strong>

      <small>
        Only recorded, unverified sheets may be reopened. Approved grades and
        audit history are preserved.
      </small>

      {notice && <p role="status">{notice}</p>}

      {error && <p role="alert">{error}</p>}

      {actionError && <p role="alert">{actionError}</p>}

      {loading && <p role="status">Checking reopening status…</p>}

      {!loading &&
        data &&
        !pending &&
        !data.can_request &&
        !data.can_review && <p>No reopening action available.</p>}

      {pending && (
        <p role="status">
          Request #{pending.reopen_request_id} awaiting Program Head review.
          Verification remains blocked.
        </p>
      )}

      {data && data.requests.length > 0 && (
        <details open={pending ? true : undefined}>
          <summary>Reopening history ({data.requests.length})</summary>

          {data.requests.map((r) => (
            <div
              key={r.reopen_request_id}
              style={{
                padding: "8px 0",
                overflowWrap: "anywhere",
              }}
            >
              <strong>
                #{r.reopen_request_id} · {r.request_status}
              </strong>

              <p>
                Requested: {r.requested_at} · Sheet version{" "}
                {r.expected_sheet_version}
              </p>

              <p>Reason: {r.request_reason}</p>

              {r.decision_reason && (
                <p>
                  Decision: {r.decision_reason} · {r.reviewed_at}
                </p>
              )}
            </div>
          ))}
        </details>
      )}

      {(canRequest || canReview) && (
        <>
          <label className={fieldClass}>
            <span>
              {registrar ? "Reason for reopening" : "Reason for decision"}{" "}
              (8–1000 characters)
            </span>

            <textarea
              rows={3}
              maxLength={1000}
              value={reason}
              disabled={disabled || busy}
              onChange={(event) => setReason(event.target.value)}
            />
          </label>

          <div
            style={{
              display: "flex",
              flexWrap: "wrap",
              gap: 8,
            }}
          >
            <button
              type="button"
              className={buttonClass}
              disabled={!canAct}
              onClick={() => void submit(registrar ? undefined : "APPROVED")}
            >
              {busy
                ? "Processing…"
                : registrar
                  ? "Request Reopening"
                  : "Approve Reopening"}
            </button>

            {!registrar && (
              <button
                type="button"
                className="program-head-return-button"
                disabled={!canAct}
                onClick={() => void submit("REJECTED")}
              >
                Reject Request
              </button>
            )}
          </div>
        </>
      )}

      <div>
        <button
          type="button"
          className={buttonClass}
          disabled={disabled || busy || loading}
          onClick={() => {
            setActionError("");
            setNotice("");
            onChanged();
            setReload((n) => n + 1);
          }}
        >
          Check Reopening Status
        </button>
      </div>
    </section>
  );
}
