// Products and services on the official Banca Generali Private site (checked 14/12/2026) that the legacy archive did not
// cover. Texts written for Finance Desk from the public pages; the official page is monitored by the automatic sync.
import type { LegacyImport } from "./legacy.ts";

const SITE = "https://www.bancageneraliprivate.it";
interface Entry { key: string; name: string; category: string; page: string; content: Record<string, unknown> }

export const OFFICIAL_RANGE: Entry[] = [
  { key: "multibrand", name: "Soluzioni Multibrand (fondi di case terze)", category: "Fondi e Sicav", page: "/prodotti/soluzioni-multibrand", content: {
    tag: "Oltre 5.000 fondi e Sicav di più di 50 case di gestione, oltre a quelli del gruppo.",
    serve: "Scegliere fondi e Sicav di case internazionali e italiane (es. BlackRock, Amundi, Pictet, JP Morgan) quando serve uno specialista che la gamma del gruppo non copre.",
    chi: "Clienti che vogliono un gestore specifico o un'asset class particolare; utile anche per i PAC su case terze.",
    come: ["Si sceglie il comparto e la classe con il consulente", "Si consegna il KID del comparto", "Versamento unico o PAC (vedi la scheda PAC su fondi e Sicav per minimi e diritti fissi)"],
    rischi: ["Il valore delle quote oscilla: si può ricevere meno di quanto investito.", "Costi diversi per ogni casa e classe: si leggono nel KID."],
    dom: [{ q: "Perché non comprate solo i vostri fondi?", a: "Non è così: la piattaforma multibrand dà accesso a oltre 5.000 fondi di più di 50 case. Si usa la gamma del gruppo quando è competitiva e una casa terza quando serve uno specialista." }] } },
  { key: "carte", name: "Carte Nexi e American Express", category: "Conti e pagamenti", page: "/prodotti/carte", content: {
    tag: "Carte di debito, credito e prepagate collegate ai conti BG.",
    serve: "Pagare in negozio e online, prelevare e gestire le spese con carte Nexi (debito, credito, prepagata) o American Express.",
    chi: "Tutti i titolari di un conto Banca Generali.",
    costi: [["Nexi Debit", "Gratuita con BG Più e BG Top"], ["Credito Nexi con BG Più", "Classic 20 €, Prestige 70 €, Excellence 120 € l'anno; prepagata 15 € una tantum"], ["Credito Nexi con BG Top", "Classic 20 €, Prestige 70 €, Excellence 90 €, Black 230 €; primo anno gratuito"], ["American Express", "Condizioni sul foglio informativo della carta"]],
    rischi: ["Usare il credito oltre le proprie possibilità; proteggere PIN e codici (assistenza carte sul sito ufficiale)."] } },
  { key: "contobase", name: "Conto di base", category: "Conti e pagamenti", page: "/prodotti/conto-corrente", content: {
    tag: "Conto a operatività limitata previsto dalla legge per l'inclusione finanziaria.",
    serve: "Garantire i servizi bancari essenziali (versamenti, prelievi, bonifici, carta di debito) a chi ne ha diritto, secondo il decreto MEF n. 70/2018.",
    chi: "Consumatori legalmente soggiornanti nell'Unione Europea, in particolare con redditi bassi o pensionati con pensione bassa.",
    rischi: ["Operatività limitata: niente investimenti né servizi evoluti."] } },
  { key: "financialadvisory", name: "Financial Advisory", category: "Wealth Advisory", page: "/consulenza/financial-advisory", content: {
    tag: "Il team di advisory che affianca il consulente sul portafoglio finanziario.",
    serve: "Costruire e aggiornare portafogli personalizzati con asset allocation strategica e tattica, usando tutta l'offerta di gestito, amministrato e assicurativo.",
    chi: "Clienti con patrimoni importanti che vogliono un'analisi puntuale delle singole posizioni.",
    come: ["Analisi del portafoglio e del profilo di rischio", "Proposta di asset allocation", "Monitoraggio nel tempo con il consulente"] } },
  { key: "familyprotection", name: "Family Protection & Planning", category: "Wealth Advisory", page: "/consulenza/family-protection-and-planning", content: {
    tag: "Pianificazione del passaggio generazionale con professionisti legali e fiscali.",
    serve: "Analizzare situazione familiare e patrimoniale, prevenire liti e costi, organizzare la successione e proteggere i soggetti deboli (figli minori, persone fragili).",
    chi: "Famiglie, imprenditori e professionisti con patrimoni o situazioni familiari complesse.",
    come: ["Analisi della famiglia e del patrimonio", "Consulenza legale e fiscale con partner specializzati", "Strumenti: testamento, polizze con beneficiari, fiduciaria (Generfid), trust dove serve"],
    dom: [{ q: "Ho due figli e una casa: cosa succede se mi capita qualcosa?", a: "Senza testamento si applicano le quote di legge e i beni restano in comunione tra gli eredi. Con il team Family Protection si verifica chi eredita cosa e con quali tasse, e si valutano testamento, polizze con beneficiari nominati e altri strumenti." }] } },
  { key: "realestate", name: "Real Estate Advisory", category: "Wealth Advisory", page: "/consulenza/real-estate-advisory", content: {
    tag: "Valutare, valorizzare, vendere o affittare gli immobili con partner del settore.",
    serve: "Gestire il patrimonio immobiliare (residenziale, commerciale, ricettivo): valutazioni e perizie, servizi tecnici e catastali, compravendita, locazione, leasing immobiliare.",
    chi: "Clienti con immobili da valorizzare, vendere o riorganizzare, anche in vista della successione." } },
  { key: "corporate", name: "Corporate Advisory (con Intermonte)", category: "Impresa, credito, estero", page: "/consulenza/corporate-advisory", content: {
    tag: "Servizi per l'impresa del cliente: finanza straordinaria, capitali, crescita.",
    serve: "Affiancare l'imprenditore in operazioni straordinarie (M&A), accesso ai mercati dei capitali (equity e debito), finanza agevolata, credito e percorsi ESG, anche tramite Intermonte.",
    chi: "Imprenditori e professionisti clienti, in ogni fase della vita dell'azienda.",
    fatti: [["PMI2Change", "Iniziativa di Banca Generali per le PMI quotate italiane, con Intermonte e Investlinx"]] } },
  { key: "generfid", name: "Generfid (fiduciaria)", category: "Wealth Advisory", page: "/consulenza/corporate-advisory", content: {
    tag: "La società fiduciaria del gruppo Banca Generali.",
    serve: "Intestare in modo fiduciario partecipazioni e attività finanziarie, con riservatezza e servizi su misura; può svolgere il ruolo di sostituto d'imposta (utile per attività estere e polizze estere, evitando il quadro RW).",
    chi: "Clienti che vogliono riservatezza o semplificare gli adempimenti fiscali." } },
  { key: "conio", name: "BG Conio (Bitcoin)", category: "Amministrato e mercati", page: "/innovazione/bg-conio", content: {
    tag: "Comprare e vendere Bitcoin dall'app Banca Generali.",
    serve: "Compravendita di Bitcoin in autonomia, dal conto corrente tramite l'app, senza piattaforme esterne; wallet multifirma a 3 chiavi con una chiave di recupero custodita dalla banca.",
    chi: "Clienti che vogliono una piccola esposizione a Bitcoin in un ambiente integrato e protetto.",
    rischi: ["Bitcoin è molto volatile: si può perdere gran parte del valore.", "Operatività autonoma del cliente: non è un servizio di consulenza."] } },
  { key: "dwm", name: "Digital Wealth Management e Digital Collaboration", category: "Wealth Advisory", page: "/innovazione/digital-wealth-management", content: {
    tag: "Gli strumenti digitali della consulenza: analisi del patrimonio e firma delle proposte da app.",
    serve: "Con BG Personal Advisory il consulente vede tutto il patrimonio (finanziario, immobiliare, artistico, aziendale), controlla rischio e diversificazione e produce report; con Digital Collaboration il cliente consulta e conferma le proposte da app e home banking, 24 ore su 24.",
    chi: "Tutti i clienti con app e home banking attivi." } },
  { key: "esg", name: "Offerta ESG (sostenibilità)", category: "Fondi e Sicav", page: "/sostenibilità/offerta-esg", content: {
    tag: "Prodotti con caratteristiche ambientali, sociali e di governance (art. 8 e 9 SFDR).",
    serve: "Rispondere alle preferenze di sostenibilità del cliente (raccolte nel questionario MiFID) con linee di gestione, fondi e polizze ESG.",
    chi: "Clienti che indicano preferenze di sostenibilità.",
    fatti: [["Esempi in gamma", "BG Solution Composite ESG 20/50/70, LUX IM con filtri ESG, BG Oltre (fondi People, Planet, Digital Transformation)"], ["Impegni del gruppo", "Adesione ai Principles for Responsible Investment (UN PRI) e al Global Compact ONU"]] } },
];

// BG Vita products present on bgvita.it but missing from the legacy archive (text from the official product pages,
// read 17/12/2026). Their KIDs and official documents are then found and attached by the KID search.
const BGVITA = "https://www.bgvita.it";
export const BGVITA_RANGE: Entry[] = [
  { key: "custody-futuro-plus-2024", name: "BG Custody Futuro Plus 2024", category: "Assicurativo d'investimento", page: "/prodotti/linea-investimento/bg-custody-futuro-plus-2024", content: {
    tag: "Polizza tradizionale a vita intera e premio unico sulla Gestione Separata Futuro Plus.",
    serve: "Investire il patrimonio nella Gestione Separata Futuro Plus, con capitale che si rivaluta ogni anno (la rivalutazione annua può essere negativa) e le tutele dei contratti assicurativi.",
    chi: "Clienti che cercano stabilità e vogliono lasciare un capitale ai beneficiari.",
    fatti: [["Premio", "Unico, senza versamenti aggiuntivi"], ["Durata", "Vita intera"],
      ["In caso di decesso", "Capitale non inferiore a quello iniziale (riproporzionato per eventuali riscatti parziali); possibile pagamento ai beneficiari in rate annuali per 5-20 anni se contraente e assicurato coincidono"],
      ["Riscatto", "Totale o parziale dopo 12 mesi; nessuna garanzia di capitale o rendimento minimo in caso di riscatto"],
      ["Compagnia", "Alleanza Assicurazioni S.p.A."]] } },
  { key: "previdenza-attiva", name: "BG Previdenza Attiva (chiuso a nuove adesioni)", category: "Previdenza", page: "/prodotti/linea-previdenza-complementare/bg-previdenza-attiva-chiuso-a-nuove-adesioni", content: {
    tag: "Piano individuale pensionistico assicurativo (PIP), chiuso a nuove adesioni.",
    serve: "Gestire le posizioni dei clienti che hanno già aderito: prestazioni, riscatti, anticipazioni e le nuove prestazioni alternative alla rendita (Legge di Bilancio 2026).",
    chi: "Solo chi ha già aderito: non si possono fare nuove adesioni (per i nuovi clienti c'è BG Previdenza Attiva Premium).",
    fatti: [["Albo COVIP", "n. 5016"], ["Vigilanza", "COVIP"], ["Compagnia", "Alleanza Assicurazioni S.p.A."],
      ["Nuove prestazioni alternative alla rendita", "Rendita a durata definita e prelievi liberi dal 1/7/2026; erogazione frazionata del montante dal 31/10/2026"]] } },
];

export function officialRangeImport(): LegacyImport {
  return {
    categories: {},
    products: [
      ...OFFICIAL_RANGE.map((e) => ({ key: `bgp-${e.key}`, name: e.name, category: e.category, content: { ...e.content, link: `${SITE}${e.page}` } })),
      ...BGVITA_RANGE.map((e) => ({ key: `bgvita-${e.key}`, name: e.name, category: e.category, content: { ...e.content, link: `${BGVITA}${e.page}` } })),
    ],
    others: [],
  };
}
export const officialPages = () => [...new Set([...OFFICIAL_RANGE.map((e) => `${SITE}${encodeURI(e.page)}`), ...BGVITA_RANGE.map((e) => `${BGVITA}${e.page}`)])];
