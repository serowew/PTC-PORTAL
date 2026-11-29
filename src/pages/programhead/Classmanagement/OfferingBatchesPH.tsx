import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  AlertCircle,
  ArrowLeft,
  CalendarDays,
  CheckCircle2,
  ClipboardList,
  Layers3,
  Save,
  Send,
} from "lucide-react";
import DashboardLayout from "../../../components/Layout/DashboardLayout";
import { api } from "../../../services/api";
import { authService } from "../../../services/auth.service";
import "../../../styles/ProgramHeadOfferingBatches.css";

const BATCH_API = api.url("/api/program-head/offering-batches");

const WEEK_DAYS = [
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
  "Sunday",
] as const;

type WeekDay = (typeof WEEK_DAYS)[number];
type AutoScheduleDurationMode = "units" | "fixed";

interface AutoScheduleOptions {
  allowed_days: WeekDay[];
  day_start: string;
  day_end: string;
  duration_mode: AutoScheduleDurationMode;
  minutes_per_unit: 30 | 60 | 90;
  fixed_minutes: number;
  slot_minutes: 30 | 60;
  replace_existing: boolean;
}

interface AutoScheduleEntry {
  offering_id: number;
  section_id: number;
  section_name: string;
  subject_code: string;
  subject_name: string;
  units: number;
  faculty_id: number | null;
  schedule_days: string | null;
  schedule_start_time: string | null;
  schedule_end_time: string | null;
  schedule_time: string | null;
  generated: boolean;
}

interface AutoScheduleResponse extends ApiResponse {
  batch_id: number;
  preview_only: boolean;
  preview_signature: string;
  generated_count: number;
  preserved_count: number;
  entries: AutoScheduleEntry[];
  unschedulable_offering_id?: number;
}

interface AutoSchedulePreview {
  options: AutoScheduleOptions;
  result: AutoScheduleResponse;
}

interface AutoScheduleState {
  options: AutoScheduleOptions;
  preview: AutoSchedulePreview | null;
  phase: "idle" | "previewing" | "applying";
  error: string;
}

interface ApiResponse {
  success: boolean;
  message?: string;
  error?: string;
}

interface ScheduleConflict {
  offering_id?: number;
  subject_code?: string;
  subject_name?: string;
  section_name?: string;
  faculty_name?: string;
  schedule_days?: string | null;
  schedule_time?: string | null;
  conflict_type?: string;
  common_days?: string[];
}

interface BatchListItem {
  batch_id: number;
  academic_year_id: number;
  academic_year: string;
  semester_id: number;
  semester_name: string;
  course_id: number;
  course_code: string;
  course_name: string;
  curriculum_id: number;
  curriculum_name: string;
  year_level: number;
  batch_status: string;
  submitted_at?: string | null;
  returned_at?: string | null;
  published_at?: string | null;
  offering_count: number;
  scheduled_count: number;
}

interface BatchOffering {
  offering_id: number;
  batch_id: number;
  section_subject_id: number;
  subject_id: number;
  section_id: number;
  faculty_id: number | null;
  academic_year_id: number;
  semester_id: number;
  schedule_days: string | null;
  schedule_time: string | null;
  schedule_start_time: string | null;
  schedule_end_time: string | null;
  max_students: number;
  offering_status: string;
  subject_code: string;
  subject_name: string;
  units: number;
  section_name: string;
  faculty_name: string | null;
}

interface FacultyOption {
  faculty_id: number;
  employee_number: string;
  faculty_name: string;
  role_name: string;
}

interface BatchDetail extends BatchListItem {
  department_id: number;
  department_name: string;
  offerings: BatchOffering[];
  faculty_options: FacultyOption[];
  faculty_requests?: Array<{
    request_id: number;
    offering_id: number;
    proposed_faculty_id: number;
    status: string;
  }>;
}

interface OfferingDraft {
  faculty_id: string;
  schedule_days: WeekDay[];
  start_time: string;
  end_time: string;
}

interface BatchListResponse extends ApiResponse {
  batches?: BatchListItem[];
}

interface BatchDetailResponse extends ApiResponse {
  batch?: BatchDetail;
}

interface SaveOfferingResponse extends ApiResponse {
  offering?: {
    offering_id: number;
    batch_id: number;
    faculty_id: number | null;
    faculty_name: string | null;
    schedule_days: string;
    schedule_time: string;
    schedule_start_time: string;
    schedule_end_time: string;
    status: string;
  };
}

interface ReturnBatchResponse extends ApiResponse {
  batch_id?: number;
  batch_status?: string;
}

class RequestError extends Error {
  conflicts?: ScheduleConflict[];
  incompleteOfferingIds?: number[];

  constructor(
    message: string,
    details?: {
      conflicts?: ScheduleConflict[];
      incomplete_offering_ids?: number[];
    },
  ) {
    super(message);
    this.name = "RequestError";
    this.conflicts = details?.conflicts;
    this.incompleteOfferingIds = details?.incomplete_offering_ids;
  }
}

function getMessage(data: ApiResponse, fallback: string) {
  return data.message || data.error || fallback;
}

async function readResponse<T>(response: Response): Promise<T> {
  const contentType = response.headers.get("content-type") || "";

  if (!contentType.includes("application/json")) {
    const text = await response.text();

    throw new Error(
      `Server returned a non-JSON response (${response.status}): ${text.slice(
        0,
        180,
      )}`,
    );
  }

  return response.json() as Promise<T>;
}

function parseDays(value: string | null): WeekDay[] {
  if (!value) return [];

  const aliases: Record<string, WeekDay> = {
    monday: "Monday",
    mon: "Monday",
    tuesday: "Tuesday",
    tue: "Tuesday",
    tues: "Tuesday",
    wednesday: "Wednesday",
    wed: "Wednesday",
    thursday: "Thursday",
    thu: "Thursday",
    thur: "Thursday",
    thurs: "Thursday",
    friday: "Friday",
    fri: "Friday",
    saturday: "Saturday",
    sat: "Saturday",
    sunday: "Sunday",
    sun: "Sunday",
  };

  const found = value
    .split(/[,/&;]+/)
    .map((day) => aliases[day.trim().toLowerCase()])
    .filter((day): day is WeekDay => Boolean(day));

  return WEEK_DAYS.filter((day) => found.includes(day));
}

function toTimeInput(value: string | null | undefined): string {
  if (!value) return "";

  const text = value.trim();
  const twelveHour = text.match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/i);

  if (twelveHour) {
    let hour = Number(twelveHour[1]) % 12;

    if (twelveHour[3].toUpperCase() === "PM") {
      hour += 12;
    }

    return `${String(hour).padStart(2, "0")}:${twelveHour[2]}`;
  }

  const twentyFourHour = text.match(/^(\d{1,2}):(\d{2})/);

  return twentyFourHour
    ? `${twentyFourHour[1].padStart(2, "0")}:${twentyFourHour[2]}`
    : "";
}

function makeDraft(offering: BatchOffering): OfferingDraft {
  const legacyTimes = (offering.schedule_time || "").split(/\s*[-–—]\s*/);

  return {
    faculty_id: offering.faculty_id ? String(offering.faculty_id) : "",
    schedule_days: parseDays(offering.schedule_days),
    start_time:
      toTimeInput(offering.schedule_start_time) || toTimeInput(legacyTimes[0]),
    end_time:
      toTimeInput(offering.schedule_end_time) || toTimeInput(legacyTimes[1]),
  };
}

function isScheduled(offering: BatchOffering): boolean {
  const start = toTimeInput(offering.schedule_start_time);
  const end = toTimeInput(offering.schedule_end_time);

  return (
    parseDays(offering.schedule_days).length > 0 &&
    start !== "" &&
    end !== "" &&
    start < end
  );
}

function statusClass(status: string): string {
  return status.toLowerCase().replace(/\s+/g, "-");
}

function createAutoScheduleState(): AutoScheduleState {
  return {
    options: {
      allowed_days: ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"],
      day_start: "07:00",
      day_end: "21:00",
      duration_mode: "units",
      minutes_per_unit: 60,
      fixed_minutes: 90,
      slot_minutes: 30,
      replace_existing: false,
    },
    preview: null,
    phase: "idle",
    error: "",
  };
}

export default function OfferingBatchesPH() {
  const session = authService.getSession();
  const navigate = useNavigate();

  const [batches, setBatches] = useState<BatchListItem[]>([]);
  const [selectedBatch, setSelectedBatch] = useState<BatchDetail | null>(null);
  const [drafts, setDrafts] = useState<Record<number, OfferingDraft>>({});
  const [conflicts, setConflicts] = useState<
    Record<number, ScheduleConflict[]>
  >({});
  const [rowErrors, setRowErrors] = useState<Record<number, string>>({});
  const [listLoading, setListLoading] = useState(true);
  const [detailLoading, setDetailLoading] = useState(false);
  const [listError, setListError] = useState("");
  const [detailError, setDetailError] = useState("");
  const [actionMessage, setActionMessage] = useState("");
  const [actionError, setActionError] = useState("");
  const [savingOfferingId, setSavingOfferingId] = useState<number | null>(null);
  const [returningBatch, setReturningBatch] = useState(false);
  const [autoSchedule, setAutoSchedule] = useState<AutoScheduleState>(
    createAutoScheduleState,
  );

  const requestJson = useCallback(
    async <T extends ApiResponse>(url: string, options: RequestInit = {}) => {
      const headers = new Headers(options.headers || {});
      headers.set("Accept", "application/json");

      const response = await authService.authFetch(url, {
        ...options,
        headers,
      });

      const data = await readResponse<T>(response);

      if (response.status === 401) {
        authService.logout();
        navigate("/login", { replace: true });
        throw new Error("Your session expired. Please sign in again.");
      }

      if (!response.ok || data.success === false) {
        const details = data as T & {
          conflicts?: ScheduleConflict[];
          incomplete_offering_ids?: number[];
        };

        throw new RequestError(
          getMessage(data, "The request could not be completed."),
          {
            conflicts: details.conflicts,
            incomplete_offering_ids: details.incomplete_offering_ids,
          },
        );
      }

      return data;
    },
    [navigate],
  );

  useEffect(() => {
    if (session?.role !== "Program Head") return;

    const controller = new AbortController();
    let active = true;

    setListLoading(true);
    setListError("");

    void requestJson<BatchListResponse>(BATCH_API, {
      signal: controller.signal,
    })
      .then((data) => {
        if (active) setBatches(data.batches || []);
      })
      .catch((error: unknown) => {
        if (error instanceof DOMException && error.name === "AbortError") {
          return;
        }

        if (active) {
          setListError(
            error instanceof Error
              ? error.message
              : "Could not load assigned offering batches.",
          );
        }
      })
      .finally(() => {
        if (active) setListLoading(false);
      });

    return () => {
      active = false;
      controller.abort();
    };
  }, [requestJson, session?.role]);

  const scheduledCount = useMemo(
    () => selectedBatch?.offerings.filter(isScheduled).length || 0,
    [selectedBatch],
  );

  const allOfferingsScheduled = Boolean(
    selectedBatch &&
    selectedBatch.offerings.length > 0 &&
    selectedBatch.offerings.every(isScheduled),
  );

  const offeringsBySection = useMemo(() => {
    const grouped = new Map<
      number,
      { section_id: number; section_name: string; offerings: BatchOffering[] }
    >();

    selectedBatch?.offerings.forEach((offering) => {
      const sectionGroup = grouped.get(offering.section_id);

      if (sectionGroup) {
        sectionGroup.offerings.push(offering);
      } else {
        grouped.set(offering.section_id, {
          section_id: offering.section_id,
          section_name: offering.section_name,
          offerings: [offering],
        });
      }
    });

    return Array.from(grouped.values())
      .map((sectionGroup) => ({
        ...sectionGroup,
        offerings: [...sectionGroup.offerings].sort((a, b) =>
          a.subject_code.localeCompare(b.subject_code),
        ),
      }))
      .sort((a, b) => a.section_name.localeCompare(b.section_name));
  }, [selectedBatch]);

  const canEdit = selectedBatch?.batch_status === "Pending Program Head";

  const autoScheduleBusy = autoSchedule.phase !== "idle";
  const canEditProfessor =
    selectedBatch?.batch_status === "Ready for Registrar";
  const batchActionBusy =
    autoScheduleBusy ||
    savingOfferingId !== null ||
    returningBatch ||
    detailLoading;

  const autoOptions = autoSchedule.options;

  const validScheduleTime = /^([01]\d|2[0-3]):(00|30)$/;

  const autoScheduleOptionsValid =
    autoOptions.allowed_days.length > 0 &&
    autoOptions.allowed_days.every((day) => WEEK_DAYS.includes(day)) &&
    validScheduleTime.test(autoOptions.day_start) &&
    validScheduleTime.test(autoOptions.day_end) &&
    autoOptions.day_start < autoOptions.day_end &&
    ["units", "fixed"].includes(autoOptions.duration_mode) &&
    [30, 60, 90].includes(autoOptions.minutes_per_unit) &&
    [30, 60].includes(autoOptions.slot_minutes) &&
    Number.isInteger(autoOptions.fixed_minutes) &&
    autoOptions.fixed_minutes >= 30 &&
    autoOptions.fixed_minutes <= 480 &&
    autoOptions.fixed_minutes % 30 === 0;

  const autoScheduleSettingsDisabled =
    autoScheduleBusy ||
    savingOfferingId !== null ||
    returningBatch ||
    detailLoading;

  const canAutoSchedule =
    canEdit &&
    !detailLoading &&
    !detailError &&
    !autoScheduleBusy &&
    savingOfferingId === null &&
    !returningBatch &&
    (selectedBatch?.offerings.length ?? 0) > 0;

  const hasUnsavedScheduleDrafts =
    selectedBatch?.offerings.some((offering) => {
      const draft = drafts[offering.offering_id];

      return (
        draft !== undefined &&
        JSON.stringify(draft) !== JSON.stringify(makeDraft(offering))
      );
    }) ?? false;

  const openBatch = async (batchId: number) => {
    if (batchActionBusy) return;

    setAutoSchedule(createAutoScheduleState());
    setSelectedBatch(null);
    setDetailLoading(true);
    setDetailError("");
    setActionMessage("");
    setActionError("");
    setConflicts({});
    setRowErrors({});

    try {
      const data = await requestJson<BatchDetailResponse>(
        `${BATCH_API}/${batchId}`,
      );

      if (!data.batch) {
        throw new Error("The server did not return this batch.");
      }

      setSelectedBatch(data.batch);

      const nextDrafts = data.batch.offerings.reduce<
        Record<number, OfferingDraft>
      >((result, offering) => {
        result[offering.offering_id] = makeDraft(offering);
        return result;
      }, {});

      setDrafts(nextDrafts);
    } catch (error) {
      setDetailError(
        error instanceof Error ? error.message : "Could not load this batch.",
      );
    } finally {
      setDetailLoading(false);
    }
  };

  const updateAutoScheduleOptions = (changes: Partial<AutoScheduleOptions>) => {
    if (autoScheduleSettingsDisabled || !canEdit) return;

    setAutoSchedule((current) => ({
      ...current,
      options: {
        ...current.options,
        ...changes,
      },
      preview: null,
      error: "",
    }));
  };

  const toggleAutoScheduleDay = (day: WeekDay) => {
    const selected = autoSchedule.options.allowed_days;

    const nextDays = selected.includes(day)
      ? selected.filter((item) => item !== day)
      : [...selected, day];

    updateAutoScheduleOptions({
      allowed_days: WEEK_DAYS.filter((item) => nextDays.includes(item)),
    });
  };

  const resetAutoScheduleOptions = () => {
    if (autoScheduleSettingsDisabled || !canEdit) return;

    setAutoSchedule(createAutoScheduleState());
  };
  // Automatic scheduling
  const runAutoSchedule = async (apply = false) => {
    if (!selectedBatch || !canAutoSchedule) return;

    if (!autoScheduleOptionsValid) {
      setAutoSchedule((current) => ({
        ...current,
        preview: null,
        error: "Select valid scheduling days, hours, and meeting duration.",
      }));

      return;
    }

    if (hasUnsavedScheduleDrafts) {
      setAutoSchedule((current) => ({
        ...current,
        preview: null,
        error:
          "Save your manual schedule changes before generating an automatic schedule.",
      }));

      return;
    }

    const batchId = selectedBatch.batch_id;
    const preview = autoSchedule.preview;

    if (
      apply &&
      (!preview ||
        preview.result.batch_id !== batchId ||
        preview.result.preview_only !== true ||
        preview.result.generated_count <= 0 ||
        JSON.stringify(preview.options) !==
          JSON.stringify(autoSchedule.options))
    ) {
      setAutoSchedule((current) => ({
        ...current,
        preview: null,
        error: "Generate a new schedule preview before saving.",
      }));

      return;
    }

    const options = {
      ...autoSchedule.options,
      allowed_days: [...autoSchedule.options.allowed_days],
    };

    if (apply) {
      const confirmed = window.confirm(
        `Save ${preview!.result.generated_count} generated schedule(s)?\n\n` +
          `${preview!.result.preserved_count} existing schedule(s) will remain unchanged.\n\n` +
          "Professor assignments will not be changed. " +
          "The batch will remain pending Program Head review.",
      );

      if (!confirmed) return;
    }

    setAutoSchedule((current) => ({
      ...current,
      phase: apply ? "applying" : "previewing",
      preview: apply ? current.preview : null,
      error: "",
    }));

    setActionMessage("");
    setActionError("");

    try {
      const result = await requestJson<AutoScheduleResponse>(
        `${BATCH_API}/${batchId}/auto-schedule/${apply ? "apply" : "preview"}`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            ...options,
            ...(apply
              ? {
                  preview_signature: preview!.result.preview_signature,
                }
              : {}),
          }),
        },
      );

      const offeringIds = new Set(
        selectedBatch.offerings.map((offering) => Number(offering.offering_id)),
      );

      if (
        result.success !== true ||
        result.batch_id !== batchId ||
        result.preview_only !== !apply ||
        typeof result.preview_signature !== "string" ||
        !/^[a-f0-9]{64}$/i.test(result.preview_signature) ||
        !Array.isArray(result.entries) ||
        result.entries.length !== offeringIds.size ||
        new Set(result.entries.map((entry) => entry.offering_id)).size !==
          offeringIds.size ||
        !result.entries.every(
          (entry) =>
            offeringIds.has(entry.offering_id) &&
            typeof entry.generated === "boolean",
        ) ||
        result.generated_count !==
          result.entries.filter((entry) => entry.generated).length ||
        result.preserved_count !==
          result.entries.filter((entry) => !entry.generated).length ||
        (apply &&
          result.preview_signature !== preview!.result.preview_signature)
      ) {
        throw new Error("The server returned an unexpected scheduling result.");
      }

      if (!apply) {
        setAutoSchedule((current) => ({
          ...current,
          preview: {
            options,
            result,
          },
          phase: "idle",
          error: "",
        }));

        return;
      }

      // Reload the saved batch
      const refreshed = await requestJson<BatchDetailResponse>(
        `${BATCH_API}/${batchId}`,
      );

      const updatedBatch = refreshed.batch;

      if (!updatedBatch || updatedBatch.batch_id !== batchId) {
        throw new Error("The saved batch could not be reloaded.");
      }

      const nextDrafts = updatedBatch.offerings.reduce<
        Record<number, OfferingDraft>
      >((current, offering) => {
        current[offering.offering_id] = makeDraft(offering);

        return current;
      }, {});

      setSelectedBatch(updatedBatch);
      setDrafts(nextDrafts);
      setConflicts({});
      setRowErrors({});

      setBatches((current) =>
        current.map((batch) =>
          batch.batch_id === batchId
            ? {
                ...batch,
                batch_status: updatedBatch.batch_status,
                offering_count: updatedBatch.offerings.length,
                scheduled_count:
                  updatedBatch.offerings.filter(isScheduled).length,
              }
            : batch,
        ),
      );

      setAutoSchedule((current) => ({
        ...current,
        preview: null,
        phase: "idle",
        error: "",
      }));

      setActionMessage(
        result.message ||
          "Automatic schedules saved successfully. Review the batch before returning it to Registrar.",
      );
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Automatic scheduling failed.";

      setAutoSchedule((current) => ({
        ...current,
        preview: null,
        phase: "idle",
        error: message,
      }));

      if (apply) {
        setSelectedBatch(null);
        setDrafts({});

        setDetailError(
          `${message} Reopen the batch to verify its saved schedules before retrying.`,
        );
      }
    }
  };

  const updateDraft = (
    offeringId: number,
    update: (current: OfferingDraft) => OfferingDraft,
  ) => {
    if (batchActionBusy) return;

    setAutoSchedule((current) => ({
      ...current,
      preview: null,
      error: "",
    }));
    setDrafts((current) => {
      const existing = current[offeringId];

      if (!existing) return current;

      return { ...current, [offeringId]: update(existing) };
    });

    setRowErrors((current) => ({ ...current, [offeringId]: "" }));
    setConflicts((current) => ({ ...current, [offeringId]: [] }));
  };

  const toggleDay = (offeringId: number, day: WeekDay) => {
    updateDraft(offeringId, (draft) => {
      const selected = draft.schedule_days.includes(day)
        ? draft.schedule_days.filter((item) => item !== day)
        : [...draft.schedule_days, day];

      return {
        ...draft,
        schedule_days: WEEK_DAYS.filter((item) => selected.includes(item)),
      };
    });
  };

  const saveOffering = async (offering: BatchOffering) => {
    if (
      !selectedBatch ||
      (!canEdit && !canEditProfessor) ||
      offering.offering_status === "Cancelled" ||
      batchActionBusy
    ) {
      return;
    }

    const draft = drafts[offering.offering_id];

    if (!draft) return;

    const facultyId = draft.faculty_id === "" ? null : Number(draft.faculty_id);

    if (
      facultyId !== null &&
      (!Number.isSafeInteger(facultyId) || facultyId < 1)
    ) {
      setRowErrors((current) => ({
        ...current,
        [offering.offering_id]:
          "Select a valid instructor or leave it unassigned.",
      }));
      return;
    }

    if (canEditProfessor) {
      const savedDraft = makeDraft(offering);
      if (
        offering.offering_status !== "Closed" ||
        !isScheduled(offering) ||
        draft.start_time !== savedDraft.start_time ||
        draft.end_time !== savedDraft.end_time ||
        JSON.stringify(draft.schedule_days) !==
          JSON.stringify(savedDraft.schedule_days) ||
        facultyId === offering.faculty_id
      ) {
        setRowErrors((current) => ({
          ...current,
          [offering.offering_id]:
            "Only a different professor assignment can be saved before publication. Class days and times are locked.",
        }));
        return;
      }
    }

    if (!draft.schedule_days.length) {
      setRowErrors((current) => ({
        ...current,
        [offering.offering_id]: "Select at least one class day.",
      }));
      return;
    }

    if (!draft.start_time || !draft.end_time) {
      setRowErrors((current) => ({
        ...current,
        [offering.offering_id]: "Enter both the start and end times.",
      }));
      return;
    }

    if (draft.start_time >= draft.end_time) {
      setRowErrors((current) => ({
        ...current,
        [offering.offering_id]: "End time must be later than start time.",
      }));
      return;
    }

    setAutoSchedule((current) => ({
      ...current,
      preview: null,
      error: "",
    }));
    setSavingOfferingId(offering.offering_id);
    setRowErrors((current) => ({ ...current, [offering.offering_id]: "" }));
    setConflicts((current) => ({ ...current, [offering.offering_id]: [] }));
    setActionMessage("");

    try {
      const data = await requestJson<SaveOfferingResponse>(
        `${BATCH_API}/${selectedBatch.batch_id}/offerings/${offering.offering_id}`,
        {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            faculty_id: facultyId,
            schedule_days: draft.schedule_days.join(", "),
            schedule_start_time: `${draft.start_time}:00`,
            schedule_end_time: `${draft.end_time}:00`,
          }),
        },
      );

      const saved = data.offering;

      if (
        !saved ||
        saved.offering_id !== offering.offering_id ||
        saved.batch_id !== selectedBatch.batch_id ||
        saved.faculty_id !== facultyId
      ) {
        throw new Error(
          "The server did not confirm the saved schedule. Reopen the batch before retrying.",
        );
      }

      const savedOffering: BatchOffering = {
        ...offering,
        faculty_id: saved.faculty_id,
        faculty_name: saved.faculty_name,
        schedule_days: saved.schedule_days,
        schedule_time: saved.schedule_time,
        schedule_start_time: saved.schedule_start_time,
        schedule_end_time: saved.schedule_end_time,
        offering_status: saved.status,
      };

      setDrafts((current) => ({
        ...current,
        [offering.offering_id]: makeDraft(savedOffering),
      }));

      setSelectedBatch((current) => {
        if (!current) return current;

        return {
          ...current,
          offerings: current.offerings.map((item) =>
            item.offering_id === offering.offering_id ? savedOffering : item,
          ),
        };
      });

      setBatches((current) =>
        current.map((batch) => {
          if (batch.batch_id !== selectedBatch.batch_id) return batch;

          return {
            ...batch,
            scheduled_count: selectedBatch.offerings
              .map((item) =>
                item.offering_id === offering.offering_id
                  ? savedOffering
                  : item,
              )
              .filter(isScheduled).length,
          };
        }),
      );

      setActionMessage(
        data.message ||
          "Schedule saved. This offering stays closed until the Registrar publishes the batch.",
      );
    } catch (error) {
      if (error instanceof RequestError && error.conflicts?.length) {
        setConflicts((current) => ({
          ...current,
          [offering.offering_id]: error.conflicts || [],
        }));
      }

      setRowErrors((current) => ({
        ...current,
        [offering.offering_id]:
          error instanceof Error
            ? error.message
            : "Could not save this schedule.",
      }));
    } finally {
      setSavingOfferingId(null);
    }
  };

  const requestPublishedProfessor = async (offering: BatchOffering) => {
    if (
      !selectedBatch ||
      selectedBatch.batch_status !== "Published" ||
      batchActionBusy
    )
      return;

    const facultyId = Number(drafts[offering.offering_id]?.faculty_id);
    if (!Number.isSafeInteger(facultyId) || facultyId < 1) {
      setRowErrors((current) => ({
        ...current,
        [offering.offering_id]: "Select a professor first.",
      }));
      return;
    }

    if (facultyId === Number(offering.faculty_id)) {
      setRowErrors((current) => ({
        ...current,
        [offering.offering_id]: "Select a different professor.",
      }));
      return;
    }

    setSavingOfferingId(offering.offering_id);
    setRowErrors((current) => ({ ...current, [offering.offering_id]: "" }));
    setConflicts((current) => ({ ...current, [offering.offering_id]: [] }));
    setActionMessage("");
    setActionError("");

    try {
      const result = await requestJson<ApiResponse & { request_id?: number }>(
        `${BATCH_API}/${selectedBatch.batch_id}/offerings/${offering.offering_id}/request-faculty`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ faculty_id: facultyId }),
        },
      );

      setSelectedBatch((current) =>
        current && current.batch_id === selectedBatch.batch_id
          ? {
              ...current,
              faculty_requests: [
                ...(current.faculty_requests ?? []),
                {
                  request_id: result.request_id ?? 0,
                  offering_id: offering.offering_id,
                  proposed_faculty_id: facultyId,
                  status: "Pending",
                },
              ],
            }
          : current,
      );
      setActionMessage(
        result.message ?? "Professor request sent to Registrar for approval.",
      );
    } catch (error) {
      if (error instanceof RequestError && error.conflicts?.length) {
        setConflicts((current) => ({
          ...current,
          [offering.offering_id]: error.conflicts ?? [],
        }));
      }
      setRowErrors((current) => ({
        ...current,
        [offering.offering_id]:
          error instanceof Error
            ? error.message
            : "Could not request the professor.",
      }));
    } finally {
      setSavingOfferingId(null);
    }
  };

  const returnBatch = async () => {
    if (
      !selectedBatch ||
      !canEdit ||
      !allOfferingsScheduled ||
      hasUnsavedScheduleDrafts ||
      batchActionBusy
    ) {
      return;
    }

    const confirmed = window.confirm(
      "Return this completed batch to the Registrar for review? You will no longer be able to edit its schedules.",
    );

    if (!confirmed) return;

    setAutoSchedule((current) => ({
      ...current,
      preview: null,
      error: "",
    }));
    setReturningBatch(true);
    setActionError("");
    setActionMessage("");

    try {
      const data = await requestJson<ReturnBatchResponse>(
        `${BATCH_API}/${selectedBatch.batch_id}/return-to-registrar`,
        { method: "POST" },
      );

      const nextStatus = data.batch_status || "Ready for Registrar";

      setSelectedBatch((current) =>
        current ? { ...current, batch_status: nextStatus } : current,
      );

      setBatches((current) =>
        current.map((batch) =>
          batch.batch_id === selectedBatch.batch_id
            ? { ...batch, batch_status: nextStatus }
            : batch,
        ),
      );

      setActionMessage(
        data.message || "The batch was returned to the Registrar.",
      );
    } catch (error) {
      setActionError(
        error instanceof Error ? error.message : "Could not return this batch.",
      );
    } finally {
      setReturningBatch(false);
    }
  };

  if (session?.role !== "Program Head") return null;

  return (
    <DashboardLayout>
      <main className="ph-offering-batches">
        {!selectedBatch ? (
          <>
            <header className="ph-offering-batches__page-header">
              <div>
                <div className="ph-offering-batches__eyebrow">
                  <span
                    className="ph-offering-batches__eyebrow-icon"
                    aria-hidden="true"
                  >
                    <Layers3 size={16} />
                  </span>
                  PROGRAM HEAD · CLASS MANAGEMENT
                </div>
                <h1>Offering Batches</h1>
                <p>
                  Assign instructors and schedules to the batches sent by the
                  Registrar.
                </p>
              </div>
            </header>

            {detailError && (
              <div
                className="ph-offering-batches__alert ph-offering-batches__alert--error"
                role="alert"
              >
                <AlertCircle size={16} />
                {detailError}
              </div>
            )}

            {listError && (
              <div
                className="ph-offering-batches__alert ph-offering-batches__alert--error"
                role="alert"
              >
                <AlertCircle size={16} />
                {listError}
              </div>
            )}

            <section className="ph-offering-batches__panel">
              <div className="ph-offering-batches__panel-heading">
                <h2>Assigned batches</h2>
                <span>{batches.length} total</span>
              </div>

              {listLoading ? (
                <div className="ph-offering-batches__empty">
                  <span className="ph-offering-batches__spinner" />
                  Loading batches…
                </div>
              ) : batches.length === 0 ? (
                <div className="ph-offering-batches__empty">
                  <ClipboardList size={24} />
                  <strong>No batches assigned yet</strong>
                  <span>Batches sent by the Registrar will appear here.</span>
                </div>
              ) : (
                <div className="ph-offering-batches__table-wrap">
                  <table className="ph-offering-batches__table">
                    <thead>
                      <tr>
                        <th>Course and year</th>
                        <th>Academic term</th>
                        <th>Scheduled</th>
                        <th>Status</th>
                        <th aria-label="Action"></th>
                      </tr>
                    </thead>

                    <tbody>
                      {batches.map((batch) => (
                        <tr key={batch.batch_id}>
                          <td>
                            <strong>
                              {batch.course_code} · Year {batch.year_level}
                            </strong>
                            <small>{batch.course_name}</small>
                          </td>

                          <td>
                            {batch.academic_year}
                            <small>{batch.semester_name}</small>
                          </td>

                          <td>
                            {batch.scheduled_count} / {batch.offering_count}
                          </td>

                          <td>
                            <span
                              className={`ph-offering-batches__status ph-offering-batches__status--${statusClass(batch.batch_status)}`}
                            >
                              {batch.batch_status}
                            </span>
                          </td>

                          <td>
                            <button
                              type="button"
                              className="ph-offering-batches__open"
                              disabled={batchActionBusy}
                              onClick={() => void openBatch(batch.batch_id)}
                            >
                              Open
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          </>
        ) : (
          <>
            <header className="ph-offering-batches__detail-header">
              <div className="ph-offering-batches__detail-title">
                <div>
                  <div className="ph-offering-batches__eyebrow">
                    <span
                      className="ph-offering-batches__eyebrow-icon"
                      aria-hidden="true"
                    >
                      <Layers3 size={16} />
                    </span>
                    PROGRAM HEAD · BATCH DETAILS
                  </div>
                  <h1>
                    {selectedBatch.course_code} · Year{" "}
                    {selectedBatch.year_level}
                  </h1>
                  <p>{selectedBatch.course_name}</p>
                </div>

                <div className="ph-offering-batches__detail-actions">
                  <button
                    type="button"
                    className="ph-offering-batches__back"
                    disabled={batchActionBusy}
                    onClick={() => {
                      setAutoSchedule(createAutoScheduleState());
                      setSelectedBatch(null);
                      setActionMessage("");
                      setActionError("");
                    }}
                  >
                    <ArrowLeft size={15} />
                    Back to batches
                  </button>
                </div>
              </div>

              <div className="ph-offering-batches__detail-meta">
                <span>
                  <CalendarDays size={15} />
                  {selectedBatch.academic_year} · {selectedBatch.semester_name}
                </span>
                <span>{selectedBatch.department_name}</span>
                <span>
                  {scheduledCount} of {selectedBatch.offerings.length} scheduled
                </span>
                <span
                  className={`ph-offering-batches__status ph-offering-batches__status--${statusClass(selectedBatch.batch_status)}`}
                >
                  {selectedBatch.batch_status}
                </span>
              </div>
            </header>
            {detailError && (
              <div
                className="ph-offering-batches__alert ph-offering-batches__alert--error"
                role="alert"
              >
                <AlertCircle size={16} />
                {detailError}
              </div>
            )}
            {actionMessage && (
              <div
                className="ph-offering-batches__alert ph-offering-batches__alert--success"
                role="status"
              >
                <CheckCircle2 size={16} />
                {actionMessage}
              </div>
            )}
            {actionError && (
              <div
                className="ph-offering-batches__alert ph-offering-batches__alert--error"
                role="alert"
              >
                <AlertCircle size={16} />
                {actionError}
              </div>
            )}
            {canEdit && (
              <section className="ph-offering-batches__panel ph-auto-schedule">
                <div className="ph-offering-batches__panel-heading">
                  <h2>Automatic Scheduling</h2>
                  <span>Schedule Generator</span>
                </div>

                <fieldset
                  className="ph-auto-schedule__settings"
                  disabled={autoScheduleSettingsDisabled}
                >
                  <legend>Scheduling Preferences</legend>

                  <div className="ph-auto-schedule__description">
                    Configure the available days, hours, and meeting duration
                    before generating class schedules.
                  </div>

                  <fieldset className="ph-offering-item__days ph-auto-schedule__days">
                    <legend>Allowed Days</legend>

                    <div>
                      {WEEK_DAYS.map((day) => (
                        <button
                          key={day}
                          type="button"
                          aria-label={day}
                          aria-pressed={autoOptions.allowed_days.includes(day)}
                          className={
                            autoOptions.allowed_days.includes(day)
                              ? "is-selected"
                              : ""
                          }
                          onClick={() => toggleAutoScheduleDay(day)}
                        >
                          {day.slice(0, 3)}
                        </button>
                      ))}
                    </div>

                    {autoOptions.allowed_days.length === 0 && (
                      <small role="alert">
                        Select at least one scheduling day.
                      </small>
                    )}
                  </fieldset>

                  <div className="ph-auto-schedule__fields">
                    <label className="ph-offering-item__field">
                      <span>Earliest Start Time</span>

                      <input
                        type="time"
                        step={1800}
                        value={autoOptions.day_start}
                        onChange={(event) =>
                          updateAutoScheduleOptions({
                            day_start: event.target.value,
                          })
                        }
                      />
                    </label>

                    <label className="ph-offering-item__field">
                      <span>Latest End Time</span>

                      <input
                        type="time"
                        step={1800}
                        value={autoOptions.day_end}
                        onChange={(event) =>
                          updateAutoScheduleOptions({
                            day_end: event.target.value,
                          })
                        }
                      />
                    </label>

                    <label className="ph-offering-item__field">
                      <span>Meeting Duration</span>

                      <select
                        value={autoOptions.duration_mode}
                        onChange={(event) =>
                          updateAutoScheduleOptions({
                            duration_mode: event.target
                              .value as AutoScheduleDurationMode,
                          })
                        }
                      >
                        <option value="units">Based on Subject Units</option>

                        <option value="fixed">Fixed Duration</option>
                      </select>
                    </label>

                    {autoOptions.duration_mode === "units" ? (
                      <label className="ph-offering-item__field">
                        <span>Minutes per Unit</span>

                        <select
                          value={autoOptions.minutes_per_unit}
                          onChange={(event) =>
                            updateAutoScheduleOptions({
                              minutes_per_unit: Number(event.target.value) as
                                | 30
                                | 60
                                | 90,
                            })
                          }
                        >
                          <option value={30}>30 minutes</option>
                          <option value={60}>60 minutes</option>
                          <option value={90}>90 minutes</option>
                        </select>
                      </label>
                    ) : (
                      <label className="ph-offering-item__field">
                        <span>Fixed Meeting Duration</span>

                        <select
                          value={autoOptions.fixed_minutes}
                          onChange={(event) =>
                            updateAutoScheduleOptions({
                              fixed_minutes: Number(event.target.value),
                            })
                          }
                        >
                          {Array.from(
                            { length: 16 },
                            (_, index) => (index + 1) * 30,
                          ).map((minutes) => (
                            <option key={minutes} value={minutes}>
                              {minutes} minutes
                            </option>
                          ))}
                        </select>
                      </label>
                    )}

                    <label className="ph-offering-item__field">
                      <span>Scheduling Interval</span>

                      <select
                        value={autoOptions.slot_minutes}
                        onChange={(event) =>
                          updateAutoScheduleOptions({
                            slot_minutes: Number(event.target.value) as 30 | 60,
                          })
                        }
                      >
                        <option value={30}>Every 30 minutes</option>
                        <option value={60}>Every 60 minutes</option>
                      </select>
                    </label>
                  </div>

                  <div className="ph-auto-schedule__hint">
                    {autoOptions.duration_mode === "units"
                      ? `A 3-unit subject will have a ${
                          Math.round((3 * autoOptions.minutes_per_unit) / 30) *
                          30
                        }-minute meeting.`
                      : `Each generated subject will have a ${autoOptions.fixed_minutes}-minute meeting.`}
                  </div>

                  <div className="ph-auto-schedule__replace">
                    <label>
                      <input
                        type="checkbox"
                        checked={autoOptions.replace_existing}
                        onChange={(event) =>
                          updateAutoScheduleOptions({
                            replace_existing: event.target.checked,
                          })
                        }
                      />

                      <span>Replace Existing Schedules</span>
                    </label>

                    <small>
                      {autoOptions.replace_existing
                        ? "Existing schedules may be regenerated. Review all proposed changes before applying."
                        : "Only offerings without complete schedules will be generated. Existing schedules will be preserved."}
                    </small>
                  </div>

                  <div className="ph-auto-schedule__settings-actions">
                    <button
                      type="button"
                      className="ph-offering-batches__button"
                      onClick={resetAutoScheduleOptions}
                    >
                      Reset to Defaults
                    </button>
                  </div>
                </fieldset>

                {!autoScheduleOptionsValid && (
                  <div className="ph-offering-item__error" role="alert">
                    <AlertCircle size={15} />
                    Select at least one day, use 30-minute time increments, and
                    ensure the end time is later than the start time.
                  </div>
                )}

                {hasUnsavedScheduleDrafts && (
                  <p role="status">
                    Save or discard your manual changes before generating a
                    preview.
                  </p>
                )}

                {autoSchedule.error && (
                  <div
                    className="ph-offering-batches__alert ph-offering-batches__alert--error"
                    role="alert"
                  >
                    <AlertCircle size={16} />
                    {autoSchedule.error}
                  </div>
                )}

                <button
                  type="button"
                  className="ph-offering-batches__button ph-offering-batches__button--primary ph-auto-schedule__generate"
                  disabled={
                    !canAutoSchedule ||
                    !autoScheduleOptionsValid ||
                    hasUnsavedScheduleDrafts
                  }
                  onClick={() => void runAutoSchedule(false)}
                >
                  <CalendarDays size={15} />

                  {autoSchedule.phase === "previewing"
                    ? "Generating…"
                    : "Generate Preview"}
                </button>

                {autoSchedule.preview && (
                  <div className="ph-auto-schedule__preview">
                    <p className="ph-auto-schedule__preview-summary">
                      {autoSchedule.preview.result.generated_count} generated
                      {" · "}
                      {autoSchedule.preview.result.preserved_count} unchanged.
                      Nothing has been saved yet.
                    </p>

                    <div className="ph-offering-batches__table-wrap">
                      <table className="ph-offering-batches__table">
                        <thead>
                          <tr>
                            <th>Section</th>
                            <th>Subject</th>
                            <th>Days</th>
                            <th>Time</th>
                            <th>Change</th>
                          </tr>
                        </thead>

                        <tbody>
                          {autoSchedule.preview.result.entries.map((entry) => (
                            <tr key={entry.offering_id}>
                              <td>{entry.section_name}</td>

                              <td>
                                <strong>{entry.subject_code}</strong>
                                <small>{entry.subject_name}</small>
                              </td>

                              <td>{entry.schedule_days || "—"}</td>

                              <td>{entry.schedule_time || "—"}</td>

                              <td>
                                <span
                                  className={`ph-auto-schedule__status ${
                                    entry.generated
                                      ? "is-generated"
                                      : "is-preserved"
                                  }`}
                                >
                                  {entry.generated ? "Generated" : "Unchanged"}
                                </span>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>

                    <button
                      type="button"
                      className="ph-offering-batches__button ph-offering-batches__button--primary"
                      disabled={
                        !canAutoSchedule ||
                        !autoScheduleOptionsValid ||
                        hasUnsavedScheduleDrafts ||
                        autoSchedule.preview.result.generated_count === 0
                      }
                      onClick={() => void runAutoSchedule(true)}
                    >
                      <Save size={15} />

                      {autoSchedule.phase === "applying"
                        ? "Saving…"
                        : "Apply Schedule"}
                    </button>
                  </div>
                )}
              </section>
            )}
            <section className="ph-offering-batches__panel ph-offering-batches__schedule-panel">
              <div className="ph-offering-batches__panel-heading">
                <h2>Schedules by section</h2>
                <span>
                  {selectedBatch.offerings.length} subjects ·{" "}
                  {offeringsBySection.length} sections
                </span>
              </div>

              {detailLoading ? (
                <div className="ph-offering-batches__empty">
                  <span className="ph-offering-batches__spinner" />
                  Loading batch…
                </div>
              ) : selectedBatch.offerings.length === 0 ? (
                <div className="ph-offering-batches__empty">
                  This batch has no subject offerings.
                </div>
              ) : (
                <div className="ph-offering-batches__offerings">
                  {offeringsBySection.map((sectionGroup) => {
                    const sectionScheduledCount =
                      sectionGroup.offerings.filter(isScheduled).length;

                    return (
                      <section
                        className="ph-offering-section"
                        key={sectionGroup.section_id}
                      >
                        <header className="ph-offering-section__header">
                          <div>
                            <h3>{sectionGroup.section_name}</h3>
                            <span>
                              {sectionGroup.offerings.length} subjects
                            </span>
                          </div>

                          <small>
                            {sectionScheduledCount} /{" "}
                            {sectionGroup.offerings.length} scheduled
                          </small>
                        </header>

                        <div className="ph-offering-section__items">
                          {sectionGroup.offerings.map((offering) => {
                            const draft =
                              drafts[offering.offering_id] ||
                              makeDraft(offering);
                            const scheduled = isScheduled(offering);
                            const canAssignBeforePublication =
                              canEditProfessor &&
                              scheduled &&
                              offering.offering_status === "Closed";
                            const canEditSchedule =
                              canEdit &&
                              offering.offering_status !== "Cancelled";
                            const rowConflictList =
                              conflicts[offering.offering_id] || [];
                            const pendingProfessorRequest =
                              selectedBatch.faculty_requests?.some(
                                (request) =>
                                  request.offering_id ===
                                    offering.offering_id &&
                                  request.status === "Pending",
                              ) ?? false;
                            const canRequestProfessor =
                              selectedBatch.batch_status === "Published" &&
                              offering.offering_status === "Open" &&
                              parseDays(offering.schedule_days).length > 0 &&
                              Boolean(
                                toTimeInput(offering.schedule_start_time),
                              ) &&
                              Boolean(
                                toTimeInput(offering.schedule_end_time),
                              ) &&
                              !pendingProfessorRequest;

                            return (
                              <article
                                className="ph-offering-item"
                                key={offering.offering_id}
                              >
                                <div className="ph-offering-item__heading">
                                  <div>
                                    <strong>{offering.subject_code}</strong>
                                    <span>{offering.subject_name}</span>
                                    <small>{offering.units} units</small>
                                  </div>

                                  <span
                                    className={`ph-offering-item__completion ${
                                      scheduled ? "is-ready" : "is-pending"
                                    }`}
                                  >
                                    {scheduled ? "Scheduled" : "Needs schedule"}
                                  </span>
                                </div>

                                <div className="ph-offering-item__fields">
                                  <label className="ph-offering-item__field">
                                    <span>Instructor</span>
                                    <select
                                      value={draft.faculty_id}
                                      onChange={(event) =>
                                        updateDraft(
                                          offering.offering_id,
                                          (current) => ({
                                            ...current,
                                            faculty_id: event.target.value,
                                          }),
                                        )
                                      }
                                      disabled={
                                        (!canEditSchedule &&
                                          !canAssignBeforePublication &&
                                          !canRequestProfessor) ||
                                        batchActionBusy
                                      }
                                    >
                                      <option value="">
                                        {canRequestProfessor
                                          ? "Select instructor"
                                          : "Unassigned — assign later"}
                                      </option>
                                      {selectedBatch.faculty_options.map(
                                        (faculty) => (
                                          <option
                                            key={faculty.faculty_id}
                                            value={faculty.faculty_id}
                                          >
                                            {faculty.faculty_name} (
                                            {faculty.role_name})
                                          </option>
                                        ),
                                      )}
                                    </select>
                                  </label>

                                  <fieldset
                                    className="ph-offering-item__days"
                                    disabled={
                                      !canEditSchedule || batchActionBusy
                                    }
                                  >
                                    <legend>Days</legend>
                                    <div>
                                      {WEEK_DAYS.map((day) => (
                                        <button
                                          type="button"
                                          key={day}
                                          aria-pressed={draft.schedule_days.includes(
                                            day,
                                          )}
                                          className={
                                            draft.schedule_days.includes(day)
                                              ? "is-selected"
                                              : ""
                                          }
                                          onClick={() =>
                                            toggleDay(offering.offering_id, day)
                                          }
                                        >
                                          {day.slice(0, 3)}
                                        </button>
                                      ))}
                                    </div>
                                  </fieldset>

                                  <label className="ph-offering-item__field">
                                    <span>Start</span>
                                    <input
                                      type="time"
                                      value={draft.start_time}
                                      onChange={(event) =>
                                        updateDraft(
                                          offering.offering_id,
                                          (current) => ({
                                            ...current,
                                            start_time: event.target.value,
                                          }),
                                        )
                                      }
                                      disabled={
                                        !canEditSchedule || batchActionBusy
                                      }
                                    />
                                  </label>

                                  <label className="ph-offering-item__field">
                                    <span>End</span>
                                    <input
                                      type="time"
                                      value={draft.end_time}
                                      onChange={(event) =>
                                        updateDraft(
                                          offering.offering_id,
                                          (current) => ({
                                            ...current,
                                            end_time: event.target.value,
                                          }),
                                        )
                                      }
                                      disabled={
                                        !canEditSchedule || batchActionBusy
                                      }
                                    />
                                  </label>
                                </div>

                                {rowErrors[offering.offering_id] && (
                                  <div
                                    className="ph-offering-item__error"
                                    role="alert"
                                  >
                                    <AlertCircle size={15} />
                                    {rowErrors[offering.offering_id]}
                                  </div>
                                )}

                                {rowConflictList.length > 0 && (
                                  <div
                                    className="ph-offering-item__conflicts"
                                    role="alert"
                                  >
                                    <strong>Schedule conflict</strong>
                                    {rowConflictList.map((conflict, index) => (
                                      <p
                                        key={`${
                                          conflict.offering_id || "conflict"
                                        }-${index}`}
                                      >
                                        {conflict.subject_code ||
                                          conflict.subject_name ||
                                          "Existing class"}
                                        {conflict.section_name
                                          ? ` · ${conflict.section_name}`
                                          : ""}
                                        {conflict.schedule_days
                                          ? ` · ${conflict.schedule_days}`
                                          : ""}
                                        {conflict.schedule_time
                                          ? ` · ${conflict.schedule_time}`
                                          : ""}
                                        {conflict.conflict_type
                                          ? ` · ${conflict.conflict_type} conflict`
                                          : ""}
                                      </p>
                                    ))}
                                  </div>
                                )}

                                <footer className="ph-offering-item__footer">
                                  {scheduled && (
                                    <small>
                                      {offering.faculty_id
                                        ? `Assigned: ${offering.faculty_name || "Professor"}`
                                        : "Professor not yet assigned"}
                                    </small>
                                  )}

                                  {(canEditSchedule ||
                                    canAssignBeforePublication) && (
                                    <button
                                      type="button"
                                      className="ph-offering-batches__button ph-offering-batches__button--primary"
                                      onClick={() =>
                                        void saveOffering(offering)
                                      }
                                      disabled={
                                        batchActionBusy ||
                                        (canAssignBeforePublication &&
                                          draft.faculty_id ===
                                            makeDraft(offering).faculty_id)
                                      }
                                    >
                                      <Save size={14} />
                                      {savingOfferingId === offering.offering_id
                                        ? "Saving…"
                                        : canAssignBeforePublication
                                          ? "Save Professor"
                                          : "Save"}
                                    </button>
                                  )}

                                  {canRequestProfessor && (
                                    <button
                                      type="button"
                                      className="ph-offering-batches__button ph-offering-batches__button--primary"
                                      onClick={() =>
                                        void requestPublishedProfessor(offering)
                                      }
                                      disabled={
                                        batchActionBusy ||
                                        !draft.faculty_id ||
                                        Number(draft.faculty_id) ===
                                          Number(offering.faculty_id)
                                      }
                                    >
                                      <Send size={14} />
                                      {savingOfferingId === offering.offering_id
                                        ? "Requesting…"
                                        : offering.faculty_id
                                          ? "Request Professor Change"
                                          : "Request Professor Assignment"}
                                    </button>
                                  )}
                                  {pendingProfessorRequest && (
                                    <small>
                                      Professor request awaiting Registrar
                                      approval
                                    </small>
                                  )}
                                </footer>
                              </article>
                            );
                          })}
                        </div>
                      </section>
                    );
                  })}
                </div>
              )}
            </section>
            {canEdit ? (
              <footer className="ph-offering-batches__return-bar">
                <span>
                  {scheduledCount} / {selectedBatch.offerings.length} scheduled
                  {hasUnsavedScheduleDrafts && " · Save manual changes first"}
                </span>

                <button
                  type="button"
                  className="ph-offering-batches__button ph-offering-batches__button--primary"
                  onClick={() => void returnBatch()}
                  disabled={
                    !allOfferingsScheduled ||
                    hasUnsavedScheduleDrafts ||
                    batchActionBusy
                  }
                >
                  <Send size={15} />
                  {returningBatch ? "Returning…" : "Return to Registrar"}
                </button>
              </footer>
            ) : (
              <div className="ph-offering-batches__read-only-note">
                {selectedBatch.batch_status === "Published"
                  ? "Published class schedules are locked. You can request a professor assignment or change for Registrar approval."
                  : canEditProfessor
                    ? "Class days and times are locked. Professor assignments can still be updated before Registrar publication."
                    : `Scheduling is locked while this batch is ${selectedBatch.batch_status.toLowerCase()}.`}
              </div>
            )}
          </>
        )}

        {detailLoading && !selectedBatch && (
          <div className="ph-offering-batches__loading-overlay" role="status">
            <span className="ph-offering-batches__spinner" />
            Opening batch…
          </div>
        )}
      </main>
    </DashboardLayout>
  );
}
