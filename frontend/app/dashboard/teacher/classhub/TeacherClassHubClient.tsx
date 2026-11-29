"use client";

import React, { useMemo, useState } from "react";
import { Calendar, Clock, Compass, BookOpen, MessageSquare, Users } from "lucide-react";
import SessionAttendancePanel from "@/frontend/components/classhub/SessionAttendancePanel";
import SessionMessagesPanel from "@/frontend/components/classhub/SessionMessagesPanel";

export type TeacherSessionItem = {
  sessionType: "SPECIAL_CLASS" | "TOUR_EVENT";
  id: string;
  title: string;
  subtitle?: string | null;
  location?: string | null;
  startAt: string | null;
  endAt: string | null;
  status: "UPCOMING" | "ONGOING" | "COMPLETED" | "UNSCHEDULED";
  isToday: boolean;
  studentCount: number;
  staffNames: string[];
};

function formatIst(iso: string | null) {
  if (!iso) return "Schedule not set";
  return new Date(iso).toLocaleString("en-IN", {
    timeZone: "Asia/Kolkata",
    dateStyle: "medium",
    timeStyle: "short",
  });
}

export default function TeacherClassHubClient({
  sessions,
  currentUserId,
}: {
  sessions: TeacherSessionItem[];
  currentUserId: string;
}) {
  const [groupFilter, setGroupFilter] = useState<"ALL" | "TODAY" | "UPCOMING" | "COMPLETED">("ALL");
  const [activeSessionKey, setActiveSessionKey] = useState<string | null>(
    sessions[0] ? `${sessions[0].sessionType}:${sessions[0].id}` : null
  );
  const [activeTab, setActiveTab] = useState<"ATTENDANCE" | "MESSAGES">("ATTENDANCE");

  const grouped = useMemo(() => {
    const today = sessions.filter((s) => s.isToday || s.status === "ONGOING");
    const upcoming = sessions.filter((s) => !s.isToday && s.status === "UPCOMING");
    const completed = sessions.filter((s) => s.status === "COMPLETED");
    const unscheduled = sessions.filter((s) => s.status === "UNSCHEDULED");
    return { today, upcoming, completed, unscheduled };
  }, [sessions]);

  const visibleSessions = useMemo(() => {
    if (groupFilter === "TODAY") return grouped.today;
    if (groupFilter === "UPCOMING") return grouped.upcoming;
    if (groupFilter === "COMPLETED") return grouped.completed;
    return sessions;
  }, [groupFilter, grouped, sessions]);

  const activeSession = useMemo(
    () =>
      sessions.find((s) => `${s.sessionType}:${s.id}` === activeSessionKey) ||
      visibleSessions[0] ||
      null,
    [sessions, activeSessionKey, visibleSessions]
  );

  return (
    <div className="max-w-6xl mx-auto px-4 py-6 space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-[var(--text-primary)]">My Sessions (ClassHub)</h1>
        <p className="text-sm text-[var(--text-secondary)] mt-1">
          Manage school-hour attendance and messages for Special Classes and Tours/Events assigned to you.
        </p>
      </div>

      {/* Group Tabs */}
      <div className="flex flex-wrap gap-2">
        {(
          [
            { id: "ALL", label: `All (${sessions.length})` },
            { id: "TODAY", label: `Today / Ongoing (${grouped.today.length})` },
            { id: "UPCOMING", label: `Upcoming (${grouped.upcoming.length})` },
            { id: "COMPLETED", label: `Completed (${grouped.completed.length})` },
          ] as const
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setGroupFilter(tab.id)}
            className={`px-3.5 py-2 rounded-xl text-xs font-semibold border transition ${
              groupFilter === tab.id
                ? "bg-[var(--primary)] text-white border-[var(--primary)]"
                : "bg-[var(--card-bg)] text-[var(--text-secondary)] border-[var(--border-color)]"
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {visibleSessions.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-[var(--border-color)] bg-[var(--card-bg)] py-10 text-center text-sm text-[var(--text-muted)]">
          No sessions in this group.
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Left: Session List */}
          <div className="lg:col-span-4 space-y-2.5">
            {visibleSessions.map((s) => {
              const key = `${s.sessionType}:${s.id}`;
              const selected = activeSession && `${activeSession.sessionType}:${activeSession.id}` === key;
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => setActiveSessionKey(key)}
                  className={`w-full text-left rounded-2xl border p-4 transition space-y-2 ${
                    selected
                      ? "border-[var(--primary)] bg-[var(--primary-bg)]"
                      : "border-[var(--border-color)] bg-[var(--card-bg)] hover:border-[var(--primary)]/50"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--primary)]">
                      {s.sessionType === "SPECIAL_CLASS" ? (
                        <BookOpen className="w-3.5 h-3.5" />
                      ) : (
                        <Compass className="w-3.5 h-3.5" />
                      )}
                      {s.sessionType === "SPECIAL_CLASS" ? "Special Class" : "Tour / Event"}
                    </span>
                    <span
                      className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                        s.status === "ONGOING"
                          ? "bg-[var(--success-bg)] text-[var(--success)]"
                          : s.status === "UPCOMING"
                            ? "bg-[var(--primary-bg)] text-[var(--primary)]"
                            : s.status === "COMPLETED"
                              ? "bg-[var(--background)] text-[var(--text-muted)]"
                              : "bg-[var(--warning-bg)] text-[var(--warning)]"
                      }`}
                    >
                      {s.status === "UNSCHEDULED" ? "Schedule not set" : s.status}
                    </span>
                  </div>

                  <div className="text-sm font-bold text-[var(--text-primary)]">{s.title}</div>

                  <div className="text-[11px] text-[var(--text-secondary)] space-y-0.5">
                    <div className="flex items-center gap-1">
                      <Clock className="w-3 h-3" />
                      {s.startAt ? `${formatIst(s.startAt)} → ${formatIst(s.endAt)}` : "Schedule not set"}
                    </div>
                    <div className="flex items-center gap-1">
                      <Users className="w-3 h-3" />
                      {s.studentCount} enrolled student(s)
                    </div>
                  </div>
                </button>
              );
            })}
          </div>

          {/* Right: Active Session Workspace */}
          {activeSession && (
            <div className="lg:col-span-8 space-y-4">
              <div className="rounded-2xl border border-[var(--border-color)] bg-[var(--card-bg)] p-4 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-lg font-bold text-[var(--text-primary)]">
                    {activeSession.title}
                  </h2>
                  <p className="text-xs text-[var(--text-secondary)] flex items-center gap-1.5 mt-0.5">
                    <Calendar className="w-3.5 h-3.5" />
                    {activeSession.startAt
                      ? `${formatIst(activeSession.startAt)} — ${formatIst(activeSession.endAt)}`
                      : "Schedule not set"}
                  </p>
                </div>

                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setActiveTab("ATTENDANCE")}
                    className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold border ${
                      activeTab === "ATTENDANCE"
                        ? "bg-[var(--primary)] text-white border-[var(--primary)]"
                        : "bg-[var(--background)] text-[var(--text-secondary)] border-[var(--border-color)]"
                    }`}
                  >
                    <Users className="w-3.5 h-3.5" /> Attendance
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveTab("MESSAGES")}
                    className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold border ${
                      activeTab === "MESSAGES"
                        ? "bg-[var(--primary)] text-white border-[var(--primary)]"
                        : "bg-[var(--background)] text-[var(--text-secondary)] border-[var(--border-color)]"
                    }`}
                  >
                    <MessageSquare className="w-3.5 h-3.5" /> Messages
                  </button>
                </div>
              </div>

              {activeTab === "ATTENDANCE" ? (
                <SessionAttendancePanel
                  sessionType={activeSession.sessionType}
                  sessionId={activeSession.id}
                  isAdmin={false}
                />
              ) : (
                <SessionMessagesPanel
                  sessionType={activeSession.sessionType}
                  sessionId={activeSession.id}
                  canSend={true}
                  canDelete={false}
                  currentUserId={currentUserId}
                />
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
