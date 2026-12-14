import { requireIdentity } from "@/lib/auth";
import { withDb } from "@/lib/db";
import { getMode } from "@/lib/mode";
import { withTenant } from "@finance-desk/db";
import { setModeAction } from "../mode-action";
import { SearchShortcut } from "@/components/SearchShortcut";

const ROLE_LABEL = { owner: "Titolare", admin: "Amministratore", advisor: "Consulente", analyst: "Analista", viewer: "Sola lettura" } as const;

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const id = await requireIdentity();
  const mode = await getMode();
  const who = await withDb((db) =>
    withTenant(db, id, async (d) => {
      const u = await d.query<{ display_name: string }>("SELECT display_name FROM users WHERE id = app_current_user_id()");
      const o = await d.query<{ name: string }>("SELECT name FROM organizations WHERE id = app_current_org_id()");
      return { name: u.rows[0]?.display_name ?? "", org: o.rows[0]?.name ?? "" };
    }, { readOnly: true }),
  );
  const admin = id.role === "owner" || id.role === "admin";
  const links = mode === "semplice"
    ? [["/", "🔎 Cerca"], ["/pianifica", "💬 Pianifica con l'AI"], ["/prodotti", "📦 Prodotti"], ["/simulatori", "🧮 Simulatori"], ["/clienti", "👥 Clienti"], ["/calendario", "📅 Agenda"], ["/novita", "🔔 Novità"]]
    : [["/", "Home"], ["/pianifica", "Pianifica (AI)"], ["/prodotti", "Prodotti"], ["/simulatori", "Simulatori"], ["/conoscenze", "Conoscenze"], ["/novita", "Novità"], ["/clienti", "Clienti"], ["/calendario", "Calendario"],
       ["/consulenze", "Consulenze"], ["/opportunita", "Opportunità"], ["/academy", "Academy"], ["/modelli", "Messaggi"], ["/assistente", "Assistente"],
       ...(admin ? [["/team", "Team"], ["/studio", "Studio"]] : [])];
  return (
    <div className={`shell mode-${mode}`}>
      <header className="topbar">
        <a className="brand" href="/">
          <div className="mark" aria-hidden="true">FD</div>
          <div><b>FINANCE DESK</b><small>{who.org.toUpperCase()}</small></div>
        </a>
        {mode === "pro" ? (
          <form action="/cerca" className="topsearch" role="search">
            <input name="q" placeholder="Cerca tutto…  ( / )" aria-label="Cerca in tutta l'app" id="topsearch" />
          </form>
        ) : null}
        <div className="user">
          <span>{who.name} · {ROLE_LABEL[id.role]}</span>
          <form action={setModeAction}>
            <input type="hidden" name="mode" value={mode === "pro" ? "semplice" : "pro"} />
            <button className="ghost" type="submit">{mode === "pro" ? "Passa a Semplice" : "Passa a Pro"}</button>
          </form>
          <form action="/logout" method="post"><button className="ghost" type="submit">Esci</button></form>
        </div>
      </header>
      <nav className="nav" aria-label="Principale">{links.map(([h, l]) => <a key={h} href={h}>{l}</a>)}</nav>
      {mode === "pro" ? <SearchShortcut /> : null}
      {children}
    </div>
  );
}
