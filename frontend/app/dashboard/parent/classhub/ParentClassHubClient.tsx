"use client";

import React, { useState } from "react";
import { Award, BookOpen, Calendar, Compass, MapPin, MessageSquare, X } from "lucide-react";
import styles from "@/frontend/components/classhub/ClassHub.module.css";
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
    <div className={styles.page}>
      <div>
        <h1 className={styles.title}>ClassHub</h1>
        <p className={styles.subtitle}>
          Your child&apos;s special classes, grades, tours &amp; events, and session announcements.
        </p>
      </div>

      {openMessageSession && (
        <div className={styles.panelCard} style={{ borderColor: "var(--primary)" }}>
          <div className={styles.cardHeader}>
            <h2 style={{ margin: 0, fontSize: "1rem", fontWeight: 700, display: "flex", alignItems: "center", gap: "0.45rem" }}>
              <MessageSquare size={17} color="var(--primary)" />
              Messages: {openMessageSession.title}
            </h2>
            <button
              type="button"
              onClick={() => setOpenMessageSession(null)}
              className={styles.btnIcon}
              aria-label="Close messages"
            >
              <X size={16} />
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
      <section style={{ display: "flex", flexDirection: "column", gap: "0.85rem" }}>
        <div style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
          <BookOpen size={20} color="var(--primary)" />
          <h2 style={{ margin: 0, fontSize: "1.1rem", fontWeight: 700 }}>
            Special Classes ({enrollments.length})
          </h2>
        </div>

        {enrollments.length === 0 ? (
          <div className={styles.emptyState}>
            <div style={{ fontSize: "0.88rem", color: "var(--text-muted)" }}>
              No special class enrollments found for your child.
            </div>
          </div>
        ) : (
          <div className={styles.cardsGrid}>
            {enrollments.map((en) => (
              <div key={en.enrollmentId} className={styles.sessionCard}>
                <div>
                  <div className={styles.cardHeader}>
                    <div>
                      <h3 className={styles.cardTitle}>{en.name}</h3>
                      <div style={{ fontSize: "0.78rem", color: "var(--text-secondary)", marginTop: "0.2rem" }}>
                        Student: {en.studentName} ({en.className})
                      </div>
                    </div>
                    {en.grade && (
                      <span className={styles.badgeOngoing}>
                        <Award size={12} /> Grade: {en.grade}
                      </span>
                    )}
                  </div>

                  <div className={styles.metaList}>
                    <div className={styles.metaItem}>
                      <Calendar size={14} />
                      <span>
                        {en.startAt ? `${formatIst(en.startAt)} → ${formatIst(en.endAt)}` : "Schedule not set"}
                      </span>
                    </div>
                  </div>

                  {en.description && <p className={styles.cardDesc}>{en.description}</p>}

                  {en.remarks && (
                    <div style={{ marginTop: "0.6rem", fontSize: "0.8rem", padding: "0.5rem 0.7rem", borderRadius: 10, background: "var(--background)", border: "1px solid var(--border-color)" }}>
                      <strong>Remarks:</strong> {en.remarks}
                    </div>
                  )}
                </div>

                <div className={styles.cardFooter}>
                  <div className={styles.avatarRow} style={{ marginTop: 0 }}>
                    {en.staffNames.length > 0 ? (
                      en.staffNames.map((n) => (
                        <span key={n} className={styles.avatarChip}>
                          {n}
                        </span>
                      ))
                    ) : (
                      <span style={{ fontSize: "0.78rem", color: "var(--text-muted)" }}>Staff: TBA</span>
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
                    className={styles.btnSecondary}
                  >
                    <MessageSquare size={14} /> Messages
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Tours & Events */}
      <section style={{ display: "flex", flexDirection: "column", gap: "0.85rem" }}>
        <div style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
          <Compass size={20} color="#8b5cf6" />
          <h2 style={{ margin: 0, fontSize: "1.1rem", fontWeight: 700 }}>
            Tours &amp; Events ({participations.length})
          </h2>
        </div>

        {participations.length === 0 ? (
          <div className={styles.emptyState}>
            <div style={{ fontSize: "0.88rem", color: "var(--text-muted)" }}>
              No tours or events found for your child.
            </div>
          </div>
        ) : (
          <div className={styles.cardsGrid}>
            {participations.map((p) => (
              <div key={p.participantId} className={styles.sessionCard}>
                <div>
                  <div className={styles.cardHeader}>
                    <div>
                      <span className={styles.badgeUpcoming} style={{ marginBottom: "0.3rem" }}>
                        {p.type}
                      </span>
                      <h3 className={styles.cardTitle}>{p.title}</h3>
                      <div style={{ fontSize: "0.78rem", color: "var(--text-secondary)", marginTop: "0.2rem" }}>
                        Student: {p.studentName} ({p.className})
                      </div>
                    </div>
                    <span
                      className={
                        p.participationStatus === "CONFIRMED"
                          ? styles.badgeOngoing
                          : p.participationStatus === "PENDING"
                            ? styles.badgeUnscheduled
                            : styles.badgeCompleted
                      }
                    >
                      {p.participationStatus}
                    </span>
                  </div>

                  <div className={styles.metaList}>
                    {p.location && (
                      <div className={styles.metaItem}>
                        <MapPin size={14} /> <span>{p.location}</span>
                      </div>
                    )}
                    <div className={styles.metaItem}>
                      <Calendar size={14} />
                      <span>
                        {p.startAt
                          ? `${formatIst(p.startAt)} → ${formatIst(p.endAt)}`
                          : p.eventDate
                            ? new Date(p.eventDate).toLocaleDateString("en-IN")
                            : "Schedule not set"}
                      </span>
                    </div>
                  </div>

                  {p.description && <p className={styles.cardDesc}>{p.description}</p>}

                  {p.notes && (
                    <div style={{ marginTop: "0.6rem", fontSize: "0.8rem", padding: "0.5rem 0.7rem", borderRadius: 10, background: "var(--background)", border: "1px solid var(--border-color)" }}>
                      <strong>Notes:</strong> {p.notes}
                    </div>
                  )}
                </div>

                <div className={styles.cardFooter}>
                  <div className={styles.avatarRow} style={{ marginTop: 0 }}>
                    {p.staffNames.length > 0 ? (
                      p.staffNames.map((n) => (
                        <span key={n} className={styles.avatarChip}>
                          {n}
                        </span>
                      ))
                    ) : (
                      <span style={{ fontSize: "0.78rem", color: "var(--text-muted)" }}>Staff: TBA</span>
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
                    className={styles.btnSecondary}
                  >
                    <MessageSquare size={14} /> Messages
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
