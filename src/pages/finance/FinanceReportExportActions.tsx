import { useEffect, useRef, useState } from "react";

import { AlertCircle, Download, Loader2, Printer } from "lucide-react";

import { authService } from "../../services/auth.service";
import { api } from "../../services/api";

import {
  downloadFinanceReportCsv,
  openFinanceReportPrintWindow,
  renderFinanceReportPrint,
} from "../../utils/financeReportExport";

import { buildFinanceReportDocument } from "../../utils/financeReportDocuments";

import type { FinanceReportKind } from "../../utils/financeReportDocuments";

interface FinanceReportExportActionsProps {
  kind: FinanceReportKind;
  params: Record<string, string>;
}

type ExportAction = "print" | "csv";

interface PendingExport {
  controller: AbortController;
  printWindow: Window | null;
}

const REPORT_ENDPOINTS: Record<FinanceReportKind, string> = {
  tuition: "tuition-summary",
  unifast: "unifast-summary",
  "student-balances": "student-balances",
  "additional-services": "additional-services",
};

export default function FinanceReportExportActions({
  kind,
  params,
}: FinanceReportExportActionsProps) {
  const [busy, setBusy] = useState<ExportAction | null>(null);

  const [error, setError] = useState("");

  const pending = useRef<PendingExport | null>(null);

  // Cancel unfinished exports on navigation

  useEffect(() => {
    return () => {
      const current = pending.current;

      if (current) {
        current.controller.abort();

        if (current.printWindow && !current.printWindow.closed) {
          current.printWindow.close();
        }

        pending.current = null;
      }
    };
  }, []);

  async function exportReport(action: ExportAction) {
    if (pending.current) {
      return;
    }

    const controller = new AbortController();

    let printWindow: Window | null = null;

    setError("");

    try {
      // Open before asynchronous retrieval

      if (action === "print") {
        printWindow = openFinanceReportPrintWindow();
      }

      pending.current = {
        controller,
        printWindow,
      };

      setBusy(action);

      const query = new URLSearchParams(params);

      if (kind !== "tuition") {
        query.set("page", "1");
        query.set("export_all", "1");
      }

      const endpoint = REPORT_ENDPOINTS[kind];

      const response = await authService.authFetch(
        api.url(`/api/finance/assessment/reports/${endpoint}?${query}`),
        {
          method: "GET",
          cache: "no-store",
          signal: controller.signal,
        },
      );

      const data = await response.json();

      if (controller.signal.aborted) {
        return;
      }

      if (!response.ok || data.success !== true) {
        throw new Error(
          data.message || "Unable to retrieve the complete report.",
        );
      }

      const report = buildFinanceReportDocument(kind, data, params);

      if (action === "csv") {
        downloadFinanceReportCsv(report);
      } else if (printWindow) {
        renderFinanceReportPrint(printWindow, report);
      }
    } catch (error) {
      if (printWindow && !printWindow.closed) {
        printWindow.close();
      }

      if (!controller.signal.aborted) {
        setError(
          error instanceof Error
            ? error.message
            : "Unable to export the report.",
        );
      }
    } finally {
      if (pending.current?.controller === controller) {
        pending.current = null;
      }

      if (!controller.signal.aborted) {
        setBusy(null);
      }
    }
  }

  return (
    <div className="finance-report-export">
      <div className="finance-report-export__toolbar">
        <div className="finance-report-export__description">
          <strong>Report Export</strong>

          <small>
            Includes all records matching the applied report filters.
          </small>
        </div>

        <div className="finance-report-export__actions">
          <button
            type="button"
            className="finance-report-export__print"
            disabled={busy !== null}
            onClick={() => {
              void exportReport("print");
            }}
          >
            {busy === "print" ? (
              <Loader2 size={16} className="finance-reports__spinner" />
            ) : (
              <Printer size={16} />
            )}

            {busy === "print" ? "Preparing Report..." : "Print / Save as PDF"}
          </button>

          <button
            type="button"
            className="finance-report-export__csv"
            disabled={busy !== null}
            onClick={() => {
              void exportReport("csv");
            }}
          >
            {busy === "csv" ? (
              <Loader2 size={16} className="finance-reports__spinner" />
            ) : (
              <Download size={16} />
            )}

            {busy === "csv" ? "Exporting..." : "Export CSV"}
          </button>
        </div>
      </div>

      {error && (
        <div className="finance-report-export__error" role="alert">
          <AlertCircle size={17} />

          <span>{error}</span>
        </div>
      )}
    </div>
  );
}
