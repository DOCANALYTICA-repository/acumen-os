"use server";

import { redirect } from "next/navigation";
import { randomUUID } from "crypto";
import { db } from "@/lib/db";
import { createSession, destroySession, hashPassword, verifyPassword } from "@/lib/auth";
import { getContent, registrationOpen } from "@/lib/content";
import { deleteStoredFile, saveUpload } from "@/lib/files";
import { receiptError, registrationSchema } from "@/lib/registration";
import { checkRateLimit, clientIp } from "@/lib/rate-limit";
import { sendEmailCode, verifyEmailCode } from "@/lib/email-code";

export type FormState = { error?: string; ok?: string } | undefined;

/**
 * Team registration in one go (Bidwave-style): the captain enters both members, a password and the payment receipt.
 * Both members get a User row (for the roster, analytics and certificates) and both log in with their own email and
 * the captain's password. The teammate's screens are view only where a team decision is made (the simulation). The team is active immediately (payment auto-accepted);
 * organisers check receipts in Admin → Teams and can reject one, which locks the team out until it re-uploads.
 */
export async function registerTeam(_: FormState, formData: FormData): Promise<FormState> {
  const content = await getContent();
  if (!registrationOpen(content)) return { error: "Registrations are closed." };
  // Stops scripted sign-ups while leaving room for a whole campus on one shared Wi-Fi (same public IP).
  const perHour = Number(process.env.REGISTER_LIMIT_PER_HOUR) || 20;
  if (!(await checkRateLimit("register", await clientIp(), perHour, 3600)))
    return { error: "Too many registration attempts from this network. Please try again in an hour, or contact the organisers." };

  let members: unknown;
  try {
    members = JSON.parse(String(formData.get("members") ?? "[]"));
  } catch {
    return { error: "Something went wrong with the form. Please refresh and try again." };
  }
  const parsed = registrationSchema.safeParse({
    teamName: formData.get("teamName"),
    members,
    password: formData.get("password"),
    passwordConfirm: formData.get("passwordConfirm"),
    city: formData.get("city") ?? "",
    source: formData.get("source") ?? "",
    transactionId: formData.get("transactionId") ?? "",
    consent: formData.get("consent") === "on",
  });
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const d = parsed.data;
  const receipt = formData.get("receipt");
  const receiptProblem = receiptError(receipt instanceof File ? receipt : null);
  if (receiptProblem) return { error: receiptProblem };

  const emails = d.members.map((m) => m.email);
  const taken = await db.user.findMany({ where: { email: { in: emails } }, select: { email: true } });
  if (taken.length) return { error: `${taken.map((t) => t.email).join(" and ")} ${taken.length > 1 ? "are" : "is"} already registered. Each person can be in one team only. If you just tapped Complete registration, your team may already be in: try logging in.` };
  const names = await db.team.findMany({ select: { name: true } });
  if (names.some((t) => t.name.toLowerCase() === d.teamName.toLowerCase())) return { error: "That team name is taken." };

  const teamId = randomUUID();
  const saved = await saveUpload(receipt as File, `teams/${teamId}/payment`);
  const [captain, mate] = d.members;
  try {
    const passwordHash = await hashPassword(d.password);
    await db.$transaction(async (tx) => {
      const lead = await tx.user.create({
        data: { ...captain, passwordHash, city: d.city || null, source: d.source || null },
      });
      const second = await tx.user.create({ data: { ...mate, passwordHash, city: d.city || null } });
      await tx.team.create({
        data: {
          id: teamId,
          name: d.teamName,
          paymentScreenshot: saved.path,
          transactionId: d.transactionId || null,
          paymentStatus: "PAID",
          members: { create: [{ userId: lead.id, isLead: true }, { userId: second.id }] },
        },
      });
      await tx.auditLog.create({ data: { actorId: lead.id, action: "team.register", detail: `${d.teamName}:${emails.join(",")}` } });
    });
  } catch {
    await deleteStoredFile(saved.path);
    return { error: "Registration failed: the team name or an email was just taken. Please check and try again." };
  }
  redirect(`/register/success?team=${encodeURIComponent(d.teamName)}`);
}

export async function login(_: FormState, formData: FormData): Promise<FormState> {
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  const password = String(formData.get("password") ?? "");
  const user = await db.user.findUnique({ where: { email } });
  if (!user || !(await verifyPassword(password, user.passwordHash))) return { error: "Wrong email or password." };
  await createSession(user.id, user.role);
  redirect(user.role === "ADMIN" ? "/admin" : user.role === "JUDGE" ? "/judge" : "/dashboard");
}

export async function logout() {
  await destroySession();
  redirect("/");
}

// ---------------- Forgot password (email code, same system as staff sign-in) ----------------

export type ResetState = { step: "email" | "code"; email?: string; error?: string; info?: string };

/**
 * A team member who forgot their password gets a 6-digit code by email, then sets a new password for their own
 * login and is signed in. Only the requesting member's password changes. The reply is the same whether or not the
 * email has a team account, so the form can't be used to find out who is registered.
 */
export async function forgotPassword(prev: ResetState, fd: FormData): Promise<ResetState> {
  const intent = String(fd.get("intent") ?? "");
  const email = (intent === "verify" || intent === "resend" ? prev.email ?? "" : String(fd.get("email") ?? "")).trim().toLowerCase();
  if (intent === "back") return { step: "email", email };
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { step: "email", email, error: "Enter the email you registered with." };

  if (intent === "send" || intent === "resend") {
    const step = intent === "resend" ? "code" : "email";
    if (!(await checkRateLimit("reset-code-ip", await clientIp(), 15, 3600)) || !(await checkRateLimit("reset-code", email, 5, 3600)))
      return { step, email, error: "Too many codes requested. Try again in an hour." };
    const user = await db.user.findUnique({ where: { email }, select: { role: true } });
    if (user?.role === "PARTICIPANT") {
      const sent = await sendEmailCode(email, "reset");
      if (!sent.ok) return { step, email, error: sent.error };
    }
    return { step: "code", email, info: intent === "resend" ? "A new code is on its way. Only the newest code works." : undefined };
  }

  if (intent !== "verify") return { step: "email", email };
  const code = String(fd.get("code") ?? "").replace(/\s/g, "");
  const next = String(fd.get("newPassword") ?? "");
  const confirm = String(fd.get("confirmPassword") ?? "");
  if (!/^\d{6}$/.test(code)) return { step: "code", email, error: "Enter the 6-digit code from the email." };
  if (next.length < 8) return { step: "code", email, error: "Your new password must be at least 8 characters." };
  if (next !== confirm) return { step: "code", email, error: "The two new passwords don't match." };
  if (!(await checkRateLimit("reset-verify", email, 10, 900))) return { step: "code", email, error: "Too many attempts. Wait 15 minutes and request a new code." };
  if (!(await verifyEmailCode(email, code, "reset"))) return { step: "code", email, error: "That code is wrong or has expired. Use the newest email, or resend." };

  const user = await db.user.findUnique({ where: { email } });
  if (!user || user.role !== "PARTICIPANT") return { step: "email", email, error: "That code is wrong or has expired." };
  await db.user.update({ where: { id: user.id }, data: { passwordHash: await hashPassword(next) } });
  await db.auditLog.create({ data: { actorId: user.id, action: "user.reset_password", detail: email } });
  await createSession(user.id, user.role);
  redirect("/dashboard?reset=1");
}
