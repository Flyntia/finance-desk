# Finance Desk — Test report

## M0 · 11/12/2026 · ambiente: macOS 15.7 (Intel), Node 26.15.0, Python 3.15.3

Comando: `npm run check` → **tutti i controlli superati**.

| Area | Strumento | Risultato |
|---|---|---|
| Protezione segreti e contenuti riservati | `scripts/check.sh` | ✅ (verificato che blocchi un `kb.js` e una chiave finta) |
| Lint | ESLint 10 + typescript-eslint | ✅ |
| Typecheck | TypeScript (strict, `noUncheckedIndexedAccess`) | ✅ |
| Database: isolamento e ruoli | Vitest + PGlite (PostgreSQL 17 embedded) | ✅ 25/25 |
| Motore di calcolo | Vitest, golden test | ✅ 15/15 |
| Worker Python | pytest | ✅ 3/3 (1 avviso di deprecazione di Starlette su `httpx`, non bloccante) |
| Build di produzione | Next.js 16.5.1 | ✅ |
| Pagina servita | `next start` + curl | ✅ 200, header di sicurezza presenti, nessun pulsante finto |

### Test di isolamento (packages/db/test/rls.test.ts)
- Il ruolo applicativo non è superuser né BYPASSRLS; senza identità non vede nulla.
- Lo studio B vede solo i propri dati; dichiarando l'id dello studio A ottiene zero righe ovunque.
- Non si possono inserire righe in un altro studio; non si leggono utenti di altri studi.
- Un utente disattivato non vede nulla anche con appartenenza valida.
- Owner e admin vedono tutti i clienti dello studio; un advisor solo quelli assegnati, con attività e preferenze.
- Un advisor non crea attività per clienti altrui, non riassegna clienti, non modifica il catalogo.
- Un analyst non vede dati dei clienti ma gestisce il catalogo.
- Un viewer legge il cliente assegnato; non inserisce; modifiche e cancellazioni non hanno effetto.
- Un admin non può nominare owner; un owner sì; un advisor non modifica i ruoli.
- Audit: inserimento consentito; UPDATE/DELETE rifiutati anche al proprietario delle tabelle.
- Compleanni impossibili (31/2, 31/4) rifiutati; 29/2 accettato.

**Controprova**: rimuovendo la policy di assegnazione un advisor vede 3 clienti invece di 1; rimuovendo
l'isolamento per studio i dati dello studio B diventano visibili. I test dipendono quindi davvero dalle policy.

### Golden test del motore
I valori attesi sono calcolati in modo indipendente con aritmetica a 40 cifre (Perl `Math::BigFloat`),
non copiati dal codice. Durante lo sviluppo un valore atteso calcolato a mano era sbagliato (29.137,03):
il test l'ha segnalato e il valore corretto (29.136,84) è stato verificato con il metodo indipendente.

### Non coperto in M0
- Login, MFA, sessioni (M1). Nei test l'identità è impostata direttamente, come farà il backend dopo l'autenticazione.
- ~~Comportamento su Supabase reale~~ → verificato, vedi sezione seguente.
- Test end-to-end nel browser e accessibilità automatica (arrivano con le prime schermate funzionali).

## M0 · verifica su Supabase · 11/12/2026
Progetto `finance-desk` (ref `<ref del progetto>`), eu-central-1, PostgreSQL 17, piano gratuito.
Migrazioni applicate: 0001-0007. Nessun dato presente (database vuoto dopo le prove).

| Verifica | Risultato |
|---|---|
| Impronta (hash) di policy, flag RLS, funzioni e permessi: Supabase vs locale | ✅ identiche (122 policy) |
| Ruolo applicativo non superuser / non BYPASSRLS | ✅ |
| `anon` e `authenticated` (API REST di Supabase): permessi sulle tabelle | ✅ 0; chiamare le funzioni → "permission denied" |
| Prova dal vivo in transazione annullata: advisor vede 1 cliente su 2, owner 2, owner di un altro studio 0 | ✅ |
| Audit append-only su Supabase | ✅ UPDATE rifiutato |
| Security advisor di Supabase | ✅ nessun avviso (dopo 0007) |

**Problemi trovati e corretti grazie alla verifica su Supabase**
1. Il ruolo amministrativo di Supabase non poteva assumere il ruolo applicativo (PostgreSQL ≥ 16 non concede
   più il SET al creatore del ruolo) → migrazione `0006`. In locale non emergeva perché PGlite gira come superuser.
2. Cinque funzioni senza `search_path` fissato (linter Supabase 0011) → migrazione `0007` + test.

## M1 · 11/12/2026 · Identità e accesso
`npm run check` verde: 64 test database, 15 motore, 3 worker, build di produzione.

| Area | Verificato da test |
|---|---|
| Identità | soggetto sconosciuto o disattivato rifiutato; più studi → scelta obbligatoria; studio non proprio rifiutato |
| Transazione tenant | ruolo dichiarato dal chiamante ignorato; appartenenza revocata → rifiuto; rollback su errore; modalità sola lettura |
| Accesso | senza login → login; solo password (`aal1`) → MFA; sessione non registrata o revocata → login; account non abilitato → negato |
| Sessioni | logout revoca solo la sessione corrente; sessione revocata non riattivabile; nessuno registra sessioni per altri |
| Team | admin non tocca i titolari; l'ultimo titolare resta; assegnazioni solo dentro lo stesso studio; tutto registrato nell'audit |

**Prove dal vivo (server di produzione locale):** pagine protette → redirect al login; `/auth/session` e `/logout`
da un'altra origine → 403; cookie Supabase falsificato → login; testo nell'indirizzo del login mostrato come testo.

**Supabase:** migrazioni 0008-0010 applicate; impronta delle policy identica al locale (125 policy,
md5 `35588adf…`); security advisor senza avvisi; `anon`/`authenticated` senza permessi.

**Difetti trovati e corretti in M1**
1. Un amministratore poteva declassare un titolare (la policy controllava solo il nuovo ruolo) → `0010` + test.
2. Assegnazioni tra studi diversi non bloccate → `0010` + test.
3. `db:reset` rotto da una sintassi TypeScript non eseguibile da Node → corretto, ora parte di `npm run check`.

### Non coperto in M1 (onesto)
- Il percorso completo nel browser (password → QR → codice → Team) non è stato provato con un account reale:
  richiede di creare il tuo utente in Supabase Auth. I singoli passi sono coperti da test e prove HTTP.
- L'app web usa il database locale; per usare quello di Supabase serve un ruolo di login dedicato con password
  scelta da te (mai scritta nel codice o in chat).
- Scelta dello studio per utenti con più studi: il sistema la richiede, la schermata arriva più avanti.

## M2 · 14/12/2026 · Motore di calcolo
Golden test: valori attesi calcolati con un'implementazione **indipendente** in Perl (Math::BigFloat, 40 cifre),
salvata in `packages/engine/test/reference/golden_m2.pl` (`perl golden_m2.pl` la riesegue).

| Caso | Input | Atteso (riferimento) | Motore |
|---|---|---|---|
| Scenari | rendimenti 10, −10, 5, 20, −5 | peggiore 1,2997%, medio 3,4537%, migliore 6,1772% | ✅ |
| P2 PAC | 100 €/mese, 2 anni, comm. 3% lineare, TER 1,5%, +6% / −2% | valore 2.285,40; costi gestione 36,75; bollo 6,96; imposta 0 (perdita) | ✅ |
| P3 PAC | 12 rate anticipate, 5 anni, comm. 4% (1/3 iniziale), TER 2%, 5% | prima rata 80,00 di commissione; valore 6.177,23; imposta 46,08 | ✅ |
| P4 previdenza | 200 €/mese, 20 anni, 4%, TER 1%, IRPEF 35% | valore 61.820,73; ritenuta 6.480 (13,5%); risparmio 16.800 | ✅ |
| L5 Pianificatore | 10.000 €, 60/40, 3 anni, costo 1,5% + bollo | valore 11.151,58; imposta 299,41; costi 529,10 | ✅ |
| Versamenti mensili | 100 €/mese, 1 anno, 5%, senza costi | 1.230,00 (l'app precedente dava 1.291,50: errore corretto) | ✅ |

Altri test: 6 modelli di commissione con i loro tetti, sconto, diritti fissi, rata iniziale aggiuntiva,
input non validi rifiutati, ipotesi mancante → errore, ipotesi modificata → segnalata come "impostata dall'utente",
ripartizione nei cassetti con soglie e totale conservato.

### Non coperto in M2
- Confronto automatico con l'app precedente sugli stessi input: il suo simulatore dipende dai dati delle case prodotto
  in `kb.js` (riservato, non utilizzabile). Il confronto è stato fatto sulla logica, riga per riga.
- Le aliquote e il limite di deducibilità sono **da verificare** (vedi D-12).
- Nessuna schermata ancora: il motore verrà collegato all'interfaccia insieme ai dati di prodotto con fonte.

## M3 · 14/12/2026 · KID end-to-end
`npm run check` verde: 89 test database, 38 motore, 12 worker, prova end-to-end, build.

| Area | Verificato |
|---|---|
| Regole di accesso | advisor e viewer non caricano né verificano; un altro studio non vede documenti, pagine, dati né confronti |
| Integrità dei dati | nessun dato nasce verificato; prodotto, documento e pagina non modificabili; verifica solo con chi e quando |
| Verifica | conferma, correzione (valore letto conservato), contestazione con nota obbligatoria; tutto nel registro attività |
| Worker | solo PDF veri, max 10 MB, cifrati e danneggiati rifiutati, token obbligatorio; ISIN con cifra di controllo; date impossibili scartate |
| Lettura KID sintetico | 10 dati letti con la pagina giusta; dato assente (performance) non inventato |
| Versioni | v2 sostituisce v1; la scheda torna "da verificare"; il confronto trova SRI, costi di ingresso e data cambiati |
| End-to-end | PDF generato → worker reale via HTTP → database con regole di accesso → scheda e confronto (9 controlli) |
| Pagine web | tutte protette dal login (redirect verificato dal vivo) |

**Documenti usati nei test:** solo KID sintetici generati dal codice (prodotto e ISIN inventati). Nessun KID reale scaricato.

### Non coperto in M3 (onesto)
- **KID reali**: le regole sono scritte sulla struttura standard, ma ogni emittente impagina a modo suo. Con i primi KID
  veri alcune frasi potrebbero non essere riconosciute (nessun dato sbagliato: semplicemente dato mancante). Servono
  alcuni KID pubblici per tarare le regole: chiederò a te quali usare.
- **PDF scansionati** (immagini senza testo): rifiutati; la lettura ottica non c'è.
- **Clic nel browser** su caricamento e verifica: richiede l'account Supabase con MFA (non ancora creato). Coperto da test
  sul livello dati e dalla prova end-to-end.
- **Archivio file in produzione**: oggi su disco locale; Supabase Storage privato da attivare prima del go-live.
- **Supabase**: migrazione `0011` **non ancora applicata**. Il progetto si era sospeso per inattività (piano gratuito);
  al risveglio il database rifiutava la connessione degli strumenti Supabase ("password authentication failed").
  Da riapplicare e riverificare (impronta delle policy e security advisor) appena torna disponibile.

## M4 · 14/12/2026 · Catalogo e Academy
`npm run check` verde: 99 test database, 47 motore, 12 worker, prova end-to-end (12 controlli), build.

| Area | Verificato |
|---|---|
| Catalogo | solo dati verificati del documento in vigore, con documento e pagina; valori letti ma non verificati mai mostrati |
| Filtri | SRI e costi escludono chi non ha il dato verificato; emittente, categoria, testo e ISIN; un altro studio non vede nulla |
| Confronto | 2-4 prodotti dello stesso studio, celle vuote dove manca il dato verificato |
| Domande | risposta giusta = dato verificato; 4 opzioni distinte; mai valori negativi; nessuna domanda senza fonte o senza alternative reali |
| Ripasso | 1-3-7-14-30 giorni, risposta sbagliata → di nuovo oggi; progressi personali; niente progressi su dati non verificati o di altri studi |
| End-to-end | KID → verifica → domanda con fonte → risposta → ripasso programmato |
| Pagine | tutte protette dal login (verificato dal vivo) |

### Non coperto in M4
- Quiz nel browser con un account reale (serve l'account con MFA).
- Statistiche dell'Academy per titolari (chi studia cosa): non previste ora, per non trasformarla in controllo del personale senza una tua decisione.
- Supabase: migrazioni `0011` e `0012` ancora da applicare (stesso problema di connessione di M3).

## M5 · 14/12/2026 · Clienti, attività, compleanni, WhatsApp, import
`npm run check` verde: 116 test database (17 nuovi), 47 motore, 12 worker, prova end-to-end KID, build.

| Area | Verificato |
|---|---|
| Clienti | il consulente che crea un cliente ne diventa titolare; colleghi e altri studi non lo vedono; sola lettura e analisti non creano; telefono duplicato rifiutato |
| Consenso | opt-in senza data e fonte rifiutato dal database; promozionale solo con servizio; revoca azzera tutto; 1 evento di registro per cambio; consulente non può toccare clienti altrui |
| WhatsApp | serve consenso + modello approvato; dopo la revoca nessun nuovo messaggio; un messaggio non può nascere "inviato"; esito solo da chi l'ha preparato e una sola volta; "inviato" crea il contatto |
| Modelli | consulente scrive bozze, solo titolare/admin approva; modificare un testo approvato lo riporta in bozza; altro studio non vede i modelli |
| Attività e contatti | solo a membri dello studio; contatto firmato dal server (l'autore non si può cambiare); agenda personale |
| Compleanni | solo clienti visibili e con promemoria; 29/02 → 28/02 negli anni non bisestili; età solo se l'anno è noto |
| Import CSV | anteprima senza scritture; telefono/email/data validati; ripetizioni nel file; clienti esistenti saltati; ripetere l'import non crea doppioni |
| Pagine | tutte protette dal login; azione inviata da un altro sito rifiutata (verificato dal vivo) |

### Non coperto in M5
- Uso nel browser con account reale (serve l'account con MFA) e apertura effettiva di WhatsApp.
- Il fuso orario dell'agenda usa l'ora italiana; le scadenze sono per giorno, senza orario.
- Supabase: migrazioni `0011`-`0013` ancora da applicare.

## M6 · 14/12/2026 · Consulenza guidata e PDF
`npm run check` verde: 123 test database (7 nuovi), 49 motore (2 nuovi), 6 report PDF, 12 worker, prova end-to-end (17 controlli), build.

| Area | Verificato |
|---|---|
| Consulenze | solo su clienti propri (sola lettura vede, non scrive; altro studio nulla); prodotti dello stesso studio, max 4; firmate dal consulente |
| Congelamento | finalizzata = immutabile anche per il titolare; registro `advisory.finalized`; si cancellano solo le bozze |
| Costi | solo verificati dal KID in vigore, con fonte; non verificati = esclusi e dichiarati, mai stimati |
| Calcolo | identico al Pianificatore (M2) per ogni alternativa; nessuna classifica |
| Report | proposta solo da consulenza finalizzata dello stesso cliente; niente modifica/cancellazione; visibilità legata al cliente; registro con SHA-256 |
| PDF | deterministico; versione cliente senza note interne e con avvertenze; versione interna marcata; caratteri non supportati gestiti; più pagine |
| End-to-end | KID verificato → consulenza → snapshot → PDF → riletto dal servizio documenti (pypdf): fonte e valore netto presenti |
| Pagine | protette dal login (verificato dal vivo) |

### Non coperto in M6
- Uso nel browser con account reale; aspetto grafico del PDF verificato solo leggendone il testo.
- Logo dello studio nei PDF; report previdenziale, portafoglio e dossier appuntamento (previsti in M8).
- Supabase: migrazioni `0011`-`0014` ancora da applicare (connessione rifiutata).

## M7 · 14/12/2026 · Opportunità e assistente AI
`npm run check` verde: 131 test database (8 nuovi), 51 motore (2 nuovi), 8 assistente (nuovi), 6 report PDF, 12 worker, prova end-to-end, build.

| Area | Verificato |
|---|---|
| Regole opportunità | orizzonte dichiarato ≥ detenzione verificata; incompatibili e clienti senza dati esclusi; motivi, fonti, mancanze, limiti; ordine alfabetico |
| Permessi opportunità | il consulente vede e decide solo sui propri clienti; altro studio nulla; esiti di adeguatezza rifiutati dal database; decisioni firmate e registrate; ricalcolo conserva le decisioni |
| Impostazioni AI | spente di default; solo titolare/amministratore le cambiano; registrate |
| Registro AI | firmato dal server, non modificabile né cancellabile, spesa del mese per studio, privato tra studi; sola lettura non scrive |
| Fonti | solo documenti di prodotto in vigore dello studio; dati estratti non verificati esclusi dai "dati verificati" |
| Dati personali | bloccati nome/cognome con titolo, nomi di clienti non visibili al consulente (controllo nel database), codice fiscale, IBAN, email, telefono, date; la domanda bloccata non viene salvata |
| Richiesta Anthropic | modello `claude-opus-5-5`, citazioni attive, riserva lato server; citazioni ricondotte a file, data e pagina; costo calcolato dai token; rifiuto gestito |
| Blocchi | spento, senza configurazione, senza fonti, oltre budget: nessuna richiesta inviata (provider simulato) |
| Pagine | `/opportunita` e `/assistente` protette dal login (verificato dal vivo) |

### Non coperto in M7
- **Nessuna chiamata reale al servizio AI**: richiede il tuo account a pagamento; testati costruzione della richiesta e lettura della risposta con dati simulati. Qualità delle risposte e delle citazioni da verificare al primo uso reale.
- Uso nel browser con account reale.
- Segmenti clienti e regole su altri dati (rischio, esperienza): servono dati di profilo che Finance Desk non raccoglie.
- Supabase: migrazioni `0011`-`0016` ancora da applicare (connessione rifiutata).


## M8 · 14/12/2026 · Portafogli, previdenza, calendario, logo, backup

`npm run check`: **superato** (uscita 0). Assistente 8 test, database 145, motore 63, report 10, worker Python 12
(1 avviso), lint, typecheck e build dell'app senza errori.

Nuovi test:
- motore: analisi di portafoglio (concentrazione, HHI, costi solo con fonte, scadenze, dati mancanti); previdenza
  (valori calcolati a mano, validazione, scenari); lettura dei numeri in formato italiano e internazionale;
- database: import di portafoglio con RLS (altro consulente, viewer, altro studio, righe aggiunte dopo 10 minuti);
  appuntamenti e calendario con RLS e ora legale; carico del team solo per titolare/amministratore; logo (solo
  titolare/amministratore, chiave del proprio studio, registrato); backup cifrato e ripristino verificato (passphrase
  errata, file alterato, cartella non vuota);
- report: PDF di portafoglio, previdenza, dossier appuntamento; logo incorporato con resa deterministica; logo non
  valido rifiutato.

Prove manuali:
- backup, verifica e ripristino sull'installazione locale (dati sintetici): 30 tabelle, 59 righe, migrazioni fino a
  0017, tutto corrispondente; passphrase errata rifiutata;
- app avviata (`next start`): `/calendario`, `/studio`, `/studio/logo` e il dettaglio di un appuntamento rimandano
  al login senza sessione.

Non provato: le nuove pagine con una sessione reale nel browser (il login richiede l'account Supabase con il codice
dell'app di autenticazione); un file di portafoglio esportato da una banca vera; le migrazioni sul progetto Supabase
(la connessione SQL è ancora rifiutata).

## 1.4.0 — 14/12/2026

- Test automatici: engine 8, db 148, web 63, reports 10 — tutti superati; typecheck e lint puliti.
- Prova manuale nel browser, profilo "consulente over 50" (Semplice, schermo telefono): home, ricerca "quanto costa il conto bg più" (primo risultato BG Più con i costi), catalogo a schede, scheda BG Più. Corretti: intestazione troppo alta, filtri su più righe, campi in ordine casuale, codici interni visibili.
- Profilo "trentenne esperto" (Pro, schermo largo): cambio modalità, ricerca in alto, tabella prodotti con area e sintesi, Novità (53 fonti controllate), Conoscenze.
- Non verificato: build di produzione con l'app accesa (non eseguita per non toccare la cartella .next in uso).

## 1.5.0 — 14/12/2026

- Test automatici: assistant 10, db 149, engine 69, reports 10 — tutti superati; typecheck e lint puliti.
  Nuovi: tipi di documento (`doctype.test.ts`), simulatori con valori calcolati a mano (`simulators.test.ts`),
  pianificatore AI con client finto (`planner.test.ts`).
- Prove nel browser: domande dei clienti con risposta (BG Più); simulatore PAC 200 €/mese, 15 anni, 4% → versato 36.000,
  valore 49.218; ricerca "bitcoin" → BG Conio primo; /pianifica senza chiave mostra "AI non ancora collegata";
  catalogo non modificabile dall'app.
- Non verificato: accesso con passkey (richiede WebAuthn attivo in Supabase); pianificatore AI con una chiave reale;
  `npm run check` completo (ricrea il database locale, non eseguito con l'archivio caricato).

## 1.6.0 — 14/12/2026 · Radar prodotti

- Test automatici: db 151 (nuovo `radar.test.ts`: confronto parola per parola, cifre cambiate, testo lungo accorciato,
  storico delle versioni, nessuna nuova versione se il contenuto non cambia, isolamento tra studi, solo titolare/amministratore
  segnano come visto e solo a proprio nome, nessuna modifica o cancellazione delle versioni), engine 69; typecheck e lint puliti.
- Migrazione 0020 applicata al database locale (copia di sicurezza prima): 13 fonti con una versione di base.
- Prova nel browser con una versione di prova inserita e poi cancellata: elenco "Da guardare", pagina del confronto con
  cifre cambiate, pulsante "Segna come visto", sezione nella scheda prodotto.
- Non verificato: un cambiamento reale di una fonte (comparirà dai prossimi controlli automatici).

## 1.7.0 — 15/12/2026 · Scheda in breve e confronto

- Test automatici: db 153 (nuovo `summary.test.ts`: dati da archivio e documenti con provenienza, verificato contro
  da verificare con documento e pagina, fonti senza titolo o righe malformate scartate, elenco di cosa manca, confronto
  2-4 prodotti, isolamento tra studi, prodotti della stessa categoria proposti per primi), assistant 10, reports 10;
  typecheck e lint puliti.
- Prova nel browser (schermo telefono): scheda di BG Più con 20 costi (6 visibili, gli altri in "Mostra tutti"), fonti
  con link; "Confronta" dalla scheda → BG Più contro BG Top.
- Dati reali nel database locale: 12 dati letti in automatico dai KID, nessuno verificato; per molti prodotti i campi
  ISIN, SRI e costi KID restano vuoti finché la lettura automatica non migliora.

## 1.18.0 — 17/12/2026 · Online e telefono
- `packages/db` 183 test: nuovo `cloud.test.ts` (file nel database non leggibili dall'app, stato condiviso in sola
  lettura), avviso aggiornamento fermo in `insights.test.ts`, migrazioni 0001–0025.
- Copia di prova del database locale in una cartella nuova: 2 studi, 52 prodotti, 58 documenti e file, 4442 valori
  quota; nessuna riga di clienti, portafogli, consulenze, log o sessioni.
- `next build` riuscito. Pagina di accesso a 375 px: nessuno sbordo, campi a 16 px; manifest e icone serviti.

## 1.17.0 — 17/12/2026 · Spunti di oggi
- `packages/db` nuovo `insights.test.ts`: documento cambiato per un prodotto in portafoglio, scadenze solo dall'ultimo
  portafoglio, appuntamenti, attività scadute, liquidità con tasso BCE, fonte su ogni spunto, nessun testo di consiglio;
  un collega e un altro studio non vedono i dati altrui.
- Typecheck e lint senza errori. Riquadro visibile solo dopo l'accesso con passkey.

## 1.16.0 — 17/12/2026 · Chat
- `packages/db` 178 test (nuovo `chat.test.ts`: conversazione a due vista da entrambi e da nessun altro, non letti, allegato
  scaricabile solo dai partecipanti, niente scritture in conversazioni altrui, a nome di altri o con file di un altro studio,
  niente modifiche ai messaggi, gruppo dello studio con tutti i membri attivi, sola lettura che non scrive).
- Sull'app avviata: /chat, /chat/unread e gli allegati senza accesso rimandano al login. Aspetto controllato su una pagina di
  prova con conversazioni finte; le pagine reali richiedono il tuo accesso con passkey.
- Le notifiche funzionano con l'app aperta nel browser; quelle ad app chiusa richiedono la pubblicazione online (fase 6).

## 1.15.0 — 17/12/2026 · Inviti
- `packages/db` nuovo `invitations.test.ts`: si salva solo l'impronta del link; un invito si usa una volta; scaduti,
  sostituiti e inventati non si aprono; chi è già nello studio non viene reinvitato; un altro account non può prendersi
  un'email esistente (tutto annullato); dati della scheda controllati; l'app non vede gli inviti.
- Prova sull'app avviata con un invito a un indirizzo inventato (example.invalid): la pagina si apre senza accesso, un link
  inventato mostra "Invito non valido", l'invio senza chiave di servizio risponde "registrazioni non ancora attive" e non
  crea nulla. Invito di prova poi annullato.

## 1.14.0 — 17/12/2026 · Aspetto e report del consulente
- `packages/reports` 11 test (nuovo: riquadro del consulente nella prima pagina e nel piè di pagina), `packages/db` 170
  (nuovo `advisor.test.ts`: profilo per consulente, sola lettura dall'app, isolamento tra studi, solo PNG/JPEG),
  engine 78. Lint e typecheck senza errori.
- Aspetto controllato nel browser su una pagina di prova con gli stessi stili e immagini (contenuti finti), a larghezza
  telefono e computer. Le pagine reali richiedono il tuo accesso con passkey.

## 1.13.0 — 17/12/2026 · Mercati
- `packages/engine` 78 test (nuovo `markets.test.ts`: 4,497% − 3,293% = 120 punti; 10.000 € × 2,75% = 275 €),
  `packages/db` nuovo `markets.test.ts` (lettura CSV BCE; una serie che non risponde manca, le altre restano).
- Prova reale sul servizio BCE: letti tasso sui depositi (2,75% in vigore dal 23/12/2026), rendimento a 1 anno, Bund 10 anni,
  inflazione; alcune serie a volte non rispondono entro 45 secondi: per questo la lettura avviene in sottofondo e riprova
  dopo 15 minuti. Collegamenti esterni verificati (risposta 200).
- L'inflazione pubblicata dalla BCE in questa serie arriva a dicembre 2025: la pagina mostra sempre il mese del dato.
- Non visto nel browser: la pagina richiede il tuo accesso con passkey.

## 1.12.0 — 17/12/2026 · Listino fondi
- `packages/db` 165 test (nuovo `listino.test.ts`: robots, una sola lettura per relazione, isolamento tra studi, sola
  lettura), `packages/engine` 76 (nuovo `fundreturns.test.ts`, valori calcolati a mano), worker 19 (nuovo `test_navs.py`).
- Prova reale: relazione annuale 2025 (42,6 MB, 1.752 pagine) e semestrale 30/06/2026 lette; 711 classi. Controllo a mano
  LUX IM – European Equities Dl (LU0255269960): 2024 +5,69%, 2025 +15,08%, 2026 al 30/06 +7,28%.
- Non visto nel browser: la pagina richiede il tuo accesso con passkey.

## 1.11.0 — 17/12/2026 · Prodotti e KID online
- `packages/db` 163 test (nuovo: appunti nascosti e link al file ufficiale), `packages/engine` 73 (nuovo `examples.test.ts`,
  valori calcolati a mano: 10.000 € × 1,04% = 104 €/anno, 520 € in 5 anni; 1,88–7,15% su 6 anni = 1.128–4.290 €).
  Lint e typecheck senza errori.
- Sezioni chiuse provate sull'app avviata: /academy, /team, /studio, /assistente rimandano alla home (307); un invio di
  modulo a /team riceve 404.
- Non visto nel browser: le pagine interne richiedono il tuo accesso con passkey.

## 1.10.1 — 17/12/2026 · Stampa: solo l'articolo
- `packages/db` 162 test passati (nuovo `article.test.ts`: pagina di giornale finta; la data del giorno e la colonna
  laterale non contano come cambiamento, una frase nuova nell'articolo sì; nuovo punto di partenza senza falsi cambiamenti).
  Lint e typecheck senza errori.
- Sulle fonti vere: 12 pagine di stampa raggiungibili rilette, nessuna nuova voce nel Radar. Le altre 34 non si possono
  leggere (il sito lo vieta in robots.txt o risponde 403): restano escluse, come prima.

## 1.10.0 — 17/12/2026 · Nuovo aspetto e novità leggibili
- `packages/db` 158 test passati, lint e typecheck senza errori.
- Nuova lettura dei cambiamenti provata sui 10 cambiamenti reali più recenti: le schede FondiOnline/Morningstar di LUX IM
  ora mostrano solo "cifre aggiornate" e "piccole modifiche", senza numeri né codici. Le pagine di stampa possono ancora
  mostrare titoli di articoli correlati cambiati nella colonna laterale.
- Aspetto controllato su una pagina di prova con contenuti finti (1280 px); le pagine vere richiedono il tuo accesso con passkey.

## 1.9.1 — 17/12/2026 · Nuovi prodotti BG Vita e costi di uscita
- `packages/db` 158 test passati (nuovo caso: DIP che cita il KID). Worker Python 17 (nuovi: costi di uscita solo in caso
  di uscita anticipata; DIP non riconosciuto come KID). Lint e typecheck senza errori.
- Sui dati veri: 6 KID riconosciuti (prima 6 KID più 3 DIP scambiati per KID); ogni prodotto con KID ufficiale lo ha come
  documento corrente. Controllato a mano il KID di BG Custody Futuro Plus 2024: rischio 1 su 7, periodo 5 anni, ingresso 0,
  costi di uscita solo nei primi 3 anni, costi correnti 1,04%, transazione e performance 0: corrispondono.

## 1.9.0 — 17/12/2026 · KID ufficiali automatici
- `packages/db` 158 test passati (nuovi: `kid-finder.test.ts` con sito finto, robots.txt, nomi simili non collegati,
  seconda azienda isolata; `ingest.test.ts`: il KID resta corrente quando arrivano le condizioni; `doctype.test.ts`: DIP,
  condizioni, scheda costi). engine 69, assistant 10, reports 10, worker Python 15 (nuovo: intervalli SRI e periodo).
  Lint e typecheck senza errori.
- Prova sul sito vero bgvita.it: 9 pagine prodotto lette, 5 KID e 15 altri documenti trovati, 17 collegati, 2 nomi senza
  prodotto in catalogo (BG Custody Futuro Plus 2024, BG Previdenza Attiva chiuso a nuove adesioni). Le condizioni di BG
  Stile Esclusivo non sono state lette (oltre il limite di pagine del lettore).
- Controllo a mano del KID di BG Stile Esclusivo contro il PDF: nome, compagnia, data, rischio 1–5 su 7, periodo 2–6 anni,
  costi di ingresso e uscita 0, correnti 1,88–7,15%, transazione 0,00–0,48%, performance 0,00–1,80%: tutti corrispondono.
- Non verificato nel browser: la pagina prodotto richiede il tuo accesso con passkey. Verificato invece il riassunto della
  scheda direttamente sui dati.

## 1.8.0 — 15/12/2026 · Lettura dei KID

- Worker Python: 14 test (nuovi: KID assicurativo multiopzione con etichette su più righe e intervalli di costo; file
  chiamato KID ma non KID → nessun dato). db 154 (nuovo: la rilettura sostituisce solo i dati automatici, lascia quelli
  verificati, resta nello studio, registra l'audit; tipo di documento dalla prima pagina). Typecheck e lint puliti.
- Controllo a mano sul KID reale di BG Oltre (03/06/2026): nome, compagnia, data, SRI 3 su 7, 5 anni, ingresso 0,21%,
  uscita 0, costi correnti 2,26-2,29%, transazione 0,71-0,95%, performance 0 — tutti corrispondenti al documento.
- Rilettura dei 39 PDF caricati (copia di sicurezza del database prima): 1 KID vero, 10 dati letti, 12 dati errati rimossi.
- Prova nel browser: scheda BG Oltre con i 10 dati "da verificare", documento e pagina; "BG OLTRE KID.pdf" mostrato come
  "Specifiche di prodotto".
- Non risolto: gli altri prodotti non hanno un KID vero tra i PDF caricati; la verifica dei dati dall'app è disattivata (D-26).
