"use server";

import { prisma } from "@/backend/db/prisma";
import { revalidatePath } from "next/cache";
import bcrypt from "bcryptjs";
import { requireSessionRole } from "@/backend/auth/session-helper";

export async function updateProfile(formData: FormData) {
  const auth = await requireSessionRole(["TEACHER", "ADMIN"]);
  if (!auth.ok) return { error: auth.error };

  const requestedUserId = formData.get("userId") as string;
  const userId = auth.user.role === "ADMIN" && requestedUserId ? requestedUserId : auth.user.id;
  const name = formData.get("name") as string;
  const phone = formData.get("phone") as string;
  const qualification = formData.get("qualification") as string;
  const password = formData.get("password") as string;

  try {
    const updateData: { name: string; password?: string } = { name };
    if (password && password.trim().length > 0) {
      updateData.password = await bcrypt.hash(password.trim(), 10);
    }

    await prisma.user.update({
      where: { id: userId },
      data: updateData
    });

    const teacher = await prisma.teacher.findUnique({
      where: { userId }
    });

    if (teacher) {
      await prisma.teacher.update({
        where: { id: teacher.id },
        data: {
          phone,
          qualification
        }
      });
    }

    revalidatePath("/dashboard/teacher/settings");
    return { success: true };
  } catch (error: unknown) {
    if (error instanceof Error) {
      return { success: false, error: error.message };
    }
    return { success: false, error: "Failed to update profile." };
  }
}
