import Link from "next/link";
import { legacyByKind, withTenant } from "@finance-desk/db";
import { LegacyContent } from "@/components/LegacyContent";
import { requireIdentity } from "@/lib/auth";
import { withDb } from "@/lib/db";

const KINDS: Record<string, string> = { bank_area: "Banca", pac_house: "Case PAC", pac_asset: "Asset PAC", source: "Fonti", product: "Prodotti" };

export default async function KnowledgePage({ searchParams }: { searchParams: Promise<{ k?: string; q?: string }> }) {
  const id = await requireIdentity();
  const sp = await searchParams;
  const kind = sp.k && KINDS[sp.k] ? sp.k : "bank_area";
  const q = (sp.q ?? "").trim().toLowerCase();
  const items = (await withDb((db) => withTenant(db, id, (d) => legacyByKind(d, kind), { readOnly: true })))
    .filter((x) => !q || JSON.stringify(x.content).toLowerCase().includes(q) || x.title.toLowerCase().includes(q));
  return (
    <main>
      <section className="hero compact">
        <p className="eyebrow">CONOSCENZE</p>
        <h1>Archivio BG PRODOTTI</h1>
        <p>Contenuti importati dalla vecchia app, così come erano: non verificati, solo per uso interno, da non citare come fonte con i clienti.</p>
      </section>
      <nav className="row" aria-label="Sezioni">
        {Object.entries(KINDS).map(([k, l]) => <Link key={k} href={`/conoscenze?k=${k}`} className={k === kind ? "ghost active" : "ghost"}>{l}</Link>)}
      </nav>
      <form className="row"><input type="hidden" name="k" value={kind} /><input name="q" defaultValue={sp.q ?? ""} placeholder="Cerca…" /><button className="ghost" type="submit">Cerca</button></form>
      {items.length === 0 ? <p className="muted">Nessun contenuto. Importa con <code>npm run import:bg -- &lt;percorso di kb.js&gt;</code>.</p> : null}
      {items.map((x) => (
        <details key={x.key} className="card"><summary><b>{x.title}</b></summary><LegacyContent content={x.content} /></details>
      ))}
    </main>
  );
}
