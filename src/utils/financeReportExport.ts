export type FinanceReportCell = string | number | boolean | null;

export interface FinanceReportColumn {
  label: string;
  kind?: "text" | "money" | "number";
}

export interface FinanceReportSection {
  title: string;
  columns: FinanceReportColumn[];
  rows: FinanceReportCell[][];
}

export interface FinanceReportDocument {
  title: string;
  filename: string;
  generatedAt: string;

  orientation?: "portrait" | "landscape";

  metadata: {
    label: string;
    value: string;
  }[];

  sections: FinanceReportSection[];

  notes?: string[];
}

interface CompleteExportResponse {
  export_scope?: string;
  export_limit?: number;
  read_only?: boolean;

  pagination?: {
    page: number;
    page_size: number;
    total_records: number;
    total_pages: number;
    has_next_page: boolean;
    has_previous_page: boolean;
  };
}

// Validate complete report data

export function assertCompleteFinanceExport(
  response: CompleteExportResponse,
  records: unknown[],
) {
  const pagination = response.pagination;

  if (
    response.read_only !== true ||
    response.export_scope !== "all_matching_records" ||
    !Number.isSafeInteger(response.export_limit) ||
    Number(response.export_limit) < 1 ||
    !pagination ||
    pagination.page !== 1 ||
    pagination.page_size !== response.export_limit ||
    pagination.has_next_page !== false ||
    pagination.has_previous_page !== false ||
    !Number.isSafeInteger(pagination.total_records) ||
    pagination.total_records < 0 ||
    pagination.total_records > Number(response.export_limit) ||
    !Array.isArray(records) ||
    records.length !== pagination.total_records
  ) {
    throw new Error(
      "The complete report could not be verified. Export cancelled.",
    );
  }
}

// Financial formatting

function isDecimal(value: unknown): value is string {
  return typeof value === "string" && /^-?\d+\.\d{2}$/.test(value);
}

function formatPrintCell(
  value: FinanceReportCell,
  kind: FinanceReportColumn["kind"] = "text",
): string {
  if (value === null) {
    return "—";
  }

  if (typeof value === "boolean") {
    return value ? "Yes" : "No";
  }

  if (kind === "money" && isDecimal(value)) {
    const [whole, decimal] = value.split(".");

    return `₱${whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",")}.${decimal}`;
  }

  return String(value);
}

function formatGeneratedDate(value: string) {
  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    return value;
  }

  return date.toLocaleString("en-PH", {
    timeZone: "Asia/Manila",
    year: "numeric",
    month: "long",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    second: "2-digit",
  });
}

function sanitizeFilename(value: string) {
  return (
    value
      .replace(/[^a-zA-Z0-9_-]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 150) || "finance-report"
  );
}

// Report structure validation

function validateReportDocument(report: FinanceReportDocument) {
  if (
    !report.title.trim() ||
    !Array.isArray(report.sections) ||
    report.sections.length === 0
  ) {
    throw new Error("The report has no exportable sections.");
  }

  for (const section of report.sections) {
    if (
      !Array.isArray(section.columns) ||
      section.columns.length === 0 ||
      !Array.isArray(section.rows)
    ) {
      throw new Error(`Invalid report section: ${section.title}`);
    }

    for (const row of section.rows) {
      if (!Array.isArray(row) || row.length !== section.columns.length) {
        throw new Error(`Incomplete report row: ${section.title}`);
      }
    }
  }
}

// CSV formatting

function protectSpreadsheetText(value: string): string {
  let index = 0;

  while (index < value.length) {
    const character = value.charAt(index);
    const code = value.charCodeAt(index);

    const isControlCharacter = code <= 31 || code === 127;

    const isWhitespace = character.trim() === "";

    if (!isControlCharacter && !isWhitespace) {
      break;
    }

    index++;
  }

  const firstCharacter = value.charAt(index);
  const firstCode = value.charCodeAt(0);

  const isFormula = ["=", "+", "-", "@"].includes(firstCharacter);

  const startsWithUnsafeControl =
    firstCode === 9 || firstCode === 10 || firstCode === 13;

  return isFormula || startsWithUnsafeControl ? `'${value}` : value;
}

function escapeCsvCell(
  value: FinanceReportCell,
  kind: FinanceReportColumn["kind"] = "text",
): string {
  let text = "";

  if (value === null) {
    text = "";
  } else if (typeof value === "boolean") {
    text = value ? "Yes" : "No";
  } else if (kind === "money" && isDecimal(value)) {
    text = value;
  } else if (typeof value === "number" && Number.isFinite(value)) {
    text = String(value);
  } else {
    text = protectSpreadsheetText(String(value));
  }

  return `"${text.replace(/"/g, '""')}"`;
}

// Generate CSV content

export function buildFinanceReportCsv(report: FinanceReportDocument): string {
  validateReportDocument(report);

  const lines: string[] = [];

  const columnCount = Math.max(
    2,
    ...report.sections.map((section) => section.columns.length),
  );

  function addRow(cells: FinanceReportCell[], columns?: FinanceReportColumn[]) {
    const values = Array.from({ length: columnCount }, (_, index) =>
      escapeCsvCell(cells[index] ?? null, columns?.[index]?.kind ?? "text"),
    );

    lines.push(values.join(","));
  }

  addRow(["PATEROS TECHNOLOGICAL COLLEGE"]);
  addRow(["FINANCE OFFICE"]);
  addRow([report.title]);

  addRow([
    "Generated At (Philippine Time)",
    formatGeneratedDate(report.generatedAt),
  ]);

  for (const item of report.metadata) {
    addRow([item.label, item.value]);
  }

  addRow([]);

  for (const section of report.sections) {
    addRow([section.title]);

    addRow(section.columns.map((column) => column.label));

    if (section.rows.length === 0) {
      addRow(["No matching records"]);
    } else {
      for (const row of section.rows) {
        addRow(row, section.columns);
      }
    }

    addRow([]);
  }

  if (report.notes?.length) {
    addRow(["REPORT INFORMATION"]);

    for (const note of report.notes) {
      addRow([note]);
    }
  }

  return lines.join("\r\n");
}

// Download CSV

export function downloadFinanceReportCsv(report: FinanceReportDocument) {
  const csv = buildFinanceReportCsv(report);

  const blob = new Blob(["\uFEFF", csv], {
    type: "text/csv;charset=utf-8;",
  });

  const url = URL.createObjectURL(blob);

  const link = document.createElement("a");

  link.href = url;
  link.download = `${sanitizeFilename(report.filename)}.csv`;

  link.style.display = "none";

  document.body.appendChild(link);

  try {
    link.click();
  } finally {
    link.remove();

    window.setTimeout(() => {
      URL.revokeObjectURL(url);
    }, 1000);
  }
}

// Prepare the print window

export function openFinanceReportPrintWindow(): Window {
  const printWindow = window.open("", "_blank", "width=1100,height=850");

  if (!printWindow) {
    throw new Error(
      "The print window was blocked. Allow pop-ups and try again.",
    );
  }

  printWindow.opener = null;

  const doc = printWindow.document;

  doc.title = "Preparing Finance Report";

  const message = doc.createElement("p");

  message.textContent = "Preparing Finance report...";

  doc.body.replaceChildren(message);

  doc.body.style.cssText = `
    margin: 40px;
    background: #ffffff;
    color: #17251d;
    font-family: Arial, sans-serif;
    font-size: 14px;
  `;

  return printWindow;
}

// Render the printable report

export function renderFinanceReportPrint(
  printWindow: Window,
  report: FinanceReportDocument,
) {
  validateReportDocument(report);

  if (printWindow.closed) {
    throw new Error("The print window has already been closed.");
  }

  const doc = printWindow.document;

  const orientation =
    report.orientation === "landscape" ? "landscape" : "portrait";

  doc.head.replaceChildren();
  doc.body.replaceChildren();
  doc.body.removeAttribute("style");

  doc.documentElement.lang = "en";

  const charset = doc.createElement("meta");

  charset.setAttribute("charset", "UTF-8");

  doc.head.appendChild(charset);

  doc.title = report.title;

  const style = doc.createElement("style");

  style.textContent = `
    @page {
      size: A4 ${orientation};
      margin: 12mm;
    }

    * {
      box-sizing: border-box;
    }

    html,
    body {
      margin: 0;
      background: #ffffff;
      color: #17251d;
      font-family: Arial, sans-serif;
      font-size: 11px;
      line-height: 1.5;
      color-scheme: light;
    }

    body {
      padding: 24px;
    }

    .print-toolbar {
      display: flex;
      justify-content: flex-end;
      gap: 8px;
      padding-bottom: 16px;
    }

    .print-toolbar button {
      padding: 9px 15px;
      border: 1px solid #164e32;
      border-radius: 5px;
      background: #07512f;
      color: #ffffff;
      font-family: inherit;
      font-size: 12px;
      cursor: pointer;
    }

    .print-toolbar button.secondary {
      background: #ffffff;
      color: #07512f;
    }

    .report-header {
      padding-bottom: 16px;
      margin-bottom: 18px;
      border-bottom: 2px solid #07512f;
      text-align: center;
    }

    .institution {
      margin: 0;
      font-size: 18px;
      font-weight: 700;
      color: #07512f;
    }

    .office {
      margin: 3px 0 12px;
      font-size: 12px;
      font-weight: 600;
    }

    .report-title {
      margin: 0;
      font-size: 17px;
    }

    .report-metadata {
      display: grid;
      grid-template-columns: repeat(
        2,
        minmax(0, 1fr)
      );
      gap: 6px 18px;
      margin-bottom: 18px;
    }

    .metadata-item {
      display: flex;
      flex-wrap: wrap;
      gap: 5px;
      overflow-wrap: anywhere;
    }

    .metadata-label {
      font-weight: 700;
    }

    .report-section {
      margin-bottom: 20px;
    }

    .section-title {
      margin: 0 0 8px;
      padding-bottom: 5px;
      border-bottom: 1px solid #a8b9ae;
      color: #07512f;
      font-size: 13px;
      break-after: avoid;
      page-break-after: avoid;
    }

    table {
      width: 100%;
      border-collapse: collapse;
      table-layout: auto;
      font-size: 10px;
    }

    thead {
      display: table-header-group;
    }

    th,
    td {
      border: 1px solid #b9c7be;
      padding: 6px 7px;
      vertical-align: top;
      text-align: left;
      overflow-wrap: anywhere;
      word-break: normal;
    }

    th {
      background: #eaf2ed;
      color: #173b29;
      font-weight: 700;
    }

    .numeric {
      text-align: right;
      font-variant-numeric: tabular-nums;
    }

    tr {
      break-inside: avoid;
      page-break-inside: avoid;
    }

    .empty-row {
      padding: 16px;
      text-align: center;
      color: #57685e;
    }

    .report-notes {
      margin-top: 16px;
      padding-top: 10px;
      border-top: 1px solid #b9c7be;
      font-size: 10px;
    }

    .report-notes p {
      margin: 4px 0;
    }

    .report-footer {
      margin-top: 18px;
      padding-top: 10px;
      border-top: 1px solid #b9c7be;
      text-align: center;
      font-size: 9px;
      color: #57685e;
    }

    @media print {
      body {
        padding: 0;
        background: #ffffff;
        print-color-adjust: exact;
        -webkit-print-color-adjust: exact;
      }

      .print-toolbar {
        display: none !important;
      }
    }
  `;

  doc.head.appendChild(style);

  function createElement<K extends keyof HTMLElementTagNameMap>(
    tag: K,
    text?: string,
    className?: string,
  ): HTMLElementTagNameMap[K] {
    const element = doc.createElement(tag);

    if (text !== undefined) {
      element.textContent = text;
    }

    if (className) {
      element.className = className;
    }

    return element;
  }

  // Print controls

  const toolbar = createElement("div", undefined, "print-toolbar");

  const printButton = createElement("button", "Print / Save as PDF");

  printButton.type = "button";

  printButton.addEventListener("click", () => {
    printWindow.focus();
    printWindow.print();
  });

  const closeButton = createElement("button", "Close", "secondary");

  closeButton.type = "button";

  closeButton.addEventListener("click", () => {
    printWindow.close();
  });

  toolbar.append(printButton, closeButton);

  doc.body.appendChild(toolbar);

  // Report header

  const header = createElement("header", undefined, "report-header");

  header.append(
    createElement("h1", "PATEROS TECHNOLOGICAL COLLEGE", "institution"),
    createElement("p", "FINANCE OFFICE", "office"),
    createElement("h2", report.title, "report-title"),
  );

  doc.body.appendChild(header);

  // Academic period and filters

  const metadata = createElement("div", undefined, "report-metadata");

  const metadataItems = [
    {
      label: "Generated At (Philippine Time)",
      value: formatGeneratedDate(report.generatedAt),
    },
    ...report.metadata,
  ];

  for (const item of metadataItems) {
    const row = createElement("div", undefined, "metadata-item");

    row.append(
      createElement("span", `${item.label}:`, "metadata-label"),
      createElement("span", item.value),
    );

    metadata.appendChild(row);
  }

  doc.body.appendChild(metadata);

  // Financial summaries and record tables

  for (const section of report.sections) {
    const container = createElement("section", undefined, "report-section");

    container.appendChild(createElement("h3", section.title, "section-title"));

    const table = createElement("table");
    const thead = createElement("thead");
    const tbody = createElement("tbody");
    const headerRow = createElement("tr");

    for (const column of section.columns) {
      const th = createElement("th", column.label);

      th.scope = "col";

      if (column.kind === "money" || column.kind === "number") {
        th.className = "numeric";
      }

      headerRow.appendChild(th);
    }

    thead.appendChild(headerRow);

    if (section.rows.length === 0) {
      const row = createElement("tr");

      const cell = createElement("td", "No matching records.", "empty-row");

      cell.colSpan = section.columns.length;

      row.appendChild(cell);

      tbody.appendChild(row);
    } else {
      for (const record of section.rows) {
        const row = createElement("tr");

        record.forEach((value, index) => {
          const column = section.columns[index];

          const cell = createElement("td", formatPrintCell(value, column.kind));

          if (column.kind === "money" || column.kind === "number") {
            cell.className = "numeric";
          }

          row.appendChild(cell);
        });

        tbody.appendChild(row);
      }
    }

    table.append(thead, tbody);
    container.appendChild(table);

    doc.body.appendChild(container);
  }

  // Report information

  if (report.notes?.length) {
    const notes = createElement("section", undefined, "report-notes");

    notes.appendChild(createElement("strong", "Report Information"));

    for (const note of report.notes) {
      notes.appendChild(createElement("p", note));
    }

    doc.body.appendChild(notes);
  }

  // Report footer

  doc.body.appendChild(
    createElement(
      "footer",
      "Computer-generated Finance report from the PTC Portal. This report is not an official payment receipt.",
      "report-footer",
    ),
  );

  printWindow.focus();
}
