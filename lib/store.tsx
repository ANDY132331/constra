"use client";

import type { OvertimeRule } from "./overtime";
import {
  createContext, useContext, useState, useEffect, useCallback, useRef, type ReactNode,
} from "react";
import type {
  Worker, Project, Task, ClockEntry, PunchItem, SafetyIncident,
  Equipment, RFI, Invoice, Estimate, PhotoEntry, ActivityEvent, HoursAdjustment,
  MaterialType, MaterialEntry, ProjectDocument, Message,
  DailyReport, ChangeOrder, BlueprintPin, BudgetLine, InsurancePolicy, ScheduleEvent,
  TimeOffRequest, CrewAssignment, WorkerCertification,
} from "./mock-data";
import type { Locale } from "./i18n/locales";
import type { CurrencyCode } from "./currency";
import { getClient as supabaseClient, SUPABASE_ENABLED } from "@/lib/supabase/client";
import { enqueue, flushQueue, hasUnsentFile, loadQueue, queueLength, setQueueOwner, writeRecorder, type NewOp } from "@/lib/offline-queue";
import { toast } from "sonner";
import { hoursBetween } from "./hours";
import {
  notifyClockIn, notifyClockOut, notifySafetyIncident,
  notifyNewRFI, notifyTaskAssigned, notifyTaskDone,
  notifyNewPunchItem, notifyPhotoUploaded, notifyProjectStatusChange,
} from "@/lib/notifications";
import {
  dbToWorker, workerToDb, type DbProfile,
  dbToProject, projectToDb, dbToTask, taskToDb,
  dbToClockEntry, clockEntryToDb,
  dbToPunchItem, punchItemToDb,
  dbToSafetyIncident, safetyIncidentToDb,
  dbToEquipment, equipmentToDb,
  dbToRFI, rfiToDb,
  dbToInvoice, invoiceToDb,
  dbToEstimate, estimateToDb,
  dbToPhoto, photoToDb,
  dbToActivity, activityToDb,
  dbToHoursAdjustment, hoursAdjustmentToDb,
  dbToMessage, messageToDb,
  dbToMaterialType, materialTypeToDb,
  dbToMaterialEntry, materialEntryToDb,
  dbToDocument, documentToDb,
  dbToDailyReport, dailyReportToDb,
  dbToChangeOrder, changeOrderToDb,
  dbToBlueprintPin, blueprintPinToDb,
  listRowToProject, type DbProjectListRow,
  dbToBudgetLine, budgetLineToDb,
  dbToInsurancePolicy, insurancePolicyToDb,
  dbToScheduleEvent, scheduleEventToDb,
  dbToTimeOff, timeOffToDb, dbToCrewAssignment, crewAssignmentToDb, certificationsToJson,
  type DbTimeOff, type DbCrewAssignment,
  type DbTask, type DbMessage, type DbMaterialType, type DbMaterialEntry, type DbDocument,
  type DbDailyReport, type DbChangeOrder, type DbBlueprintPin, type DbBudgetLine,
  type DbInsurancePolicy, type DbScheduleEvent,
} from "@/lib/supabase/db";

function reviveDates(_key: string, value: unknown): unknown {
  if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/.test(value)) {
    return new Date(value);
  }
  return value;
}

// While bg() notes a write for the offline queue, store actions talk to its recorder instead
let recording: ReturnType<typeof writeRecorder>["client"] | null = null;
const getClient = () => (recording ?? supabaseClient()) as ReturnType<typeof supabaseClient>;

export function genId(): string {
  if (typeof crypto !== "undefined" && crypto.randomUUID) return crypto.randomUUID();
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
    const r = Math.random() * 16 | 0;
    return (c === "x" ? r : (r & 0x3 | 0x8)).toString(16);
  });
}

// ── Transient state — UI indicators only, kept in a separate context so that
// frequent saves/reconnects don't cause every useStore() consumer to re-render.
type TransientState = {
  isOnline: boolean;
  pendingSync: number;
  isRealtimeConnected: boolean;
  isSaving: boolean;
  savedRecently: boolean;
};

type StoreState = {
  companyId: string | null;
  authUserId: string | null;
  isLoading: boolean;
  companyName: string;
  isPro: boolean;
  language: Locale;
  currency: CurrencyCode;
  industry: string;
  onboarded: boolean;
  workers: Worker[];
  hoursAdjustments: HoursAdjustment[];
  projects: Project[];
  clockEntries: ClockEntry[];
  punchItems: PunchItem[];
  safetyIncidents: SafetyIncident[];
  equipment: Equipment[];
  rfis: RFI[];
  invoices: Invoice[];
  estimates: Estimate[];
  photos: PhotoEntry[];
  activityFeed: ActivityEvent[];
  materialTypes: MaterialType[];
  materialEntries: MaterialEntry[];
  documents: ProjectDocument[];
  messages: Message[];
  dailyReports: DailyReport[];
  changeOrders: ChangeOrder[];
  blueprintPins: BlueprintPin[];
  budgetLines: BudgetLine[];
  insurancePolicies: InsurancePolicy[];
  scheduleEvents: ScheduleEvent[];
  timeOffRequests: TimeOffRequest[];
  crewAssignments: CrewAssignment[];
  /** Where the weekly timesheet is emailed, and whether it's switched on (migration 015) */
  payrollEmail: string;
  payrollEmailOn: boolean;
  /** Whether migration 015 is live: null until the first load says */
  db015: boolean | null;
  customRoles: string[];
  companyAddress: string;
  businessNumber: string;
  defaultTaxRate: number;
  overtimeEnabled: boolean;
  overtimeDailyThreshold: number | null;
  overtimeWeeklyThreshold: number | null;
  overtimeMultiplier: number;
  /** Custom overtime rules (migration 016); null means the daily/weekly fields above apply */
  overtimeRules: OvertimeRule[] | null;
  inviteCode: string;
  companyLogo: string;
  permissionsPin: string;
  theme: "dark" | "light";
};

type StoreCtx = StoreState & {
  addWorker: (w: Omit<Worker, "id">) => void;
  updateWorker: (id: string, u: Partial<Worker>) => void;
  deleteWorker: (id: string) => void;

  addProject: (p: Omit<Project, "id" | "tasks">) => void;
  updateProject: (id: string, u: Partial<Omit<Project, "id" | "tasks">>) => void;
  deleteProject: (id: string) => void;
  approveProject: (id: string) => void;

  addTask: (projectId: string, t: Omit<Task, "id" | "projectId">) => void;
  updateTask: (projectId: string, taskId: string, u: Partial<Task>) => void;
  deleteTask: (projectId: string, taskId: string) => void;

  addClockEntry: (e: Omit<ClockEntry, "id">) => string;
  updateClockEntry: (id: string, u: Partial<ClockEntry>) => void;
  deleteClockEntry: (id: string) => void;

  addPunchItem: (p: Omit<PunchItem, "id">) => void;
  updatePunchItem: (id: string, u: Partial<PunchItem>) => void;
  deletePunchItem: (id: string) => void;

  addSafetyIncident: (s: Omit<SafetyIncident, "id">) => void;
  updateSafetyIncident: (id: string, u: Partial<SafetyIncident>) => void;
  deleteSafetyIncident: (id: string) => void;

  addEquipment: (e: Omit<Equipment, "id">) => void;
  updateEquipment: (id: string, u: Partial<Equipment>) => void;
  deleteEquipment: (id: string) => void;

  addRFI: (r: Omit<RFI, "id">) => void;
  updateRFI: (id: string, u: Partial<RFI>) => void;
  deleteRFI: (id: string) => void;

  addInvoice: (i: Omit<Invoice, "id">) => Invoice;
  updateInvoice: (id: string, u: Partial<Invoice>) => void;
  deleteInvoice: (id: string) => void;

  addEstimate: (e: Omit<Estimate, "id">) => void;
  updateEstimate: (id: string, u: Partial<Estimate>) => void;
  deleteEstimate: (id: string) => void;

  addPhoto: (p: Omit<PhotoEntry, "id">) => void;
  deletePhoto: (id: string) => void;

  addActivity: (a: Omit<ActivityEvent, "id">) => void;

  addHoursAdjustment: (a: Omit<HoursAdjustment, "id">) => void;
  getWorkerTotalHours: (workerId: string) => number;

  addMaterialType: (m: Omit<MaterialType, "id" | "useCount">) => MaterialType;
  updateMaterialType: (id: string, u: Partial<MaterialType>) => void;
  deleteMaterialType: (id: string) => void;
  incrementMaterialUse: (id: string) => void;

  addMaterialEntry: (e: Omit<MaterialEntry, "id">) => void;
  deleteMaterialEntry: (id: string) => void;

  addBlueprintPin: (pin: Omit<BlueprintPin, "id" | "createdAt">) => void;
  updateBlueprintPin: (id: string, u: Partial<BlueprintPin>) => void;
  deleteBlueprintPin: (id: string) => void;

  addBudgetLine: (b: Omit<BudgetLine, "id" | "createdAt">) => void;
  updateBudgetLine: (id: string, u: Partial<BudgetLine>) => void;
  deleteBudgetLine: (id: string) => void;

  addInsurancePolicy: (p: Omit<InsurancePolicy, "id">) => void;
  updateInsurancePolicy: (id: string, u: Partial<InsurancePolicy>) => void;
  deleteInsurancePolicy: (id: string) => void;

  addDocument: (d: Omit<ProjectDocument, "id">) => void;
  deleteDocument: (id: string) => void;
  addDocumentVersion: (id: string, dataUrl: string, sizeBytes: number, uploadedById: string, note?: string) => void;

  addMessage: (m: Omit<Message, "id">) => void;
  deleteMessage: (id: string) => void;

  addDailyReport: (r: Omit<DailyReport, "id" | "createdAt">) => void;
  updateDailyReport: (id: string, u: Partial<DailyReport>) => void;
  deleteDailyReport: (id: string) => void;

  addChangeOrder: (c: Omit<ChangeOrder, "id" | "createdAt">) => void;
  updateChangeOrder: (id: string, u: Partial<ChangeOrder>) => void;
  deleteChangeOrder: (id: string) => void;

  addScheduleEvent: (e: Omit<ScheduleEvent, "id">) => void;
  requestTimeOff: (r: { workerId: string; startDate: string; endDate: string; reason: string }) => string;
  decideTimeOff: (id: string, status: "approved" | "declined") => void;
  withdrawTimeOff: (id: string) => void;
  /** One job per person per day: replaces whatever they had that day */
  assignCrew: (a: Omit<CrewAssignment, "id">) => void;
  unassignCrew: (id: string) => void;
  setPayrollEmail: (email: string, on: boolean) => void;
  updateScheduleEvent: (id: string, u: Partial<ScheduleEvent>) => void;
  deleteScheduleEvent: (id: string) => void;

  addCustomRole: (role: string) => void;
  deleteCustomRole: (role: string) => void;
  setCompanyAddress: (a: string) => void;
  setBusinessNumber: (b: string) => void;
  setDefaultTaxRate: (r: number) => void;
  setOvertimeSettings: (s: { enabled: boolean; dailyThreshold: number | null; weeklyThreshold: number | null; multiplier: number; rules?: OvertimeRule[] | null }) => void;
  setPermissionsPin: (hashedPin: string) => void;

  setCompanyName: (name: string) => void;
  setCompanyLogo: (dataUrl: string) => void;
  setIsPro: (v: boolean) => void;
  setLanguage: (l: Locale) => void;
  setCurrency: (c: CurrencyCode) => void;
  setIndustry: (i: string) => void;
  setOnboarded: (v: boolean) => void;
  getWorkerById: (id: string) => Worker | undefined;
  getProjectById: (id: string) => Project | undefined;
  signOut: () => Promise<void>;
  currentUser: Worker;
  /** "dark" (default) or "light" */
  theme: "dark" | "light";
  setTheme: (t: "dark" | "light") => void;
};

const STORAGE_KEY = "constra_v1";

function defaultState(): StoreState {
  return {
    companyId: null,
    authUserId: null,
    isLoading: SUPABASE_ENABLED,
    companyName: "",
    isPro: true,
    language: "en",
    currency: "CAD",
    industry: "",
    onboarded: false,
    workers: [],
    hoursAdjustments: [],
    projects: [],
    clockEntries: [],
    punchItems: [],
    safetyIncidents: [],
    equipment: [],
    rfis: [],
    invoices: [],
    estimates: [],
    photos: [],
    activityFeed: [],
    materialTypes: [],
    materialEntries: [],
    documents: [],
    messages: [],
    dailyReports: [],
    changeOrders: [],
    blueprintPins: [],
    budgetLines: [],
    insurancePolicies: [],
    scheduleEvents: [],
    timeOffRequests: [],
    crewAssignments: [],
    payrollEmail: "",
    payrollEmailOn: false,
    db015: null,
    customRoles: [],
    companyAddress: "",
    businessNumber: "",
    defaultTaxRate: 13,
    overtimeEnabled: false,
    overtimeDailyThreshold: null,
    overtimeWeeklyThreshold: 40,
    overtimeMultiplier: 1.5,
    overtimeRules: null,
    inviteCode: "",
    companyLogo: "",
    permissionsPin: "",
    theme: (typeof window !== "undefined" ? (() => { try { return localStorage.getItem("constra_theme") as "dark" | "light" | null; } catch { return null; } })() : null) ?? "light",
  };
}

// A project is expected to carry tasks[] and workerIds[]. One that does not — saved by an
// older version, half-written by a failed sync, or returned by a query that did not join its
// tasks — crashed the projects, dashboard, tasks and schedule screens outright on
// `p.tasks.filter(...)`. Reproduced: adding a single project with no tasks array took down
// four pages. Fixed where the data enters, so no screen has to defend itself.
function normaliseProjects(projects: unknown): Project[] {
  if (!Array.isArray(projects)) return [];
  return projects.filter(Boolean).map((p) => {
    const proj = p as Project;
    const str = (v: unknown, fallback = "") => (typeof v === "string" ? v : fallback);
    const num = (v: unknown, fallback = 0) => (Number.isFinite(v) ? (v as number) : fallback);
    return {
      ...proj,
      // Arrays the screens iterate without checking
      tasks: Array.isArray(proj.tasks) ? proj.tasks.filter(Boolean) : [],
      workerIds: Array.isArray(proj.workerIds) ? proj.workerIds.filter(Boolean) : [],
      // Strings the screens call methods on — a missing address crashed the dashboard on
      // `project.address.split(",")`
      name: str(proj.name, "Untitled project"),
      client: str(proj.client),
      address: str(proj.address),
      color: str(proj.color, "#F5C400"),
      managerId: str(proj.managerId),
      status: proj.status === "upcoming" || proj.status === "completed" ? proj.status : "active",
      // Numbers that feed arithmetic and would otherwise print as NaN
      progress: num(proj.progress),
      budget: num(proj.budget),
      spent: num(proj.spent),
    };
  });
}

function loadState(): StoreState {
  if (typeof window === "undefined") return defaultState();
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return defaultState();
    const parsed = JSON.parse(raw, reviveDates) as StoreState;
    // Merge with defaults so old cached data missing new fields stays valid
    return {
      ...defaultState(),
      ...parsed,
      isLoading: SUPABASE_ENABLED,
      onboarded: parsed.onboarded ?? false,
      companyId: parsed.companyId ?? null,
      authUserId: parsed.authUserId ?? null,
      projects: normaliseProjects(parsed.projects),
      workers: Array.isArray(parsed.workers) ? parsed.workers.filter(Boolean) : [],
      clockEntries: Array.isArray(parsed.clockEntries) ? parsed.clockEntries.filter(Boolean) : [],
      hoursAdjustments: parsed.hoursAdjustments ?? [],
      materialTypes: parsed.materialTypes ?? [],
      materialEntries: parsed.materialEntries ?? [],
      documents: parsed.documents ?? [],
      messages: parsed.messages ?? [],
      dailyReports: parsed.dailyReports ?? [],
      changeOrders: parsed.changeOrders ?? [],
      blueprintPins: parsed.blueprintPins ?? [],
      scheduleEvents: parsed.scheduleEvents ?? [],
      timeOffRequests: Array.isArray(parsed.timeOffRequests) ? parsed.timeOffRequests : [],
      crewAssignments: Array.isArray(parsed.crewAssignments) ? parsed.crewAssignments : [],
      budgetLines: parsed.budgetLines ?? [],
      insurancePolicies: parsed.insurancePolicies ?? [],
      customRoles: parsed.customRoles ?? [],
      companyAddress: parsed.companyAddress ?? "",
      businessNumber: parsed.businessNumber ?? "",
      defaultTaxRate: parsed.defaultTaxRate ?? 13,
      overtimeEnabled: parsed.overtimeEnabled ?? false,
      overtimeDailyThreshold: parsed.overtimeDailyThreshold ?? null,
      overtimeWeeklyThreshold: parsed.overtimeWeeklyThreshold ?? 40,
      overtimeMultiplier: parsed.overtimeMultiplier ?? 1.5,
      overtimeRules: parsed.overtimeRules ?? null,
      inviteCode: parsed.inviteCode ?? "",
      permissionsPin: parsed.permissionsPin ?? "",
    };
  } catch {
    return defaultState();
  }
}

// Postgres tells us exactly why a write failed; "check your connection" is wrong for most of
// these and sends people hunting for a problem that isn't theirs.
function saveErrorMessage(err: { code?: string; message?: string }): string {
  switch (err.code) {
    case "42501": return err.message || "You don't have permission to make that change";
    case "42P01": case "PGRST205": case "PGRST204": case "42703": return "That feature isn't set up on this workspace yet";
    case "23505": return "That already exists";
    case "23503": return "Something it links to was deleted";
    case "23502": return "A required field was empty";
    case "23514": return "That value isn't allowed";
    case "22001": return "That text is too long";
    case "P0001": return err.message || "That change was rejected";
    default: return "Save failed";
  }
}

function saveErrorHint(err: { code?: string; message?: string }): string | undefined {
  switch (err.code) {
    case "42P01": case "PGRST205": case "PGRST204": case "42703": return "A database update is still pending. Ask whoever set up this workspace to finish it.";
    case "42501": return "Ask an admin if you need access.";
    case "23503": return "Refresh and try again.";
    case "23502": case "23514": case "22001": return "Check the form and try again.";
    case undefined: return "Check your connection and try again.";
    default: return undefined;
  }
}

const Ctx = createContext<StoreCtx | null>(null);
const TransientCtx = createContext<TransientState>({
  isOnline: true, pendingSync: 0, isRealtimeConnected: false, isSaving: false, savedRecently: false,
});

export function StoreProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<StoreState>(() => loadState());
  const [transient, setTransient] = useState<TransientState>({
    isOnline: typeof navigator !== "undefined" ? navigator.onLine : true,
    pendingSync: 0, isRealtimeConnected: false, isSaving: false, savedRecently: false,
  });
  // Keep a ref so action callbacks can read current state without stale closure
  const stateRef = useRef(state);
  const companyIdRef = useRef<string | null>(null);
  /** Whether this company has custom overtime rules saved, so clearing them is written back */
  const hadOvertimeRulesRef = useRef(false);
  const isOnlineRef = useRef(typeof navigator !== "undefined" ? navigator.onLine : true);
  const savingCountRef = useRef(0);
  const savedTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const flushRef = useRef<(() => Promise<void>) | null>(null);
  const localSaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    stateRef.current = state;
    if (state.authUserId) setQueueOwner(state.authUserId);
    companyIdRef.current = state.companyId ?? null;
  }, [state]);

  // Persist to localStorage — debounced 500ms so rapid saves (isSaving toggles,
  // realtime updates) don't block the main thread with large JSON.stringify calls.
  useEffect(() => {
    if (localSaveTimerRef.current) clearTimeout(localSaveTimerRef.current);
    localSaveTimerRef.current = setTimeout(() => {
      try {
        const toSave = {
          ...state,
          photos: state.photos.map((ph) => ph.url?.startsWith("data:") ? { ...ph, url: undefined } : ph),
          workers: state.workers.map((w) => w.photo?.startsWith("data:") ? { ...w, photo: undefined } : w),
          messages: state.messages.map((m) => m.attachmentData ? { ...m, attachmentData: undefined } : m),
          // Inline images would blow the ~5 MB localStorage quota; the server copy is reloaded on start
          clockEntries: state.clockEntries.map((e) => e.clockInPhoto?.startsWith("data:") ? { ...e, clockInPhoto: undefined } : e),
          documents: state.documents.map((d) => ({
            ...d,
            dataUrl: d.dataUrl?.startsWith("data:") ? undefined : d.dataUrl,
            versions: d.versions?.map((v) => (v.dataUrl?.startsWith("data:") ? { ...v, dataUrl: undefined } : v)),
          })),
        };
        localStorage.setItem(STORAGE_KEY, JSON.stringify(toSave));
      } catch {}
    }, 500);
    return () => { if (localSaveTimerRef.current) clearTimeout(localSaveTimerRef.current); };
  }, [state]);

  // Track online/offline and flush queued ops when reconnected
  useEffect(() => {
    const goOnline = async () => {
      // Also runs to send the queue on a schedule, so ask the browser rather than assume
      isOnlineRef.current = navigator.onLine;
      setTransient((t) => ({ ...t, isOnline: navigator.onLine, pendingSync: queueLength() }));
      if (SUPABASE_ENABLED) {
        const { synced, dropped } = await flushQueue(getClient());
        if (synced > 0 || dropped.length > 0) {
          setTransient((t) => ({ ...t, pendingSync: queueLength() }));
        }
        if (synced > 0) {
          toast.success(`${synced} offline change${synced > 1 ? "s" : ""} synced`, { id: "offline-synced" });
          // Picks up the links of files that just uploaded, and anything others changed meanwhile
          scheduleResync();
        }
        if (dropped.length > 0) {
          // Never let a change disappear quietly — the person believed it was saved
          toast.error(
            `${dropped.length} offline change${dropped.length > 1 ? "s" : ""} couldn't be saved`,
            { id: "offline-dropped", duration: 12000, description: `The server refused ${dropped.length > 1 ? "them" : "it"} (${dropped[0].reason}). Check ${[...new Set(dropped.map((d) => d.table.replace(/_/g, " ")))].join(", ")} and re-enter if needed.` },
          );
          scheduleResync();
        }
      }
    };
    const goOffline = () => { isOnlineRef.current = false; setTransient((t) => ({ ...t, isOnline: false })); };
    window.addEventListener("online", goOnline);
    window.addEventListener("offline", goOffline);
    // Changes queued in an earlier session (app closed while offline) never get an
    // "online" event, so also flush on start and retry while anything is pending.
    const retry = () => {
      if (SUPABASE_ENABLED && navigator.onLine && queueLength() > 0) void goOnline();
    };
    flushRef.current = goOnline;
    // Show the count of changes saved in an earlier session straight away, then send them
    void loadQueue().then(() => { setTransient((t) => ({ ...t, pendingSync: queueLength() })); retry(); });
    const interval = setInterval(retry, 60_000);
    return () => {
      window.removeEventListener("online", goOnline);
      window.removeEventListener("offline", goOffline);
      clearInterval(interval);
    };
  }, []);

  // Reload everything from the database (after a rejected write, a realtime gap, or a long background)
  const resyncRef = useRef<(() => Promise<void>) | null>(null);
  const resyncTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const scheduleResync = useCallback(() => {
    if (resyncTimerRef.current) clearTimeout(resyncTimerRef.current);
    resyncTimerRef.current = setTimeout(function run() {
      // Don't overwrite optimistic changes that are still being written
      if (savingCountRef.current > 0) { resyncTimerRef.current = setTimeout(run, 1500); return; }
      resyncTimerRef.current = null;
      if (navigator.onLine) void resyncRef.current?.().catch(() => {});
    }, 1200);
  }, []);

  // ── Supabase boot ────────────────────────────────────────────────────────────
  useEffect(() => {
    if (!SUPABASE_ENABLED) return;

    const supabase = getClient();
    // Set while this person reads project_list. Live updates only follow the full rows, so theirs are fetched.
    let listOnlyCompany: string | null = null;

    async function refreshProjectList() {
      if (!listOnlyCompany || document.hidden || !navigator.onLine || savingCountRef.current > 0) return;
      const { data, error } = await supabase.from("project_list").select("*").eq("company_id", listOnlyCompany);
      if (error || !data) return;
      const rows = data as DbProjectListRow[];
      const known = new Map(stateRef.current.projects.map((p) => [p.id, p]));
      // A project this device hasn't seen may already have tasks, so load everything
      if (rows.some((r) => !known.has(r.id))) { scheduleResync(); return; }
      setState((s) => {
        const tasksOf = new Map(s.projects.map((p) => [p.id, p.tasks]));
        return { ...s, projects: rows.map((r) => ({ ...listRowToProject(r), tasks: tasksOf.get(r.id) ?? [] })) };
      });
    }
    const projectListTimer = setInterval(() => void refreshProjectList().catch(() => {}), 120_000);

    async function loadAllData(companyId: string, userId: string) {
      // Send anything waiting first, or this load would replace it on screen with the older server copy
      await loadQueue();
      if (queueLength() > 0) await flushRef.current?.();
      const [
        { data: profilesData },
        { data: companiesData },
        { data: projectsData, error: projectsError },
        { data: tasksData },
        { data: clockData },
        { data: punchData },
        { data: safetyData },
        { data: equipData },
        { data: rfisData },
        { data: invoicesData },
        { data: estimatesData },
        { data: photosData },
        { data: activityData },
        { data: adjustmentsData },
        { data: messagesData },
        { data: materialTypesData },
        { data: materialEntriesData },
        { data: documentsData },
        { data: dailyReportsData },
        { data: changeOrdersData },
        { data: blueprintPinsData },
        { data: budgetLinesData },
        { data: insurancePoliciesData },
        { data: scheduleEventsData },
        { data: timeOffData },
        { data: crewPlanData, error: crewPlanError },
        { data: crewDirData },
        { data: projectListData, error: projectListError },
      ] = await Promise.all([
        supabase.from("profiles").select("*").eq("company_id", companyId),
        supabase.from("companies").select("*").eq("id", companyId).single(),
        supabase.from("projects").select("*").eq("company_id", companyId),
        supabase.from("tasks").select("*").eq("company_id", companyId),
        supabase.from("clock_entries").select("*").eq("company_id", companyId)
          .order("clock_in", { ascending: false }).limit(500),
        supabase.from("punch_items").select("*").eq("company_id", companyId),
        supabase.from("safety_incidents").select("*").eq("company_id", companyId),
        supabase.from("equipment").select("*").eq("company_id", companyId),
        supabase.from("rfis").select("*").eq("company_id", companyId),
        supabase.from("invoices").select("*").eq("company_id", companyId),
        supabase.from("estimates").select("*").eq("company_id", companyId),
        supabase.from("photos").select("*").eq("company_id", companyId)
          .order("uploaded_at", { ascending: false }).limit(200),
        supabase.from("activity_feed").select("*").eq("company_id", companyId)
          .order("timestamp", { ascending: false }).limit(50),
        supabase.from("hours_adjustments").select("*").eq("company_id", companyId),
        supabase.from("crew_messages").select("*").eq("company_id", companyId)
          .order("timestamp", { ascending: false }).limit(500),
        supabase.from("material_types").select("*").eq("company_id", companyId),
        supabase.from("material_entries").select("*").eq("company_id", companyId),
        supabase.from("documents").select("*").eq("company_id", companyId)
          .order("uploaded_at", { ascending: false }).limit(200),
        supabase.from("daily_reports").select("*").eq("company_id", companyId)
          .order("date", { ascending: false }).limit(200),
        supabase.from("change_orders").select("*").eq("company_id", companyId)
          .order("submitted_at", { ascending: false }),
        supabase.from("blueprint_pins").select("*").eq("company_id", companyId),
        supabase.from("budget_lines").select("*").eq("company_id", companyId).order("created_at", { ascending: true }),
        supabase.from("insurance_policies").select("*").eq("company_id", companyId).order("expiry_date", { ascending: true }),
        supabase.from("schedule_events").select("*").eq("company_id", companyId).order("date", { ascending: true }),
        supabase.from("time_off_requests").select("*").eq("company_id", companyId).order("start_date", { ascending: false }).limit(300),
        // Two weeks back is plenty of history for the plan; it's mostly about the days ahead
        supabase.from("crew_assignments").select("*").eq("company_id", companyId)
          .gte("work_date", new Date(Date.now() - 14 * 86_400_000).toISOString().slice(0, 10)).limit(2000),
        // Names only (no pay, email or phone). Workers can't read other people's full profile rows
        // once migration 018 is live, so this is how they still see who is on the crew. Before 018
        // the view doesn't exist, the call errors, and the full rows above are all there is.
        // Migration 019 adds clocked_in to it; asking for that column before 019 would make the whole call fail
        supabase.from("crew_directory").select("*").eq("company_id", companyId),
        // Projects without budget figures, for people who aren't sent the full rows (migration 023)
        supabase.from("project_list").select("*").eq("company_id", companyId),
      ]);

      // Only when the full read worked and came back empty: after a failed read, someone who does run
      // jobs must not be shown every budget as zero
      const useProjectList = !projectsError && !projectListError && (projectsData ?? []).length === 0;
      listOnlyCompany = useProjectList ? companyId : null;

      // Full rows for everyone the caller may see in full; everybody else comes from the name-only list
      const fullRows = (profilesData ?? []) as DbProfile[];
      const haveFull = new Set(fullRows.map((r) => r.id));
      const profileRows: DbProfile[] = [
        ...fullRows,
        ...((crewDirData ?? []) as (Pick<DbProfile, "id" | "company_id" | "name" | "initials" | "role" | "custom_role" | "color" | "photo_url"> & { clocked_in?: boolean })[])
          .filter((r) => !haveFull.has(r.id))
          .map((r) => ({ ...r, email: "", phone: "", clocked_in: r.clocked_in ?? false, clock_in_time: null, hourly_rate: 0, device_history: null, granted_pages: null })),
      ];

      // Group tasks by project_id for efficient lookup
      const tasksByProject: Record<string, DbTask[]> = {};
      (tasksData ?? []).forEach((t) => {
        if (!tasksByProject[t.project_id]) tasksByProject[t.project_id] = [];
        tasksByProject[t.project_id].push(t as DbTask);
      });

      const co = companiesData as { name: string; plan: string; subscription_status?: string; trial_ends_at?: string; language: string; currency: string; industry: string; invite_code?: string; address?: string; business_number?: string; logo?: string; default_tax_rate?: number; overtime_enabled?: boolean; overtime_daily_threshold?: number | null; overtime_weekly_threshold?: number | null; overtime_multiplier?: number; custom_roles?: string[]; permissions_pin?: string; payroll_email?: string | null; payroll_email_on?: boolean } | null;

      hadOvertimeRulesRef.current = !!(co as { overtime_rules?: unknown[] | null } | null)?.overtime_rules?.length;

      const isPro = true; // free during launch period

      setState((s) => ({
        ...s,
        companyId,
        authUserId: userId,
        isLoading: false,
        onboarded: true,
        companyName: co?.name ?? s.companyName,
        isPro,
        language: ((() => { try { return localStorage.getItem("constra_language"); } catch { return null; } })() ?? co?.language ?? s.language) as Locale,
        currency: (co?.currency ?? s.currency) as CurrencyCode,
        industry: co?.industry ?? s.industry,
        // Reconcile clockedIn flag against actual open clock entries.
        // The clocked_in column is set at clock-in and cleared at clock-out. If a browser
        // crash, network failure, or direct DB edit leaves the flag out of sync with the
        // actual entries, workers would appear stuck as clocked in or out forever.
        // Deriving it from open entries here ensures the UI is always consistent with reality.
        clockEntries: (clockData ?? []).map(dbToClockEntry),
        workers: (() => {
          const openWorkerIds = new Set(
            (clockData ?? []).filter((e) => !(e as { clock_out?: string | null }).clock_out).map((e) => (e as { worker_id: string }).worker_id),
          );
          return profileRows.map((row) => {
            const w = dbToWorker(row);
            // Someone whose clock entries this person can't read (a Worker looking at a coworker) is
            // on site when the name-only list says so, since there are no entries here to prove it
            const hasOpenEntry = openWorkerIds.has(w.id) || (!haveFull.has(w.id) && w.clockedIn);
            if (w.clockedIn !== hasOpenEntry) return { ...w, clockedIn: hasOpenEntry, ...(!hasOpenEntry ? { clockInTime: undefined, clockInGps: undefined } : {}) };
            // A Foreman clocking someone in can no longer write that person's profile row (they can't see it,
            // so the update changes nothing), which leaves clock_in_time empty there. The open entry has it.
            if (hasOpenEntry && !w.clockInTime) {
              const open = (clockData ?? []).find((e) => (e as { worker_id: string; clock_out?: string | null }).worker_id === w.id && !(e as { clock_out?: string | null }).clock_out) as { clock_in?: string } | undefined;
              if (open?.clock_in) return { ...w, clockInTime: new Date(open.clock_in) };
            }
            return w;
          });
        })(),
        projects: useProjectList
          ? ((projectListData ?? []) as DbProjectListRow[]).map((p) => listRowToProject(p, tasksByProject[p.id] ?? []))
          : (projectsData ?? []).map((p) => dbToProject(p, tasksByProject[p.id] ?? [])),
        punchItems: (punchData ?? []).map(dbToPunchItem),
        safetyIncidents: (safetyData ?? []).map(dbToSafetyIncident),
        equipment: (equipData ?? []).map(dbToEquipment),
        rfis: (rfisData ?? []).map(dbToRFI),
        invoices: (invoicesData ?? []).map(dbToInvoice),
        estimates: (estimatesData ?? []).map(dbToEstimate),
        photos: (photosData ?? []).map(dbToPhoto),
        activityFeed: (activityData ?? []).map(dbToActivity),
        hoursAdjustments: (adjustmentsData ?? []).map(dbToHoursAdjustment),
        messages: (messagesData ?? []).map((m) => dbToMessage(m as DbMessage)).reverse(),
        materialTypes: (materialTypesData ?? []).map((m) => dbToMaterialType(m as DbMaterialType)),
        materialEntries: (materialEntriesData ?? []).map((e) => dbToMaterialEntry(e as DbMaterialEntry)),
        documents: (documentsData ?? []).map((d) => dbToDocument(d as DbDocument)),
        dailyReports: (dailyReportsData ?? []).map((r) => dbToDailyReport(r as DbDailyReport)),
        changeOrders: (changeOrdersData ?? []).map((c) => dbToChangeOrder(c as DbChangeOrder)),
        blueprintPins: (blueprintPinsData ?? []).map((p) => dbToBlueprintPin(p as DbBlueprintPin)),
        budgetLines: (budgetLinesData ?? []).map((b) => dbToBudgetLine(b as DbBudgetLine)),
        insurancePolicies: (insurancePoliciesData ?? []).map((p) => dbToInsurancePolicy(p as DbInsurancePolicy)),
        scheduleEvents: (scheduleEventsData ?? []).map(dbToScheduleEvent),
        timeOffRequests: ((timeOffData ?? []) as DbTimeOff[]).map(dbToTimeOff),
        crewAssignments: ((crewPlanData ?? []) as DbCrewAssignment[]).map(dbToCrewAssignment),
        payrollEmail: co?.payroll_email ?? "",
        payrollEmailOn: co?.payroll_email_on ?? false,
        // A missing table means the database update hasn't run; anything else is just a bad moment
        db015: crewPlanError ? !/crew_assignments|PGRST205|42P01/.test(`${crewPlanError.code} ${crewPlanError.message}`) : true,
        customRoles: co?.custom_roles ?? s.customRoles,
        permissionsPin: co?.permissions_pin ?? s.permissionsPin,
        theme: (co as { theme?: string })?.theme as "dark" | "light" ?? s.theme,
        inviteCode: co?.invite_code ?? "",
        companyAddress: co?.address ?? "",
        businessNumber: co?.business_number ?? "",
        defaultTaxRate: co?.default_tax_rate ?? 13,
        overtimeEnabled: co?.overtime_enabled ?? false,
        overtimeDailyThreshold: co?.overtime_daily_threshold ?? null,
        overtimeWeeklyThreshold: co?.overtime_weekly_threshold ?? 40,
        overtimeMultiplier: co?.overtime_multiplier ?? 1.5,
        overtimeRules: ((co as unknown as { overtime_rules?: OvertimeRule[] | null } | null)?.overtime_rules?.length ? (co as unknown as { overtime_rules: OvertimeRule[] }).overtime_rules : null),
        companyLogo: co?.logo ?? s.companyLogo,
      }));
    }

    let realtimeChannel: ReturnType<typeof supabase.channel> | null = null;
    let realtimeDropped = false;

    function setupRealtime(companyId: string) {
      if (realtimeChannel) supabase.removeChannel(realtimeChannel);

      realtimeChannel = supabase
        .channel(`company:${companyId}`)
        .on("postgres_changes", { event: "*", schema: "public", table: "profiles", filter: `company_id=eq.${companyId}` }, (p) => {
          if (p.eventType === "INSERT") setState((s) => ({ ...s, workers: [...s.workers.filter(w => w.id !== (p.new as {id:string}).id), dbToWorker(p.new as Parameters<typeof dbToWorker>[0])] }));
          else if (p.eventType === "UPDATE") setState((s) => ({ ...s, workers: s.workers.map(w => w.id === (p.new as {id:string}).id ? dbToWorker(p.new as Parameters<typeof dbToWorker>[0]) : w) }));
          else if (p.eventType === "DELETE") setState((s) => ({ ...s, workers: s.workers.filter(w => w.id !== (p.old as {id:string}).id) }));
        })
        .on("postgres_changes", { event: "*", schema: "public", table: "projects", filter: `company_id=eq.${companyId}` }, (p) => {
          if (p.eventType === "INSERT") setState((s) => ({ ...s, projects: [...s.projects.filter(x => x.id !== (p.new as {id:string}).id), dbToProject(p.new as Parameters<typeof dbToProject>[0])] }));
          else if (p.eventType === "UPDATE") {
            const newProj = p.new as { id: string; name: string; status: string };
            const prevProj = stateRef.current.projects.find(x => x.id === newProj.id);
            setState((s) => ({ ...s, projects: s.projects.map(x => {
              if (x.id !== newProj.id) return x;
              const updated = dbToProject(p.new as Parameters<typeof dbToProject>[0]);
              return { ...updated, tasks: x.tasks };
            }) }));
            if (prevProj && prevProj.status !== newProj.status) {
              notifyProjectStatusChange(newProj.name, newProj.status, newProj.id);
            }
          } else if (p.eventType === "DELETE") setState((s) => ({ ...s, projects: s.projects.filter(x => x.id !== (p.old as {id:string}).id) }));
        })
        .on("postgres_changes", { event: "*", schema: "public", table: "tasks", filter: `company_id=eq.${companyId}` }, (p) => {
          if (p.eventType === "INSERT" || p.eventType === "UPDATE") {
            const task = dbToTask(p.new as DbTask);
            const pr = stateRef.current.projects.find(pr => pr.id === task.projectId);
            if (!pr && listOnlyCompany) scheduleResync();
            setState((s) => ({ ...s, projects: s.projects.map(pr => pr.id === task.projectId ? { ...pr, tasks: [...pr.tasks.filter(t => t.id !== task.id), task] } : pr) }));
            if (p.eventType === "INSERT" && task.workerId === stateRef.current.authUserId && pr) {
              notifyTaskAssigned(task.name, pr.name, task.id);
            }
            if (p.eventType === "UPDATE" && task.status === "completed" && pr) {
              const prev = stateRef.current.projects.find(x => x.id === task.projectId)?.tasks.find(t => t.id === task.id);
              if (prev && prev.status !== "completed") notifyTaskDone(task.name, pr.name, task.id);
            }
          } else if (p.eventType === "DELETE") {
            const old = p.old as { id: string; project_id: string };
            setState((s) => ({ ...s, projects: s.projects.map(pr => pr.id === old.project_id ? { ...pr, tasks: pr.tasks.filter(t => t.id !== old.id) } : pr) }));
          }
        })
        .on("postgres_changes", { event: "*", schema: "public", table: "clock_entries", filter: `company_id=eq.${companyId}` }, (p) => {
          if (p.eventType === "INSERT") {
            const entry = dbToClockEntry(p.new as Parameters<typeof dbToClockEntry>[0]);
            setState((s) => ({ ...s, clockEntries: [entry, ...s.clockEntries.filter(e => e.id !== entry.id)] }));
            const w = stateRef.current.workers.find(w => w.id === entry.workerId);
            const pr = stateRef.current.projects.find(p => p.id === entry.projectId);
            if (w && pr) notifyClockIn(w.name, pr.name, entry.id);
          } else if (p.eventType === "UPDATE") {
            const entry = dbToClockEntry(p.new as Parameters<typeof dbToClockEntry>[0]);
            setState((s) => ({ ...s, clockEntries: s.clockEntries.map(e => e.id === entry.id ? entry : e) }));
            if (entry.clockOut) {
              const w = stateRef.current.workers.find(w => w.id === entry.workerId);
              const pr = stateRef.current.projects.find(p => p.id === entry.projectId);
              if (w && pr) {
                const hrs = (hoursBetween(entry.clockIn, entry.clockOut)).toFixed(1) + "h";
                notifyClockOut(w.name, pr.name, hrs, entry.id);
              }
            }
          } else if (p.eventType === "DELETE") setState((s) => ({ ...s, clockEntries: s.clockEntries.filter(e => e.id !== (p.old as {id:string}).id) }));
        })
        .on("postgres_changes", { event: "*", schema: "public", table: "punch_items", filter: `company_id=eq.${companyId}` }, (p) => {
          if (p.eventType === "INSERT") {
            const item = dbToPunchItem(p.new as Parameters<typeof dbToPunchItem>[0]);
            setState((s) => ({ ...s, punchItems: [...s.punchItems.filter(x => x.id !== item.id), item] }));
            const pr = stateRef.current.projects.find(pr => pr.id === item.projectId);
            notifyNewPunchItem(item.title, pr?.name ?? "Unknown Project", item.id);
          } else if (p.eventType === "UPDATE") setState((s) => ({ ...s, punchItems: s.punchItems.map(x => x.id === (p.new as {id:string}).id ? dbToPunchItem(p.new as Parameters<typeof dbToPunchItem>[0]) : x) }));
          else if (p.eventType === "DELETE") setState((s) => ({ ...s, punchItems: s.punchItems.filter(x => x.id !== (p.old as {id:string}).id) }));
        })
        .on("postgres_changes", { event: "*", schema: "public", table: "safety_incidents", filter: `company_id=eq.${companyId}` }, (p) => {
          if (p.eventType === "INSERT") {
            const incident = dbToSafetyIncident(p.new as Parameters<typeof dbToSafetyIncident>[0]);
            setState((s) => ({ ...s, safetyIncidents: [...s.safetyIncidents.filter(x => x.id !== incident.id), incident] }));
            const pr = stateRef.current.projects.find(pr => pr.id === incident.projectId);
            notifySafetyIncident(incident.description, pr?.name ?? "Unknown Project", incident.severity, incident.id);
          } else if (p.eventType === "UPDATE") setState((s) => ({ ...s, safetyIncidents: s.safetyIncidents.map(x => x.id === (p.new as {id:string}).id ? dbToSafetyIncident(p.new as Parameters<typeof dbToSafetyIncident>[0]) : x) }));
          else if (p.eventType === "DELETE") setState((s) => ({ ...s, safetyIncidents: s.safetyIncidents.filter(x => x.id !== (p.old as {id:string}).id) }));
        })
        .on("postgres_changes", { event: "*", schema: "public", table: "equipment", filter: `company_id=eq.${companyId}` }, (p) => {
          if (p.eventType === "INSERT") setState((s) => ({ ...s, equipment: [...s.equipment.filter(x => x.id !== (p.new as {id:string}).id), dbToEquipment(p.new as Parameters<typeof dbToEquipment>[0])] }));
          else if (p.eventType === "UPDATE") setState((s) => ({ ...s, equipment: s.equipment.map(x => x.id === (p.new as {id:string}).id ? dbToEquipment(p.new as Parameters<typeof dbToEquipment>[0]) : x) }));
          else if (p.eventType === "DELETE") setState((s) => ({ ...s, equipment: s.equipment.filter(x => x.id !== (p.old as {id:string}).id) }));
        })
        .on("postgres_changes", { event: "*", schema: "public", table: "rfis", filter: `company_id=eq.${companyId}` }, (p) => {
          if (p.eventType === "INSERT") {
            const rfi = dbToRFI(p.new as Parameters<typeof dbToRFI>[0]);
            setState((s) => ({ ...s, rfis: [...s.rfis.filter(x => x.id !== rfi.id), rfi] }));
            const pr = stateRef.current.projects.find(pr => pr.id === rfi.projectId);
            notifyNewRFI(rfi.subject, pr?.name ?? "Unknown Project", rfi.id);
          } else if (p.eventType === "UPDATE") setState((s) => ({ ...s, rfis: s.rfis.map(x => x.id === (p.new as {id:string}).id ? dbToRFI(p.new as Parameters<typeof dbToRFI>[0]) : x) }));
          else if (p.eventType === "DELETE") setState((s) => ({ ...s, rfis: s.rfis.filter(x => x.id !== (p.old as {id:string}).id) }));
        })
        .on("postgres_changes", { event: "*", schema: "public", table: "invoices", filter: `company_id=eq.${companyId}` }, (p) => {
          if (p.eventType === "INSERT") setState((s) => ({ ...s, invoices: [...s.invoices.filter(x => x.id !== (p.new as {id:string}).id), dbToInvoice(p.new as Parameters<typeof dbToInvoice>[0])] }));
          else if (p.eventType === "UPDATE") setState((s) => ({ ...s, invoices: s.invoices.map(x => x.id === (p.new as {id:string}).id ? dbToInvoice(p.new as Parameters<typeof dbToInvoice>[0]) : x) }));
          else if (p.eventType === "DELETE") setState((s) => ({ ...s, invoices: s.invoices.filter(x => x.id !== (p.old as {id:string}).id) }));
        })
        .on("postgres_changes", { event: "*", schema: "public", table: "estimates", filter: `company_id=eq.${companyId}` }, (p) => {
          if (p.eventType === "INSERT") setState((s) => ({ ...s, estimates: [...s.estimates.filter(x => x.id !== (p.new as {id:string}).id), dbToEstimate(p.new as Parameters<typeof dbToEstimate>[0])] }));
          else if (p.eventType === "UPDATE") setState((s) => ({ ...s, estimates: s.estimates.map(x => x.id === (p.new as {id:string}).id ? dbToEstimate(p.new as Parameters<typeof dbToEstimate>[0]) : x) }));
          else if (p.eventType === "DELETE") setState((s) => ({ ...s, estimates: s.estimates.filter(x => x.id !== (p.old as {id:string}).id) }));
        })
        .on("postgres_changes", { event: "*", schema: "public", table: "photos", filter: `company_id=eq.${companyId}` }, (p) => {
          if (p.eventType === "INSERT") {
            const photo = dbToPhoto(p.new as Parameters<typeof dbToPhoto>[0]);
            setState((s) => ({ ...s, photos: [photo, ...s.photos.filter(x => x.id !== photo.id)] }));
            const uploader = stateRef.current.workers.find(w => w.id === photo.uploadedById);
            const pr = stateRef.current.projects.find(pr => pr.id === photo.projectId);
            if (uploader && pr && uploader.id !== stateRef.current.authUserId) {
              notifyPhotoUploaded(uploader.name, pr.name, photo.id);
            }
          } else if (p.eventType === "DELETE") setState((s) => ({ ...s, photos: s.photos.filter(x => x.id !== (p.old as {id:string}).id) }));
        })
        .on("postgres_changes", { event: "*", schema: "public", table: "activity_feed", filter: `company_id=eq.${companyId}` }, (p) => {
          if (p.eventType === "INSERT") setState((s) => ({ ...s, activityFeed: [dbToActivity(p.new as Parameters<typeof dbToActivity>[0]), ...s.activityFeed].slice(0, 50) }));
        })
        .on("postgres_changes", { event: "*", schema: "public", table: "hours_adjustments", filter: `company_id=eq.${companyId}` }, (p) => {
          if (p.eventType === "INSERT") setState((s) => ({ ...s, hoursAdjustments: [...s.hoursAdjustments, dbToHoursAdjustment(p.new as Parameters<typeof dbToHoursAdjustment>[0])] }));
        })
        .on("postgres_changes", { event: "*", schema: "public", table: "crew_messages", filter: `company_id=eq.${companyId}` }, (p) => {
          if (p.eventType === "INSERT") {
            const msg = dbToMessage(p.new as DbMessage);
            setState((s) => {
              if (s.messages.some((m) => m.id === msg.id)) return s;
              return { ...s, messages: [...s.messages, msg] };
            });
          } else if (p.eventType === "DELETE") {
            setState((s) => ({ ...s, messages: s.messages.filter((m) => m.id !== (p.old as {id:string}).id) }));
          }
        })
        .on("postgres_changes", { event: "*", schema: "public", table: "daily_reports", filter: `company_id=eq.${companyId}` }, (p) => {
          if (p.eventType === "INSERT") setState((s) => ({ ...s, dailyReports: [dbToDailyReport(p.new as DbDailyReport), ...s.dailyReports.filter(x => x.id !== (p.new as {id:string}).id)] }));
          else if (p.eventType === "UPDATE") setState((s) => ({ ...s, dailyReports: s.dailyReports.map(x => x.id === (p.new as {id:string}).id ? dbToDailyReport(p.new as DbDailyReport) : x) }));
          else if (p.eventType === "DELETE") setState((s) => ({ ...s, dailyReports: s.dailyReports.filter(x => x.id !== (p.old as {id:string}).id) }));
        })
        .on("postgres_changes", { event: "*", schema: "public", table: "change_orders", filter: `company_id=eq.${companyId}` }, (p) => {
          if (p.eventType === "INSERT") setState((s) => ({ ...s, changeOrders: [dbToChangeOrder(p.new as DbChangeOrder), ...s.changeOrders.filter(x => x.id !== (p.new as {id:string}).id)] }));
          else if (p.eventType === "UPDATE") setState((s) => ({ ...s, changeOrders: s.changeOrders.map(x => x.id === (p.new as {id:string}).id ? dbToChangeOrder(p.new as DbChangeOrder) : x) }));
          else if (p.eventType === "DELETE") setState((s) => ({ ...s, changeOrders: s.changeOrders.filter(x => x.id !== (p.old as {id:string}).id) }));
        })
        .on("postgres_changes", { event: "*", schema: "public", table: "blueprint_pins", filter: `company_id=eq.${companyId}` }, (p) => {
          if (p.eventType === "INSERT") setState((s) => ({ ...s, blueprintPins: [...s.blueprintPins.filter(x => x.id !== (p.new as {id:string}).id), dbToBlueprintPin(p.new as DbBlueprintPin)] }));
          else if (p.eventType === "UPDATE") setState((s) => ({ ...s, blueprintPins: s.blueprintPins.map(x => x.id === (p.new as {id:string}).id ? dbToBlueprintPin(p.new as DbBlueprintPin) : x) }));
          else if (p.eventType === "DELETE") setState((s) => ({ ...s, blueprintPins: s.blueprintPins.filter(x => x.id !== (p.old as {id:string}).id) }));
        })
        .on("postgres_changes", { event: "*", schema: "public", table: "insurance_policies", filter: `company_id=eq.${companyId}` }, (p) => {
          if (p.eventType === "INSERT") setState((s) => ({ ...s, insurancePolicies: [...s.insurancePolicies.filter(x => x.id !== (p.new as {id:string}).id), dbToInsurancePolicy(p.new as DbInsurancePolicy)] }));
          else if (p.eventType === "UPDATE") setState((s) => ({ ...s, insurancePolicies: s.insurancePolicies.map(x => x.id === (p.new as {id:string}).id ? dbToInsurancePolicy(p.new as DbInsurancePolicy) : x) }));
          else if (p.eventType === "DELETE") setState((s) => ({ ...s, insurancePolicies: s.insurancePolicies.filter(x => x.id !== (p.old as {id:string}).id) }));
        })
        .on("postgres_changes", { event: "*", schema: "public", table: "budget_lines", filter: `company_id=eq.${companyId}` }, (p) => {
          if (p.eventType === "INSERT") setState((s) => ({ ...s, budgetLines: [...s.budgetLines.filter(x => x.id !== (p.new as {id:string}).id), dbToBudgetLine(p.new as DbBudgetLine)] }));
          else if (p.eventType === "UPDATE") setState((s) => ({ ...s, budgetLines: s.budgetLines.map(x => x.id === (p.new as {id:string}).id ? dbToBudgetLine(p.new as DbBudgetLine) : x) }));
          else if (p.eventType === "DELETE") setState((s) => ({ ...s, budgetLines: s.budgetLines.filter(x => x.id !== (p.old as {id:string}).id) }));
        })
        .on("postgres_changes", { event: "*", schema: "public", table: "material_types", filter: `company_id=eq.${companyId}` }, (p) => {
          if (p.eventType === "INSERT") setState((s) => ({ ...s, materialTypes: [...s.materialTypes.filter(x => x.id !== (p.new as {id:string}).id), dbToMaterialType(p.new as DbMaterialType)] }));
          else if (p.eventType === "UPDATE") setState((s) => ({ ...s, materialTypes: s.materialTypes.map(x => x.id === (p.new as {id:string}).id ? dbToMaterialType(p.new as DbMaterialType) : x) }));
          else if (p.eventType === "DELETE") setState((s) => ({ ...s, materialTypes: s.materialTypes.filter(x => x.id !== (p.old as {id:string}).id) }));
        })
        .on("postgres_changes", { event: "*", schema: "public", table: "material_entries", filter: `company_id=eq.${companyId}` }, (p) => {
          if (p.eventType === "INSERT") setState((s) => ({ ...s, materialEntries: [...s.materialEntries.filter(x => x.id !== (p.new as {id:string}).id), dbToMaterialEntry(p.new as DbMaterialEntry)] }));
          else if (p.eventType === "DELETE") setState((s) => ({ ...s, materialEntries: s.materialEntries.filter(x => x.id !== (p.old as {id:string}).id) }));
        })
        .on("postgres_changes", { event: "*", schema: "public", table: "documents", filter: `company_id=eq.${companyId}` }, (p) => {
          if (p.eventType === "INSERT") setState((s) => ({ ...s, documents: [...s.documents.filter(x => x.id !== (p.new as {id:string}).id), dbToDocument(p.new as DbDocument)] }));
          else if (p.eventType === "UPDATE") setState((s) => ({ ...s, documents: s.documents.map(x => x.id === (p.new as {id:string}).id ? dbToDocument(p.new as DbDocument) : x) }));
          else if (p.eventType === "DELETE") setState((s) => ({ ...s, documents: s.documents.filter(x => x.id !== (p.old as {id:string}).id) }));
        })
        .on("postgres_changes", { event: "*", schema: "public", table: "time_off_requests", filter: `company_id=eq.${companyId}` }, (p) => {
          if (p.eventType === "DELETE") setState((s) => ({ ...s, timeOffRequests: s.timeOffRequests.filter((x) => x.id !== (p.old as { id: string }).id) }));
          else { const r = dbToTimeOff(p.new as DbTimeOff); setState((s) => ({ ...s, timeOffRequests: [r, ...s.timeOffRequests.filter((x) => x.id !== r.id)] })); }
        })
        .on("postgres_changes", { event: "*", schema: "public", table: "crew_assignments", filter: `company_id=eq.${companyId}` }, (p) => {
          if (p.eventType === "DELETE") setState((s) => ({ ...s, crewAssignments: s.crewAssignments.filter((x) => x.id !== (p.old as { id: string }).id) }));
          else { const a = dbToCrewAssignment(p.new as DbCrewAssignment); setState((s) => ({ ...s, crewAssignments: [...s.crewAssignments.filter((x) => x.id !== a.id && !(x.workerId === a.workerId && x.workDate === a.workDate)), a] })); }
        })
        .on("postgres_changes", { event: "*", schema: "public", table: "schedule_events", filter: `company_id=eq.${companyId}` }, (p) => {
          if (p.eventType === "INSERT") setState((s) => ({ ...s, scheduleEvents: [...s.scheduleEvents.filter(x => x.id !== (p.new as {id:string}).id), dbToScheduleEvent(p.new as DbScheduleEvent)] }));
          else if (p.eventType === "UPDATE") setState((s) => ({ ...s, scheduleEvents: s.scheduleEvents.map(x => x.id === (p.new as {id:string}).id ? dbToScheduleEvent(p.new as DbScheduleEvent) : x) }));
          else if (p.eventType === "DELETE") setState((s) => ({ ...s, scheduleEvents: s.scheduleEvents.filter(x => x.id !== (p.old as {id:string}).id) }));
        })
        .subscribe((status) => {
          setTransient((t) => ({ ...t, isRealtimeConnected: status === "SUBSCRIBED" }));
          // Changes made while the channel was down never arrive, so catch up on reconnect
          if (status === "SUBSCRIBED" && realtimeDropped) { realtimeDropped = false; scheduleResync(); }
          if (status === "CHANNEL_ERROR" || status === "TIMED_OUT" || status === "CLOSED") realtimeDropped = true;
        });
    }

    async function boot() {
      try {
        // Guard against a network call that never resolves or rejects (slow/dead
        // connection, cold-starting backend) — without this, a genuine hang here
        // would leave the splash screen spinning forever with no way out. Cached
        // local data (already hydrated via loadState() above) still renders once
        // isLoading flips false, so this is a pure safety net, not a behavior change
        // on the happy path.
        const BOOT_TIMEOUT_MS = 15000;
        const timeout = new Promise<never>((_, reject) =>
          setTimeout(() => reject(new Error("boot-timeout")), BOOT_TIMEOUT_MS)
        );

        await Promise.race([
          (async () => {
            const { data: { user } } = await supabase.auth.getUser();
            if (!user) {
              setState((s) => ({ ...s, isLoading: false }));
              return;
            }
            // Someone else used this phone last and their session ran out: don't show their data
            const lastUser = stateRef.current.authUserId;
            if (lastUser && lastUser !== user.id) setState({ ...defaultState(), isLoading: true });
            setQueueOwner(user.id);
            const readProfile = () => supabase.from("profiles").select("company_id").eq("id", user.id).single();
            let { data: profile, error: profileError } = await readProfile();
            // Email confirmed but the page was closed before the account was finished. The sign-up
            // screens do this step themselves.
            if (profileError?.code === "PGRST116" && !["/login", "/onboarding"].includes(window.location.pathname)) {
              const res = await fetch("/api/complete-signup", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
              if (res.ok) ({ data: profile, error: profileError } = await readProfile());
            }
            if (!profile) {
              setState((s) => ({ ...s, isLoading: false }));
              return;
            }
            const companyId = profile.company_id as string;
            await loadAllData(companyId, user.id);
            resyncRef.current = () => loadAllData(companyId, user.id);
            setupRealtime(companyId);
          })(),
          timeout,
        ]);
      } catch {
        setState((s) => ({ ...s, isLoading: false }));
      }
    }

    boot();

    // A phone app can sit in the background for hours; reload when it comes back
    let hiddenAt = 0;
    const onVisibility = () => {
      if (document.hidden) { hiddenAt = Date.now(); return; }
      if (hiddenAt && Date.now() - hiddenAt > 5 * 60_000) scheduleResync();
      hiddenAt = 0;
    };
    document.addEventListener("visibilitychange", onVisibility);

    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === "SIGNED_IN" && session?.user) boot();
      if (event === "SIGNED_OUT") {
        resyncRef.current = null;
        listOnlyCompany = null;
        if (realtimeChannel) supabase.removeChannel(realtimeChannel);
        setState({ ...defaultState(), isLoading: false });
      }
    });

    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      clearInterval(projectListTimer);
      subscription.unsubscribe();
      if (realtimeChannel) supabase.removeChannel(realtimeChannel);
    };
  }, []);

  // Service worker registration is handled in components/pwa-install.tsx

  const up = useCallback((fn: (s: StoreState) => StoreState) => setState(fn), []);

  const queueWrite = useCallback(async (op: NewOp) => {
    const saved = await enqueue(op);
    if (!saved) toast.error("That change wasn't saved", { id: "queue-full", description: "This device is out of storage for offline changes. Free up space, then try again." });
    setTransient((t) => ({ ...t, pendingSync: queueLength() }));
  }, []);

  // Fire-and-forget background Supabase write.
  // Uses `any` because PostgrestFilterBuilder is thenable but not a full Promise.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  function bg(fn: () => any, label: string) {
    if (!SUPABASE_ENABLED || !companyIdRef.current) return;
    // Note what this write is now, while the state it reads is current, in case it has to wait
    const recorder = writeRecorder();
    recording = recorder.client;
    try { fn(); } catch { /* no write to note */ } finally { recording = null; }
    const op = recorder.op();
    const queueOrWarn = () => {
      if (!op) {
        toast.error("You're offline — that change wasn't saved", { id: "offline-unsaved", description: "Try again once you have signal." });
        return;
      }
      void queueWrite(op);
    };
    if (!isOnlineRef.current) { queueOrWarn(); return; }
    // Writing now would overtake queued changes it may depend on, and a captured file has to
    // reach Storage first, so both go through the queue even with signal.
    if (op && (queueLength() > 0 || hasUnsentFile(op))) {
      void queueWrite(op).then(() => flushRef.current?.());
      return;
    }
    savingCountRef.current++;
    setTransient((t) => ({ ...t, isSaving: true, savedRecently: false }));
    if (savedTimerRef.current) clearTimeout(savedTimerRef.current);
    Promise.resolve(fn()).then((result: { error: unknown } | null) => {
      const err = result?.error as { message?: string; code?: string } | undefined;
      if (!err) return;
      console.error(`[store:${label}]`, err);
      // Supabase reports a dropped connection as an error without a Postgres code
      if (!err.code && /fetch|network|load failed/i.test(err.message ?? "")) { queueOrWarn(); return; }
      // The change is already on screen; reload so it doesn't look saved when it wasn't
      scheduleResync();
      toast.error(saveErrorMessage(err), { id: `save-${err.code ?? "x"}`, description: saveErrorHint(err) });
    }, (e: unknown) => {
      console.error(`[store:${label}]`, e);
      queueOrWarn();
    }).finally(() => {
      savingCountRef.current = Math.max(0, savingCountRef.current - 1);
      if (savingCountRef.current === 0) {
        setTransient((t) => ({ ...t, isSaving: false, savedRecently: true }));
        savedTimerRef.current = setTimeout(() => setTransient((t) => ({ ...t, savedRecently: false })), 2000);
      }
    });
  }

  // ── Workers ──────────────────────────────────────────────────────────────────

  const addWorker = useCallback((w: Omit<Worker, "id"> & { id?: string }) => {
    // If an id is provided (e.g. from /api/create-worker which returns the real
    // auth user UUID), use it directly so the optimistic row matches the DB row.
    // bg() is skipped when an id is provided because the API already wrote the DB.
    const worker = { ...w, id: w.id ?? genId() };
    up((s) => ({ ...s, workers: [...s.workers.filter(x => x.id !== worker.id), worker] }));
    if (!w.id) {
      // No real id supplied → legacy path (will fail FK constraint; kept for safety)
      bg(() => getClient().from("profiles").insert(workerToDb(worker, companyIdRef.current!)), "addWorker");
    }
  }, [up]);

  const saveCertifications = useCallback((id: string, certs: WorkerCertification[] | undefined) => {
    bg(() => getClient().from("profiles").update({ certifications: certificationsToJson(certs) }).eq("id", id), "saveCertifications");
  }, []);

  const updateWorker = useCallback((id: string, u: Partial<Worker>) => {
    // Certifications save on their own, and only when they really changed, including down to
    // none (the Crew form sends `undefined` when the last one is removed)
    const before = stateRef.current.workers.find((w) => w.id === id);
    const certsChanged = "certifications" in u
      && JSON.stringify(certificationsToJson(before?.certifications)) !== JSON.stringify(certificationsToJson(u.certifications));
    up((s) => ({ ...s, workers: s.workers.map((w) => w.id === id ? { ...w, ...u } : w) }));
    bg(() => {
      const merged = stateRef.current.workers.find((w) => w.id === id);
      if (!merged) return Promise.resolve({ error: null });
      return getClient().from("profiles").update(workerToDb({ ...merged, ...u }, companyIdRef.current!)).eq("id", id);
    }, "updateWorker");
    if (certsChanged) saveCertifications(id, u.certifications);
  }, [up, saveCertifications]);

  const deleteWorker = useCallback((id: string) => {
    up((s) => ({ ...s, workers: s.workers.filter((w) => w.id !== id) }));
    // Delete the Supabase auth user (and their profile) via server route — auth.admin requires service role
    const viaQueue = () => queueWrite({ table: "/api/delete-worker", op: "post", data: { workerId: id } });
    if (!isOnlineRef.current) { void viaQueue(); return; }
    fetch("/api/delete-worker", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ workerId: id }),
    }).catch((err) => { console.error("deleteWorker API error:", err); void viaQueue(); });
  }, [up, queueWrite]);

  // ── Projects ─────────────────────────────────────────────────────────────────

  const addProject = useCallback((p: Omit<Project, "id" | "tasks">) => {
    const project = { ...p, id: genId(), tasks: [] };
    up((s) => ({ ...s, projects: [...s.projects, project] }));
    bg(() => getClient().from("projects").insert(projectToDb(project, companyIdRef.current!)), "addProject");
  }, [up]);

  const updateProject = useCallback((id: string, u: Partial<Omit<Project, "id" | "tasks">>) => {
    up((s) => ({ ...s, projects: s.projects.map((p) => p.id === id ? { ...p, ...u } : p) }));
    bg(() => {
      const merged = stateRef.current.projects.find((p) => p.id === id);
      if (!merged) return Promise.resolve({ error: null });
      return getClient().from("projects").update(projectToDb({ ...merged, ...u }, companyIdRef.current!)).eq("id", id);
    }, "updateProject");
  }, [up]);

  const deleteProject = useCallback((id: string) => {
    up((s) => ({ ...s, projects: s.projects.filter((p) => p.id !== id) }));
    bg(() => getClient().from("projects").delete().eq("id", id), "deleteProject");
  }, [up]);

  const approveProject = useCallback((id: string) => {
    up((s) => ({ ...s, projects: s.projects.map((p) => p.id === id ? { ...p, pendingApproval: false } : p) }));
    bg(() => getClient().from("projects").update({ pending_approval: false }).eq("id", id), "approveProject");
  }, [up]);

  // ── Tasks ─────────────────────────────────────────────────────────────────────

  const addTask = useCallback((projectId: string, t: Omit<Task, "id" | "projectId">) => {
    const task = { ...t, id: genId(), projectId };
    up((s) => ({
      ...s,
      projects: s.projects.map((p) =>
        p.id === projectId ? { ...p, tasks: [...p.tasks, task] } : p),
    }));
    bg(() => getClient().from("tasks").insert(taskToDb(task, companyIdRef.current!)), "addTask");
    // Email the assigned worker
    if (t.workerId) {
      const worker = stateRef.current.workers.find((w) => w.id === t.workerId);
      const project = stateRef.current.projects.find((p) => p.id === projectId);
      const assigner = stateRef.current.workers.find((w) => w.id === stateRef.current.authUserId);
      if (worker?.email && project) {
        fetch("/api/notify/task-assigned", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            to: worker.email,
            taskName: t.name,
            projectName: project.name,
            assigneeName: worker.name,
            assignerName: assigner?.name ?? "Your manager",
            dueDate: t.endDate?.toLocaleDateString("en-CA"),
            companyName: (stateRef.current as { companyName?: string }).companyName ?? "",
          }),
        }).catch(() => {});
      }
    }
  }, [up]);

  const updateTask = useCallback((projectId: string, taskId: string, u: Partial<Task>) => {
    // Fire assignment notification if workerId changed
    if (u.workerId && companyIdRef.current) {
      const project = stateRef.current.projects.find((p) => p.id === projectId);
      const task = project?.tasks.find((t) => t.id === taskId);
      if (project && task && u.workerId !== task.workerId) {
        fetch("/api/notify", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            type: "task_assigned",
            companyId: companyIdRef.current,
            data: {
              assigneeUserId: u.workerId,
              assignerName: stateRef.current.workers.find((w) => w.id === stateRef.current.authUserId)?.name ?? stateRef.current.workers[0]?.name ?? "",
              taskName: task.name,
              projectName: project.name,
              dueDate: u.endDate ? new Date(u.endDate).toLocaleDateString() : (task.endDate ? new Date(task.endDate).toLocaleDateString() : ""),
            },
          }),
        }).catch(() => {});
      }
    }
    up((s) => ({
      ...s,
      projects: s.projects.map((p) =>
        p.id === projectId
          ? { ...p, tasks: p.tasks.map((t) => t.id === taskId ? { ...t, ...u } : t) }
          : p),
    }));
    bg(() => {
      const project = stateRef.current.projects.find((p) => p.id === projectId);
      const task = project?.tasks.find((t) => t.id === taskId);
      if (!task) return Promise.resolve({ error: null });
      return getClient().from("tasks").update(taskToDb({ ...task, ...u }, companyIdRef.current!)).eq("id", taskId);
    }, "updateTask");
  }, [up]);

  const deleteTask = useCallback((projectId: string, taskId: string) => {
    up((s) => ({
      ...s,
      projects: s.projects.map((p) =>
        p.id === projectId ? { ...p, tasks: p.tasks.filter((t) => t.id !== taskId) } : p),
    }));
    bg(() => getClient().from("tasks").delete().eq("id", taskId), "deleteTask");
  }, [up]);

  // ── Clock entries ─────────────────────────────────────────────────────────────

  const addClockEntry = useCallback((e: Omit<ClockEntry, "id">): string => {
    const id = genId();
    const entry = { ...e, id };
    up((s) => ({ ...s, clockEntries: [...s.clockEntries, entry] }));
    bg(() => getClient().from("clock_entries").insert(clockEntryToDb(entry, companyIdRef.current!)), "addClockEntry");
    const w = stateRef.current.workers.find(w => w.id === e.workerId);
    const pr = stateRef.current.projects.find(p => p.id === e.projectId);
    if (w && pr) notifyClockIn(w.name, pr.name, id);
    return id;
  }, [up]);

  const updateClockEntry = useCallback((id: string, u: Partial<ClockEntry>) => {
    up((s) => ({ ...s, clockEntries: s.clockEntries.map((e) => e.id === id ? { ...e, ...u } : e) }));
    bg(() => {
      const merged = stateRef.current.clockEntries.find((e) => e.id === id);
      if (!merged) return Promise.resolve({ error: null });
      return getClient().from("clock_entries").update(clockEntryToDb({ ...merged, ...u }, companyIdRef.current!)).eq("id", id);
    }, "updateClockEntry");
  }, [up]);

  const deleteClockEntry = useCallback((id: string) => {
    up((s) => ({ ...s, clockEntries: s.clockEntries.filter((e) => e.id !== id) }));
    bg(() => getClient().from("clock_entries").delete().eq("id", id), "deleteClockEntry");
  }, [up]);

  // ── Punch items ───────────────────────────────────────────────────────────────

  const addPunchItem = useCallback((p: Omit<PunchItem, "id">) => {
    const item = { ...p, id: genId() };
    up((s) => ({ ...s, punchItems: [...s.punchItems, item] }));
    bg(() => getClient().from("punch_items").insert(punchItemToDb(item, companyIdRef.current!)), "addPunchItem");
  }, [up]);

  const updatePunchItem = useCallback((id: string, u: Partial<PunchItem>) => {
    up((s) => ({ ...s, punchItems: s.punchItems.map((p) => p.id === id ? { ...p, ...u } : p) }));
    bg(() => {
      const merged = stateRef.current.punchItems.find((p) => p.id === id);
      if (!merged) return Promise.resolve({ error: null });
      return getClient().from("punch_items").update(punchItemToDb({ ...merged, ...u }, companyIdRef.current!)).eq("id", id);
    }, "updatePunchItem");
  }, [up]);

  const deletePunchItem = useCallback((id: string) => {
    up((s) => ({ ...s, punchItems: s.punchItems.filter((p) => p.id !== id) }));
    bg(() => getClient().from("punch_items").delete().eq("id", id), "deletePunchItem");
  }, [up]);

  // ── Safety incidents ──────────────────────────────────────────────────────────

  const addSafetyIncident = useCallback((s2: Omit<SafetyIncident, "id">) => {
    const item = { ...s2, id: genId() };
    up((s) => ({ ...s, safetyIncidents: [...s.safetyIncidents, item] }));
    bg(() => getClient().from("safety_incidents").insert(safetyIncidentToDb(item, companyIdRef.current!)), "addSafetyIncident");
    const pr = stateRef.current.projects.find(p => p.id === item.projectId);
    notifySafetyIncident(item.description, pr?.name ?? "Unknown Project", item.severity, item.id);
    if (companyIdRef.current) {
      const reporter = stateRef.current.workers.find((w) => w.id === stateRef.current.authUserId) ?? stateRef.current.workers[0];
      fetch("/api/notify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type: "safety_incident",
          companyId: companyIdRef.current,
          data: {
            reporterUserId: reporter.id,
            reporterName: reporter.name,
            projectName: pr?.name ?? "Unknown Project",
            description: item.description,
            severity: item.severity ?? "",
          },
        }),
      }).catch(() => {});
    }
  }, [up]);

  const updateSafetyIncident = useCallback((id: string, u: Partial<SafetyIncident>) => {
    up((s) => ({ ...s, safetyIncidents: s.safetyIncidents.map((x) => x.id === id ? { ...x, ...u } : x) }));
    bg(() => {
      const merged = stateRef.current.safetyIncidents.find((x) => x.id === id);
      if (!merged) return Promise.resolve({ error: null });
      return getClient().from("safety_incidents").update(safetyIncidentToDb({ ...merged, ...u }, companyIdRef.current!)).eq("id", id);
    }, "updateSafetyIncident");
  }, [up]);

  // ── Equipment ─────────────────────────────────────────────────────────────────

  const addEquipment = useCallback((e: Omit<Equipment, "id">) => {
    const item = { ...e, id: genId() };
    up((s) => ({ ...s, equipment: [...s.equipment, item] }));
    bg(() => getClient().from("equipment").insert(equipmentToDb(item, companyIdRef.current!)), "addEquipment");
  }, [up]);

  const updateEquipment = useCallback((id: string, u: Partial<Equipment>) => {
    up((s) => ({ ...s, equipment: s.equipment.map((e) => e.id === id ? { ...e, ...u } : e) }));
    bg(() => {
      const merged = stateRef.current.equipment.find((e) => e.id === id);
      if (!merged) return Promise.resolve({ error: null });
      return getClient().from("equipment").update(equipmentToDb({ ...merged, ...u }, companyIdRef.current!)).eq("id", id);
    }, "updateEquipment");
  }, [up]);

  const deleteEquipment = useCallback((id: string) => {
    up((s) => ({ ...s, equipment: s.equipment.filter((e) => e.id !== id) }));
    bg(() => getClient().from("equipment").delete().eq("id", id), "deleteEquipment");
  }, [up]);

  const deleteSafetyIncident = useCallback((id: string) => {
    up((s) => ({ ...s, safetyIncidents: s.safetyIncidents.filter((x) => x.id !== id) }));
    bg(() => getClient().from("safety_incidents").delete().eq("id", id), "deleteSafetyIncident");
  }, [up]);

  // ── RFIs ──────────────────────────────────────────────────────────────────────

  const addRFI = useCallback((r: Omit<RFI, "id">) => {
    const item = { ...r, id: genId() };
    up((s) => ({ ...s, rfis: [...s.rfis, item] }));
    bg(() => getClient().from("rfis").insert(rfiToDb(item, companyIdRef.current!)), "addRFI");
  }, [up]);

  const updateRFI = useCallback((id: string, u: Partial<RFI>) => {
    up((s) => ({ ...s, rfis: s.rfis.map((r) => r.id === id ? { ...r, ...u } : r) }));
    bg(() => {
      const merged = stateRef.current.rfis.find((r) => r.id === id);
      if (!merged) return Promise.resolve({ error: null });
      return getClient().from("rfis").update(rfiToDb({ ...merged, ...u }, companyIdRef.current!)).eq("id", id);
    }, "updateRFI");
  }, [up]);

  const deleteRFI = useCallback((id: string) => {
    up((s) => ({ ...s, rfis: s.rfis.filter((r) => r.id !== id) }));
    bg(() => getClient().from("rfis").delete().eq("id", id), "deleteRFI");
  }, [up]);

  // ── Invoices ──────────────────────────────────────────────────────────────────

  const addInvoice = useCallback((i: Omit<Invoice, "id">): Invoice => {
    const item = { ...i, id: genId() };
    up((s) => ({ ...s, invoices: [...s.invoices, item] }));
    bg(() => getClient().from("invoices").insert(invoiceToDb(item, companyIdRef.current!)), "addInvoice");
    return item;
  }, [up]);

  const updateInvoice = useCallback((id: string, u: Partial<Invoice>) => {
    up((s) => ({ ...s, invoices: s.invoices.map((i) => i.id === id ? { ...i, ...u } : i) }));
    bg(() => {
      const merged = stateRef.current.invoices.find((i) => i.id === id);
      if (!merged) return Promise.resolve({ error: null });
      return getClient().from("invoices").update(invoiceToDb({ ...merged, ...u }, companyIdRef.current!)).eq("id", id);
    }, "updateInvoice");
  }, [up]);

  const deleteInvoice = useCallback((id: string) => {
    up((s) => ({ ...s, invoices: s.invoices.filter((i) => i.id !== id) }));
    bg(() => getClient().from("invoices").delete().eq("id", id), "deleteInvoice");
  }, [up]);

  // ── Estimates ─────────────────────────────────────────────────────────────────

  const addEstimate = useCallback((e: Omit<Estimate, "id">) => {
    const item = { ...e, id: genId() };
    up((s) => ({ ...s, estimates: [...s.estimates, item] }));
    bg(() => getClient().from("estimates").insert(estimateToDb(item, companyIdRef.current!)), "addEstimate");
  }, [up]);

  const updateEstimate = useCallback((id: string, u: Partial<Estimate>) => {
    up((s) => ({ ...s, estimates: s.estimates.map((e) => e.id === id ? { ...e, ...u } : e) }));
    bg(() => {
      const merged = stateRef.current.estimates.find((e) => e.id === id);
      if (!merged) return Promise.resolve({ error: null });
      return getClient().from("estimates").update(estimateToDb({ ...merged, ...u }, companyIdRef.current!)).eq("id", id);
    }, "updateEstimate");
  }, [up]);

  const deleteEstimate = useCallback((id: string) => {
    up((s) => ({ ...s, estimates: s.estimates.filter((e) => e.id !== id) }));
    bg(() => getClient().from("estimates").delete().eq("id", id), "deleteEstimate");
  }, [up]);

  // ── Photos ────────────────────────────────────────────────────────────────────

  const addPhoto = useCallback((p: Omit<PhotoEntry, "id">) => {
    const item = { ...p, id: genId() };
    up((s) => ({ ...s, photos: [...s.photos, item] }));
    bg(() => getClient().from("photos").insert(photoToDb(item, companyIdRef.current!)), "addPhoto");
  }, [up]);

  const deletePhoto = useCallback((id: string) => {
    up((s) => ({ ...s, photos: s.photos.filter((p) => p.id !== id) }));
    bg(() => getClient().from("photos").delete().eq("id", id), "deletePhoto");
  }, [up]);

  // ── Activity ──────────────────────────────────────────────────────────────────

  const addActivity = useCallback((a: Omit<ActivityEvent, "id">) => {
    const item = { ...a, id: genId() };
    up((s) => ({ ...s, activityFeed: [item, ...s.activityFeed].slice(0, 50) }));
    bg(() => getClient().from("activity_feed").insert(activityToDb(item, companyIdRef.current!)), "addActivity");
  }, [up]);

  // ── Hours adjustments ─────────────────────────────────────────────────────────

  const addHoursAdjustment = useCallback((a: Omit<HoursAdjustment, "id">) => {
    const item = { ...a, id: genId() };
    up((s) => ({ ...s, hoursAdjustments: [...(s.hoursAdjustments ?? []), item] }));
    bg(() => getClient().from("hours_adjustments").insert(hoursAdjustmentToDb(item, companyIdRef.current!)), "addHoursAdjustment");
  }, [up]);

  const getWorkerTotalHours = useCallback((workerId: string): number => {
    const fromEntries = (state.clockEntries ?? [])
      .filter((e) => e.workerId === workerId && e.clockOut)
      .reduce((sum, e) => sum + hoursBetween(e.clockIn, e.clockOut!), 0);
    const fromAdjustments = (state.hoursAdjustments ?? [])
      .filter((a) => a.workerId === workerId)
      .reduce((sum, a) => sum + a.deltaHours, 0);
    return Math.max(0, fromEntries + fromAdjustments);
  }, [state.clockEntries, state.hoursAdjustments]);

  // ── Material types ────────────────────────────────────────────────────────────

  const addMaterialType = useCallback((m: Omit<MaterialType, "id" | "useCount">): MaterialType => {
    const item: MaterialType = { ...m, id: genId(), useCount: 0 };
    up((s) => ({ ...s, materialTypes: [...s.materialTypes, item] }));
    bg(() => getClient().from("material_types").insert(materialTypeToDb(item, companyIdRef.current!)), "addMaterialType");
    return item;
  }, [up]);

  const updateMaterialType = useCallback((id: string, u: Partial<MaterialType>) => {
    up((s) => ({ ...s, materialTypes: s.materialTypes.map((m) => m.id === id ? { ...m, ...u } : m) }));
    bg(() => {
      const updated = stateRef.current.materialTypes.find((m) => m.id === id);
      if (updated) return getClient().from("material_types").update(materialTypeToDb(updated, companyIdRef.current!)).eq("id", id);
    }, "updateMaterialType");
  }, [up]);

  const deleteMaterialType = useCallback((id: string) => {
    up((s) => ({ ...s, materialTypes: s.materialTypes.filter((m) => m.id !== id) }));
    bg(() => getClient().from("material_types").delete().eq("id", id), "deleteMaterialType");
  }, [up]);

  const incrementMaterialUse = useCallback((id: string) => {
    const newCount = (stateRef.current.materialTypes.find(m => m.id === id)?.useCount ?? 0) + 1;
    up((s) => ({ ...s, materialTypes: s.materialTypes.map((m) => m.id === id ? { ...m, useCount: m.useCount + 1 } : m) }));
    bg(() => getClient().from("material_types").update({ use_count: newCount }).eq("id", id), "incrementMaterialUse");
  }, [up]);

  // ── Material entries ──────────────────────────────────────────────────────────

  const addMaterialEntry = useCallback((e: Omit<MaterialEntry, "id">) => {
    const item: MaterialEntry = { ...e, id: genId() };
    up((s) => ({ ...s, materialEntries: [...s.materialEntries, item] }));
    incrementMaterialUse(e.materialTypeId);
    bg(() => getClient().from("material_entries").insert(materialEntryToDb(item, companyIdRef.current!)), "addMaterialEntry");
  }, [up, incrementMaterialUse]);

  const deleteMaterialEntry = useCallback((id: string) => {
    up((s) => ({ ...s, materialEntries: s.materialEntries.filter((e) => e.id !== id) }));
    bg(() => getClient().from("material_entries").delete().eq("id", id), "deleteMaterialEntry");
  }, [up]);

  // ── Documents ─────────────────────────────────────────────────────────────────

  const addDocument = useCallback((d: Omit<ProjectDocument, "id">) => {
    const item: ProjectDocument = { ...d, id: genId() };
    up((s) => ({ ...s, documents: [item, ...s.documents] }));
    bg(() => getClient().from("documents").insert(documentToDb(item, companyIdRef.current!)), "addDocument");
  }, [up]);

  const deleteDocument = useCallback((id: string) => {
    up((s) => ({ ...s, documents: s.documents.filter((d) => d.id !== id) }));
    bg(() => getClient().from("documents").delete().eq("id", id), "deleteDocument");
  }, [up]);

  const addDocumentVersion = useCallback((id: string, dataUrl: string, sizeBytes: number, uploadedById: string, note?: string) => {
    up((s) => ({
      ...s,
      documents: s.documents.map((d) => {
        if (d.id !== id) return d;
        const prevVersion = { versionedAt: d.uploadedAt, uploadedById: d.uploadedById, sizeBytes: d.sizeBytes, dataUrl: d.dataUrl ?? d.publicUrl, note };
        return { ...d, dataUrl, publicUrl: undefined, sizeBytes, uploadedAt: new Date(), uploadedById, versions: [prevVersion, ...(d.versions ?? [])] };
      }),
    }));
    bg(() => {
      const doc = stateRef.current.documents.find((d) => d.id === id);
      if (doc) return getClient().from("documents").update(documentToDb(doc, companyIdRef.current!)).eq("id", id);
    }, "addDocumentVersion");
  }, [up]);

  // ── Messages ──────────────────────────────────────────────────────────────────

  const addMessage = useCallback((m: Omit<Message, "id">) => {
    const item: Message = { ...m, id: genId() };
    up((s) => ({ ...s, messages: [...s.messages, item] }));
    bg(() => getClient().from("crew_messages").insert(messageToDb(item, companyIdRef.current!)), "addMessage");
    const project = stateRef.current.projects.find((p) => p.id === m.projectId);
    if (companyIdRef.current && project) {
      fetch("/api/notify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type: "crew_message",
          companyId: companyIdRef.current,
          data: { senderUserId: m.senderId, senderName: m.senderName, projectName: project.name, message: m.text },
        }),
      }).catch(() => {});
    }
  }, [up]);

  const deleteMessage = useCallback((id: string) => {
    up((s) => ({ ...s, messages: s.messages.filter((m) => m.id !== id) }));
    bg(() => getClient().from("crew_messages").delete().eq("id", id), "deleteMessage");
  }, [up]);

  // ── Daily Reports ─────────────────────────────────────────────────────────────

  const addDailyReport = useCallback((r: Omit<DailyReport, "id" | "createdAt">) => {
    const report: DailyReport = { ...r, id: genId(), createdAt: new Date() };
    up((s) => ({ ...s, dailyReports: [report, ...s.dailyReports] }));
    bg(() => getClient().from("daily_reports").insert(dailyReportToDb(report, companyIdRef.current!)), "addDailyReport");
  }, [up]);

  const updateDailyReport = useCallback((id: string, u: Partial<DailyReport>) => {
    up((s) => ({ ...s, dailyReports: s.dailyReports.map((r) => r.id === id ? { ...r, ...u } : r) }));
    bg(() => {
      const merged = stateRef.current.dailyReports.find((r) => r.id === id);
      if (!merged) return Promise.resolve({ error: null });
      return getClient().from("daily_reports").update(dailyReportToDb({ ...merged, ...u }, companyIdRef.current!)).eq("id", id);
    }, "updateDailyReport");
  }, [up]);

  const deleteDailyReport = useCallback((id: string) => {
    up((s) => ({ ...s, dailyReports: s.dailyReports.filter((r) => r.id !== id) }));
    bg(() => getClient().from("daily_reports").delete().eq("id", id), "deleteDailyReport");
  }, [up]);

  // ── Change Orders ─────────────────────────────────────────────────────────────

  const addChangeOrder = useCallback((c: Omit<ChangeOrder, "id" | "createdAt">) => {
    const order: ChangeOrder = { ...c, id: genId(), createdAt: new Date() };
    up((s) => ({ ...s, changeOrders: [order, ...s.changeOrders] }));
    bg(() => getClient().from("change_orders").insert(changeOrderToDb(order, companyIdRef.current!)), "addChangeOrder");
  }, [up]);

  const updateChangeOrder = useCallback((id: string, u: Partial<ChangeOrder>) => {
    up((s) => ({ ...s, changeOrders: s.changeOrders.map((c) => c.id === id ? { ...c, ...u } : c) }));
    bg(() => {
      const merged = stateRef.current.changeOrders.find((c) => c.id === id);
      if (!merged) return Promise.resolve({ error: null });
      return getClient().from("change_orders").update(changeOrderToDb({ ...merged, ...u }, companyIdRef.current!)).eq("id", id);
    }, "updateChangeOrder");
  }, [up]);

  const deleteChangeOrder = useCallback((id: string) => {
    up((s) => ({ ...s, changeOrders: s.changeOrders.filter((c) => c.id !== id) }));
    bg(() => getClient().from("change_orders").delete().eq("id", id), "deleteChangeOrder");
  }, [up]);

  // ── Blueprint pins ────────────────────────────────────────────────────────────

  const addBlueprintPin = useCallback((pin: Omit<BlueprintPin, "id" | "createdAt">) => {
    const newPin: BlueprintPin = { ...pin, id: genId(), createdAt: new Date() };
    up((s) => ({ ...s, blueprintPins: [...s.blueprintPins, newPin] }));
    bg(() => getClient().from("blueprint_pins").insert(blueprintPinToDb(newPin, companyIdRef.current!)), "addBlueprintPin");
  }, [up]);

  const updateBlueprintPin = useCallback((id: string, u: Partial<BlueprintPin>) => {
    up((s) => ({ ...s, blueprintPins: s.blueprintPins.map((p) => p.id === id ? { ...p, ...u } : p) }));
    bg(() => {
      const pin = stateRef.current.blueprintPins.find((p) => p.id === id);
      if (pin) return getClient().from("blueprint_pins").update(blueprintPinToDb({ ...pin, ...u } as BlueprintPin, companyIdRef.current!)).eq("id", id);
    }, "updateBlueprintPin");
  }, [up]);

  const deleteBlueprintPin = useCallback((id: string) => {
    up((s) => ({ ...s, blueprintPins: s.blueprintPins.filter((p) => p.id !== id) }));
    bg(() => getClient().from("blueprint_pins").delete().eq("id", id), "deleteBlueprintPin");
  }, [up]);

  // ── Budget Lines ──────────────────────────────────────────────────────────────

  const addBudgetLine = useCallback((b: Omit<BudgetLine, "id" | "createdAt">) => {
    const line: BudgetLine = { ...b, id: genId(), createdAt: new Date() };
    up((s) => ({ ...s, budgetLines: [...s.budgetLines, line] }));
    bg(() => getClient().from("budget_lines").insert(budgetLineToDb(line, companyIdRef.current!)), "addBudgetLine");
  }, [up]);

  const updateBudgetLine = useCallback((id: string, u: Partial<BudgetLine>) => {
    up((s) => ({ ...s, budgetLines: s.budgetLines.map((b) => b.id === id ? { ...b, ...u } : b) }));
    bg(() => {
      const merged = stateRef.current.budgetLines.find((b) => b.id === id);
      if (!merged) return Promise.resolve({ error: null });
      return getClient().from("budget_lines").update(budgetLineToDb({ ...merged, ...u }, companyIdRef.current!)).eq("id", id);
    }, "updateBudgetLine");
  }, [up]);

  const deleteBudgetLine = useCallback((id: string) => {
    up((s) => ({ ...s, budgetLines: s.budgetLines.filter((b) => b.id !== id) }));
    bg(() => getClient().from("budget_lines").delete().eq("id", id), "deleteBudgetLine");
  }, [up]);

  // ── Insurance policies ────────────────────────────────────────────────────────

  const addInsurancePolicy = useCallback((p: Omit<InsurancePolicy, "id">) => {
    const id = genId();
    const policy = { ...p, id };
    up((s) => ({ ...s, insurancePolicies: [...s.insurancePolicies, policy] }));
    bg(() => getClient().from("insurance_policies").insert(insurancePolicyToDb(policy, companyIdRef.current!)), "addInsurancePolicy");
  }, [up]);

  const updateInsurancePolicy = useCallback((id: string, u: Partial<InsurancePolicy>) => {
    up((s) => ({ ...s, insurancePolicies: s.insurancePolicies.map((p) => p.id === id ? { ...p, ...u } : p) }));
    bg(() => {
      const merged = stateRef.current.insurancePolicies.find((p) => p.id === id);
      if (!merged) return Promise.resolve({ error: null });
      return getClient().from("insurance_policies").update(insurancePolicyToDb({ ...merged, ...u }, companyIdRef.current!)).eq("id", id);
    }, "updateInsurancePolicy");
  }, [up]);

  const deleteInsurancePolicy = useCallback((id: string) => {
    up((s) => ({ ...s, insurancePolicies: s.insurancePolicies.filter((p) => p.id !== id) }));
    bg(() => getClient().from("insurance_policies").delete().eq("id", id), "deleteInsurancePolicy");
  }, [up]);

  // ── Schedule events ───────────────────────────────────────────────────────────

  const requestTimeOff = useCallback((r: { workerId: string; startDate: string; endDate: string; reason: string }) => {
    const req: TimeOffRequest = { ...r, id: genId(), status: "pending", createdAt: new Date() };
    up((s) => ({ ...s, timeOffRequests: [req, ...s.timeOffRequests] }));
    bg(() => getClient().from("time_off_requests").insert(timeOffToDb(req, companyIdRef.current!)), "requestTimeOff");
    return req.id;
  }, [up]);

  const decideTimeOff = useCallback((id: string, status: "approved" | "declined") => {
    const decidedBy = stateRef.current.authUserId ?? undefined;
    const decidedAt = new Date();
    up((s) => ({ ...s, timeOffRequests: s.timeOffRequests.map((r) => r.id === id ? { ...r, status, decidedBy, decidedAt } : r) }));
    bg(() => getClient().from("time_off_requests").update({ status, decided_by: decidedBy ?? null, decided_at: decidedAt.toISOString() }).eq("id", id), "decideTimeOff");
  }, [up]);

  const withdrawTimeOff = useCallback((id: string) => {
    up((s) => ({ ...s, timeOffRequests: s.timeOffRequests.filter((r) => r.id !== id) }));
    bg(() => getClient().from("time_off_requests").delete().eq("id", id), "withdrawTimeOff");
  }, [up]);

  const assignCrew = useCallback((a: Omit<CrewAssignment, "id">) => {
    const existing = stateRef.current.crewAssignments.find((x) => x.workerId === a.workerId && x.workDate === a.workDate);
    const row: CrewAssignment = { ...a, id: existing?.id ?? genId() };
    up((s) => ({ ...s, crewAssignments: [...s.crewAssignments.filter((x) => !(x.workerId === a.workerId && x.workDate === a.workDate)), row] }));
    // Plain insert or update (not upsert), so the offline queue can replay it
    const dbRow = crewAssignmentToDb(row, companyIdRef.current!, stateRef.current.authUserId);
    bg(() => existing
      ? getClient().from("crew_assignments").update(dbRow).eq("id", row.id)
      : getClient().from("crew_assignments").insert(dbRow), "assignCrew");
  }, [up]);

  const unassignCrew = useCallback((id: string) => {
    up((s) => ({ ...s, crewAssignments: s.crewAssignments.filter((x) => x.id !== id) }));
    bg(() => getClient().from("crew_assignments").delete().eq("id", id), "unassignCrew");
  }, [up]);

  const setPayrollEmail = useCallback((email: string, on: boolean) => {
    up((s) => ({ ...s, payrollEmail: email, payrollEmailOn: on }));
    bg(() => getClient().from("companies").update({ payroll_email: email || null, payroll_email_on: on }).eq("id", companyIdRef.current!), "setPayrollEmail");
  }, [up]);

  const addScheduleEvent = useCallback((e: Omit<ScheduleEvent, "id">) => {
    const event = { ...e, id: genId() };
    up((s) => ({ ...s, scheduleEvents: [...s.scheduleEvents, event] }));
    bg(() => getClient().from("schedule_events").insert(scheduleEventToDb(event, companyIdRef.current!)), "addScheduleEvent");
  }, [up]);

  const updateScheduleEvent = useCallback((id: string, u: Partial<ScheduleEvent>) => {
    up((s) => ({ ...s, scheduleEvents: s.scheduleEvents.map((e) => e.id === id ? { ...e, ...u } : e) }));
    bg(() => {
      const merged = stateRef.current.scheduleEvents.find((e) => e.id === id);
      if (!merged) return Promise.resolve({ error: null });
      return getClient().from("schedule_events").update(scheduleEventToDb({ ...merged, ...u }, companyIdRef.current!)).eq("id", id);
    }, "updateScheduleEvent");
  }, [up]);

  const deleteScheduleEvent = useCallback((id: string) => {
    up((s) => ({ ...s, scheduleEvents: s.scheduleEvents.filter((e) => e.id !== id) }));
    bg(() => getClient().from("schedule_events").delete().eq("id", id), "deleteScheduleEvent");
  }, [up]);

  // ── Custom roles ──────────────────────────────────────────────────────────────

  const addCustomRole = useCallback((role: string) => {
    up((s) => {
      const newRoles = [...s.customRoles.filter((r) => r !== role), role];
      bg(() => getClient().from("companies").update({ custom_roles: newRoles }).eq("id", companyIdRef.current!), "addCustomRole");
      return { ...s, customRoles: newRoles };
    });
  }, [up]);

  const deleteCustomRole = useCallback((role: string) => {
    up((s) => {
      const filtered = s.customRoles.filter((r) => r !== role);
      bg(() => getClient().from("companies").update({ custom_roles: filtered }).eq("id", companyIdRef.current!), "deleteCustomRole");
      return { ...s, customRoles: filtered };
    });
  }, [up]);

  // ── Company extended fields ───────────────────────────────────────────────────

  const setCompanyAddress = useCallback((a: string) => {
    up((s) => ({ ...s, companyAddress: a }));
    bg(() => getClient().from("companies").update({ address: a }).eq("id", companyIdRef.current!), "setCompanyAddress");
  }, [up]);

  const setBusinessNumber = useCallback((b: string) => {
    up((s) => ({ ...s, businessNumber: b }));
    bg(() => getClient().from("companies").update({ business_number: b }).eq("id", companyIdRef.current!), "setBusinessNumber");
  }, [up]);

  const setDefaultTaxRate = useCallback((r: number) => {
    up((s) => ({ ...s, defaultTaxRate: r }));
    bg(() => getClient().from("companies").update({ default_tax_rate: r }).eq("id", companyIdRef.current!), "setDefaultTaxRate");
  }, [up]);

  const setOvertimeSettings = useCallback((
    s2: { enabled: boolean; dailyThreshold: number | null; weeklyThreshold: number | null; multiplier: number; rules?: OvertimeRule[] | null },
  ) => {
    const rules = s2.rules?.length ? s2.rules : null;
    up((s) => ({
      ...s,
      overtimeEnabled: s2.enabled,
      overtimeDailyThreshold: s2.dailyThreshold,
      overtimeWeeklyThreshold: s2.weeklyThreshold,
      overtimeMultiplier: s2.multiplier,
      overtimeRules: rules,
    }));
    bg(() => getClient().from("companies").update({
      overtime_enabled: s2.enabled,
      overtime_daily_threshold: s2.dailyThreshold,
      overtime_weekly_threshold: s2.weeklyThreshold,
      overtime_multiplier: s2.multiplier,
    }).eq("id", companyIdRef.current!), "setOvertimeSettings");
    // Custom rules live in their own column (migration 016). Only touch it when rules are in use,
    // or were, so a company that never uses them can still save before 016 is applied.
    if (rules || hadOvertimeRulesRef.current) {
      hadOvertimeRulesRef.current = !!rules;
      bg(() => getClient().from("companies").update({ overtime_rules: rules }).eq("id", companyIdRef.current!), "setOvertimeRules");
    }
  }, [up]);

  const setPermissionsPin = useCallback((hashedPin: string) => {
    up((s) => ({ ...s, permissionsPin: hashedPin }));
    bg(() => getClient().from("companies").update({ permissions_pin: hashedPin }).eq("id", companyIdRef.current!), "setPermissionsPin");
  }, [up]);

  // ── Company settings ──────────────────────────────────────────────────────────

  const setCompanyName = useCallback((name: string) => {
    up((s) => ({ ...s, companyName: name }));
    bg(() => getClient().from("companies").update({ name }).eq("id", companyIdRef.current!), "setCompanyName");
  }, [up]);

  const setCompanyLogo = useCallback((dataUrl: string) => {
    up((s) => ({ ...s, companyLogo: dataUrl }));
    bg(() => getClient().from("companies").update({ logo: dataUrl }).eq("id", companyIdRef.current!), "setCompanyLogo");
  }, [up]);

  const setIsPro = useCallback((v: boolean) => {
    up((s) => ({ ...s, isPro: v }));
    bg(() => getClient().from("companies").update({ plan: v ? "pro" : "free" }).eq("id", companyIdRef.current!), "setIsPro");
  }, [up]);

  const setLanguage = useCallback((l: Locale) => {
    // Per person, not per company: each crew member reads the app in their own language
    up((s) => ({ ...s, language: l }));
    try { localStorage.setItem("constra_language", l); } catch { /* storage unavailable */ }
  }, [up]);

  const setCurrency = useCallback((c: CurrencyCode) => {
    up((s) => ({ ...s, currency: c }));
    bg(() => getClient().from("companies").update({ currency: c }).eq("id", companyIdRef.current!), "setCurrency");
  }, [up]);

  const setIndustry = useCallback((i: string) => {
    up((s) => ({ ...s, industry: i }));
    bg(() => getClient().from("companies").update({ industry: i }).eq("id", companyIdRef.current!), "setIndustry");
  }, [up]);

  const setTheme = useCallback((t: "dark" | "light") => {
    up((s) => ({ ...s, theme: t }));
    if (typeof window !== "undefined") localStorage.setItem("constra_theme", t);
  }, [up]);

  const setOnboarded = useCallback((v: boolean) =>
    up((s) => ({ ...s, onboarded: v })), [up]);

  const getWorkerById = useCallback((id: string) => state.workers.find((w) => w.id === id), [state.workers]);
  const getProjectById = useCallback((id: string) => state.projects.find((p) => p.id === id), [state.projects]);

  const signOut = useCallback(async () => {
    if (SUPABASE_ENABLED) {
      // Send what's waiting while this person is still signed in. Whatever can't go stays on the
      // device and goes when they sign back in.
      if (queueLength() > 0 && navigator.onLine) await flushRef.current?.().catch(() => {});
      if (queueLength() > 0) toast.warning(`${queueLength()} change${queueLength() > 1 ? "s" : ""} still waiting to sync`, { description: "Sign back in on this device with signal to send them.", duration: 12000 });
      await getClient().auth.signOut();
    }
    setState({ ...defaultState(), isLoading: false });
    try { localStorage.removeItem(STORAGE_KEY); localStorage.removeItem("constra_offline_ready_at"); } catch {}
    // Drop any app pages the service worker cached for this session
    try { navigator.serviceWorker?.controller?.postMessage({ type: "clear-page-cache" }); } catch {}
  }, []);

  const currentUser: Worker =
    (state.authUserId ? state.workers.find((w) => w.id === state.authUserId) : undefined) ??
    state.workers[0] ?? {
      id: "admin", name: "Admin", initials: "AD", role: "Admin",
      customRole: "Admin / Owner", email: "", phone: "", color: "#F5C400",
      projectIds: [], clockedIn: false, hourlyRate: 0,
    };

  return (
    <TransientCtx.Provider value={transient}>
      <Ctx.Provider value={{
        ...state,
        hoursAdjustments: state.hoursAdjustments ?? [],
        isPro: state.isPro ?? false,
        language: state.language ?? "en",
        currency: state.currency ?? "USD",
        industry: state.industry ?? "Construction",
        onboarded: state.onboarded ?? false,
        addWorker, updateWorker, deleteWorker,
        addProject, updateProject, deleteProject, approveProject,
        addTask, updateTask, deleteTask,
        addClockEntry, updateClockEntry, deleteClockEntry,
        addPunchItem, updatePunchItem, deletePunchItem,
        addSafetyIncident, updateSafetyIncident, deleteSafetyIncident,
        addEquipment, updateEquipment, deleteEquipment,
        addRFI, updateRFI, deleteRFI,
        addInvoice, updateInvoice, deleteInvoice,
        addEstimate, updateEstimate, deleteEstimate,
        addPhoto, deletePhoto,
        addActivity,
        addHoursAdjustment,
        getWorkerTotalHours,
        addMaterialType, updateMaterialType, deleteMaterialType, incrementMaterialUse,
        addMaterialEntry, deleteMaterialEntry,
        addBlueprintPin, updateBlueprintPin, deleteBlueprintPin,
        addBudgetLine, updateBudgetLine, deleteBudgetLine,
        addInsurancePolicy, updateInsurancePolicy, deleteInsurancePolicy,
        addDocument, deleteDocument, addDocumentVersion,
        addMessage, deleteMessage,
        addDailyReport, updateDailyReport, deleteDailyReport,
        addChangeOrder, updateChangeOrder, deleteChangeOrder,
        addScheduleEvent, updateScheduleEvent, deleteScheduleEvent,
        requestTimeOff, decideTimeOff, withdrawTimeOff, assignCrew, unassignCrew, setPayrollEmail,
        addCustomRole, deleteCustomRole,
        setCompanyAddress, setBusinessNumber, setDefaultTaxRate, setOvertimeSettings, setPermissionsPin,
        setCompanyName, setCompanyLogo, setIsPro,
        setLanguage, setCurrency, setIndustry, setOnboarded,
        getWorkerById, getProjectById,
        signOut,
        currentUser,
        theme: state.theme,
        setTheme,
      }}>
        {children}
      </Ctx.Provider>
    </TransientCtx.Provider>
  );
}

export function useStore(): StoreCtx {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error("useStore must be inside StoreProvider");
  return ctx;
}

export function useTransientStore(): TransientState {
  return useContext(TransientCtx);
}
