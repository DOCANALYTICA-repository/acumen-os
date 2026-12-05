"use client";

import Link from "next/link";
import { useActionState } from "react";
import { forgotPassword, login, type FormState, type ResetState } from "@/app/actions/auth";
import { Alert, Field, cls } from "@/components/ui";
import { SubmitButton } from "@/components/submit-button";

export function LoginForm() {
  const [state, action] = useActionState<FormState, FormData>(login, undefined);
  return (
    <form action={action} className="space-y-4">
      {state?.error && <Alert tone="red">{state.error}</Alert>}
      <Field label="Email">
        <input name="email" type="email" required autoComplete="email" className={cls.input} />
      </Field>
      <Field label="Password">
        <input name="password" type="password" required autoComplete="current-password" className={cls.input} />
      </Field>
      <p className="-mt-2 text-right text-sm"><Link href="/login?as=reset" className={cls.ghost}>Forgot password?</Link></p>
      <SubmitButton pendingText="Logging in…" className="w-full">Log in</SubmitButton>
      <p className="text-center text-sm text-muted">
        New to Acumen? <Link href="/register" className={cls.ghost}>Register</Link>
      </p>
    </form>
  );
}

const SPAM_NOTE = "The code can take a minute to arrive. Check spam or promotions if you don't see it.";

/** Forgot password: email, then the 6-digit code plus a new password, same email-code system as staff sign-in. */
export function ForgotPasswordForm() {
  const [state, action] = useActionState<ResetState, FormData>(forgotPassword, { step: "email" });

  if (state.step === "code")
    return (
      <form action={action} className="space-y-4">
        <Alert tone="blue">
          If <strong className="break-all">{state.email}</strong> belongs to a team account, we&apos;ve emailed it a reset code. {SPAM_NOTE}
        </Alert>
        {state.info && <Alert tone="green">{state.info}</Alert>}
        {state.error && <Alert tone="red">{state.error}</Alert>}
        <Field label="Code from the email">
          <input
            name="code"
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={6}
            placeholder="••••••"
            autoFocus
            className={`${cls.input} text-center text-xl tracking-[0.4em] tabular-nums`}
          />
        </Field>
        <Alert tone="amber">
          Now choose a <strong>new password</strong> and remember it: you&apos;ll log in with it from now on. It changes only your own login; your teammate keeps theirs.
        </Alert>
        <Field label="New password" hint="At least 8 characters">
          <input name="newPassword" type="password" required minLength={8} autoComplete="new-password" className={cls.input} />
        </Field>
        <Field label="Confirm new password">
          <input name="confirmPassword" type="password" required minLength={8} autoComplete="new-password" className={cls.input} />
        </Field>
        <SubmitButton name="intent" value="verify" pendingText="Saving…" className="w-full">Set new password and log in</SubmitButton>
        <div className="flex items-center justify-between text-sm">
          <button type="submit" name="intent" value="back" formNoValidate className={cls.ghost}>Use a different email</button>
          <button type="submit" name="intent" value="resend" formNoValidate className="font-medium text-muted hover:text-ink hover:underline">Resend code</button>
        </div>
      </form>
    );

  return (
    <form action={action} className="space-y-4">
      {state.error && <Alert tone="red">{state.error}</Alert>}
      <Field label="Your email" hint="The email you registered with. We email you a code to set a new password.">
        <input name="email" type="email" required autoComplete="email" defaultValue={state.email} className={cls.input} />
      </Field>
      <SubmitButton name="intent" value="send" pendingText="Sending code…" className="w-full">Email me a code</SubmitButton>
      <p className="text-center text-xs text-muted">{SPAM_NOTE}</p>
      <p className="text-center text-sm"><Link href="/login" className={cls.ghost}>Back to log in</Link></p>
    </form>
  );
}
