import { redirect } from "next/navigation";

// The second factor was removed (owner decision 18/12/2026): old links land on the home page.
export default function MfaPage() {
  redirect("/");
}
