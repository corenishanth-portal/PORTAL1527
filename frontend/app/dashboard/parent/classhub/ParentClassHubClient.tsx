"use client";

import React, { useState } from "react";
import { Award, BookOpen, Calendar, Compass, MapPin, MessageSquare } from "lucide-react";
import SessionMessagesPanel from "@/frontend/components/classhub/SessionMessagesPanel";

export type ParentSpecialClassItem = {
  enrollmentId: string;
  specialClassId: string;
  name: string;
  description: string | null;
  studentName: string;
  className: string;
  grade: string | null;
  remarks: string | null;
  staffNames: string[];
  startAt: string | null;
  endAt: string | null;
  status: string;
};

export type ParentTourEventItem = {
  participantId: string;
  tourEventId: string;
  title: string;
  type: string;
  location: string | null;
  eventDate: string | null;
  description: string | null;
  studentName: string;
  className: string;
  participationStatus: string;
  notes: string | null;
  staffNames: string[];
  startAt: string | null;
  endAt: string | null;
  status: string;
};

function formatIst(iso: string | null) {
  if (!iso) return "Schedule not set";
  return new Date(iso).toLocaleString("en-IN", {
    timeZone: "Asia/Kolkata",
    dateStyle: "medium",
    timeStyle: "short",
  });
}

export default function ParentClassHubClient({
  enrollments,
  participations,
  initialSessionId,
}: {
  enrollments: ParentSpecialClassItem[];
  participations: ParentTourEventItem[];
  initialSessionId?: string;
}) {
  const [openMessageSession, setOpenMessageSession] = useState<{
    sessionType: "SPECIAL_CLASS" | "TOUR_EVENT";
    sessionId: string;
    title: string;
  } | null>(() => {
    if (initialSessionId) {
      const sc = enrollments.find((e) => e.specialClassId === initialSessionId);
      if (sc) return { sessionType: "SPECIAL_CLASS", sessionId: sc.specialClassId, title: sc.name };
      const te = participations.find((p) => p.tourEventId === initialSessionId);
      if (te) return { sessionType: "TOUR_EVENT", sessionId: te.tourEventId, title: te.title };
    }
    return null;
  });

  return (
    <div className="max-w-5xl mx-auto px-4 py-6 space-y-8">
      <div>
        <h1 className="text-2xl font-bold text-[var(--text-primary)]">ClassHub</h1>
        <p className="text-sm text-[var(--text-secondary)] mt-1">
          Your child&apos;s special classes, grades, tours &amp; events, and session announcements.
        </p>
      </div>

      {/* Session Messages Drawer/Panel */}
      {openMessageSession && (
        <div className="rounded-2xl border border-[var(--primary)]/40 bg-[var(--card-bg)] p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-bold text-[var(--text-primary)] flex items-center gap-2">
              <MessageSquare className="w-4 h-4 text-[var(--primary)]" />
              Messages: {openMessageSession.title}
            </h2>
            <button
              type="button"
              onClick={() => setOpenMessageSession(null)}
              className="text-xs font-semibold text-[var(--text-secondary)] hover:underline"
            >
              Close
            </button>
          </div>
          <SessionMessagesPanel
            sessionType={openMessageSession.sessionType}
            sessionId={openMessageSession.sessionId}
            canSend={false}
            canDelete={false}
          />
        </div>
      )}

      {/* Special Classes */}
      <section className="space-y-4">
        <div className="flex items-center gap-2">
          <BookOpen className="w-5 h-5 text-[var(--primary)]" />
          <h2 className="text-lg font-bold text-[var(--text-primary)]">
            Special Classes ({enrollments.length})
          </h2>
        </div>

        {enrollments.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-[var(--border-color)] bg-[var(--card-bg)] py-8 text-center text-sm text-[var(--text-muted)]">
            No special class enrollments found for your child.
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {enrollments.map((en) => (
              <div
                key={en.enrollmentId}
                className="rounded-2xl border border-[var(--border-color)] bg-[var(--card-bg)] shadow-sm p-5 space-y-3"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h3 className="text-base font-bold text-[var(--text-primary)]">{en.name}</h3>
                    <p className="text-xs text-[var(--text-secondary)] mt-0.5">
                      Student: {en.studentName} ({en.className})
                    </p>
                  </div>
                  {en.grade && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-[var(--success-bg)] text-[var(--success)] px-3 py-1 text-xs font-bold">
                      <Award className="w-3.5 h-3.5" />
                      Grade: {en.grade}
                    </span>
                  )}
                </div>

                <div className="text-xs text-[var(--text-secondary)] flex items-center gap-1.5">
                  <Calendar className="w-3.5 h-3.5" />
                  {en.startAt ? `${formatIst(en.startAt)} → ${formatIst(en.endAt)}` : "Schedule not set"}
                </div>

                {en.description && (
                  <p className="text-sm text-[var(--text-secondary)]">{en.description}</p>
                )}

                {en.remarks && (
                  <p className="text-xs text-[var(--text-secondary)] bg-[var(--background)] rounded-lg px-3 py-2 border border-[var(--border-color)]">
                    <span className="font-semibold">Remarks:</span> {en.remarks}
                  </p>
                )}

                <div className="flex items-center justify-between gap-2 pt-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-xs font-medium text-[var(--text-muted)]">Staff:</span>
                    {en.staffNames.length > 0 ? (
                      en.staffNames.map((n) => (
                        <span
                          key={n}
                          className="inline-flex items-center rounded-full bg-[var(--primary-bg)] text-[var(--primary)] px-2.5 py-0.5 text-xs font-medium"
                        >
                          {n}
                        </span>
                      ))
                    ) : (
                      <span className="text-xs text-[var(--text-muted)]">TBA</span>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() =>
                      setOpenMessageSession({
                        sessionType: "SPECIAL_CLASS",
                        sessionId: en.specialClassId,
                        title: en.name,
                      })
                    }
                    className="inline-flex items-center gap-1 rounded-xl border border-[var(--primary)]/40 bg-[var(--primary-bg)] text-[var(--primary)] px-3 py-1.5 text-xs font-semibold shrink-0"
                  >
                    <MessageSquare className="w-3.5 h-3.5" /> Messages
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Tours & Events */}
      <section className="space-y-4">
        <div className="flex items-center gap-2">
          <Compass className="w-5 h-5 text-purple-500" />
          <h2 className="text-lg font-bold text-[var(--text-primary)]">
            Tours &amp; Events ({participations.length})
          </h2>
        </div>

        {participations.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-[var(--border-color)] bg-[var(--card-bg)] py-8 text-center text-sm text-[var(--text-muted)]">
            No tours or events found for your child.
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {participations.map((p) => (
              <div
                key={p.participantId}
                className="rounded-2xl border border-[var(--border-color)] bg-[var(--card-bg)] shadow-sm p-5 space-y-3"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="inline-flex items-center rounded-full bg-[var(--primary-bg)] text-[var(--primary)] px-2.5 py-0.5 text-[11px] font-semibold">
                        {p.type}
                      </span>
                      <h3 className="text-base font-bold text-[var(--text-primary)]">{p.title}</h3>
                    </div>
                    <p className="text-xs text-[var(--text-secondary)] mt-1">
                      Student: {p.studentName} ({p.className})
                    </p>
                  </div>
                  <span
                    className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                      p.participationStatus === "CONFIRMED"
                        ? "bg-[var(--success-bg)] text-[var(--success)]"
                        : p.participationStatus === "PENDING"
                          ? "bg-[var(--warning-bg)] text-[var(--warning)]"
                          : "bg-[var(--danger-bg)] text-[var(--danger)]"
                    }`}
                  >
                    {p.participationStatus}
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-4 text-xs text-[var(--text-secondary)]">
                  {p.location && (
                    <span className="inline-flex items-center gap-1">
                      <MapPin className="w-3.5 h-3.5" /> {p.location}
                    </span>
                  )}
                  <span className="inline-flex items-center gap-1">
                    <Calendar className="w-3.5 h-3.5" />
                    {p.startAt
                      ? `${formatIst(p.startAt)} → ${formatIst(p.endAt)}`
                      : p.eventDate
                        ? new Date(p.eventDate).toLocaleDateString("en-IN")
                        : "Schedule not set"}
                  </span>
                </div>

                {p.description && (
                  <p className="text-sm text-[var(--text-secondary)]">{p.description}</p>
                )}

                {p.notes && (
                  <p className="text-xs text-[var(--text-secondary)] bg-[var(--background)] rounded-lg px-3 py-2 border border-[var(--border-color)]">
                    <span className="font-semibold">Notes:</span> {p.notes}
                  </p>
                )}

                <div className="flex items-center justify-between gap-2 pt-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-xs font-medium text-[var(--text-muted)]">Staff:</span>
                    {p.staffNames.length > 0 ? (
                      p.staffNames.map((n) => (
                        <span
                          key={n}
                          className="inline-flex items-center rounded-full bg-[var(--primary-bg)] text-[var(--primary)] px-2.5 py-0.5 text-xs font-medium"
                        >
                          {n}
                        </span>
                      ))
                    ) : (
                      <span className="text-xs text-[var(--text-muted)]">TBA</span>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() =>
                      setOpenMessageSession({
                        sessionType: "TOUR_EVENT",
                        sessionId: p.tourEventId,
                        title: p.title,
                      })
                    }
                    className="inline-flex items-center gap-1 rounded-xl border border-[var(--primary)]/40 bg-[var(--primary-bg)] text-[var(--primary)] px-3 py-1.5 text-xs font-semibold shrink-0"
                  >
                    <MessageSquare className="w-3.5 h-3.5" /> Messages
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
