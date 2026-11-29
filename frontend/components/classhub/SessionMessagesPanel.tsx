"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Image as ImageIcon, Loader2, Send, Trash2, Users, X } from "lucide-react";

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
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || "Failed to load messages.");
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
    <div className="space-y-4">
      {error && (
        <div className="rounded-xl border border-[var(--danger)]/30 bg-[var(--danger-bg)] px-4 py-2.5 text-xs text-[var(--danger)]">
          {error}
        </div>
      )}

      {canSend && (
        <form
          onSubmit={handleSend}
          className="rounded-2xl border border-[var(--border-color)] bg-[var(--card-bg)] p-4 space-y-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-bold text-[var(--text-primary)]">
              Send Session Update (Push + In-App)
            </span>
            <select
              value={audience}
              onChange={(e) => setAudience(e.target.value as "PARENTS" | "TEACHERS" | "BOTH")}
              className="rounded-xl border border-[var(--input-border)] bg-[var(--input-bg)] px-3 py-1.5 text-xs text-[var(--text-primary)]"
              aria-label="Message audience"
            >
              <option value="BOTH">Parents &amp; Teachers</option>
              <option value="PARENTS">Parents Only</option>
              <option value="TEACHERS">Assigned Teachers/Staff Only</option>
            </select>
          </div>

          {/* Quick Templates */}
          <div className="flex flex-wrap gap-1.5">
            {QUICK_TEMPLATES.map((tpl) => (
              <button
                key={tpl.label}
                type="button"
                onClick={() => {
                  setTitle(tpl.title);
                  setBody(tpl.body);
                }}
                className="rounded-full border border-[var(--border-color)] bg-[var(--background)] px-2.5 py-1 text-[11px] font-medium text-[var(--text-secondary)] hover:border-[var(--primary)] hover:text-[var(--primary)]"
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
            className="w-full rounded-xl border border-[var(--input-border)] bg-[var(--input-bg)] px-3.5 py-2 text-sm text-[var(--text-primary)]"
          />

          <textarea
            value={body}
            onChange={(e) => setBody(e.target.value)}
            placeholder="Write message to parents/teachers..."
            rows={3}
            required
            className="w-full rounded-xl border border-[var(--input-border)] bg-[var(--input-bg)] px-3.5 py-2 text-sm text-[var(--text-primary)]"
          />

          {imagePreview && (
            <div className="relative inline-block">
              <img
                src={imagePreview}
                alt="Attachment preview"
                className="h-24 w-auto rounded-xl border border-[var(--border-color)] object-cover"
              />
              <button
                type="button"
                onClick={() => {
                  setImageKey(null);
                  setImagePreview(null);
                }}
                className="absolute -top-2 -right-2 rounded-full bg-[var(--danger)] text-white p-1"
                aria-label="Remove image"
              >
                <X className="w-3 h-3" />
              </button>
            </div>
          )}

          <div className="flex items-center justify-between gap-2">
            <label className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-color)] bg-[var(--background)] px-3 py-2 text-xs font-semibold text-[var(--text-primary)] cursor-pointer">
              {uploadingImage ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <ImageIcon className="w-3.5 h-3.5" />
              )}
              {uploadingImage ? "Uploading..." : "Attach Image"}
              <input
                type="file"
                accept="image/*"
                onChange={handleFileChange}
                className="hidden"
              />
            </label>

            <button
              type="submit"
              disabled={sending || uploadingImage}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--primary)] hover:bg-[var(--primary-hover)] disabled:opacity-60 text-white px-4 py-2 text-xs font-semibold"
            >
              {sending ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
              Send Message
            </button>
          </div>
        </form>
      )}

      {/* Message Thread */}
      {loading ? (
        <div className="py-8 flex items-center justify-center gap-2 text-xs text-[var(--text-secondary)]">
          <Loader2 className="w-4 h-4 animate-spin" /> Loading messages...
        </div>
      ) : messages.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-[var(--border-color)] bg-[var(--card-bg)] py-8 text-center text-xs text-[var(--text-muted)]">
          No session messages yet.
        </div>
      ) : (
        <div className="space-y-3">
          {messages.map((m) => {
            const isRead = m.reads && m.reads.length > 0;
            const allowDelete = canDelete || (currentUserId && m.sender.id === currentUserId);
            return (
              <div
                key={m.id}
                onClick={() => !isRead && handleMarkRead(m.id)}
                className="rounded-2xl border border-[var(--border-color)] bg-[var(--card-bg)] p-4 space-y-2"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h4 className="text-sm font-bold text-[var(--text-primary)]">{m.title}</h4>
                      <span className="inline-flex items-center gap-1 rounded-full bg-[var(--primary-bg)] text-[var(--primary)] px-2 py-0.5 text-[10px] font-semibold">
                        <Users className="w-2.5 h-2.5" />
                        {m.audience}
                      </span>
                      {!isRead && !canSend && (
                        <span className="rounded-full bg-[var(--warning-bg)] text-[var(--warning)] px-2 py-0.5 text-[10px] font-semibold">
                          New
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-[var(--text-muted)] mt-0.5">
                      {m.sender.name} • {new Date(m.createdAt).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })}
                      {typeof m._count?.reads === "number" && ` • ${m._count.reads} read`}
                    </p>
                  </div>

                  {allowDelete && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleDelete(m.id);
                      }}
                      className="text-[var(--danger)] hover:opacity-80 p-1"
                      aria-label="Delete message"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>

                <p className="text-xs text-[var(--text-secondary)] whitespace-pre-wrap">{m.body}</p>

                {m.imageKey && (
                  <div className="pt-1">
                    <a
                      href={`/api/uploads/stream?key=${encodeURIComponent(m.imageKey)}`}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-block"
                    >
                      <img
                        src={`/api/uploads/stream?key=${encodeURIComponent(m.imageKey)}`}
                        alt={m.title}
                        className="max-h-56 rounded-xl border border-[var(--border-color)] object-cover"
                      />
                    </a>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
