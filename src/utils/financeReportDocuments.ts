import { assertCompleteFinanceExport } from "./financeReportExport";

import type {
  FinanceReportCell,
  FinanceReportColumn,
  FinanceReportDocument,
  FinanceReportSection,
} from "./financeReportExport";

export type FinanceReportKind =
  | "tuition"
  | "unifast"
  | "student-balances"
  | "additional-services";

type ReportRecord = Record<string, unknown>;

type ColumnKind = FinanceReportColumn["kind"];

type Field = [
  key: string,
  label: string,
  kind?: ColumnKind,
  nullable?: boolean,
];

const REPORT_TITLES: Record<FinanceReportKind, string> = {
  tuition: "Semester Tuition Financial Summary",
  unifast: "Semester UniFAST Report",
  "student-balances": "Student Tuition Balance and Collection Report",
  "additional-services": "Additional Service Transaction Report",
};

// Validate report data

function asRecord(value: unknown): ReportRecord {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("Invalid financial report data.");
  }

  return value as ReportRecord;
}

function asRecords(value: unknown): ReportRecord[] {
  if (!Array.isArray(value)) {
    throw new Error("Report records are incomplete.");
  }

  return value.map(asRecord);
}

function readCell(
  record: ReportRecord,
  key: string,
  kind: ColumnKind = "text",
  nullable = false,
): FinanceReportCell {
  const value = record[key];

  if (value === null && nullable) {
    return null;
  }

  if (
    kind === "money" &&
    typeof value === "string" &&
    /^-?\d+\.\d{2}$/.test(value)
  ) {
    return value;
  }

  if (
    kind === "number" &&
    typeof value === "number" &&
    Number.isSafeInteger(value)
  ) {
    return value;
  }

  if (
    kind === "text" &&
    (typeof value === "string" || typeof value === "boolean")
  ) {
    return value;
  }

  throw new Error(`Invalid report field: ${key}. Export cancelled.`);
}

function readText(record: ReportRecord, key: string): string {
  const value = record[key];

  if (typeof value !== "string") {
    throw new Error(`Invalid report field: ${key}.`);
  }

  return value;
}

// Build report sections

function summarySection(
  title: string,
  record: ReportRecord,
  fields: [string, string][],
  kind: ColumnKind = "number",
  nullable = false,
): FinanceReportSection {
  return {
    title,

    columns: [
      { label: "Description" },
      {
        label: kind === "money" ? "Amount (PHP)" : "Value",
        kind,
      },
    ],

    rows: fields.map(([key, label]) => [
      label,
      readCell(record, key, kind, nullable),
    ]),
  };
}

function tableSection(
  title: string,
  records: ReportRecord[],
  fields: Field[],
): FinanceReportSection {
  return {
    title,

    columns: fields.map(([, label, kind]) => ({
      label,
      kind,
    })),

    rows: records.map((record) =>
      fields.map(([key, , kind, nullable]) =>
        readCell(record, key, kind ?? "text", nullable ?? false),
      ),
    ),
  };
}

const TUITION_FINANCIAL_FIELDS: [string, string][] = [
  ["gross_assessment", "Gross Assessment"],
  ["unifast_coverage", "UniFAST Coverage"],
  ["scholarship_deductions", "Scholarship Deductions"],
  ["other_discounts", "Other Discounts"],
  ["net_assessment", "Net Assessment"],
  ["total_recorded_payments", "Historical Payments"],
  ["total_reversed_payments", "Reversed Payments"],
  ["total_paid", "Effective Collections"],
  ["remaining_balance", "Outstanding Balance"],
  ["overpayment_amount", "Overpayment Amount"],
];

const TUITION_PAYMENT_COLUMNS: Field[] = [
  ["payment_method", "Payment Method"],
  ["recorded_payment_count", "Recorded", "number"],
  ["active_payment_count", "Posted", "number"],
  ["reversed_payment_count", "Reversed", "number"],
  ["total_recorded_payments", "Recorded Amount", "money"],
  ["total_reversed_payments", "Reversed Amount", "money"],
  ["total_paid", "Effective Collections", "money"],
];

function verifyCompleteRecords(
  data: ReportRecord,
  key: string,
): ReportRecord[] {
  const records = asRecords(data[key]);

  assertCompleteFinanceExport(
    data as Parameters<typeof assertCompleteFinanceExport>[0],
    records,
  );

  return records;
}

// Build complete export document

export function buildFinanceReportDocument(
  kind: FinanceReportKind,
  payload: unknown,
  params: Record<string, string>,
): FinanceReportDocument {
  const data = asRecord(payload);

  if (
    data.success !== true ||
    data.read_only !== true ||
    data.report_type !== REPORT_TITLES[kind]
  ) {
    throw new Error("The requested financial report is invalid.");
  }

  const generatedAt = readText(data, "generated_at");

  if (Number.isNaN(new Date(generatedAt).getTime())) {
    throw new Error("The report generation date is invalid.");
  }

  const report: FinanceReportDocument = {
    title: REPORT_TITLES[kind],
    filename: `PTC-${kind}-report`,
    generatedAt,
    orientation: kind === "tuition" ? "portrait" : "landscape",

    metadata: [],
    sections: [],

    notes: [
      "Financial amounts are stated in Philippine pesos.",
      "This document reflects the records available when the export was generated.",
    ],
  };

  // Verify academic period

  if (kind !== "additional-services") {
    const period = asRecord(data.academic_period);

    if (
      String(period.academic_year_id) !== params.academic_year_id ||
      String(period.semester_id) !== params.semester_id
    ) {
      throw new Error(
        "The exported academic period does not match the selected period.",
      );
    }

    report.metadata.push(
      {
        label: "Academic Year",
        value: readText(period, "academic_year"),
      },
      {
        label: "Semester",
        value: readText(period, "semester_name"),
      },
    );

    report.filename +=
      `-${readText(period, "academic_year")}` +
      `-semester-${params.semester_id}`;
  }

  // Tuition summary

  if (kind === "tuition") {
    report.sections.push(
      summarySection("Assessment Summary", asRecord(data.assessment_summary), [
        ["assessment_count", "Assessments"],
        ["assessed_student_count", "Assessed Students"],
        ["fully_covered_count", "Fully Covered"],
        ["other_zero_due_count", "Other Zero-Due Assessments"],
        ["fully_paid_count", "Fully Paid"],
        ["partially_paid_count", "Partially Paid"],
        ["unpaid_count", "Unpaid"],
        ["outstanding_count", "Outstanding Accounts"],
        ["overpaid_count", "Overpaid Accounts"],
      ]),

      summarySection(
        "Financial Summary",
        asRecord(data.financial_summary),
        TUITION_FINANCIAL_FIELDS,
        "money",
      ),

      summarySection("Payment Records", asRecord(data.payment_summary), [
        ["recorded_payment_count", "Historical Payments"],
        ["active_payment_count", "Posted Payments"],
        ["reversed_payment_count", "Reversed Payments"],
      ]),

      summarySection("Financial Integrity", asRecord(data.integrity), [
        ["status_mismatch_count", "Status Inconsistencies"],
        ["overpaid_count", "Overpaid Assessments"],
      ]),
    );

    report.notes?.push(
      "Includes generated tuition assessments only.",
      "UniFAST coverage is not a cash payment.",
      "Reversed payments are excluded from effective collections.",
      "Additional service transactions are excluded.",
    );

    return report;
  }

  // UniFAST report

  if (kind === "unifast") {
    const applications = verifyCompleteRecords(data, "applications");

    report.metadata.push({
      label: "Total Application Records",
      value: String(applications.length),
    });

    report.sections.push(
      summarySection(
        "Application Summary",
        asRecord(data.application_summary),
        [
          ["total_applications", "Total Applications"],
          ["pending_count", "Pending"],
          ["under_review_count", "Under Review"],
          ["returned_count", "Returned"],
          ["approved_count", "Approved"],
          ["rejected_count", "Rejected"],
          ["unresolved_count", "Unresolved"],
        ],
      ),

      summarySection(
        "Beneficiary Summary",
        asRecord(data.beneficiary_summary),
        [
          ["approved_beneficiary_count", "Approved Beneficiaries"],
          ["approved_with_assessment_count", "With Assessment"],
          ["approved_without_assessment_count", "Without Assessment"],
          ["applied_coverage_count", "Applied Coverage Count"],
        ],
      ),

      summarySection(
        "Coverage Summary",
        asRecord(data.coverage_summary),
        [
          ["approved_coverage_amount", "Approved Coverage"],
          ["applied_coverage_amount", "Applied Coverage"],
          ["approved_coverage_not_applied", "Unapplied Coverage"],
          ["approved_unassessed_coverage", "Unassessed Coverage"],
        ],
        "money",
      ),

      summarySection("Coverage Integrity", asRecord(data.integrity), [
        ["invalid_approval_count", "Invalid Approvals"],
        ["coverage_without_approval_count", "Coverage Without Approval"],
        ["excessive_coverage_count", "Excessive Coverage"],
      ]),

      tableSection("Application and Beneficiary Records", applications, [
        ["student_number", "Student Number"],
        ["student_name", "Student Name"],
        ["year_level", "Year", "number"],
        ["application_status", "Status"],
        ["approved_coverage_amount", "Approved Coverage", "money", true],
        ["applied_coverage_amount", "Applied Coverage", "money", true],
        ["assessment_exists", "Assessed"],
        ["assessment_total_due", "Net Due", "money", true],
      ]),
    );

    report.notes?.push(
      "UniFAST approval is valid only for the selected semester.",
      "Coverage does not automatically carry over to another semester.",
      "Approved and applied coverage are not cash collections.",
      "Includes all matching applications before pagination.",
    );

    return report;
  }

  // Student balance report

  if (kind === "student-balances") {
    const students = verifyCompleteRecords(data, "students");

    const filters = asRecord(data.filters);

    if (filters.status !== params.status || filters.search !== params.search) {
      throw new Error("The exported student filters do not match.");
    }

    report.metadata.push(
      {
        label: "Financial Standing Filter",
        value: params.status.replaceAll("_", " "),
      },
      {
        label: "Search",
        value: params.search || "All Students",
      },
      {
        label: "Total Student Records",
        value: String(students.length),
      },
    );

    report.filename += `-${params.status}`;

    report.sections.push(
      summarySection("Assessment Summary", asRecord(data.assessment_summary), [
        ["assessed_student_count", "Matching Students"],
        ["outstanding_count", "Outstanding Accounts"],
        ["overpaid_count", "Overpaid Accounts"],
      ]),

      summarySection(
        "Financial Reconciliation",
        asRecord(data.financial_summary),
        TUITION_FINANCIAL_FIELDS,
        "money",
      ),

      summarySection("Financial Integrity", asRecord(data.integrity), [
        ["status_mismatch_count", "Status Inconsistencies"],
        ["overpaid_count", "Overpaid Assessments"],
      ]),

      tableSection("Student Financial Records", students, [
        ["student_number", "Student Number"],
        ["student_name", "Student Name"],
        ["gross_assessment", "Gross", "money"],
        ["unifast_amount", "UniFAST", "money"],
        ["scholarship_amount", "Scholarship", "money"],
        ["discount_amount", "Discount", "money"],
        ["total_due", "Net Due", "money"],
        ["total_paid", "Paid", "money"],
        ["total_reversed_payments", "Reversed", "money"],
        ["remaining_balance", "Balance", "money"],
        ["financial_standing", "Standing"],
        ["requires_review", "Review Required"],
      ]),

      tableSection(
        "Tuition Collections by Payment Method",
        asRecords(data.payment_method_summary),
        TUITION_PAYMENT_COLUMNS,
      ),
    );

    report.notes?.push(
      "Totals include all assessments matching the selected filters.",
      "Additional service payments are excluded.",
      "Reversed payments remain recorded but are excluded from effective collections.",
      "Financial standing is based on recorded assessment and effective payment balances.",
    );

    return report;
  }

  // Additional services report

  const transactions = verifyCompleteRecords(data, "transactions");

  const dateRange = asRecord(data.date_range);

  const filters = asRecord(data.filters);

  const selectedType = params.transaction_type_id
    ? Number(params.transaction_type_id)
    : null;

  if (
    dateRange.date_from !== params.date_from ||
    dateRange.date_to !== params.date_to ||
    filters.transaction_type_id !== selectedType ||
    filters.status !== params.status ||
    filters.search !== params.search
  ) {
    throw new Error("The exported service filters do not match.");
  }

  const transactionTypes = asRecords(data.available_transaction_types);

  const transactionType = transactionTypes.find(
    (item) => item.transaction_type_id === selectedType,
  );

  report.metadata.push(
    {
      label: "Date From",
      value: params.date_from,
    },
    {
      label: "Date To",
      value: params.date_to,
    },
    {
      label: "Date Basis",
      value: readText(dateRange, "date_basis"),
    },
    {
      label: "Transaction Type",
      value:
        selectedType === null
          ? "All Transaction Types"
          : transactionType
            ? readText(transactionType, "transaction_name")
            : String(selectedType),
    },
    {
      label: "Payment Status",
      value: params.status,
    },
    {
      label: "Search",
      value: params.search || "All Records",
    },
    {
      label: "Total Transaction Records",
      value: String(transactions.length),
    },
  );

  report.filename += `-${params.date_from}-to-${params.date_to}`;

  const financial = asRecord(data.financial_summary);

  report.sections.push(
    summarySection("Transaction Summary", asRecord(data.transaction_summary), [
      ["total_transactions", "Total Transactions"],
      ["student_count", "Students"],
      ["pending_count", "Pending Payment"],
      ["paid_count", "Paid"],
      ["cancelled_count", "Cancelled"],
      ["refunded_count", "Refunded"],
      ["outstanding_count", "Outstanding Transactions"],
      ["unpriced_pending_count", "Unpriced Pending Transactions"],
    ]),

    summarySection(
      "Service Financial Summary",
      financial,
      [
        ["known_active_charges", "Known Active Charges"],
        ["effective_collections", "Effective Collections"],
        ["known_outstanding_balance", "Known Outstanding Balance"],
        ["outstanding_balance", "Total Outstanding Balance"],
        ["cancelled_charge_amount", "Cancelled Charges"],
        ["refunded_recorded_amount", "Refunded Recorded Amount"],
      ],
      "money",
      true,
    ),

    summarySection("Financial Integrity", asRecord(data.integrity), [
      ["review_required_count", "Records Requiring Review"],
      ["unresolved_balance_count", "Unresolved Balances"],
    ]),

    tableSection("Service Transaction Records", transactions, [
      ["ticket_number", "Ticket Number"],
      ["student_number", "Student Number"],
      ["student_name", "Student Name"],
      ["transaction_name", "Transaction"],
      ["amount_due", "Amount Due", "money", true],
      ["effective_paid", "Paid", "money"],
      ["outstanding_balance", "Balance", "money", true],
      ["payment_status", "Status"],
      ["receipt_number", "Receipt", "text", true],
      ["created_at", "Created At"],
      ["requires_review", "Review Required"],
    ]),

    tableSection(
      "Collections by Service Type",
      asRecords(data.transaction_type_summary),
      [
        ["transaction_name", "Transaction"],
        ["transaction_count", "Total", "number"],
        ["paid_count", "Paid", "number"],
        ["pending_count", "Pending", "number"],
        ["total_paid", "Collections", "money"],
        ["known_outstanding_balance", "Known Balance", "money"],
        ["unresolved_balance_count", "Unresolved", "number"],
      ],
    ),

    tableSection(
      "Collections by Payment Method",
      asRecords(data.payment_method_summary),
      [
        ["payment_method", "Payment Method"],
        ["paid_transaction_count", "Paid Transactions", "number"],
        ["total_paid", "Effective Collections", "money"],
      ],
    ),
  );

  if (financial.balance_complete !== true) {
    report.notes?.push(
      "Warning: The total outstanding balance is unresolved and requires Finance review. Blank amounts must not be interpreted as zero.",
    );
  }

  report.notes?.push(
    "Date filters are based on ticket creation dates, not payment dates.",
    "Tuition payments and UniFAST coverage are excluded.",
    "Cancelled and refunded transactions are excluded from effective collections.",
    "Refunded recorded amounts are not independently verified refund disbursements.",
    "Includes all matching transactions before pagination.",
  );

  return report;
}
