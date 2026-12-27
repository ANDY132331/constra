"use client";
import { toast } from "sonner";

import { useState, useRef, useEffect } from "react";
import { useSearchParams } from "next/navigation";
import { BarChart2, List, CalendarDays, Plus, Search, MapPin, X, AlertCircle, Map, Trash2, Pencil, ShieldCheck, Share2, FolderKanban, ChevronLeft } from "lucide-react";
import { useStore } from "@/lib/store";
import { GanttChart, type GanttProject } from "@/components/gantt-chart";
import { formatCurrencyCompact } from "@/lib/currency";
import { useT } from "@/lib/i18n";
import { MapView } from "@/components/map-view";
import { GeofenceMapEditor } from "@/components/geofence-map-editor";
import { isAdminOrAbove, isForemanOrAbove } from "@/lib/permissions";
import { ConfirmModal } from "@/components/confirm-modal";
import { CustomSelect } from "@/components/ui/custom-select";
import { EmptyState } from "@/components/empty-state";
import { toLocalDateString, ink } from "@/lib/utils";
import { useProjectSpend } from "@/lib/project-spend";

import { projectProgress } from "@/lib/project-progress";
type View = "gantt" | "table" | "cards" | "map";

const COLORS = ["#F5C400","#3b82f6","#8b5cf6","#22c55e","#ef4444","#06b6d4","#ec4899","#f97316"];
const inp = "w-full bg-[#0d0d0d] border border-white/[0.08] rounded-lg px-3 py-2 text-[13px] text-white/80 placeholder:text-white/25 outline-none focus:border-amber-500/40 transition-colors";
const lbl = "block text-[10px] font-bold text-white/35 uppercase tracking-wider mb-1.5";
// Mobile-optimised variants — larger touch targets
const mInp = "w-full bg-[#161616] border border-white/[0.08] rounded-2xl px-4 py-3.5 text-[15px] text-white/90 placeholder:text-white/25 outline-none focus:border-amber-500/40 transition-colors";
const mLbl = "block text-[11px] font-bold text-white/40 uppercase tracking-wider mb-2";

function StatusBadge({ status, pending }: { status: string; pending?: boolean }) {
  if (pending) return <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-400">Pending Approval</span>;
  const map: Record<string, { label: string; className: string }> = {
    active: { label: "Active", className: "bg-green-500/15 text-green-400" },
    upcoming: { label: "Upcoming", className: "bg-blue-500/15 text-blue-400" },
    completed: { label: "Completed", className: "bg-white/8 text-white/40" },
  };
  const s = map[status] ?? map.active;
  return <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${s.className}`}>{s.label}</span>;
}

type FormState = {
  name: string; client: string; address: string;
  gpsLat: string; gpsLng: string;
  geofenceRadius: string; // metres
  status: "active" | "upcoming" | "completed";
  startDate: string; endDate: string;
  budget: string; color: string; managerId: string;
};

const blank: FormState = {
  name: "", client: "", address: "", gpsLat: "", gpsLng: "",
  geofenceRadius: "500",
  status: "active", startDate: "", endDate: "", budget: "", color: "#F5C400", managerId: "",
};

export default function ProjectsPage() {
  const spendOf = useProjectSpend();
  const { projects, workers, addProject, updateProject, deleteProject, approveProject, getWorkerById, currency, currentUser, updateTask } = useStore();
  const isAdmin = isAdminOrAbove(currentUser.role);
  const isForeman = isForemanOrAbove(currentUser.role);
  const t = useT();
  // Default to cards on mobile (Gantt is unusable on small screens)
  const [view, setView] = useState<View>(() =>
    typeof window !== "undefined" && window.innerWidth < 1024 ? "cards" : "gantt"
  );
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [showModal, setShowModal] = useState(false);
  const [mobileStep, setMobileStep] = useState(1);
  const [editId, setEditId] = useState<string | null>(null);
  const [form, setForm] = useState<FormState>(blank);
  const searchParams = useSearchParams();
  useEffect(() => { if (searchParams.get("new") === "1") { setEditId(null); setForm(blank); setMobileStep(1); setGeoConfirmed(""); setGeoQuery(""); setGeoResults([]); setFormError(""); setShowModal(true); } }, [searchParams]);
  type GeoResult = { display_name: string; lat: string; lon: string };
  const [geoResults, setGeoResults] = useState<GeoResult[]>([]);
  const [geoLoading, setGeoLoading] = useState(false);
  const [geoQuery, setGeoQuery] = useState("");
  const [geoConfirmed, setGeoConfirmed] = useState("");
  const [formError, setFormError] = useState("");
  const [deleteConfirm, setDeleteConfirm] = useState<string | null>(null);
  const [rejectConfirm, setRejectConfirm] = useState<string | null>(null);
  const [shareCopied, setShareCopied] = useState<string | null>(null);
  // Incrementing key that forces the GeofenceMapEditor to remount when the user
  // picks a new geocoder result or opens an existing project for editing.
  const [mapSeed, setMapSeed] = useState(0);

  // A signed link the client can open without signing in: progress, latest photos and your logo
  const copyShare = async (projectId: string) => {
    try {
      const res = await fetch("/api/share/link", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ projectId }) });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? "Could not make the link");
      const { token } = await res.json();
      const url = `${window.location.origin}/share/${token}`;
      const name = projects.find((p) => p.id === projectId)?.name ?? "your project";
      if (navigator.share && window.matchMedia("(pointer: coarse)").matches) {
        await navigator.share({ title: name, text: `Progress and photos for ${name}`, url }).catch(() => {});
        return;
      }
      await navigator.clipboard.writeText(url);
      setShareCopied(projectId);
      setTimeout(() => setShareCopied(null), 2000);
      toast.success("Client link copied", { description: "They see progress and recent photos. No prices, no sign-in." });
    } catch (e) {
      toast.error(navigator.onLine ? (e instanceof Error ? e.message : "Could not make the link") : "Making a client link needs signal.");
    }
  };
  const geoTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (geoTimer.current) clearTimeout(geoTimer.current); }, []);

  const closeModal = () => {
    setShowModal(false);
    setEditId(null);
    setGeoConfirmed("");
    setGeoQuery("");
    setGeoResults([]);
    setFormError("");
    setMobileStep(1);
  };

  const openEdit = (project: typeof projects[0]) => {
    setEditId(project.id);
    setForm({
      name: project.name,
      client: project.client,
      address: project.address,
      gpsLat: project.gps?.lat.toString() ?? "",
      gpsLng: project.gps?.lng.toString() ?? "",
      geofenceRadius: project.geofenceRadius?.toString() ?? "500",
      status: project.status,
      startDate: toLocalDateString(project.startDate),
      endDate: toLocalDateString(project.endDate),
      budget: project.budget.toString(),
      color: project.color,
      managerId: project.managerId,
    });
    setGeoQuery("");
    setGeoResults([]);
    if (project.gps) setGeoConfirmed(project.address || `${project.gps.lat.toFixed(5)}, ${project.gps.lng.toFixed(5)}`);
    else setGeoConfirmed("");
    setMapSeed((s) => s + 1); // remount editor at this project's existing pin
    setShowModal(true);
  };

  const handleGeoSearch = (q: string) => {
    setGeoQuery(q);
    setGeoConfirmed("");
    if (geoTimer.current) clearTimeout(geoTimer.current);
    if (!q.trim()) { setGeoResults([]); return; }
    geoTimer.current = setTimeout(async () => {
      setGeoLoading(true);
      try {
        const res = await fetch(
          `https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(q)}&format=json&limit=5&addressdetails=1`,
          { headers: { "Accept-Language": "en" } }
        );
        const data: GeoResult[] = await res.json();
        setGeoResults(data);
      } catch { setGeoResults([]); }
      setGeoLoading(false);
    }, 350);
  };

  const handleGeoSelect = (r: GeoResult) => {
    setForm((f) => ({ ...f, gpsLat: r.lat, gpsLng: r.lon, address: r.display_name }));
    setGeoConfirmed(r.display_name);
    setGeoQuery("");
    setGeoResults([]);
    setMapSeed((s) => s + 1); // remount the interactive geofence editor at the new pin
  };

  // Pending projects go to an approval section for admins; foremen see their own in normal list
  const pendingProjects = isAdmin ? projects.filter((p) => p.pendingApproval) : [];
  const filtered = projects.filter((p) => {
    if (p.pendingApproval && isAdmin) return false; // admins see pending in a separate section
    const matchSearch = (p.name ?? "").toLowerCase().includes(search.toLowerCase()) || (p.client ?? "").toLowerCase().includes(search.toLowerCase());
    const matchStatus = statusFilter === "all" || p.status === statusFilter;
    return matchSearch && matchStatus;
  });

  const ganttProjects: GanttProject[] = filtered
    .filter((p) => p.status !== "completed")
    .map((p) => ({
      id: p.id,
      name: p.name,
      clientName: p.client,
      accentColor: p.color,
      startDate: p.startDate ? new Date(p.startDate) : undefined,
      endDate: p.endDate ? new Date(p.endDate) : undefined,
      tasks: p.tasks.map((t) => {
        const worker = getWorkerById(t.workerId);
        return {
          id: t.id, name: t.name, progress: t.progress,
          workerName: worker?.name ?? "Unassigned",
          workerColor: worker?.color ?? "#666",
          workerInitials: worker?.initials ?? "??",
          startDate: t.startDate, endDate: t.endDate, color: p.color, status: t.status, dependsOn: t.dependsOn,
        };
      }),
    }));

  const VIEWS: { id: View; label: string; icon: React.ComponentType<{ size?: number; className?: string }> }[] = [
    { id: "gantt", label: "Gantt", icon: BarChart2 },
    { id: "table", label: "Table", icon: List },
    { id: "cards", label: "Cards", icon: CalendarDays },
    { id: "map", label: "Map", icon: Map },
  ];

  const mapPins = filtered
    .filter((p) => p.gps)
    .map((p) => ({
      lat: p.gps!.lat,
      lng: p.gps!.lng,
      label: p.name,
      sublabel: p.client || p.status,
      color: p.color,
    }));

  const handleSave = () => {
    setFormError("");
    if (!form.name.trim()) { toast.error("Project name is required"); return; }
    if (form.startDate && form.endDate && new Date(form.endDate + "T12:00:00") <= new Date(form.startDate + "T12:00:00")) {
      setFormError("End date must be after start date.");
      return;
    }
    const lat = parseFloat(form.gpsLat);
    const lng = parseFloat(form.gpsLng);
    const gps = !isNaN(lat) && !isNaN(lng) ? { lat, lng, accuracy: 0 } : undefined;
    const payload = {
      name: form.name.trim(),
      client: form.client.trim(),
      address: form.address.trim(),
      gps,
      geofenceRadius: parseInt(form.geofenceRadius) || 500,
      status: form.status,
      startDate: form.startDate ? new Date(form.startDate + "T12:00:00") : new Date(),
      endDate: form.endDate ? new Date(form.endDate + "T12:00:00") : new Date(Date.now() + 90 * 86400000),
      budget: parseFloat(form.budget) || 0,
      color: form.color,
      managerId: form.managerId,
    };
    if (editId) {
      updateProject(editId, payload);
    } else {
      addProject({
        ...payload,
        progress: 0, spent: 0,
        workerIds: form.managerId ? [form.managerId] : [],
        pendingApproval: !isAdmin,
        createdBy: currentUser.id,
      });
    }
    setForm(blank);
    setEditId(null);
    setGeoQuery("");
    setGeoResults([]);
    setGeoConfirmed("");
    setShowModal(false);
    toast.success(editId ? "Project updated" : (!isAdmin ? "Project submitted for approval" : "Project created"));
  };

  return (
    <>
      {/* MOBILE */}
      <div className="lg:hidden -mx-5 -mt-5 pb-6">
        {/* Top bar */}
        <div className="px-5 pt-5 pb-4 flex items-center justify-between">
          <h1 className="text-[22px] font-bold text-white">Projects</h1>
          {isForeman && (
            <button
              onClick={() => { setEditId(null); setForm(blank); setGeoConfirmed(""); setMobileStep(1); setShowModal(true); }}
              className="bg-amber-500 text-black font-bold text-[13px] px-4 py-2 rounded-full flex items-center gap-1.5"
            >
              <Plus size={14} />
              {isAdmin ? "New Project" : "Submit Project"}
            </button>
          )}
        </div>

        {/* Pending Approval — admin only */}
        {isAdmin && pendingProjects.length > 0 && (
          <div className="px-5 mb-4">
            <div className="bg-amber-500/[0.06] border border-amber-500/20 rounded-2xl p-4 space-y-2">
              <div className="flex items-center gap-2 mb-1">
                <ShieldCheck size={14} className="text-amber-400 flex-shrink-0" />
                <p className="text-[12px] font-bold text-amber-400">
                  {pendingProjects.length} project{pendingProjects.length !== 1 ? "s" : ""} awaiting approval
                </p>
              </div>
              {pendingProjects.map((p) => {
                const creator = workers.find((w) => w.id === p.createdBy);
                return (
                  <div key={p.id} className="bg-[#0d0d0d] border border-white/[0.06] rounded-lg px-3 py-3">
                    <p className="text-[13px] font-semibold text-white truncate mb-0.5">{p.name}</p>
                    <p className="text-[11px] text-white/40 mb-2">Submitted by {creator?.name ?? "Unknown"}</p>
                    <div className="flex gap-2">
                      <button
                        onClick={() => setRejectConfirm(p.id)}
                        className="flex-1 text-[12px] font-bold py-1.5 rounded-full bg-red-500/10 text-red-400 active:bg-red-500/20"
                      >
                        Reject
                      </button>
                      <button
                        onClick={() => { approveProject(p.id); toast.success("Project approved"); }}
                        className="flex-1 text-[12px] font-bold py-1.5 rounded-full bg-green-500/15 text-green-400 active:bg-green-500/25"
                      >
                        Approve
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Stats row */}
        <div className="px-5 mb-4 flex gap-2 overflow-x-auto no-scrollbar" tabIndex={0} role="region" aria-label="Project summary, scrolls sideways">
          <div className="bg-[#131110] border border-white/[0.07] rounded-full px-3 py-1.5 text-[12px] font-bold text-white/70 whitespace-nowrap flex items-center gap-1.5">
            <span className="text-white font-bold">{projects.filter((p) => !p.pendingApproval).length}</span> Total
          </div>
          <div className="bg-[#131110] border border-white/[0.07] rounded-full px-3 py-1.5 text-[12px] font-bold text-white/70 whitespace-nowrap flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-green-500 flex-shrink-0" />
            <span className="text-white font-bold">{projects.filter((p) => p.status === "active" && !p.pendingApproval).length}</span> Active
          </div>
          <div className="bg-[#131110] border border-white/[0.07] rounded-full px-3 py-1.5 text-[12px] font-bold text-white/70 whitespace-nowrap flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-blue-500 flex-shrink-0" />
            <span className="text-white font-bold">{projects.filter((p) => p.status === "upcoming" && !p.pendingApproval).length}</span> Upcoming
          </div>
          <div className="bg-[#131110] border border-white/[0.07] rounded-full px-3 py-1.5 text-[12px] font-bold text-white/35 whitespace-nowrap flex items-center gap-1.5">
            {projects.filter((p) => p.status === "completed").length} Completed
          </div>
        </div>

        {/* Search + filter */}
        <div className="px-5 mb-4 space-y-2.5">
          <label className="flex items-center gap-2.5 bg-[#131110] border border-white/[0.07] rounded-2xl px-3.5 py-3 cursor-text">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" className="text-white/30 flex-shrink-0"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.35-4.35"/></svg>
            <input
              className="bg-transparent text-[14px] text-white/80 placeholder:text-white/30 outline-none flex-1"
              placeholder="Search projects or clients…"
              autoComplete="off" spellCheck={false}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </label>
          <div className="flex gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
            {["all", "active", "upcoming", "completed"].map((s) => (
              <button
                key={s}
                onClick={() => setStatusFilter(s)}
                className={`px-3.5 py-2 rounded-full text-[12px] font-semibold capitalize whitespace-nowrap transition-all ${
                  statusFilter === s
                    ? "bg-amber-500 text-black"
                    : "bg-[#131110] border border-white/[0.07] text-white/50"
                }`}
              >
                {s}
              </button>
            ))}
          </div>
        </div>

        {/* Project cards */}
        <div className="px-5 space-y-3">
          {filtered.length === 0 && (
            <EmptyState
              icon={FolderKanban}
              title={projects.length === 0 ? "No projects yet" : "No projects found"}
              body={projects.length === 0
                ? "Create your first project to track progress, assign crew, and monitor budget."
                : "Try adjusting your search or filters."}
              action={projects.length === 0 && isForeman ? {
                label: "Create Project",
                onClick: () => { setEditId(null); setForm(blank); setGeoConfirmed(""); setShowModal(true); },
              } : undefined}
              isFiltered={projects.length > 0 && filtered.length === 0}
            />
          )}
          {filtered.map((p) => {
            const manager = getWorkerById(p.managerId);
            const completedTasks = p.tasks.filter((t) => t.status === "completed").length;
            const totalTasks = p.tasks.length;
            return (
              <div
                key={p.id}
                onClick={() => isForeman && openEdit(p)}
                className={`card-hover bg-[#131110] border border-white/[0.07] rounded-2xl overflow-hidden hover:border-white/[0.12] ${isForeman ? "active:scale-[0.985] active:opacity-90 cursor-pointer" : ""}`}
                style={{ borderLeft: `3px solid ${p.color}` }}
              >
                <div className="p-4.5">
                  <div className="flex items-start justify-between gap-2 mb-1.5">
                    <p className="text-[15px] font-bold text-white flex-1 min-w-0 truncate" title={p.name}>{p.name}</p>
                    <div className="flex items-center gap-1.5 flex-shrink-0">
                      <StatusBadge status={p.status} pending={p.pendingApproval} />
                    </div>
                  </div>
                  <div className="flex items-center justify-between mb-2.5">
                    <p className="text-[13px] text-white/40 truncate flex-1">{p.client}</p>
                    {manager && (
                      <p className="text-[11px] text-white/30 flex-shrink-0 ml-2 bg-white/[0.04] px-2 py-0.5 rounded-full">{manager.name}</p>
                    )}
                  </div>
                  <div className="flex items-center justify-between mb-3">
                    <p className="text-[13px] text-white/60 font-semibold tabular-nums">{isForeman ? formatCurrencyCompact(p.budget, currency as never) : " "}</p>
                    <div className="flex items-center gap-1.5 text-[11px] text-white/30">
                      <svg width="9" height="9" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="4" width="18" height="18" rx="2" ry="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>
                      {new Date(p.endDate).toLocaleDateString("en-CA", { month: "short", day: "numeric", year: "numeric" })}
                    </div>
                  </div>
                  <div className="mb-3.5">
                    <div className="flex items-center justify-between mb-1.5">
                      <p className="text-[11px] text-white/35">{completedTasks}/{totalTasks} tasks</p>
                      <p className="text-[11px] font-black tabular-nums" style={{ color: ink(p.color) }}>{projectProgress(p)}%</p>
                    </div>
                    <div className="h-1.5 bg-white/[0.08] rounded-full overflow-hidden">
                      <div className="h-full rounded-full progress-bar" style={{ width: `${projectProgress(p)}%`, backgroundColor: p.color }} />
                    </div>
                  </div>
                  {/* Action strip — edit for foremen+, delete for admins only */}
                  {isForeman && (
                    <div className="flex gap-2 pt-3 border-t border-white/[0.06]" onClick={(e) => e.stopPropagation()}>
                      <button
                        onClick={() => openEdit(p)}
                        className="flex-1 flex items-center justify-center gap-1.5 py-2 rounded-full bg-white/[0.05] text-white/50 active:bg-white/[0.1] transition-colors text-[12px] font-semibold"
                      >
                        <Pencil size={12} />
                        Edit
                      </button>
                      <button aria-label="Copy client share link"
                        onClick={() => copyShare(p.id)}
                        className="flex items-center justify-center gap-1.5 px-4 py-2 rounded-full bg-white/[0.05] text-white/50 active:bg-white/[0.1] transition-colors"
                      >
                        <Share2 size={12} />
                      </button>
                      {isAdmin && (
                        <button aria-label="Delete"
                          onClick={() => setDeleteConfirm(p.id)}
                          className="flex items-center justify-center gap-1.5 px-4 py-2 rounded-full bg-white/[0.05] text-white/35 active:bg-red-500/15 active:text-red-400 transition-colors"
                        >
                          <Trash2 size={12} />
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* DESKTOP - keep ALL existing content exactly as-is */}
      <div className="hidden lg:block">
        <div className="space-y-5 max-w-[1400px]">
          {/* ── Pending Approval (admin only) ────────────────────────────────── */}
          {isAdmin && pendingProjects.length > 0 && (
            <div className="bg-amber-500/[0.06] border border-amber-500/20 rounded-2xl p-4 space-y-3">
              <div className="flex items-center gap-2">
                <ShieldCheck size={15} className="text-amber-400 flex-shrink-0" />
                <h3 className="text-[13px] font-bold text-amber-400">
                  {pendingProjects.length} project{pendingProjects.length !== 1 ? "s" : ""} awaiting your approval
                </h3>
              </div>
              {pendingProjects.map((p) => {
                const creator = workers.find((w) => w.id === p.createdBy);
                return (
                  <div key={p.id} className="flex items-center justify-between gap-3 bg-[#0d0d0d] border border-white/[0.06] rounded-lg px-4 py-3">
                    <div className="flex-1 min-w-0">
                      <p className="text-[13px] font-semibold text-white truncate">{p.name}</p>
                      <p className="text-[11px] text-white/40 mt-0.5">
                        {p.client ? `${p.client} · ` : ""}Submitted by {creator?.name ?? "Unknown"}
                      </p>
                    </div>
                    <div className="flex gap-2 flex-shrink-0">
                      <button
                        onClick={() => setRejectConfirm(p.id)}
                        className="inline-flex items-center justify-center min-h-[44px] text-[11px] font-bold px-5 py-1.5 rounded-full bg-red-500/10 text-red-400 hover:bg-red-500/20 transition-colors"
                      >
                        Reject
                      </button>
                      <button
                        onClick={() => { approveProject(p.id); toast.success("Project approved"); }}
                        className="inline-flex items-center justify-center min-h-[44px] text-[11px] font-bold px-5 py-1.5 rounded-full bg-green-500/15 text-green-400 hover:bg-green-500/25 transition-colors"
                      >
                        Approve
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          <div className="flex items-center justify-between gap-3 flex-wrap">
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-2xl font-bold text-white tracking-tight">Projects</h2>
              </div>
              <p className="text-white/35 text-sm mt-0.5">
                {projects.filter((p) => p.status === "active" && !p.pendingApproval).length} active ·{" "}
                {projects.filter((p) => p.status === "upcoming" && !p.pendingApproval).length} upcoming ·{" "}
                {projects.filter((p) => p.status === "completed").length} completed
              </p>
            </div>
            {isForeman && (
              <button
                onClick={() => { setEditId(null); setForm(blank); setGeoConfirmed(""); setShowModal(true); }}
                className="flex items-center gap-2 bg-amber-500 hover:bg-amber-400 text-black font-bold text-[13px] px-4 py-2 rounded-full transition-colors"
              >
                <Plus size={15} />
                {isAdmin ? "New Project" : "Submit Project"}
              </button>
            )}
          </div>

          <div className="flex items-center gap-3 flex-wrap">
            <div className="flex items-center bg-[#111111] border border-white/[0.06] rounded-full p-0.5 gap-0.5">
              {VIEWS.map(({ id, label, icon: Icon }) => (
                <button key={id} onClick={() => setView(id)}
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full text-[12px] font-semibold transition-all ${
                    view === id ? "bg-amber-500 text-black" : "text-white/40 hover:text-white/70 hover:bg-white/5"}`}>
                  <Icon size={13} />{label}
                </button>
              ))}
            </div>
            <div className="flex items-center gap-2 bg-[#111111] border border-white/[0.06] rounded-lg px-3 py-1.5 flex-1 max-w-64">
              <Search size={13} className="text-white/30 flex-shrink-0" />
              <input className="bg-transparent text-[12px] text-white/70 placeholder:text-white/25 outline-none flex-1"
                placeholder={`${t.common.search} projects or clients…`} value={search} onChange={(e) => setSearch(e.target.value)} />
            </div>
            <div className="flex items-center gap-1">
              {["all", "active", "upcoming", "completed"].map((s) => (
                <button key={s} onClick={() => setStatusFilter(s)}
                  className={`px-3 py-1.5 rounded-full text-[12px] font-semibold capitalize transition-all ${
                    statusFilter === s ? "bg-white/10 text-white" : "text-white/35 hover:text-white/60 hover:bg-white/5"}`}>
                  {s}
                </button>
              ))}
            </div>
          </div>

          {filtered.length === 0 && (
            <EmptyState
              icon={FolderKanban}
              title={projects.length === 0 ? "No projects yet" : "No projects found"}
              body={projects.length === 0
                ? "Create your first project to start tracking progress, assigning crew, and monitoring budget."
                : "Try adjusting your search or filters."}
              action={projects.length === 0 && isForeman ? {
                label: "Create Project",
                onClick: () => { setEditId(null); setForm(blank); setGeoConfirmed(""); setShowModal(true); },
              } : undefined}
              isFiltered={projects.length > 0 && filtered.length === 0}
            />
          )}

          {view === "gantt" && (
            <div className="overflow-x-auto">
              <div className="min-w-[860px]">
                <GanttChart
                    projects={ganttProjects}
                    onTaskDatesChange={(projectId, taskId, startDate, endDate) =>
                      updateTask(projectId, taskId, { startDate, endDate })
                    }
                  />
              </div>
            </div>
          )}

          {view === "table" && (
            <div className="overflow-x-auto rounded-2xl">
            <div className="bg-[#111111] border border-white/[0.06] rounded-2xl overflow-hidden min-w-[760px]">
              <div className="grid text-[10px] font-bold uppercase tracking-widest text-white/25 px-5 py-3 border-b border-white/[0.06] bg-white/[0.02]"
                style={{ gridTemplateColumns: "2fr 1fr 80px 120px 100px 100px 80px 64px" }}>
                <span>Project</span><span>Client</span><span className="text-center">Status</span>
                <span>Progress</span><span>Budget</span><span>Deadline</span><span className="text-center">Team</span><span></span>
              </div>
              {filtered.map((project) => {
                const overBudget = spendOf(project).total > spendOf(project).revisedBudget;
                return (
                  <div key={project.id} className="grid items-center px-5 py-3.5 border-b border-white/[0.04] hover:bg-white/[0.02] transition-colors group"
                    style={{ gridTemplateColumns: "2fr 1fr 80px 120px 100px 100px 80px 64px" }}>
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-2.5 h-2.5 rounded-full flex-shrink-0" style={{ backgroundColor: project.color }} />
                      <div className="min-w-0">
                        <p className="text-[13px] font-bold text-white/85 truncate">{project.name}</p>
                        <p className="text-[11px] text-white/30 truncate flex items-center gap-1">
                          <MapPin size={9} />{project.address.split(",")[0]}
                        </p>
                      </div>
                    </div>
                    <span className="text-[12px] text-white/50 truncate pr-2">{project.client}</span>
                    <div className="flex justify-center"><StatusBadge status={project.status} /></div>
                    <div className="pr-4">
                      <div className="flex items-center justify-between mb-1">
                        <span className="text-[11px] text-white/40">{projectProgress(project)}%</span>
                      </div>
                      <div className="h-1 bg-white/8 rounded-full overflow-hidden">
                        <div className="h-full rounded-full" style={{ width: `${projectProgress(project)}%`, backgroundColor: project.color }} />
                      </div>
                    </div>
                    <div>
                      {isAdmin ? (
                        <>
                          <p className={`text-[12px] font-semibold ${overBudget ? "text-red-400" : "text-white/70"}`}>
                            {formatCurrencyCompact(spendOf(project).total, currency as never)}
                          </p>
                          <p className="text-[10px] text-white/25">/ {formatCurrencyCompact(project.budget, currency as never)}</p>
                        </>
                      ) : (
                        <p className="text-[12px] font-semibold text-white/70">{isForeman ? formatCurrencyCompact(project.budget, currency as never) : "—"}</p>
                      )}
                    </div>
                    <span className="text-[12px] text-white/45">
                      {new Date(project.endDate).toLocaleDateString("en-CA", { month: "short", day: "numeric", year: "numeric" })}
                    </span>
                    <div className="flex justify-center items-center gap-1">
                      <div className="flex -space-x-1.5">
                        {project.workerIds.slice(0, 3).map((wid) => {
                          const w = getWorkerById(wid);
                          return w ? (
                            <div key={wid} className="w-6 h-6 rounded-full border border-[#111111] flex items-center justify-center text-[9px] font-bold overflow-hidden"
                              style={{ backgroundColor: w.color + "30", color: ink(w.color) }} title={w.name}>
                              {w.photo ? <img src={w.photo} alt={w.name} className="w-full h-full object-cover" /> : w.initials}
                            </div>
                          ) : null;
                        })}
                      </div>
                      {project.workerIds.length > 3 && <span className="text-[10px] text-white/30">+{project.workerIds.length - 3}</span>}
                    </div>
                    <div className="flex items-center justify-end gap-2">
                      <button
                        onClick={(e) => { e.stopPropagation(); copyShare(project.id); }}
                        className="opacity-0 group-hover:opacity-100 p-1.5 rounded hover:bg-white/8 transition-all"
                        style={{ color: shareCopied === project.id ? "#34d399" : "rgba(255,255,255,0.3)" }}
                        title={shareCopied === project.id ? "Copied!" : "Copy client share link"}
                      >
                        <Share2 size={12} />
                      </button>
                      <button
                        onClick={() => openEdit(project)}
                        className="flex items-center gap-1 px-2 py-1 rounded text-[11px] font-semibold text-white/40 hover:text-white hover:bg-amber-500/15 hover:text-amber-300 transition-all"
                        title="Edit project"
                      >
                        <Pencil size={11} />
                        Edit
                      </button>
                      {isAdmin && (
                        <button aria-label="Delete"
                          onClick={() => setDeleteConfirm(project.id)}
                          className="opacity-0 group-hover:opacity-100 p-2.5 rounded hover:bg-red-500/15 text-white/20 hover:text-red-400 transition-all"
                        >
                          <Trash2 size={12} />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
            </div>
          )}

          {view === "cards" && (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
              {filtered.map((project) => {
                const manager = getWorkerById(project.managerId);
                const activeTasks = project.tasks.filter((t) => t.status === "in-progress").length;
                const overBudget = spendOf(project).total > spendOf(project).revisedBudget;
                const budgetPct = spendOf(project).revisedBudget > 0 ? Math.min(100, (spendOf(project).total / spendOf(project).revisedBudget) * 100) : 0;
                return (
                  <div key={project.id} onClick={() => openEdit(project)} className="bg-[#111111] border border-white/[0.06] rounded-2xl overflow-hidden hover:border-white/10 transition-colors group cursor-pointer">
                    <div className="h-1" style={{ backgroundColor: project.color }} />
                    <div className="p-5">
                      <div className="flex items-start justify-between mb-3">
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-2 mb-1"><StatusBadge status={project.status} /></div>
                          <h3 className="text-[14px] font-bold text-white group-hover:text-amber-300 transition-colors truncate">{project.name}</h3>
                          <p className="text-[12px] text-white/40 truncate">{project.client}</p>
                        </div>
                        <div className="flex items-center gap-3 flex-shrink-0">
                          <button
                            onClick={(e) => { e.stopPropagation(); copyShare(project.id); }}
                            className="p-1.5 rounded hover:bg-emerald-500/10 transition-colors"
                            style={{ color: shareCopied === project.id ? "#34d399" : "rgba(255,255,255,0.2)" }}
                            title={shareCopied === project.id ? "Copied!" : "Copy client share link"}
                          >
                            <Share2 size={13} />
                          </button>
                          {isAdmin && (
                            <button aria-label="Delete"
                              onClick={(e) => { e.stopPropagation(); setDeleteConfirm(project.id); }}
                              className="p-2.5 rounded hover:bg-red-500/15 text-white/20 hover:text-red-400 transition-colors"
                            >
                              <Trash2 size={13} />
                            </button>
                          )}
                        </div>
                      </div>
                      <div className="flex items-center gap-1 text-[11px] text-white/30 mb-4">
                        <MapPin size={10} /><span className="truncate">{project.address}</span>
                      </div>
                      <div className="mb-4">
                        <div className="flex items-center justify-between mb-1.5">
                          <span className="text-[11px] text-white/40">Overall Progress</span>
                          <span className="text-[13px] font-bold text-white">{projectProgress(project)}%</span>
                        </div>
                        <div className="h-1.5 bg-white/8 rounded-full overflow-hidden">
                          <div className="h-full rounded-full transition-all" style={{ width: `${projectProgress(project)}%`, backgroundColor: project.color }} />
                        </div>
                      </div>
                      <div className="grid grid-cols-3 gap-3 mb-4">
                        <div className="text-center"><p className="text-[14px] font-bold text-white">{activeTasks}</p><p className="text-[10px] text-white/30">In Progress</p></div>
                        <div className="text-center border-x border-white/[0.06]"><p className="text-[14px] font-bold text-white">{project.tasks.length}</p><p className="text-[10px] text-white/30">Total Tasks</p></div>
                        <div className="text-center"><p className="text-[14px] font-bold text-white">{project.workerIds.length}</p><p className="text-[10px] text-white/30">Workers</p></div>
                      </div>
                      {!isForeman ? null : !isAdmin ? (
                        <div className="bg-white/[0.03] rounded-lg p-3 flex items-center justify-between">
                          <span className="text-[10px] font-bold uppercase tracking-wide text-white/25">Budget</span>
                          <span className="text-[13px] font-bold text-white">{formatCurrencyCompact(project.budget, currency as never)}</span>
                        </div>
                      ) : (
                      <div className="bg-white/[0.03] rounded-lg p-3">
                        <div className="flex items-center justify-between mb-1.5">
                          <span className="text-[10px] font-bold uppercase tracking-wide text-white/25">Budget</span>
                          <span className={`text-[10px] font-bold ${overBudget ? "text-red-400" : "text-white/40"}`}>
                            {overBudget ? "OVER BUDGET" : `${(100 - budgetPct).toFixed(0)}% remaining`}
                          </span>
                        </div>
                        <div className="flex items-center justify-between">
                          <span className="text-[13px] font-bold text-white">{formatCurrencyCompact(spendOf(project).total, currency as never)}</span>
                          <span className="text-[11px] text-white/30">/ {formatCurrencyCompact(project.budget, currency as never)}</span>
                        </div>
                      </div>
                      )}
                      <div className="flex items-center justify-between mt-3 pt-3 border-t border-white/[0.06]">
                        <div className="flex items-center gap-2">
                          {manager && (
                            <>
                              <div className="w-5 h-5 rounded-full flex items-center justify-center text-[9px] font-bold overflow-hidden"
                                style={{ backgroundColor: manager.color + "30", color: ink(manager.color) }}>
                                {manager.photo ? <img src={manager.photo} alt={manager.name} className="w-full h-full object-cover" /> : manager.initials}
                              </div>
                              <span className="text-[11px] text-white/35">{manager.name}</span>
                            </>
                          )}
                        </div>
                        <span className="text-[11px] text-white/30">
                          Due {new Date(project.endDate).toLocaleDateString("en-CA", { month: "short", day: "numeric", year: "numeric" })}
                        </span>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {view === "map" && (
            <div className="space-y-3">
              {mapPins.length === 0 ? (
                <div className="flex flex-col items-center justify-center py-20 text-center">
                  <div className="w-12 h-12 rounded-2xl bg-white/[0.04] border border-white/[0.08] flex items-center justify-center mb-4">
                    <Map size={20} className="text-white/25" />
                  </div>
                  <p className="text-white/40 text-[14px] font-medium">No GPS locations set</p>
                  <p className="text-white/20 text-[12px] mt-1">Edit a project and search its address under GPS location to pin it here.</p>
                </div>
              ) : (
                <>
                  <div className="w-full rounded-2xl overflow-hidden h-[480px] max-h-[50dvh]">
                    <MapView pins={mapPins} className="w-full h-full" />
                  </div>
                  <p className="text-[11px] text-white/25 text-center">
                    {mapPins.length} of {filtered.length} project{filtered.length !== 1 ? "s" : ""} have GPS coordinates
                  </p>
                </>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Modals — fixed position, work on all screen sizes */}
      {showModal && (
        <>
        {/* ─── MOBILE: Full-screen step wizard ─── */}
        {/* Outer wrapper clips the sliding panel so background never bleeds through */}
        <div className="lg:hidden fixed inset-0 z-50 overflow-hidden">
          {/* Backdrop: visible immediately, before the panel slides up */}
          <div className="absolute inset-0 bg-[#0a0a0a]" />
          {/* Panel slides up from bottom over the solid backdrop */}
          <div className="absolute inset-0 flex flex-col" style={{animation:"slideUpFull 0.3s cubic-bezier(0.16,1,0.3,1) both"}}>
          {/* Header with safe-area-inset-top for notch/Dynamic Island */}
          <div className="flex items-center gap-2 px-4 flex-shrink-0 border-b border-white/[0.07]"
            style={{paddingTop:"calc(env(safe-area-inset-top) + 16px)", paddingBottom:"16px"}}>
            <button aria-label="Back"
              onClick={() => mobileStep > 1 ? setMobileStep(mobileStep - 1) : closeModal()}
              className="p-2 -ml-1 text-white/60 active:text-white transition-colors flex-shrink-0"
            >
              <ChevronLeft size={24} />
            </button>
            <div className="flex-1">
              <p className="text-[11px] text-white/35 font-medium mb-0.5">
                {editId ? "Edit Project" : "New Project"} · Step {mobileStep} of 3
              </p>
              <h3 className="text-[18px] font-bold text-white leading-tight">
                {mobileStep === 1 ? "Basic Info" : mobileStep === 2 ? "Location" : "Details"}
              </h3>
            </div>
            <button aria-label="Close" onClick={closeModal} className="p-2 -mr-1 text-white/30 active:text-white/70 transition-colors flex-shrink-0">
              <X size={20} />
            </button>
          </div>

          {/* Step progress bar */}
          <div className="flex gap-1.5 px-5 py-3 flex-shrink-0">
            {[1, 2, 3].map((s) => (
              <div key={s} className={`h-1 flex-1 rounded-full transition-all duration-300 ${s <= mobileStep ? "bg-amber-500" : "bg-white/[0.08]"}`} />
            ))}
          </div>

          {/* Scrollable content */}
          <div className="flex-1 overflow-y-scroll px-5 pt-2 pb-8 space-y-5" style={{touchAction:"pan-y",overscrollBehavior:"contain",WebkitOverflowScrolling:"touch" as never}}>
            {/* Step 1: Basic Info */}
            {mobileStep === 1 && (
              <>
                <div>
                  <label className={mLbl}>Project Name *</label>
                  <input className={mInp} placeholder="e.g. Riverside Apartment Complex" maxLength={100}
                    value={form.name} onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))} autoFocus />
                </div>
                <div>
                  <label className={mLbl}>Client</label>
                  <input className={mInp} placeholder="Client name" maxLength={100}
                    value={form.client} onChange={(e) => setForm((f) => ({ ...f, client: e.target.value }))} />
                </div>
                <div>
                  <label className={mLbl}>Status</label>
                  <CustomSelect className={mInp} value={form.status}
                    onChange={(v) => setForm((f) => ({ ...f, status: v as FormState["status"] }))}
                    options={[
                      { value: "active", label: "Active" },
                      { value: "upcoming", label: "Upcoming" },
                      { value: "completed", label: "Completed" },
                    ]}
                  />
                </div>
              </>
            )}

            {/* Step 2: Location */}
            {mobileStep === 2 && (
              <>
                <div>
                  <label className={mLbl}>Site Address</label>
                  <input className={mInp} placeholder="123 Main St, City, Province"
                    value={form.address} onChange={(e) => setForm((f) => ({ ...f, address: e.target.value }))} />
                </div>
                <div className="relative">
                  <label className={mLbl}>GPS Location <span className="text-white/20 normal-case font-normal">(optional)</span></label>
                  <div className="relative">
                    <input className={mInp} placeholder="Search address for GPS pin…"
                      value={geoQuery} onChange={(e) => handleGeoSearch(e.target.value)} autoComplete="off" />
                    {geoLoading && <span className="absolute right-4 top-1/2 -translate-y-1/2 text-[11px] text-white/30">Searching…</span>}
                  </div>
                  {geoResults.length > 0 && (
                    <div className="mt-1 rounded-2xl overflow-hidden shadow-2xl" style={{background:"#1c1c1c",border:"1px solid rgba(255,255,255,0.1)"}}>
                      {geoResults.map((r, i) => (
                        <button key={i} type="button" onClick={() => handleGeoSelect(r)}
                          className="w-full text-left px-4 py-3.5 active:bg-white/[0.08] transition-colors border-b border-white/[0.04] last:border-0">
                          <p className="text-[14px] text-white/80 truncate">{r.display_name}</p>
                          <p className="text-[11px] text-white/30 mt-0.5">{parseFloat(r.lat).toFixed(5)}, {parseFloat(r.lon).toFixed(5)}</p>
                        </button>
                      ))}
                    </div>
                  )}
                  {geoConfirmed && form.gpsLat && form.gpsLng ? (
                    <div className="mt-3 space-y-3">
                      <div className="rounded-2xl overflow-hidden border border-white/[0.08]" style={{height:240}}>
                        <GeofenceMapEditor key={mapSeed} lat={parseFloat(form.gpsLat)} lng={parseFloat(form.gpsLng)}
                          radiusM={parseInt(form.geofenceRadius) || 500} color={form.color || "#F5C400"}
                          className="w-full h-full"
                          onChange={(newLat, newLng, newRadius) => {
                            setForm((f) => ({...f, gpsLat:newLat.toString(), gpsLng:newLng.toString(), geofenceRadius:Math.round(newRadius).toString()}));
                          }} />
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-[11px] text-white/25 leading-snug">
                          <span className="text-amber-400/70">Drag</span> ring to resize · <span className="text-amber-400/70">Drag</span> center to repin
                        </p>
                        <span className="text-[12px] font-bold text-amber-400 flex-shrink-0 bg-amber-500/10 px-2.5 py-1 rounded-full">
                          {(() => { const r = parseInt(form.geofenceRadius) || 500; return r >= 1000 ? `${(r/1000).toFixed(2).replace(/\.?0+$/,"")} km` : `${r} m`; })()}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-2 bg-green-500/8 border border-green-500/15 rounded-2xl px-3.5 py-2.5">
                        <div className="flex items-center gap-2 text-green-400 min-w-0">
                          <MapPin size={13} className="flex-shrink-0" />
                          <span className="text-[12px] truncate">{geoConfirmed}</span>
                        </div>
                        <button type="button"
                          onClick={() => { setGeoConfirmed(""); setGeoQuery(""); setForm((f) => ({...f,gpsLat:"",gpsLng:""})); }}
                          className="text-[11px] text-white/30 flex-shrink-0 hover:text-white/55 transition-colors">
                          Clear
                        </button>
                      </div>
                    </div>
                  ) : (
                    <p className="text-[12px] text-white/25 mt-2 leading-relaxed">Search an address above — then drag the circle to set the clock-in boundary.</p>
                  )}
                </div>
              </>
            )}

            {/* Step 3: Details */}
            {mobileStep === 3 && (
              <>
                <div className="grid grid-cols-1 gap-3">
                  <div>
                    <label className={mLbl}>Start Date</label>
                    <input className={mInp} type="date" value={form.startDate}
                      onChange={(e) => setForm((f) => ({ ...f, startDate: e.target.value }))} />
                  </div>
                  <div>
                    <label className={mLbl}>End Date</label>
                    <input className={mInp} type="date" value={form.endDate}
                      onChange={(e) => setForm((f) => ({ ...f, endDate: e.target.value }))} />
                  </div>
                </div>
                <div>
                  <label className={mLbl}>Budget ({currency})</label>
                  <input className={mInp} type="number" inputMode="decimal" min="0" placeholder="0"
                    value={form.budget} onChange={(e) => setForm((f) => ({ ...f, budget: e.target.value }))} />
                </div>
                <div>
                  <label className={mLbl}>Project Manager</label>
                  <CustomSelect className={mInp} value={form.managerId}
                    onChange={(v) => setForm((f) => ({ ...f, managerId: v }))}
                    options={[
                      { value: "", label: "Select manager" },
                      ...workers.map((w) => ({ value: w.id, label: w.name })),
                    ]}
                  />
                </div>
                <div>
                  <label className={mLbl}>Project Color</label>
                  <div className="flex gap-3 flex-wrap">
                    {COLORS.map((c) => (
                      <button type="button" key={c} aria-label={`Colour ${c}`} aria-pressed={form.color === c} onClick={() => setForm((f) => ({ ...f, color: c }))}
                        className="w-11 h-11 rounded-2xl active:scale-90 transition-transform"
                        style={{ backgroundColor: c, outline: form.color === c ? `3px solid ${c}` : "none", outlineOffset: "3px" }} />
                    ))}
                  </div>
                </div>
                {formError && (
                  <div className="flex items-center gap-2.5 px-4 py-3 bg-red-500/10 border border-red-500/20 rounded-2xl">
                    <AlertCircle size={15} className="text-red-400 flex-shrink-0" />
                    <p className="text-[13px] text-red-300">{formError}</p>
                  </div>
                )}
              </>
            )}
          </div>

          {/* Footer CTA — safe-area-inset-bottom for home indicator */}
          <div className="flex-shrink-0 px-5 pt-4 border-t border-white/[0.07]"
            style={{paddingBottom:"calc(env(safe-area-inset-bottom) + 24px)"}}>
            {mobileStep < 3 ? (
              <button
                onClick={() => setMobileStep(mobileStep + 1)}
                disabled={mobileStep === 1 && !form.name.trim()}
                className="w-full py-4 rounded-2xl text-[16px] font-bold text-black bg-amber-500 active:bg-amber-400 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
              >
                Continue
              </button>
            ) : (
              <button onClick={handleSave} disabled={!form.name.trim()}
                className="w-full py-4 rounded-2xl text-[16px] font-bold text-black bg-amber-500 active:bg-amber-400 disabled:opacity-40 disabled:cursor-not-allowed transition-colors">
                {editId ? "Save Changes" : "Create Project"}
              </button>
            )}
          </div>
          </div>{/* end panel */}
        </div>{/* end outer wrapper */}

        {/* ─── DESKTOP: Centered modal (unchanged) ─── */}
        <div className="hidden lg:flex fixed inset-0 z-50 items-center justify-center p-4 bg-black/70 sheet">
          <div className="bg-[#161616] border border-white/[0.08] rounded-2xl w-full max-w-lg max-h-[90dvh] flex flex-col">
            <div className="flex items-center justify-between px-6 pt-6 pb-4 border-b border-white/[0.06]">
              <h3 className="text-[15px] font-bold text-white">{editId ? "Edit Project" : "New Project"}</h3>
              <button aria-label="Close" onClick={closeModal} className="w-11 h-11 flex items-center justify-center rounded-full text-white/30 hover:text-white/70 hover:bg-white/5 active:bg-white/10 transition-all">
                <X size={16} />
              </button>
            </div>
            <div className="flex-1 overflow-y-scroll overscroll-y-contain p-6 space-y-4" style={{touchAction:"pan-y"}}>
              <div>
                <label className={lbl}>Project Name *</label>
                <input className={inp} placeholder="e.g. Riverside Apartment Complex" maxLength={100}
                  value={form.name} onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))} />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className={lbl}>Client</label>
                  <input className={inp} placeholder="Client name" maxLength={100}
                    value={form.client} onChange={(e) => setForm((f) => ({ ...f, client: e.target.value }))} />
                </div>
                <div>
                  <label className={lbl}>Status</label>
                  <CustomSelect
                    className={inp}
                    value={form.status}
                    onChange={(v) => setForm((f) => ({ ...f, status: v as FormState["status"] }))}
                    options={[
                      { value: "active", label: "Active" },
                      { value: "upcoming", label: "Upcoming" },
                      { value: "completed", label: "Completed" },
                    ]}
                  />
                </div>
              </div>
              <div>
                <label className={lbl}>Site Address</label>
                <input className={inp} placeholder="123 Main St, City, Province" maxLength={200}
                  value={form.address} onChange={(e) => setForm((f) => ({ ...f, address: e.target.value }))} />
              </div>
              <div className="relative">
                <label className={lbl}>GPS Location <span className="text-white/20 normal-case font-normal">(optional)</span></label>
                <div className="relative">
                  <input
                    className={inp}
                    placeholder="Search address for GPS pin…"
                    value={geoQuery}
                    onChange={(e) => handleGeoSearch(e.target.value)}
                    autoComplete="off"
                  />
                  {geoLoading && (
                    <span className="absolute right-3 top-1/2 -translate-y-1/2 text-[10px] text-white/30">Searching…</span>
                  )}
                </div>
                {geoResults.length > 0 && (
                  <div className="mt-1 rounded-2xl overflow-hidden shadow-2xl" style={{ background: "#1a1a1a", border: "1px solid rgba(255,255,255,0.1)" }}>
                    {geoResults.map((r, i) => (
                      <button
                        key={i}
                        type="button"
                        onClick={() => handleGeoSelect(r)}
                        className="w-full text-left px-4 py-2.5 hover:bg-white/[0.06] active:bg-white/[0.1] transition-colors border-b border-white/[0.04] last:border-0"
                      >
                        <p className="text-[12px] text-white/80 truncate">{r.display_name}</p>
                        <p className="text-[10px] text-white/30 mt-0.5">{parseFloat(r.lat).toFixed(5)}, {parseFloat(r.lon).toFixed(5)}</p>
                      </button>
                    ))}
                  </div>
                )}
                {geoConfirmed && form.gpsLat && form.gpsLng ? (
                  <div className="mt-2 space-y-2">
                    {/* ── Interactive geofence editor ── */}
                    <div className="rounded-2xl overflow-hidden border border-white/[0.08]" style={{ height: 260 }}>
                      <GeofenceMapEditor
                        key={mapSeed}
                        lat={parseFloat(form.gpsLat)}
                        lng={parseFloat(form.gpsLng)}
                        radiusM={parseInt(form.geofenceRadius) || 500}
                        color={form.color || "#F5C400"}
                        className="w-full h-full"
                        onChange={(newLat, newLng, newRadius) => {
                          setForm((f) => ({
                            ...f,
                            gpsLat: newLat.toString(),
                            gpsLng: newLng.toString(),
                            geofenceRadius: Math.round(newRadius).toString(),
                          }));
                        }}
                      />
                    </div>
                    {/* Drag hint + live radius readout */}
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-[10px] text-white/25 leading-snug">
                        <span className="text-amber-400/70">Drag</span> the white ring to resize · <span className="text-amber-400/70">Drag</span> center dot to repin
                      </p>
                      <span className="text-[11px] font-bold text-amber-400 flex-shrink-0 bg-amber-500/10 px-2 py-0.5 rounded-full">
                        {(() => {
                          const r = parseInt(form.geofenceRadius) || 500;
                          return r >= 1000 ? `${(r / 1000).toFixed(2).replace(/\.?0+$/, "")} km` : `${r} m`;
                        })()}
                      </span>
                    </div>
                    {/* Confirmed address row */}
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 text-[11px] text-green-400 min-w-0">
                        <MapPin size={11} className="flex-shrink-0" />
                        <span className="truncate">{geoConfirmed}</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setGeoConfirmed("");
                          setGeoQuery("");
                          setForm((f) => ({ ...f, gpsLat: "", gpsLng: "" }));
                        }}
                        className="text-[10px] text-white/25 hover:text-white/55 flex-shrink-0 transition-colors underline underline-offset-2"
                      >
                        Clear pin
                      </button>
                    </div>
                  </div>
                ) : (
                  <p className="text-[10px] text-white/20 mt-1">Search an address above — then drag the circle to set the clock-in boundary.</p>
                )}
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className={lbl}>Start Date</label>
                  <input className={inp} type="date" value={form.startDate}
                    onChange={(e) => setForm((f) => ({ ...f, startDate: e.target.value }))} />
                </div>
                <div>
                  <label className={lbl}>End Date</label>
                  <input className={inp} type="date" value={form.endDate}
                    onChange={(e) => setForm((f) => ({ ...f, endDate: e.target.value }))} />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className={lbl}>Budget ({currency})</label>
                  <input className={inp} type="number" inputMode="decimal" min="0" placeholder="0"
                    value={form.budget} onChange={(e) => setForm((f) => ({ ...f, budget: e.target.value }))} />
                </div>
                <div>
                  <label className={lbl}>Project Manager</label>
                  <CustomSelect
                    className={inp}
                    value={form.managerId}
                    onChange={(v) => setForm((f) => ({ ...f, managerId: v }))}
                    options={[
                      { value: "", label: "Select manager" },
                      ...workers.map((w) => ({ value: w.id, label: w.name })),
                    ]}
                  />
                </div>
              </div>
              <div>
                <label className={lbl}>Project Color</label>
                <div className="flex gap-2">
                  {COLORS.map((c) => (
                    <button type="button" key={c} aria-label={`Colour ${c}`} aria-pressed={form.color === c} onClick={() => setForm((f) => ({ ...f, color: c }))}
                      className="w-7 h-7 rounded-lg transition-transform hover:scale-110"
                      style={{ backgroundColor: c, outline: form.color === c ? `2px solid ${c}` : "none", outlineOffset: "2px" }} />
                  ))}
                </div>
              </div>
            </div>
            {formError && (
              <div className="mx-6 mb-4 flex items-center gap-2 px-3 py-2.5 bg-red-500/10 border border-red-500/20 rounded-lg">
                <AlertCircle size={13} className="text-red-400 flex-shrink-0" />
                <p className="text-[12px] text-red-300">{formError}</p>
              </div>
            )}
            <div className="flex-shrink-0 flex gap-3 px-5 pb-5 pt-3 border-t border-white/[0.06]">
              <button onClick={() => { setShowModal(false); setEditId(null); setGeoConfirmed(""); setGeoQuery(""); setGeoResults([]); setFormError(""); }}
                className="flex-1 py-2.5 rounded-full text-[13px] font-bold text-white/40 bg-white/5 hover:bg-white/8 transition-colors">
                {t.common.cancel}
              </button>
              <button onClick={handleSave} disabled={!form.name.trim()}
                className="flex-1 py-2.5 rounded-full text-[13px] font-bold text-black bg-amber-500 hover:bg-amber-400 disabled:opacity-40 disabled:cursor-not-allowed transition-colors">
                {editId ? "Save Changes" : "Create Project"}
              </button>
            </div>
          </div>
        </div>
        </>
      )}

      <ConfirmModal
        open={!!deleteConfirm}
        title="Delete Project"
        body={(() => {
          const proj = projects.find((p) => p.id === deleteConfirm);
          return proj
            ? `Permanently delete "${proj.name}"? All tasks, time entries, and data for this project will be lost.`
            : "Delete this project? This cannot be undone.";
        })()}
        confirmLabel="Delete"
        danger
        onConfirm={() => { if (deleteConfirm) { deleteProject(deleteConfirm); toast.success("Project deleted"); setDeleteConfirm(null); } }}
        onCancel={() => setDeleteConfirm(null)}
      />

      <ConfirmModal
        open={!!rejectConfirm}
        title="Reject Project"
        body={(() => {
          const proj = projects.find((p) => p.id === rejectConfirm);
          return proj
            ? `Reject "${proj.name}"? This will delete the submission — the foreman can resubmit after making changes.`
            : "Reject this project?";
        })()}
        confirmLabel="Reject"
        danger
        onConfirm={() => { if (rejectConfirm) { deleteProject(rejectConfirm); toast.success("Project rejected"); setRejectConfirm(null); } }}
        onCancel={() => setRejectConfirm(null)}
      />
    </>
  );
}







