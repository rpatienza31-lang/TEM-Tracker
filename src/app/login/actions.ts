"use server";

import { redirect } from "next/navigation";

import { createClient } from "@/lib/supabase/server";

export type LoginState = { status: "idle" | "sent" | "error"; message?: string };
export type PasswordLoginState = { status: "idle" | "error"; message?: string };

export async function signInWithPassword(
  _prev: PasswordLoginState,
  formData: FormData,
): Promise<PasswordLoginState> {
  const email = String(formData.get("email") ?? "").trim();
  const password = String(formData.get("password") ?? "");
  if (!email || !password) {
    return { status: "error", message: "Enter your email and password." };
  }

  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) {
    // A 400 is genuinely wrong credentials — keep that message generic so we
    // don't reveal whether the email exists. Any other error (project paused,
    // network, service down) is infrastructure, so say so instead of blaming
    // the password — a paused Supabase project otherwise looks like a bad login.
    const invalidCreds = error.status === 400 || error.code === "invalid_credentials";
    return {
      status: "error",
      message: invalidCreds
        ? "Incorrect email or password."
        : "Can't reach the sign-in service right now. Try again shortly — and check that the Supabase project is active (not paused).",
    };
  }

  redirect("/");
}

export async function sendMagicLink(_prev: LoginState, formData: FormData): Promise<LoginState> {
  const email = String(formData.get("email") ?? "").trim();
  if (!email) {
    return { status: "error", message: "Enter your email address." };
  }

  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithOtp({
    email,
    options: {
      emailRedirectTo: `${process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000"}/auth/confirm`,
    },
  });

  if (error) {
    return { status: "error", message: error.message };
  }
  return { status: "sent", message: `Check ${email} for a sign-in link.` };
}
