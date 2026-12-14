"use server";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";

export async function setModeAction(form: FormData) {
  const mode = form.get("mode") === "pro" ? "pro" : "semplice";
  (await cookies()).set("fd_mode", mode, { httpOnly: false, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: 60 * 60 * 24 * 365 });
  const back = String(form.get("back") ?? "/");
  redirect(back.startsWith("/") && !back.startsWith("//") ? back : "/");
}
