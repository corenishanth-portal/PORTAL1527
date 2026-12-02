"use client";

import React, { useMemo, useState } from "react";
import { BookOpen, Calendar, Clock, Compass, MessageSquare, UserPlus, Users } from "lucide-react";
import styles from "@/frontend/components/classhub/ClassHub.module.css";
import SessionAttendancePanel from "@/frontend/components/classhub/SessionAttendancePanel";
import SessionMessagesPanel from "@/frontend/components/classhub/SessionMessagesPanel";
import SessionStudentsPanel from "@/frontend/components/classhub/SessionStudentsPanel";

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

const STATUS_BADGE_MAP: Record<TeacherSessionItem["status"], { cls: string; label: string }> = {
  ONGOING: { cls: styles.badgeOngoing, label: "Ongoing" },
  UPCOMING: { cls: styles.badgeUpcoming, label: "Upcoming" },
  COMPLETED: { cls: styles.badgeCompleted, label: "Completed" },
  UNSCHEDULED: { cls: styles.badgeUnscheduled, label: "Schedule not set" },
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
  sessions: initialSessions,
  currentUserId,
}: {
  sessions: TeacherSessionItem[];
  currentUserId: string;
}) {
  const [sessions, setSessions] = useState<TeacherSessionItem[]>(initialSessions);
  const [groupFilter, setGroupFilter] = useState<"ALL" | "TODAY" | "UPCOMING" | "COMPLETED">("ALL");
  const [activeSessionKey, setActiveSessionKey] = useState<string | null>(
    initialSessions[0] ? `${initialSessions[0].sessionType}:${initialSessions[0].id}` : null
  );
  const [activeTab, setActiveTab] = useState<"ATTENDANCE" | "STUDENTS" | "MESSAGES">("ATTENDANCE");

  const grouped = useMemo(() => {
    const today = sessions.filter((s) => s.isToday || s.status === "ONGOING");
    const upcoming = sessions.filter((s) => !s.isToday && s.status === "UPCOMING");
    const completed = sessions.filter((s) => s.status === "COMPLETED");
    return { today, upcoming, completed };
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
    <div className={styles.page}>
      <div>
        <h1 className={styles.title}>My Sessions (ClassHub)</h1>
        <p className={styles.subtitle}>
          Manage school-hour attendance and messages for Special Classes and Tours/Events assigned to you.
        </p>
      </div>

      <div className={styles.tabStrip}>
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
            className={`${styles.tabBtn} ${groupFilter === tab.id ? styles.tabBtnActive : ""}`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {visibleSessions.length === 0 ? (
        <div className={styles.emptyState}>
          <div style={{ fontSize: "0.9rem", color: "var(--text-muted)" }}>
            No sessions in this group.
          </div>
        </div>
      ) : (
        <div className={styles.teacherGrid}>
          <div style={{ display: "flex", flexDirection: "column", gap: "0.65rem" }}>
            {visibleSessions.map((s) => {
              const key = `${s.sessionType}:${s.id}`;
              const selected = activeSession && `${activeSession.sessionType}:${activeSession.id}` === key;
              const badge = STATUS_BADGE_MAP[s.status];
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => setActiveSessionKey(key)}
                  className={`${styles.sessionCard} ${selected ? styles.selectCardActive : ""}`}
                  style={{ textAlign: "left", cursor: "pointer" }}
                >
                  <div className={styles.cardHeader}>
                    <span style={{ display: "inline-flex", alignItems: "center", gap: "0.35rem", fontSize: "0.74rem", fontWeight: 700, color: "var(--primary)" }}>
                      {s.sessionType === "SPECIAL_CLASS" ? <BookOpen size={14} /> : <Compass size={14} />}
                      {s.sessionType === "SPECIAL_CLASS" ? "Special Class" : "Tour / Event"}
                    </span>
                    <span className={badge.cls}>{badge.label}</span>
                  </div>

                  <div className={styles.cardTitle}>{s.title}</div>

                  <div className={styles.metaList}>
                    <div className={styles.metaItem}>
                      <Clock size={13} />
                      <span>{s.startAt ? `${formatIst(s.startAt)} → ${formatIst(s.endAt)}` : "Schedule not set"}</span>
                    </div>
                    <div className={styles.metaItem}>
                      <Users size={13} />
                      <span>{s.studentCount} enrolled student(s)</span>
                    </div>
                  </div>
                </button>
              );
            })}
          </div>

          {activeSession && (
            <div style={{ display: "flex", flexDirection: "column", gap: "0.9rem", minWidth: 0 }}>
              <div className={styles.panelCard}>
                <div className={styles.headerRow}>
                  <div>
                    <h2 style={{ margin: 0, fontSize: "1.1rem", fontWeight: 700 }}>{activeSession.title}</h2>
                    <div className={styles.metaItem} style={{ marginTop: "0.25rem" }}>
                      <Calendar size={14} />
                      <span>
                        {activeSession.startAt
                          ? `${formatIst(activeSession.startAt)} — ${formatIst(activeSession.endAt)}`
                          : "Schedule not set"}
                      </span>
                    </div>
                  </div>

                  <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
                    <button
                      type="button"
                      onClick={() => setActiveTab("ATTENDANCE")}
                      className={`${styles.tabBtn} ${activeTab === "ATTENDANCE" ? styles.tabBtnActive : ""}`}
                    >
                      <Users size={14} /> Attendance
                    </button>
                    <button
                      type="button"
                      onClick={() => setActiveTab("STUDENTS")}
                      className={`${styles.tabBtn} ${activeTab === "STUDENTS" ? styles.tabBtnActive : ""}`}
                    >
                      <UserPlus size={14} /> Students ({activeSession.studentCount})
                    </button>
                    <button
                      type="button"
                      onClick={() => setActiveTab("MESSAGES")}
                      className={`${styles.tabBtn} ${activeTab === "MESSAGES" ? styles.tabBtnActive : ""}`}
                    >
                      <MessageSquare size={14} /> Messages
                    </button>
                  </div>
                </div>
              </div>

              {activeTab === "ATTENDANCE" ? (
                <SessionAttendancePanel
                  sessionType={activeSession.sessionType}
                  sessionId={activeSession.id}
                  isAdmin={false}
                />
              ) : activeTab === "STUDENTS" ? (
                <SessionStudentsPanel
                  key={`${activeSession.sessionType}:${activeSession.id}`}
                  sessionType={activeSession.sessionType}
                  sessionId={activeSession.id}
                  onStudentsUpdated={(totalEnrolled) => {
                    setSessions((prev) =>
                      prev.map((item) =>
                        item.id === activeSession.id && item.sessionType === activeSession.sessionType
                          ? { ...item, studentCount: totalEnrolled }
                          : item
                      )
                    );
                  }}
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
