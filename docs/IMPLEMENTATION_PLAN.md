# Finance Desk — Piano di implementazione

Versione 1.5 · 14/12/2026 · stato: **M0-M8 completate più versioni 1.3-1.5** (vedi `docs/TEST_REPORT.md` e `CHANGELOG.md`). Prossima fase: roadmap 2.0 (sezione 8).

Questo documento unisce tre fonti:
1. lo starter **Finance Desk v0.3** (schema DB, migrazioni, brief);
2. l'app esistente **BG PRODOTTI** (PWA privata, codice ricostruito da Supabase in `bg-prodotti/`, verificato con MD5 parte per parte);
3. il **MASTER_BUILD_BRIEF_IT.md**.

> Riservatezza: `bg-prodotti/kb.js` deriva in parte da documenti riservati. Non va copiato
> nel nuovo repository, pubblicato, citato come fonte né usato come seed. In questo piano se ne
> descrive solo la struttura.

---

## 1. Inventario

### 1.1 Starter v0.3 (≈1.100 righe, quasi tutto specifica)
| Parte | Stato reale |
|---|---|
| `db/schema.sql` + migrazioni 0002, 0003 | Base multi-tenant buona: organizzazioni, ruoli, clienti, prodotti, documenti, fatti con provenienza, AI log, CRM, opportunità. Mai applicata a un database. |
| `apps/api` (FastAPI) | Un solo endpoint reale: PAC a rata costante. Nessun test. |
| `apps/web` (Next.js) | Una pagina statica con tessere che non portano da nessuna parte. |
| Auth, upload, AI, PDF, test | Assenti. |

### 1.2 BG PRODOTTI (≈610 KB: `app.js` 245 KB, `kb.js` 302 KB, `style.css` 58 KB)
PWA monoutente su Vercel + Supabase (Auth email/password, tabelle `palestra_state`,
`palestra_diario`, `palestra_assets`). Funziona offline con `localStorage` e sincronizza.

| Sezione | Cosa fa |
|---|---|
| Oggi | Dashboard personale: serie giornaliera, ripassi in scadenza, statistiche. |
| Quiz / Banca | Flashcard a ripetizione spaziata (intervalli 0-1-3-7-14-30 giorni) e banca domande per categoria. |
| Schede | 99 schede prodotto: a cosa serve, per chi, costi, come si attiva, rischi, esempio, "panoramica da presentare". |
| Cliente | Simulatore di domande per tipologia di cliente (pensionato, giovane, famiglia…), checklist e salvataggio nel diario. |
| Racconto | Diario delle risposte e composizione di un testo di presentazione. |
| Età / Pianificatore | Proposta per età e importo, candidati per tipo di prodotto con regole di ammissibilità (età, importo minimo), costi di esempio, proiezioni. |
| Simulatore PAC | 23 case prodotto, 6 frequenze, costi rata per rata, promozioni con scadenza, scenari dai rendimenti 2016-2025, confronto e classifica. |
| Consulenza guidata | Conversazione cliente → patrimonio → esigenze (12 bisogni, 7 categorie cliente) → proposta "a cassetti" (piramide a 6 livelli), mutuo/casa, flussi mensili, regole, PDF per il cliente. |
| PDF proposta | html2canvas + jsPDF da CDN, copertina da Unsplash, condivisione con `navigator.share`. |
| Prova AI | WebLLM (Qwen 1.5B/3B) in locale sul telefono via WebGPU: nessun dato esce dal dispositivo. |

---

## 2. Mappa: funzioni esistenti → moduli del brief

Legenda: **Porta** = si conserva la logica e la si rifà su basi solide · **Potenzia** = si conserva e si estende · **Nuovo** = non esiste oggi.

| Modulo brief | Da BG PRODOTTI | Azione |
|---|---|---|
| 1 Dashboard | Oggi (personale, solo ripassi) | **Potenzia**: attività, scadenze, compleanni, documenti da verificare, opportunità, ricerca universale. |
| 2 Team & Identity | Login monoutente | **Nuovo**: account individuali, MFA, 5 ruoli, assegnazione clienti, revoca sessioni. |
| 3 Product Intelligence | 99 schede in un file JS statico | **Potenzia**: catalogo in database, un fatto = una riga con fonte, pagina, versione e stato di verifica. Le schede diventano una *vista* dei fatti verificati. |
| 4 Document Vault | Assente (solo link alle fonti) | **Nuovo**: upload KID/PDF/XLSX, SHA-256, versioni, estrazione testo per pagina. |
| 5 Radar fonti | Assente | **Nuovo**, dopo che il caricamento manuale dei KID è stabile. |
| 6 AI Assistant | Prova WebLLM sul telefono | **Nuovo** gateway con citazioni; la modalità locale resta un'opzione per dati sensibili. |
| 7 CRM | Consulenza salva clienti in `localStorage` | **Nuovo** in database, con preferenze, consensi e storico. |
| 8 Smart Opportunities | Regole di ammissibilità del Pianificatore (età, importo, tipo) | **Porta** le regole come *filtri di pre-compatibilità*, mai come adeguatezza. |
| 9 WhatsApp Desk | Assente | **Nuovo**: click-to-chat con testo precompilato, invio manuale. |
| 10 Simulazioni | Pianificatore, PAC, Consulenza (motore scenari) | **Porta** in un motore puro, testato con casi noti, con formula, input e ipotesi visibili. È il patrimonio più prezioso dell'app. |
| 11 Portfolio Analyzer | Assente | **Nuovo**. |
| 12 PDF Studio | PDF proposta da screenshot HTML | **Potenzia**: PDF generati lato server, testo vero (selezionabile), template versionati, fonti e disclaimer. |
| 13 Calendario | Assente | **Nuovo**. |
| (extra) Formazione | Quiz, Banca, Cliente, Racconto | **Porta** come modulo "Academy" per il team: è una funzione distintiva che il brief non prevede ma vale la pena tenere. |

---

## 3. Lacune e rischi trovati

### 3.1 Nell'app BG PRODOTTI
1. **Brand e identità**: logo, colori e nome richiamano Banca Generali; il brief chiede un brand neutro senza identità BG non autorizzata.
2. **Dati personali nel codice**: nome, telefono, email aziendale e numero OCF del consulente sono scritti nel sorgente (`CS_ADV`). Nel nuovo prodotto diventano il profilo dell'utente.
3. **Dati clienti in `localStorage`**: la Consulenza salva nome e patrimonio del cliente sul dispositivo, senza cifratura né controllo di accesso.
4. **Contenuti riservati**: parte di `kb.js` deriva da documenti riservati. Il nuovo catalogo dovrà ripartire da documenti ufficiali pubblici (KID, fogli informativi) caricati e verificati.
5. **Ipotesi finanziarie fisse nel codice**: rendimenti attesi per asset class, inflazione 2%, rendimento dei titoli di Stato da un'asta specifica, costi "di esempio". Vanno spostati in un registro delle ipotesi, con data, fonte e responsabile.
6. **Architettura a strati**: le parti 10-16 di `app.js` ridefiniscono funzioni delle parti precedenti. Si porta la *versione finale effettiva* di ogni funzione, non il codice così com'è.
7. **Dipendenze da CDN** (jsPDF, html2canvas, WebLLM, Google Fonts, Unsplash) caricate a runtime senza integrità verificata.
8. **Nessun test automatico** del motore di calcolo.
9. `sync.js` contiene ancora `doSignUp`: oggi la registrazione è chiusa lato Supabase, ma il codice morto va rimosso.

### 3.2 Nello starter v0.3 — ✅ punti 1-6 corretti in M0 (`0004_access_hardening.sql`), punto 7 nelle milestone successive
1. **Manca l'assegnazione consulente-cliente**: le RLS isolano per organizzazione, ma un advisor vedrebbe tutti i clienti dell'organizzazione. Serve `client_assignments` + policy.
2. **`memberships` sotto RLS per organizzazione**: per sapere a quale organizzazione appartiene l'utente bisogna già conoscerla. Serve una funzione `SECURITY DEFINER` che risolve l'appartenenza dall'identità autenticata.
3. **`products` senza RLS** e `product_facts`/`ingestion_jobs` con `WITH CHECK` che impedisce di scrivere fatti globali: va chiarito il modello catalogo condiviso o catalogo per organizzazione (decisione D-05).
4. **Audit non append-only**: `audit_events` ammette UPDATE e DELETE. Servono revoca dei privilegi e un trigger che li blocchi.
5. **Nessun permesso per azione**: le policy distinguono il tenant ma non il ruolo (un viewer può scrivere).
6. **Compleanno**: il giorno 31 è accettato per ogni mese (manca la validazione mese/giorno).
7. **Nessuna tabella per ipotesi di calcolo, report generati e sessioni**.

### 3.3 Ambiente di sviluppo — ✅ risolto: Node 26.15 e Python 3.15.3 installati l'11/12/2026
Su questo Mac **non sono installati Node.js, Python, Docker né gli strumenti da riga di comando di Xcode**.
Senza Node e Python non si possono eseguire build, test, lint e typecheck richiesti dalla Definition of Done.
Serve l'autorizzazione del titolare per installarli (vedi §7).

---

## 4. Architettura proposta

Si mantiene lo stack del brief, sfruttando l'infrastruttura che il titolare già usa (Supabase EU e Vercel).

| Livello | Scelta | Perché |
|---|---|---|
| Frontend | Next.js + TypeScript, PWA installabile | Previsto dal brief; sostituisce la PWA attuale. |
| Database, Auth, Storage | **Supabase, progetto nuovo e separato**, regione eu-central-1 (Francoforte) | PostgreSQL con RLS, MFA TOTP nativa, storage privato con URL firmati brevi. Nessun dato in comune con `palestra-prodotti`. |
| Motore finanziario | Pacchetto **TypeScript puro** (`packages/engine`) con golden test | Il motore esistente è in JS ed è già usato sul campo: portarlo in TS evita una riscrittura in Python e permette i calcoli anche offline sul telefono. Deroga motivata al brief (D-02). |
| Worker documenti | **Python** (FastAPI già presente) per estrazione testo/tabelle dai KID | Python ha gli strumenti migliori per i PDF. Gira separato dall'app web. |
| AI | Gateway con provider intercambiabili, **disattivato di default** | Si attiva solo con chiave, budget e approvazione. Senza AI l'app funziona comunque. |
| PDF | Generazione lato server con template versionati | PDF con testo vero, fonti e disclaimer, al posto degli screenshot. |
| Test | Vitest (motore e API), Playwright (browser), pytest (worker), test RLS cross-tenant | Richiesti dal brief. |

L'app BG PRODOTTI attuale **resta online e intatta** fino a quando Finance Desk non la sostituisce.

---

## 5. Milestones

Ogni milestone si chiude solo con test verdi e una demo funzionante, non con schermate.

| # | Contenuto | Criterio di accettazione |
|---|---|---|
| **M0** Fondamenta ✅ | Monorepo, migrazioni corrette (§3.2), seed sintetici, CI locale (lint, typecheck, test, build). | `npm run check` passa; il database si crea da zero con un comando. |
| **M1** Identità e isolamento ✅ | Login, MFA, ruoli, assegnazione clienti, revoca, audit append-only. | Test: utente dell'organizzazione A non legge nulla di B; advisor non vede clienti non assegnati; viewer non scrive. |
| **M2** Motore di calcolo ✅ | Porting di PAC, Pianificatore e motore scenari della Consulenza; registro delle ipotesi. | Golden test con casi calcolati a mano e confronto con i risultati dell'app attuale sugli stessi input. |
| **M3** KID end-to-end ✅ | Upload, controllo tipo/dimensione, SHA-256, versioni, estrazione testo per pagina, fatti estratti "non verificati", verifica umana, confronto tra versioni, scheda prodotto. | I KID campione (pubblici) si caricano, i fatti mostrano documento + pagina, la nuova versione mostra le differenze. |
| **M4** Catalogo e Academy ✅ | Catalogo multi-emittente dai fatti verificati; quiz e flashcard generati dalle schede verificate. | Nessun dato mostrato senza fonte; quiz funzionanti sui prodotti di test. |
| **M5** CRM e relazioni ✅ | Scheda cliente, task, interazioni, segmenti, compleanni, preferenze e opt-out, WhatsApp click-to-chat, import CSV con anteprima. | Flusso: compleanno di oggi → messaggio precompilato → WhatsApp aperto → esito registrato a mano. |
| **M6** Consulenza e PDF ✅ | Consulenza guidata collegata al CRM; PDF proposta, scheda prodotto, confronto. | PDF generati con fonti, ipotesi, data e versione del template. |
| **M7** Smart Opportunities e AI ✅ | Pre-compatibilità con motivi e dati mancanti; assistente con citazioni (se approvato). | Ogni suggerimento mostra motivi, fonte e "non è una valutazione di adeguatezza"; l'AI rifiuta di rispondere senza fonti. |
| **M8** Portafogli, calendario, go-live ✅ | Import portafoglio, allocazione e concentrazione; calendario; backup e documenti di go-live. | Checklist go-live compilata; restore del backup provato. |

Ordine scelto: prima ciò che rende il sistema **affidabile** (M0-M3), poi ciò che lo rende **utile ogni giorno** (M4-M6), poi l'**intelligenza** (M7-M8).

---

## 6. Cosa NON verrà fatto senza autorizzazione esplicita
- Creare il nuovo progetto Supabase o attivare piani a pagamento (Supabase Pro, Vercel Pro, provider AI).
- Deploy pubblico.
- Importare dati di clienti reali o i contenuti riservati di `kb.js`.
- Collegarsi automaticamente a siti di emittenti.
- Inviare messaggi WhatsApp o email.

## 7. Cosa serve dal titolare
1. **Installare gli strumenti di sviluppo** (Node.js LTS e Python 3.12; Docker è facoltativo se si usa Supabase in cloud). Alcuni passaggi richiedono la password del Mac.
2. **Cartella permanente** per il progetto (oggi è in una cartella temporanea di sessione).
3. **Via libera a usare come campioni i KID pubblici** presenti in `Desktop/BANCA GENERALI/PRODOTTI BG`.
4. Decisioni aperte in `DECISIONS.md` (D-01 nome/brand, D-05 catalogo condiviso o per organizzazione).

## 8. Roadmap 2.0 (dopo la revisione esterna del 14/12/2026)
In ordine di valore per il consulente, una fase alla volta:
1. **Stabilizzazione**: passkey provata, AI provata con chiave reale, test end-to-end nel browser (Playwright), documenti allineati.
2. **Radar prodotti** (fatto in 1.6.0): per ogni fonte ufficiale pubblica, rilevare documenti nuovi o cambiati (hash), mostrare cosa è cambiato
   e tenere lo storico; nessuna sovrascrittura silenziosa, dati nuovi "da verificare".
3. **Scheda prodotto completa** (fatto in 1.7.0; lettura KID migliorata in 1.8.0; KID ufficiali BG Vita trovati da soli in 1.9.0): ISIN, costi, rischio, orizzonte, minimi con fonte e pagina; confronto tra prodotti.
4. **AI con citazioni**: risposte che distinguono dati ufficiali, calcoli, ipotesi e testo dell'AI, sempre con fonte.
5. **Facilità d'uso**: PWA installabile sul telefono, dettatura vocale nella chat, tour iniziale di 2 minuti.
Limiti che restano: solo fonti pubbliche o autorizzate, nessuna valutazione di adeguatezza (resta nei sistemi della banca).

## 9. Piano 2.x (richieste del titolare del 17/12/2026)
Una fase alla volta, per contenere i costi. Scelte del titolare: AI "intelligente su qualsiasi dispositivo", accesso
ai colleghi solo su invito, quotazioni da fonti pubbliche più link, ordine delle fasi deciso da Claude.

1. **Prodotti e KID online** (1.11): via gli appunti personali e le sezioni che non servono al consulente (Academy,
   Assistente doppione, Team, Studio, Conoscenze dal menu); link al file ufficiale per ogni documento; esempio pratico dei
   costi per ogni prodotto; modifiche solo tramite Claude (catalogo già bloccato, ora anche impostazioni e team).
2. **Listino fondi** (1.12): i fondi collocati con i rendimenti annui degli ultimi 10 anni e la media, presi dai documenti
   ufficiali (sezione "rendimenti passati"); mai da siti con termini che lo vietano.
3. **Mercati** (1.13): tassi BCE e titoli di Stato (MEF/Banca d'Italia) da fonti pubbliche; indici, azioni ed ETF con
   link alla pagina della quotazione e al sito Caffè della Finanza.
4. **Aspetto professionale e report del consulente** (1.14): immagini con licenza libera, home in stile bancario; i PDF
   con logo e dati del consulente collegato.
5. **Colleghi su invito, chat e notifiche** (1.15): inviti fatti da Claude su richiesta del titolare; chat singola e di
   gruppo con documenti; notifiche nel browser.
6. **Online e AI collegata al database su qualsiasi dispositivo** (piano dettagliato con i costi in `docs/PIANO_FASE_6.md`): serve pubblicare l'app online (Vercel + Supabase, da
   approvare) e una chiave API Anthropic a pagamento del titolare; senza chiave l'app propone spunti con regole fisse,
   gratis. L'AI non raccomanda prodotti né valuta l'adeguatezza: propone spunti al consulente, con le fonti.
