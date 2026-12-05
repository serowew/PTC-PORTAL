import { useEffect, useRef, useState } from "react";
import { createPortal, flushSync } from "react-dom";
import { useLocation, useNavigate, useParams } from "react-router-dom";
import { ArrowLeft, Loader2, Printer } from "lucide-react";
import DashboardLayout from "../../../components/Layout/DashboardLayout";
import ServiceAssessmentSlip from "../../../components/Finance/ServiceAssessmentSlip";
import { isValidServiceAssessmentSlip } from "../../../components/Finance/serviceAssessmentSlip.utils";
import type { ServiceAssessmentSlipData } from "../../../components/Finance/serviceAssessmentSlip.utils";
import { authService } from "../../../services/auth.service";
import { apiUrl } from "../../../services/api";
import "../../../styles/StudentServiceAssessmentPreview.css";

interface AssessmentResponse {
  success?: boolean;
  message?: string;
  data?: {
    assessment?: {
      assessment_id?: number;
      ticket_number?: string;
      payment_status?: string;
    };
    assessment_slip?: Partial<ServiceAssessmentSlipData> | null;
    permissions?: {
      can_view_assessment_slip?: boolean;
      can_print_assessment_slip?: boolean;
    };
  };
}

type PreviewState =
  | { status: "loading" }
  | { status: "unavailable"; message: string }
  | { status: "error"; message: string }
  | { status: "ready"; slip: ServiceAssessmentSlipData; canPrint: boolean };

type SlipResult =
  | Exclude<PreviewState, { status: "loading" } | { status: "error" }>
  | { status: "unauthorized" };

async function fetchAuthorizedSlip(
  assessmentId: string,
  signal: AbortSignal,
): Promise<SlipResult> {
  if (authService.getSession()?.role !== "Student" || !authService.getToken())
    return { status: "unauthorized" };
  if (
    !/^[1-9]\d{0,9}$/.test(assessmentId) ||
    Number(assessmentId) > 2147483647
  ) {
    return { status: "unavailable", message: "Invalid assessment reference." };
  }
  const response = await authService.authFetch(
    apiUrl(`/api/student/assessments/${encodeURIComponent(assessmentId)}`),
    {
      method: "GET",
      cache: "no-store",
      signal: signal,
      headers: { Accept: "application/json" },
    },
  );
  if (signal.aborted) throw new DOMException("Aborted", "AbortError");
  if (response.status === 401) {
    return { status: "unauthorized" };
  }
  if (response.status === 403 || response.status === 404) {
    return {
      status: "unavailable",
      message:
        "This assessment is unavailable or does not belong to your account.",
    };
  }
  const result = (await response.json()) as AssessmentResponse;
  if (signal.aborted) throw new DOMException("Aborted", "AbortError");
  if (!response.ok || result.success !== true) {
    throw new Error(
      result.message || "Unable to retrieve the assessment slip.",
    );
  }
  const detail = result.data;
  const slip = detail?.assessment_slip;
  const assessment = detail?.assessment;
  if (
    detail?.permissions?.can_view_assessment_slip !== true ||
    !slip ||
    !assessment
  ) {
    return {
      status: "unavailable",
      message:
        "A completed and authorized assessment is required before viewing the slip.",
    };
  }
  // Use only the authorized detail response. Never use the current profile or catalog price.
  // Some responses carry the ticket metadata on the assessment, not on the slip.
  const normalized = {
    ...slip,
    assessment_id: slip.assessment_id ?? assessment.assessment_id,
    ticket_number: slip.ticket_number ?? assessment.ticket_number,
    payment_status: assessment.payment_status ?? slip.payment_status,
  } as ServiceAssessmentSlipData;
  if (
    (assessment.assessment_id != null &&
      Number(assessment.assessment_id) !== Number(assessmentId)) ||
    Number(normalized.assessment_id) !== Number(assessmentId) ||
    (slip.ticket_number &&
      assessment.ticket_number &&
      slip.ticket_number !== assessment.ticket_number) ||
    (slip.payment_status &&
      assessment.payment_status &&
      slip.payment_status !== assessment.payment_status) ||
    !isValidServiceAssessmentSlip(normalized)
  ) {
    return {
      status: "unavailable",
      message:
        "The saved assessment information is incomplete or inconsistent. Please contact Finance.",
    };
  }
  return {
    status: "ready",
    slip: normalized,
    canPrint: detail.permissions.can_print_assessment_slip === true,
  };
}

function StudentSlipPreview({ assessmentId }: { assessmentId: string }) {
  const navigate = useNavigate();
  const location = useLocation();
  // Only these two known internal destinations are permitted; never accept an arbitrary return URL.
  const fromDocumentRequest = location.state?.from === "document-request";
  const backPath = fromDocumentRequest
    ? "/student/document/request"
    : "/student/transactions";
  const backLabel = fromDocumentRequest
    ? "Back to Request Document"
    : "Back to My Transactions";
  const [state, setState] = useState<PreviewState>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);
  const [printing, setPrinting] = useState(false);
  const [printError, setPrintError] = useState("");
  const [printSlip, setPrintSlip] = useState<ServiceAssessmentSlipData | null>(
    null,
  );
  const printRequest = useRef<AbortController | null>(null);

  useEffect(
    () => () => {
      printRequest.current?.abort();
    },
    [],
  );

  useEffect(() => {
    if (
      authService.getSession()?.role !== "Student" ||
      !authService.getToken()
    ) {
      navigate("/login", { replace: true });
      return;
    }
    if (
      !/^[1-9]\d{0,9}$/.test(assessmentId) ||
      Number(assessmentId) > 2147483647
    ) {
      setState({
        status: "unavailable",
        message: "Invalid assessment reference.",
      });
      return;
    }
    const controller = new AbortController();
    const load = async () => {
      setState({ status: "loading" });
      try {
        const result = await fetchAuthorizedSlip(
          assessmentId,
          controller.signal,
        );
        if (controller.signal.aborted) return;
        if (result.status === "unauthorized") {
          authService.logout();
          navigate("/login", { replace: true });
          return;
        }
        setState(result);
      } catch (error) {
        if (!controller.signal.aborted) {
          setState({
            status: "error",
            message:
              error instanceof Error
                ? error.message
                : "Unable to retrieve the assessment slip.",
          });
        }
      }
    };
    void load();
    return () => controller.abort();
  }, [assessmentId, attempt, navigate]);

  const handlePrint = async () => {
    if (state.status !== "ready" || !state.canPrint || printRequest.current)
      return;
    const controller = new AbortController();
    printRequest.current = controller;
    setPrinting(true);
    setPrintError("");
    try {
      // Revalidate immediately before printing; never print cached or denied data.
      const latest = await fetchAuthorizedSlip(assessmentId, controller.signal);
      if (controller.signal.aborted) return;
      if (latest.status === "unauthorized") {
        authService.logout();
        navigate("/login", { replace: true });
        return;
      }
      if (latest.status !== "ready" || !latest.canPrint) {
        setState(latest);
        setPrintError("Printing is no longer authorized for this assessment.");
        return;
      }
      // Commit a print-only copy outside the dashboard before invoking the browser.
      flushSync(() => {
        setState(latest);
        setPrintSlip(latest.slip);
      });
      window.print();
    } catch (error) {
      if (!controller.signal.aborted) {
        setPrintError(
          error instanceof Error
            ? error.message
            : "Unable to print the assessment slip.",
        );
      }
    } finally {
      if (!controller.signal.aborted) {
        setPrintSlip(null);
        setPrinting(false);
      }
      if (printRequest.current === controller) printRequest.current = null;
    }
  };

  return (
    <DashboardLayout>
      <main className="student-service-preview">
        <header className="student-service-preview__header">
          <div>
            <span className="student-service-preview__eyebrow">
              STUDENT · FINANCE
            </span>
            <h1>Service Assessment Slip</h1>
            <p>Review your saved assessment and order of payment.</p>
          </div>
          <button
            type="button"
            className="student-service-preview__back"
            disabled={printing}
            onClick={() => navigate(backPath)}
          >
            <ArrowLeft size={17} aria-hidden="true" /> {backLabel}
          </button>
        </header>
        <section
          className="student-service-preview__panel"
          aria-busy={state.status === "loading"}
        >
          {state.status === "loading" ? (
            <div className="student-service-preview__state" role="status">
              <Loader2
                className="student-service-preview__spinner"
                size={22}
                aria-hidden="true"
              />{" "}
              Loading assessment slip…
            </div>
          ) : state.status === "ready" ? (
            <>
              <div className="student-service-preview__print-toolbar">
                <p className="student-service-preview__notice" role="status">
                  {state.canPrint
                    ? "Assessment verified for printing."
                    : "Viewing permitted. Printing is not authorized for this assessment."}
                </p>
                {state.canPrint && (
                  <button
                    type="button"
                    className="student-service-preview__print"
                    disabled={printing}
                    onClick={() => void handlePrint()}
                  >
                    {printing ? (
                      <Loader2
                        size={17}
                        className="student-service-preview__spinner"
                        aria-hidden="true"
                      />
                    ) : (
                      <Printer size={17} aria-hidden="true" />
                    )}
                    {printing ? "Preparing…" : "Print Assessment Slip"}
                  </button>
                )}
              </div>
              {printError && (
                <p
                  className="student-service-preview__print-error"
                  role="alert"
                >
                  {printError}
                </p>
              )}
              <div className="student-service-preview__paper">
                <ServiceAssessmentSlip data={state.slip} canView={true} />
              </div>
            </>
          ) : (
            <div className="student-service-preview__state" role="alert">
              <strong>
                {state.status === "error"
                  ? "Unable to load assessment"
                  : "Assessment slip unavailable"}
              </strong>
              <p>{state.message}</p>
              {state.status === "error" && (
                <button
                  type="button"
                  className="student-service-preview__retry"
                  onClick={() => setAttempt((value) => value + 1)}
                >
                  Try Again
                </button>
              )}
            </div>
          )}
        </section>
      </main>
      {printSlip &&
        createPortal(
          <div className="ssp-print-root">
            <ServiceAssessmentSlip data={printSlip} canView={true} />
          </div>,
          document.body,
        )}
    </DashboardLayout>
  );
}

export default function StudentServiceAssessmentPreview() {
  const { assessmentId = "" } = useParams<{ assessmentId: string }>();
  // Remount when the route changes so the previous student's slip never flashes.
  return <StudentSlipPreview key={assessmentId} assessmentId={assessmentId} />;
}
