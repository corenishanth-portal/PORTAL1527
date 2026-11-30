"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Image as ImageIcon, Loader2, RefreshCw, Send, Trash2, Users, X } from "lucide-react";
import styles from "./ClassHub.module.css";

type SessionMessageItem = {
  id: string;
  audience: "PARENTS" | "TEACHERS" | "BOTH";
  title: string;
  body: string;
  imageKey: string | null;
  createdAt: string;
  sender: { id: string; name: string; role: string };
  reads: Array<{ readAt: string }>;
  _count?: { reads: number };
};

const QUICK_TEMPLATES = [
  {
    label: "Reporting time changed",
    title: "Reporting Time Update",
    body: "Please note that the reporting time for this session has been updated. Kindly arrive 15 minutes early.",
  },
  {
    label: "Bring items",
    title: "Items to Bring",
    body: "Students are requested to bring their ID card, water bottle, and notebook for this session.",
  },
  {
    label: "Session cancelled",
    title: "Session Cancelled / Rescheduled",
    body: "Today's scheduled session has been cancelled. Further updates on the new schedule will be shared shortly.",
  },
];

export default function SessionMessagesPanel({
  sessionType,
  sessionId,
  canSend = false,
  canDelete = false,
  currentUserId,
}: {
  sessionType: "SPECIAL_CLASS" | "TOUR_EVENT";
  sessionId: string;
  canSend?: boolean;
  canDelete?: boolean;
  currentUserId?: string;
}) {
  const [messages, setMessages] = useState<SessionMessageItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [audience, setAudience] = useState<"PARENTS" | "TEACHERS" | "BOTH">("BOTH");
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [imageKey, setImageKey] = useState<string | null>(null);
  const [imagePreview, setImagePreview] = useState<string | null>(null);
  const [uploadingImage, setUploadingImage] = useState(false);
  const [sending, setSending] = useState(false);

  const loadMessages = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      const res = await fetch(
        `/api/classhub/sessions?action=getMessages&sessionType=${sessionType}&sessionId=${encodeURIComponent(sessionId)}`,
        { cache: "no-store" }
      );
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.success) {
        throw new Error(data?.error || "Failed to load messages.");
      }
      setMessages(data.messages || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load messages.");
    } finally {
      setLoading(false);
    }
  }, [sessionType, sessionId]);

  useEffect(() => {
    loadMessages();
  }, [loadMessages]);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      setUploadingImage(true);
      setError(null);
      const presignRes = await fetch("/api/uploads/presign", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fileName: file.name,
          mimeType: file.type || "image/jpeg",
          fileSize: file.size,
          purpose: "session_message",
        }),
      });
      const presignData = await presignRes.json();
      if (!presignRes.ok || !presignData.ok) {
        throw new Error(presignData.error || "Failed to get upload URL.");
      }

      const putRes = await fetch(presignData.uploadUrl, {
        method: "PUT",
        headers: { "Content-Type": file.type || "application/octet-stream" },
        body: file,
      });
      if (!putRes.ok) {
        throw new Error("Failed to upload image to storage.");
      }

      setImageKey(presignData.key);
      setImagePreview(URL.createObjectURL(file));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Image upload failed.");
    } finally {
      setUploadingImage(false);
    }
  };

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !body.trim()) return;
    try {
      setSending(true);
      setError(null);
      const res = await fetch("/api/classhub/sessions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "sendMessage",
          sessionType,
          sessionId,
          audience,
          title: title.trim(),
          body: body.trim(),
          imageKey,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || "Failed to send message.");
      }
      setTitle("");
      setBody("");
      setImageKey(null);
      setImagePreview(null);
      await loadMessages();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to send message.");
    } finally {
      setSending(false);
    }
  };

  const handleDelete = async (messageId: string) => {
    if (!confirm("Delete this message (and any attached image)?")) return;
    try {
      const res = await fetch("/api/classhub/sessions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "deleteMessage",
          sessionType,
          sessionId,
          messageId,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error || "Failed to delete.");
      await loadMessages();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Delete failed.");
    }
  };

  const handleMarkRead = async (messageId: string) => {
    try {
      await fetch("/api/classhub/sessions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "markMessageRead",
          sessionType,
          sessionId,
          messageId,
        }),
      });
      setMessages((prev) =>
        prev.map((m) =>
          m.id === messageId ? { ...m, reads: [{ readAt: new Date().toISOString() }] } : m
        )
      );
    } catch {
      // Ignore
    }
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "0.9rem" }}>
      {error && (
        <div className={styles.alertError} role="alert">
          <span>{error}</span>
          <button type="button" onClick={loadMessages} className={styles.btnSecondary}>
            <RefreshCw size={15} /> Retry
          </button>
        </div>
      )}

      {canSend && (
        <form onSubmit={handleSend} className={styles.panelCard}>
          <div className={styles.headerRow}>
            <strong style={{ fontSize: "0.88rem" }}>Send Session Update (Push + In-App)</strong>
            <select
              value={audience}
              onChange={(e) => setAudience(e.target.value as "PARENTS" | "TEACHERS" | "BOTH")}
              className={styles.select}
              style={{ width: "auto" }}
              aria-label="Message audience"
            >
              <option value="BOTH">Parents &amp; Teachers</option>
              <option value="PARENTS">Parents Only</option>
              <option value="TEACHERS">Assigned Teachers/Staff Only</option>
            </select>
          </div>

          <div style={{ display: "flex", flexWrap: "wrap", gap: "0.4rem" }}>
            {QUICK_TEMPLATES.map((tpl) => (
              <button
                key={tpl.label}
                type="button"
                onClick={() => {
                  setTitle(tpl.title);
                  setBody(tpl.body);
                }}
                className={styles.btnSecondary}
                style={{ minHeight: 36, padding: "0.3rem 0.7rem", fontSize: "0.76rem" }}
              >
                + {tpl.label}
              </button>
            ))}
          </div>

          <input
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Title *"
            required
            className={styles.input}
          />

          <textarea
            value={body}
            onChange={(e) => setBody(e.target.value)}
            placeholder="Write message to parents/teachers..."
            rows={3}
            required
            className={styles.textarea}
          />

          {imagePreview && (
            <div style={{ position: "relative", display: "inline-block", width: "fit-content" }}>
              <img
                src={imagePreview}
                alt="Attachment preview"
                style={{ height: 96, borderRadius: 12, border: "1px solid var(--border-color)", objectFit: "cover" }}
              />
              <button
                type="button"
                onClick={() => {
                  setImageKey(null);
                  setImagePreview(null);
                }}
                className={styles.btnIconDanger}
                style={{ position: "absolute", top: -8, right: -8, minWidth: 30, minHeight: 30 }}
                aria-label="Remove image"
              >
                <X size={14} />
              </button>
            </div>
          )}

          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.5rem" }}>
            <label className={styles.btnSecondary}>
              {uploadingImage ? <Loader2 size={15} /> : <ImageIcon size={15} />}
              <span>{uploadingImage ? "Uploading..." : "Attach Image"}</span>
              <input type="file" accept="image/*" onChange={handleFileChange} style={{ display: "none" }} />
            </label>

            <button
              type="submit"
              disabled={sending || uploadingImage}
              className={styles.btnPrimary}
            >
              {sending ? <Loader2 size={15} /> : <Send size={15} />}
              Send Message
            </button>
          </div>
        </form>
      )}

      {loading ? (
        <div className={styles.skeletonCard} />
      ) : messages.length === 0 ? (
        <div className={styles.emptyState}>
          <div style={{ fontSize: "0.86rem", color: "var(--text-muted)" }}>
            No session messages yet.
          </div>
        </div>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: "0.75rem" }}>
          {messages.map((m) => {
            const isRead = m.reads && m.reads.length > 0;
            const allowDelete = canDelete || (currentUserId && m.sender.id === currentUserId);
            return (
              <div
                key={m.id}
                onClick={() => !isRead && handleMarkRead(m.id)}
                className={styles.panelCard}
              >
                <div className={styles.cardHeader}>
                  <div>
                    <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "0.45rem" }}>
                      <strong style={{ fontSize: "0.94rem" }}>{m.title}</strong>
                      <span className={styles.badgeUpcoming}>
                        <Users size={11} /> {m.audience}
                      </span>
                      {!isRead && !canSend && <span className={styles.badgeUnscheduled}>New</span>}
                    </div>
                    <div style={{ fontSize: "0.75rem", color: "var(--text-muted)", marginTop: "0.2rem" }}>
                      {m.sender.name} • {new Date(m.createdAt).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })}
                      {typeof m._count?.reads === "number" && ` • ${m._count.reads} read`}
                    </div>
                  </div>

                  {allowDelete && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleDelete(m.id);
                      }}
                      className={styles.btnIconDanger}
                      aria-label="Delete message"
                    >
                      <Trash2 size={15} />
                    </button>
                  )}
                </div>

                <p style={{ margin: 0, fontSize: "0.85rem", color: "var(--text-secondary)", whiteSpace: "pre-wrap" }}>
                  {m.body}
                </p>

                {m.imageKey && (
                  <a
                    href={`/api/uploads/stream?key=${encodeURIComponent(m.imageKey)}`}
                    target="_blank"
                    rel="noreferrer"
                  >
                    <img
                      src={`/api/uploads/stream?key=${encodeURIComponent(m.imageKey)}`}
                      alt={m.title}
                      style={{ maxHeight: 220, borderRadius: 12, border: "1px solid var(--border-color)", objectFit: "cover" }}
                    />
                  </a>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
