"use client";

import { use, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { createClient } from "@/utils/supabase/client";
import { periodLabel, periodStart } from "@/lib/ops";
import StaffNav from "@/components/StaffNav";

type Sop = {
  id: string;
  title: string;
  sop_type: string;
  frequency: string;
  estimated_time_minutes: number | null;
  requires_photo: boolean;
  notes: string | null;
};

type SopTask = {
  id: string;
  task_order: number;
  task_text: string;
  is_required: boolean;
  section: string | null;
  help_text: string | null;
};

type LastLog = {
  completed_at: string;
  completed_by_name: string | null;
};

// Checklists you can repeat during the day (bathroom check, mid-shift reset…)
const repeatable = (frequency?: string | null) =>
  frequency === "as_needed" || frequency === "event_based";

export default function SopDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = use(params);
  const supabase = useMemo(() => createClient(), []);

  const [sop, setSop] = useState<Sop | null>(null);
  const [tasks, setTasks] = useState<SopTask[]>([]);
  const [checked, setChecked] = useState<Record<string, boolean>>({});
  const [notes, setNotes] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [isManager, setIsManager] = useState(false);
  const [lastLog, setLastLog] = useState<LastLog | null>(null);
  const [justDone, setJustDone] = useState(false);
  const [startedAt] = useState(() => new Date().toISOString());

  useEffect(() => {
    async function loadSop() {
      const { data: sopData } = await supabase
        .from("sops")
        .select("id, title, sop_type, frequency, estimated_time_minutes, requires_photo, notes")
        .eq("id", id)
        .single();

      const { data: taskData } = await supabase
        .from("sop_tasks")
        .select("id, task_order, task_text, is_required, section, help_text")
        .eq("sop_id", id)
        .order("task_order", { ascending: true });

      const { data: userData } = await supabase.auth.getUser();
      if (userData?.user) {
        const { data: profile } = await supabase
          .from("profiles")
          .select("role")
          .eq("id", userData.user.id)
          .single();
        setIsManager(profile?.role === "admin" || profile?.role === "manager");
      }

      const { data: logData } = await supabase
        .from("sop_logs")
        .select("completed_at, completed_by_name")
        .eq("sop_id", id)
        .gte("completed_at", periodStart(sopData?.frequency).toISOString())
        .order("completed_at", { ascending: false })
        .limit(1);

      setSop(sopData);
      setTasks((taskData as SopTask[]) || []);
      setLastLog(logData && logData.length ? (logData[0] as LastLog) : null);
      setLoading(false);
    }

    loadSop();
  }, [id, supabase]);

  const canRepeat = repeatable(sop?.frequency);
  const locked = !!lastLog && !canRepeat;

  const requiredTasks = tasks.filter((t) => t.is_required);
  const doneCount = tasks.filter((t) => checked[t.id]).length;
  const allRequiredComplete = requiredTasks.every((t) => checked[t.id]);
  const remaining = requiredTasks.filter((t) => !checked[t.id]).length;

  // keep the order of tasks, grouping consecutive tasks by section
  const groups = tasks.reduce<{ section: string | null; items: SopTask[] }[]>((acc, t) => {
    const last = acc[acc.length - 1];
    if (last && last.section === (t.section || null)) last.items.push(t);
    else acc.push({ section: t.section || null, items: [t] });
    return acc;
  }, []);

  function toggleSection(items: SopTask[]) {
    const allOn = items.every((t) => checked[t.id]);
    setChecked((prev) => {
      const next = { ...prev };
      items.forEach((t) => (next[t.id] = !allOn));
      return next;
    });
  }

  async function handleComplete() {
    setSaving(true);

    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) {
      alert("You must be logged in to complete this checklist.");
      setSaving(false);
      return;
    }

    if (!canRepeat) {
      const { data: existing } = await supabase
        .from("sop_logs")
        .select("completed_at, completed_by_name")
        .eq("sop_id", id)
        .gte("completed_at", periodStart(sop?.frequency).toISOString())
        .limit(1);
      if (existing && existing.length > 0) {
        setLastLog(existing[0] as LastLog);
        alert(`This checklist has already been completed ${periodLabel(sop?.frequency)}.`);
        setSaving(false);
        return;
      }
    }

    const { data: newLog, error } = await supabase
      .from("sop_logs")
      .insert({
        sop_id: id,
        completed_by: user.id,
        started_at: startedAt,
        notes: notes.trim() || null,
      })
      .select("completed_at, completed_by_name")
      .single();

    if (error) {
      alert(error.message);
      setSaving(false);
      return;
    }

    setLastLog(newLog as LastLog);
    setJustDone(true);
    setChecked({});
    setNotes("");
    setSaving(false);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  if (loading) {
    return <main className="min-h-screen bg-[#f7f1e8] p-6 text-[#2a1a1a]">Loading checklist…</main>;
  }

  if (!sop) {
    return <main className="min-h-screen bg-[#f7f1e8] p-6 text-[#2a1a1a]">Checklist not found.</main>;
  }

  const minutesTaken = justDone && lastLog
    ? Math.max(1, Math.round((new Date(lastLog.completed_at).getTime() - new Date(startedAt).getTime()) / 60000))
    : null;

  return (
    <main className="min-h-screen bg-[#f7f1e8] px-4 py-6 text-[#2a1a1a]">
      <div className="mx-auto max-w-3xl pb-32">
        <StaffNav />

        <div className="mb-4 flex items-center justify-between">
          <Link href="/shift" className="text-sm underline">
            ← Back to Shift
          </Link>
          {isManager && (
            <Link
              href={`/admin/ops/${sop.id}`}
              className="inline-flex rounded-xl bg-[#620b0b] px-4 py-2 text-sm font-bold text-white"
            >
              Edit checklist
            </Link>
          )}
        </div>

        {lastLog && (
          <div className="mb-5 rounded-2xl border border-green-200 bg-green-50 p-4 text-green-800">
            <p className="font-bold">
              {justDone ? "Done — thank you!" : canRepeat ? "Last done" : `Completed ${periodLabel(sop.frequency)}`}
            </p>
            <p className="mt-1 text-sm">
              {new Date(lastLog.completed_at).toLocaleString([], {
                weekday: sop.frequency === "weekly" ? "short" : undefined,
                hour: "numeric",
                minute: "2-digit",
              })}
              {lastLog.completed_by_name ? ` by ${lastLog.completed_by_name}` : ""}
              {minutesTaken ? ` · took ${minutesTaken} min` : ""}
            </p>
            {justDone && (
              <Link href="/shift" className="mt-2 inline-block text-sm font-semibold underline">
                Back to Shift
              </Link>
            )}
          </div>
        )}

        <section className="rounded-3xl bg-white p-6 shadow-sm">
          <p className="text-sm uppercase tracking-[0.2em] text-[#8a7a72]">
            {sop.frequency === "as_needed" ? "Whenever needed" : sop.frequency}
          </p>
          <h1 className="mt-2 text-3xl font-bold">{sop.title}</h1>
          {sop.notes && <p className="mt-3 text-[#6f625c]">{sop.notes}</p>}
          <div className="mt-4 flex flex-wrap gap-2 text-xs">
            {sop.estimated_time_minutes && (
              <span className="rounded-full bg-[#f7f1e8] px-3 py-1">About {sop.estimated_time_minutes} min</span>
            )}
            <span className="rounded-full bg-[#f7f1e8] px-3 py-1">{tasks.length} steps</span>
          </div>
        </section>

        {!locked &&
          groups.map((g, gi) => {
            const groupDone = g.items.every((t) => checked[t.id]);
            return (
              <section key={gi} className="mt-4 rounded-3xl bg-white p-5 shadow-sm">
                {g.section && (
                  <div className="mb-3 flex items-center justify-between gap-3">
                    <h2 className="text-lg font-bold text-[#620b0b]">{g.section}</h2>
                    <button
                      type="button"
                      onClick={() => toggleSection(g.items)}
                      className="rounded-full bg-[#f7f1e8] px-3 py-1 text-xs font-semibold"
                    >
                      {groupDone ? "Untick all" : "Tick all"}
                    </button>
                  </div>
                )}
                <div className="space-y-2">
                  {g.items.map((task) => (
                    <label
                      key={task.id}
                      className={`flex cursor-pointer gap-3 rounded-2xl border p-4 transition ${
                        checked[task.id] ? "border-green-200 bg-green-50" : "border-[#eee6df]"
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={!!checked[task.id]}
                        onChange={(e) => setChecked((prev) => ({ ...prev, [task.id]: e.target.checked }))}
                        className="mt-1 h-6 w-6 shrink-0 accent-[#620b0b]"
                      />
                      <div>
                        <p className={`text-lg leading-snug ${checked[task.id] ? "text-[#6b5a52] line-through" : ""}`}>
                          {task.task_text}
                        </p>
                        {task.help_text && <p className="mt-1 text-sm text-[#6b5a52]">{task.help_text}</p>}
                        {!task.is_required && <p className="mt-1 text-xs text-[#8a7a72]">Optional</p>}
                      </div>
                    </label>
                  ))}
                </div>
              </section>
            );
          })}

        {!locked && (
          <section className="mt-4 rounded-3xl bg-white p-6 shadow-sm">
            <h2 className="text-xl font-bold">
              {sop.sop_type === "closing" ? "Handover for the opening team" : "Notes"}
            </h2>
            <p className="mt-1 text-sm text-[#6b5a52]">
              Anything you write here shows up in Shift notes for the next shift and the manager. Leave it empty if
              everything is fine.
            </p>
            <textarea
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder={
                sop.sop_type === "closing"
                  ? "Low stock / prep needed:\nEquipment issue:\nCleaning issue:\nOther:"
                  : "e.g. sink sensor not working, out of paper towels…"
              }
              className="mt-4 min-h-32 w-full rounded-2xl border border-[#eee6df] bg-[#fffdf9] p-4 outline-none focus:border-[#620b0b]"
            />
          </section>
        )}
      </div>

      {!locked && (
        <div className="fixed bottom-0 left-0 right-0 z-40 border-t border-[#e7ddd1] bg-white p-4 shadow-lg">
          <div className="mx-auto flex max-w-3xl items-center gap-3">
            <div className="text-sm">
              <p className="font-bold">
                {doneCount}/{tasks.length} done
              </p>
              {!allRequiredComplete && <p className="text-[#8a7a72]">{remaining} required left</p>}
            </div>
            <button
              type="button"
              onClick={handleComplete}
              disabled={!allRequiredComplete || saving}
              className="flex-1 rounded-2xl bg-[#620b0b] px-5 py-4 text-lg font-bold text-white disabled:cursor-not-allowed disabled:opacity-40"
            >
              {saving ? "Saving…" : "Finish checklist ✓"}
            </button>
          </div>
        </div>
      )}
    </main>
  );
}
