# Finance Desk

Workspace professionale per team di consulenti finanziari: catalogo prodotti con fonti verificabili,
documenti e KID, CRM, simulazioni, consulenza guidata e report.

**Stato: v1.14.0 — app funzionante in locale, uso personale tra consulenti.** Milestone M0-M8 completate più le versioni
1.3-1.8 (vedi [CHANGELOG.md](CHANGELOG.md) e [docs/TEST_REPORT.md](docs/TEST_REPORT.md)). Non è in produzione: gira sul
computer del titolare con database locale. Niente dati reali dei clienti finché la [checklist di go-live](docs/GO_LIVE_CHECKLIST.md)
non è superata.

## Cosa funziona oggi e cosa no
| Funzione | Stato |
|---|---|
| Accesso email + password + impronta/Face ID (passkey), sessioni revocabili | Implementato; passkey da provare dopo l'attivazione WebAuthn in Supabase |
| Catalogo prodotti BG (archivio interno + gamma ufficiale), scheda in breve con provenienza di ogni dato, confronto, documenti con "a cosa serve" | Funzionante; i KID ufficiali BG Vita vengono trovati e scaricati da soli ogni giorno (oggi 5 prodotti); per gli altri prodotti servono i KID dagli emittenti |
| Ricerca unica su prodotti, documenti e domande | Funzionante |
| Domande dei clienti con risposta, Academy | Funzionante |
| Simulatori PAC, versamento unico, confronto, decumulo, previdenza (motore deterministico con golden test) | Funzionante |
| Clienti, attività, compleanni, WhatsApp precompilato, consensi | Funzionante (solo dati sintetici) |
| Consulenza guidata e PDF, portafogli da CSV/Excel, calendario, backup cifrato | Funzionante |
| Pianificazione con AI (Claude, con strumenti su catalogo e simulatori) | Implementato e testato con client finto; serve una chiave API per usarlo |
| Radar prodotti: controllo automatico delle fonti pubbliche ogni 6 ore, storico delle versioni, confronto con cifre cambiate | Funzionante; l'aggiornamento dei dati verificati delle schede resta manuale |
| Gestione del catalogo dall'app | Disattivata di proposito: lo aggiorna solo il titolare (D-26) |
| Produzione, multiutente reale, voce, PWA, test end-to-end automatici nel browser | Non ancora |

## Struttura
| Percorso | Contenuto |
|---|---|
| `apps/web` | Next.js 16 + React 19 (TypeScript): tutte le pagine dell'app. |
| `apps/api` | Worker Python (FastAPI) che estrae testo e tabelle dai PDF. |
| `packages/engine` | Motore di calcolo deterministico in TypeScript, con golden test. |
| `packages/assistant` | Integrazione AI (Claude): assistente e pianificatore con strumenti. |
| `packages/reports` | Generazione dei PDF. |
| `packages/db` | Runner delle migrazioni, seed e test di isolamento dei dati. |
| `db/migrations` | Migrazioni SQL versionate (0001-0020). |
| `db/seed/demo_seed.sql` | Dati demo **sintetici** (2 studi, 9 utenti, 4 clienti). |
| `scripts/check.sh` | Controllo unico di qualità. |
| `docs/` | Piano, decisioni, sicurezza, report dei test; `docs/brief/` contiene il brief originale. |

## Requisiti
- Node.js ≥ 22 (testato con 26.15)
- Python ≥ 3.12 (testato con 3.15.3)
- Docker **non** necessario: in sviluppo il database è un PostgreSQL embedded (PGlite) salvato in `.data/`.

## Primo avvio
```bash
npm install
python3 -m venv apps/api/.venv
apps/api/.venv/bin/pip install -r apps/api/requirements-dev.txt
npm run db:reset      # crea il database locale da zero e carica i dati sintetici
npm run check         # lint, typecheck, test, build: deve finire con "All checks passed"
npm run dev           # http://localhost:3000
```

## Comandi
| Comando | Cosa fa |
|---|---|
| `npm run check` | Controllo completo: protezione segreti, lint, typecheck, ricreazione database locale, test JS e Python, build. |
| `npm run test` | Test del motore e test di isolamento del database. |
| `npm run db:reset` | Ricrea il database locale e carica il seed. Rifiutato se `DATABASE_URL` è impostato. |
| `npm run db:migrate` | Applica le migrazioni mancanti (locale, oppure al database in `DATABASE_URL`). |
| `npm run dev` | Avvia l'app web in sviluppo. |
| `npm run worker` | Avvia il servizio che legge i PDF (necessario per caricare i KID). |
| `npm run e2e:kid` | Prova end-to-end della lettura KID (worker reale + database). |

## Modello di sicurezza dei dati (implementato e testato in M0-M1)
- Accesso con email e password più impronta o Face ID (passkey WebAuthn, obbligatoria; sostituisce l'app di autenticazione, D-27). Nessuna registrazione libera.
- Ogni sessione è registrata sul server: logout, "disconnetti ovunque" e rimozione dal team hanno effetto alla richiesta successiva.
- Ruolo applicativo `finance_desk_app` senza superuser né BYPASSRLS.
- Il backend imposta l'identità verificata (`app.user_id`, `app.organization_id`) in una transazione;
  il ruolo dell'utente si ricava dal database, mai dal browser.
- Isolamento tra studi e, dentro lo studio, tra consulenti: un advisor vede solo i clienti assegnati.
- Viewer in sola lettura; analyst senza accesso ai dati dei clienti; solo l'owner nomina altri owner.
- Registro di audit append-only, anche per il proprietario delle tabelle.

Dettagli e limiti: [docs/SECURITY_AND_DATA_GOVERNANCE.md](docs/SECURITY_AND_DATA_GOVERNANCE.md) e [docs/TEST_REPORT.md](docs/TEST_REPORT.md).

## Motore di calcolo (M2)
`packages/engine`: PAC, Pianificatore, scenari dalla storia e ripartizione nei cassetti. Funzioni pure; ogni risultato
riporta formula, input, ipotesi (con fonte) e limiti. Le ipotesi fiscali sono in un registro e restano "da verificare"
finché non vengono confermate (vedi `docs/DECISIONS.md`, D-12).

## Documenti di prodotto (M3)
Per leggere i KID avvia anche il worker in un secondo terminale: `npm run worker` (la prima volta crea un token locale in
`apps/web/.env.local`; riavvia poi l'app web). Dalla scheda di un prodotto si carica il PDF; i dati letti vanno verificati
uno per uno nella pagina del documento.

## Catalogo e Academy (M4)
`/prodotti` è il catalogo con filtri e confronto; `/academy` propone quiz e flashcard costruiti solo sui dati verificati dei KID.
Più KID verifichi, più domande ci sono.

## Clienti e WhatsApp (M5)
La home mostra le attività e i compleanni di oggi. `/clienti` gestisce scheda, attività, contatti e consensi; `/modelli` i testi WhatsApp.
Finance Desk non invia messaggi: prepara il testo, apre WhatsApp e invii tu. Serve sempre il consenso con data e fonte.

## Consulenza e PDF (M6)
Dalla scheda cliente: "Nuova consulenza" → dati e scenari → prodotti discussi → finalizza → PDF per il cliente o interno.
I PDF restano archiviati sulla scheda con impronta SHA-256. Dal confronto prodotti e dalla scheda prodotto si scaricano i PDF relativi.

## Opportunità e assistente AI (M7)
**Opportunità**: scegli un prodotto e premi "Calcola": compaiono i tuoi clienti per cui quanto dichiarato in una consulenza finalizzata è compatibile con i dati verificati, con motivi, fonti e dati mancanti. Decidi tu cosa farne.

**Assistente**: spento finché non lo decidi. Per attivarlo (servizio Anthropic a pagamento, fatturato a consumo):
1. accedi alla console Anthropic con `ant auth login` sul computer che fa girare Finance Desk, oppure crea una chiave API e mettila in `.env.local` come `ANTHROPIC_API_KEY=...` (mai nel repository);
2. aggiungi `AI_PROVIDER=anthropic` in `.env.local` e riavvia;
3. da titolare, in **Assistente**, spunta "Assistente attivo" e imposta il budget mensile.
L'assistente riceve solo la domanda e i documenti di prodotto; le domande con dati dei clienti vengono bloccate.

## Portafogli, previdenza, calendario e backup (M8)
Scheda cliente → **Importa portafoglio** (CSV/Excel della banca) e **Calcolo previdenziale**, entrambi con PDF.
**Calendario** con appuntamenti, attività, compleanni e scadenze; carico del team per titolare/amministratore;
dossier di preparazione all'appuntamento. **Studio**: logo nei PDF. Backup cifrato:
`npm run db:backup`, `npm run db:backup:verify -- <file>`, `npm run db:restore -- <file> <cartella>` con
`FINANCE_DESK_BACKUP_PASSPHRASE` in `.env.local` (vedi `docs/BACKUP_AND_RESTORE.md`). Stato del go-live:
`docs/GO_LIVE_CHECKLIST.md`.

## Archivio BG PRODOTTI
`npm run import:bg -- <percorso di kb.js>` (app ferma) importa nel database locale prodotti, aree banca, case e asset
PAC e fonti della vecchia app: scheda in fondo a ogni prodotto e pagina **Conoscenze**. Contenuti non verificati, uso
interno (D-25). `npm run check` e `db:reset` ricreano il database: dopo, rilancia l'import e ricollega l'account.

## Limiti importanti
- Il login funziona solo per account creati in Supabase e collegati a un utente Finance Desk (`users.auth_subject`); la scelta dello studio per chi ne ha più di uno non è ancora disponibile.
- L'app web legge i dati dal database locale di sviluppo; il collegamento a Supabase come database richiede un ruolo di accesso con password impostata da te (vedi `docs/TEST_REPORT.md`, M1).
- Nessun servizio esterno collegato, salvo l'assistente AI se lo attivi tu. Nessun deploy.
- Nessuna funzione di negoziazione, pagamento o accesso a conti; nessuna valutazione automatica di adeguatezza.
- I dati reali richiedono il superamento della checklist di go-live.

## Ricostruire il database locale (app spenta)

```bash
npm run db:reset
npm run link:owner -- <email> <UID Supabase>
npm run import:bg -- <percorso di kb.js>
WORKER_TOKEN=... npm run import:pdfs -- <cartelle PDF>
npm run organize:bg
npm run range:bg          # prodotti della gamma ufficiale mancanti nell'archivio
WORKER_TOKEN=... npm run reextract:kid   # rilegge i PDF già caricati con il lettore KID aggiornato
WORKER_TOKEN=... npm run kid:find        # cerca subito i KID ufficiali sui siti degli emittenti
```

Gli script si rifiutano di partire se l'app è accesa (file `.data/server.pid`): due processi sullo stesso database PGlite lo danneggiano.
L'aggiornamento automatico delle fonti si disattiva con `FINANCE_DESK_SYNC=off`.

## Modalità Semplice e Pro

Il pulsante in alto passa da una modalità all'altra (preferenza salvata nel browser). Semplice: caratteri grandi, cinque voci,
ricerca unica. Pro: tutti i moduli, ricerca rapida con "/", catalogo in tabella (`/prodotti?vista=tabella`) e confronto.

## Intelligenza artificiale (Pianifica e Assistente)

In `apps/web/.env.local`: `AI_PROVIDER=anthropic` e `ANTHROPIC_API_KEY=<chiave>` (mai nel repository). Poi il titolare accende
l'AI e fissa il budget mensile dalla pagina Assistente. Le risposte alle domande dei clienti stanno in `.data/faq-answers.json`
(fuori dal repository, derivate dall'archivio riservato) e vengono applicate da `import:bg`.
