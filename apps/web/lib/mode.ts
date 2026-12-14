import "server-only";
import { cookies } from "next/headers";

export type Mode = "semplice" | "pro";
/** Interface mode chosen by the user (cookie). Default: Semplice. */
export async function getMode(): Promise<Mode> {
  return (await cookies()).get("fd_mode")?.value === "pro" ? "pro" : "semplice";
}
