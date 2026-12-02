import { NextResponse } from "next/server";
import { getServerSession } from "next-auth/next";
import { z } from "zod";
import { getAuthOptions } from "@/backend/auth/authOptions";
import { prisma } from "@/backend/db/prisma";
import { withDbRetry } from "@/lib/db";
import {
  AddSessionStudentsSchema,
  addStudentsToSession,
  canManageSession,
  deleteSessionMessage,
  getSessionAttendanceReport,
  getSessionRosterOptions,
  listSessionMessagesForUser,
  MarkAttendanceInputSchema,
  markSessionAttendance,
  sendSessionMessage,
  SendSessionMessageSchema,
  type SessionType,
} from "@/lib/sessions/sessionService";
import { invalidateClassHubCaches } from "@/lib/sessions/hubQueryCache";

export const dynamic = "force-dynamic";
export const maxDuration = 15;

const SessionTypeSchema = z.enum(["SPECIAL_CLASS", "TOUR_EVENT"]);

export async function GET(req: Request) {
  try {
    const session = await getServerSession(getAuthOptions());
    if (!session?.user?.id) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
    }

    const { searchParams } = new URL(req.url);
    const action = searchParams.get("action")?.trim() || "";
    const sessionTypeParsed = SessionTypeSchema.safeParse(searchParams.get("sessionType"));
    const sessionId = searchParams.get("sessionId")?.trim() || "";

    if (!sessionTypeParsed.success || !sessionId) {
      return NextResponse.json(
        { success: false, error: "Valid sessionType and sessionId are required." },
        { status: 400 }
      );
    }
    const sessionType: SessionType = sessionTypeParsed.data;

    if (action === "getAttendance") {
      const perm = await canManageSession(session.user.id, session.user.role, sessionType, sessionId);
      if (!perm.allowed) {
        return NextResponse.json({ success: false, error: "Forbidden" }, { status: 403 });
      }
      const report = await getSessionAttendanceReport(sessionType, sessionId);
      if (!report) {
        return NextResponse.json({ success: false, error: "Session not found." }, { status: 404 });
      }
      return NextResponse.json({ success: true, report, isAdmin: perm.isAdmin });
    }

    if (action === "getMessages") {
      const res = await listSessionMessagesForUser({
        sessionType,
        sessionId,
        userId: session.user.id,
        role: session.user.role,
      });
      if (!res.ok) {
        return NextResponse.json({ success: false, error: res.error }, { status: res.status });
      }
      return NextResponse.json({ success: true, messages: res.messages });
    }

    if (action === "getRosterOptions") {
      const classId = searchParams.get("classId")?.trim() || "";
      const res = await getSessionRosterOptions({
        sessionType,
        sessionId,
        actorId: session.user.id,
        actorRole: session.user.role,
        classId: classId || undefined,
      });
      if (!res.ok) {
        return NextResponse.json({ success: false, error: res.error }, { status: res.status });
      }
      return NextResponse.json({
        success: true,
        classes: res.classes,
        totalActiveStudents: res.totalActiveStudents,
        classStudents: res.classStudents,
        enrolledStudents: res.enrolledStudents,
      });
    }

    return NextResponse.json({ success: false, error: "Unsupported action." }, { status: 400 });
  } catch (err) {
    console.error("[GET /api/classhub/sessions]", err instanceof Error ? err.message : String(err));
    return NextResponse.json({ success: false, error: "Internal server error" }, { status: 500 });
  }
}

export async function POST(req: Request) {
  try {
    const session = await getServerSession(getAuthOptions());
    if (!session?.user?.id) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
    }

    const body = await req.json().catch(() => null);
    const action = body?.action;
    const sessionTypeParsed = SessionTypeSchema.safeParse(body?.sessionType);
    const sessionId = typeof body?.sessionId === "string" ? body.sessionId.trim() : "";

    if (!sessionTypeParsed.success || !sessionId) {
      return NextResponse.json(
        { success: false, error: "Valid sessionType and sessionId are required." },
        { status: 400 }
      );
    }
    const sessionType: SessionType = sessionTypeParsed.data;

    if (action === "markAttendance") {
      const parsed = MarkAttendanceInputSchema.safeParse(body);
      if (!parsed.success) {
        return NextResponse.json(
          { success: false, error: parsed.error.issues[0]?.message || "Invalid attendance payload." },
          { status: 400 }
        );
      }
      const res = await markSessionAttendance({
        sessionType,
        sessionId,
        actorId: session.user.id,
        actorRole: session.user.role,
        input: parsed.data,
      });
      if (!res.ok) {
        return NextResponse.json({ success: false, error: res.error }, { status: res.status });
      }
      invalidateClassHubCaches();
      return NextResponse.json({ success: true, ...res });
    }

    if (action === "sendMessage") {
      const parsed = SendSessionMessageSchema.safeParse(body);
      if (!parsed.success) {
        return NextResponse.json(
          { success: false, error: parsed.error.issues[0]?.message || "Invalid message payload." },
          { status: 400 }
        );
      }
      const res = await sendSessionMessage({
        sessionType,
        sessionId,
        senderId: session.user.id,
        senderRole: session.user.role,
        input: parsed.data,
      });
      if (!res.ok) {
        return NextResponse.json({ success: false, error: res.error }, { status: res.status });
      }
      invalidateClassHubCaches();
      return NextResponse.json(
        { success: true, message: res.message, recipientCount: res.recipientCount },
        { status: 202 }
      );
    }

    if (action === "addStudents") {
      const parsed = AddSessionStudentsSchema.safeParse(body);
      if (!parsed.success) {
        return NextResponse.json(
          { success: false, error: parsed.error.issues[0]?.message || "Invalid student payload." },
          { status: 400 }
        );
      }
      const res = await addStudentsToSession({
        sessionType,
        sessionId,
        actorId: session.user.id,
        actorRole: session.user.role,
        input: parsed.data,
      });
      if (!res.ok) {
        return NextResponse.json({ success: false, error: res.error }, { status: res.status });
      }
      invalidateClassHubCaches();
      return NextResponse.json({
        success: true,
        addedCount: res.addedCount,
        totalEnrolled: res.totalEnrolled,
      });
    }

    if (action === "deleteMessage") {
      const messageId = typeof body?.messageId === "string" ? body.messageId.trim() : "";
      if (!messageId) {
        return NextResponse.json({ success: false, error: "messageId is required." }, { status: 400 });
      }
      const res = await deleteSessionMessage({
        sessionType,
        sessionId,
        messageId,
        actorId: session.user.id,
        actorRole: session.user.role,
      });
      if (!res.ok) {
        return NextResponse.json({ success: false, error: res.error }, { status: res.status });
      }
      invalidateClassHubCaches();
      return NextResponse.json({ success: true });
    }

    if (action === "markMessageRead") {
      const messageId = typeof body?.messageId === "string" ? body.messageId.trim() : "";
      if (!messageId) {
        return NextResponse.json({ success: false, error: "messageId is required." }, { status: 400 });
      }
      await withDbRetry(() =>
        prisma.sessionMessageRead.upsert({
          where: { messageId_userId: { messageId, userId: session.user.id } },
          update: { readAt: new Date() },
          create: { messageId, userId: session.user.id },
        })
      );
      return NextResponse.json({ success: true });
    }

    return NextResponse.json({ success: false, error: "Unsupported action." }, { status: 400 });
  } catch (err) {
    console.error("[POST /api/classhub/sessions]", err instanceof Error ? err.message : String(err));
    return NextResponse.json({ success: false, error: "Internal server error" }, { status: 500 });
  }
}
