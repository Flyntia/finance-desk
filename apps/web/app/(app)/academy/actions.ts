"use server";
import { redirect } from "next/navigation";
import { academyCards, parseUuid, recordAcademyAnswer, withTenant } from "@finance-desk/db";
import { ACADEMY_KEYS, buildQuestion, nextReview } from "@finance-desk/engine";
import { requireIdentity } from "@/lib/auth";
import { withDb } from "@/lib/db";

/** The correct answer is recomputed on the server from the verified fact: the browser never decides it. */
export async function answerAction(form: FormData) {
  const id = await requireIdentity();
  const factId = parseUuid(form.get("fact"));
  const choice = String(form.get("choice") ?? "");
  if (!factId || !choice) redirect("/academy");
  const outcome = await withDb((db) => withTenant(db, id, async (d) => {
    const cards = await academyCards(d, ACADEMY_KEYS);
    const card = cards.find((c) => c.factId === factId);
    if (!card) return "gone" as const;
    const q = buildQuestion(card, cards, `${id.userId}:${card.answers}`);
    if (!q) return "gone" as const;
    const correct = choice === q.answer;
    const next = nextReview(card.box ?? 0, correct, new Date());
    await recordAcademyAnswer(d, factId, correct, next.box, next.dueAt);
    return correct ? ("ok" as const) : ("ko" as const);
  }));
  redirect(`/academy?esito=${outcome}&f=${factId}&scelta=${encodeURIComponent(choice.slice(0, 80))}`);
}
