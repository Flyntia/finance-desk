# Finance Desk — Decisioni architetturali

Ogni decisione indica: stato, scelta, motivazione, alternative.

## D-01 Nome e identità visiva — APERTA
Scelta provvisoria: "Finance Desk", palette blu notte/avorio del brief, nessun elemento Banca Generali.
Motivo: il brief vieta loghi e identità BG senza autorizzazione. La PWA attuale usa leone, rosso e nome "BG PRODOTTI".
Da decidere: nome definitivo.

## D-02 Motore finanziario in TypeScript invece che in Python — ADOTTATA IN M0
Scelta: pacchetto TypeScript puro, senza dipendenze, con golden test.
Motivo: il motore esistente (PAC, pianificatore, scenari) è in JavaScript ed è già validato nell'uso; in TS gira sia sul server sia offline sul telefono; un solo linguaggio per UI e calcoli.
Alternativa: Python/FastAPI come nel brief. Si scarta perché richiederebbe una riscrittura completa e una chiamata di rete per ogni simulazione.
Il principio del brief resta: calcoli deterministici, separati dall'AI, testati.

## D-03 Supabase come database, autenticazione e storage — ADOTTATA (M0)
Progetto creato l'11/12/2026: `finance-desk`, ref `<ref del progetto>`, eu-central-1, piano gratuito. Per far posto è stato messo in pausa "Flyntia's Project" (su richiesta del titolare).
Scelta: un progetto Supabase **nuovo e separato** da `palestra-prodotti`, regione eu-central-1.
Motivo: PostgreSQL con RLS (già progettate nelle migrazioni), MFA nativa, storage privato e URL firmati; il titolare lo usa già.
Limiti: il piano gratuito va in pausa dopo inattività e non include backup giornalieri adeguati: per dati reali serve un piano a pagamento, DPA e verifica dei subprocessor. Da attivare solo con approvazione.

## D-04 Worker documenti in Python — ADOTTATA (M3)
Scelta: l'`apps/api` FastAPI esistente diventa il worker di estrazione dei KID (testo e tabelle per pagina).
Motivo: strumenti PDF più maturi in Python; isolamento del parsing di file non fidati dall'app web.

## D-05 Catalogo prodotti condiviso o per organizzazione — PROVVISORIA (opzione b)
Applicata in 0004: prodotti per organizzazione scrivibili da owner/admin/analyst; eventuali prodotti globali (organization_id NULL) leggibili da tutti ma scrivibili solo da un ruolo di manutenzione. Rivedibile se il prodotto sarà offerto ad altri team.
Opzioni: (a) catalogo globale curato, leggibile da tutte le organizzazioni; (b) catalogo per organizzazione.
Raccomandazione: (b) all'inizio, perché c'è una sola organizzazione ed è più semplice da rendere sicuro; (a) solo se il prodotto verrà offerto ad altri team.

## D-06 Contenuti di BG PRODOTTI — DECISA
`kb.js` non si importa. Il nuovo catalogo si costruisce da documenti ufficiali caricati e verificati.
Si portano la logica, le regole di ammissibilità e l'esperienza utente, non i contenuti.

## D-07 Dati dei clienti — DECISA
Nessun dato cliente in `localStorage`. In sviluppo e demo solo dati sintetici. Dati reali solo dopo la checklist go-live.

## D-08 AI disattivata di default — DECISA
L'app deve funzionare completamente senza AI. Il gateway si attiva con chiave, budget, policy sui dati e approvazione.
La modalità locale (modello sul dispositivo, come la prova WebLLM) resta un'opzione per i testi con dati personali.

## D-09 Database locale embedded invece di Docker — DECISA (M0)
In sviluppo e nei test si usa PGlite (PostgreSQL 17 compilato in WebAssembly, in-process).
Motivo: sul Mac di sviluppo Docker non è disponibile; PGlite esegue le stesse migrazioni, RLS e ruoli di un PostgreSQL reale.
Verificato: le stesse migrazioni applicate su Supabase producono policy, funzioni e permessi identici (confronto di hash, vedi TEST_REPORT). La verifica ha però trovato due differenze di comportamento (ruolo e search_path), corrette con 0006 e 0007: i test locali da soli non bastano, ogni nuova migrazione va verificata anche su Supabase.

## D-10 MFA obbligatoria per tutti e sessioni registrate sul server — DECISA (M1)
Ogni account deve completare la verifica TOTP (`aal2`) prima di vedere qualsiasi dato. Le sessioni di
Supabase Auth vengono registrate in `user_sessions` dopo la MFA e controllate a ogni richiesta, così che
revoca e rimozione dal team abbiano effetto subito, senza aspettare la scadenza del token.

## D-11 Regole di accesso nel database, non solo nell'app — DECISA (M1)
Cambi di ruolo, assegnazioni, revoche e rimozioni passano da funzioni SQL che ricontrollano i permessi e
scrivono nel registro attività; le policy RLS restano la seconda barriera. L'app valida solo la forma dei dati.

## D-12 Registro delle ipotesi e dati di prodotto fuori dal motore — DECISA (M2)
Il motore contiene solo la meccanica dei calcoli. Parametri fiscali e di scenario arrivano da un registro
versionato (`AssumptionSet`) con fonte e stato (`verified`, `to_verify`, `user_defined`); i dati di prodotto
(commissioni, TER, durate, minimi, rendimenti storici) arriveranno dai documenti verificati (M3-M4).
Finché un'ipotesi usata è `to_verify`, il risultato lo dichiara e non va presentato al cliente come definitivo.
I valori fiscali iniziali (26%, 12,5%, bollo 0,2%, previdenza 20% / 15%→9%, deducibilità 5.300 €) sono quelli
dell'app precedente con i riferimenti normativi indicati: **vanno confermati da te** prima dell'uso con clienti.

## D-13 Lettura dei KID senza AI, verifica umana obbligatoria — DECISA (M3)
I dati vengono letti con regole fisse sulle frasi standard del KID (Reg. UE 2017/653). Meglio un dato in meno
che un dato inventato: senza corrispondenza esatta non si crea nulla. Ogni dato resta "da verificare" finché
una persona (titolare, amministratore o analista) non lo conferma sulla pagina indicata; la scheda prodotto
mostra solo dati verificati. I file sono conservati per impronta SHA-256: in sviluppo su disco locale
(`.data/files`), in produzione in uno spazio privato di Supabase Storage (da attivare prima del go-live).

## D-14 Academy generata dai dati verificati, senza AI — DECISA (M4)
Le domande nascono da modelli fissi applicati ai dati verificati dei KID in vigore: la risposta giusta è sempre un
dato verificato con fonte; le risposte sbagliate vengono da altri prodotti dello studio o da varianti vicine.
Niente testo generato da AI e nessun contenuto di BG PRODOTTI (`kb.js`). Conseguenza: l'Academy copre ciò che è nei
KID (rischio, costi, periodo, ideatore, ISIN); argomenti di formazione più ampi richiederanno contenuti con fonte
scritti o approvati da te.

## D-15 WhatsApp: link click-to-chat, nessun invio automatico — DECISA (M5)
Finance Desk prepara il testo da un modello approvato e apre WhatsApp (`wa.me`) con il messaggio scritto: invia sempre
il consulente, che poi registra l'esito. Niente WhatsApp Business API (servizio a pagamento, invio automatico, account
da verificare): si valuterà solo su tua richiesta. Il database rifiuta di preparare un messaggio senza consenso, con
consenso revocato, con un modello non approvato, o promozionale senza consenso promozionale. Il testo inviato non è
salvato (si ricostruisce dal modello); restano data, scopo, modello, autore ed esito.

## D-16 Consensi registrati, non importati — DECISA (M5)
Un consenso vale solo con data e fonte ("modulo privacy firmato in studio"…), inseriti da una persona sulla scheda.
L'import CSV non accetta colonne di consenso: evita di trasformare elenchi senza prova in autorizzazioni a scrivere.

## D-17 Consulenza: effetto dei costi, non selezione di prodotti — DECISA (M6)
Il calcolo applica gli stessi scenari (scritti dal consulente) ai costi documentati dei prodotti scelti dal consulente.
Non ordina, non premia, non esclude prodotti per convenienza: l'unica esclusione è per costi non verificati, sempre
dichiarata. Nessuna valutazione di adeguatezza: richiede questionario e procedura (fuori da M6).

## D-18 PDF deterministici e archiviati con impronta — DECISA (M6)
PDF generati sul server con pdf-lib e font standard (nessun servizio esterno, nessun costo). Data e metadati fissati
dal contenuto, quindi lo stesso contenuto produce lo stesso file. Il contenuto congelato, la versione del template e lo
SHA-256 sono salvati in `generated_reports`, tabella in sola aggiunta. Logo dello studio: non ancora configurabile.

## D-19 Opportunità con regole fisse, non AI — DECISA (M7)
I suggerimenti nascono da regole deterministiche su dati verificati e su quanto il cliente ha dichiarato in una
consulenza finalizzata (oggi: orizzonte ≥ periodo di detenzione raccomandato; obiettivo previdenziale con prodotto
previdenziale). Un'incompatibilità documentata esclude il cliente; dati mancanti non lo includono mai. Nessun punteggio
né ordinamento per "propensione"; nessun uso di età o altre caratteristiche personali. È una compatibilità preliminare,
distinta dal mercato di riferimento e dall'adeguatezza, che Finance Desk non registra.

## D-20 Assistente AI solo su documenti di prodotto — DECISA (M7)
Fornitore intercambiabile (`AssistantProvider`); oggi Anthropic, Claude Opus 5.5, con citazioni native sui documenti e
riserva lato server (`fallbacks: "default"`) in caso di rifiuto. Si inviano solo domanda e documenti di prodotto dello
studio (testo pagine e dati verificati), mai dati di clienti: controllo deterministico sulla domanda (nomi di tutti i
clienti dello studio via `app_text_mentions_client`, codice fiscale, IBAN, email, telefono, date). Doppio interruttore:
configurazione del server e attivazione del titolare. Budget mensile stimato prima dell'invio, costo reale registrato
dopo; il controllo non è atomico tra richieste simultanee (scarto massimo: una domanda). Attivarlo comporta un servizio
a pagamento e un trattamento presso un fornitore esterno: decisione del titolare (DPA, informativa).


## D-21 Portafogli importati come fotografie — DECISA (M8)
Ogni import crea un portafoglio nuovo e immutabile (data, file d'origine, chi l'ha importato); per correggere si
elimina e si reimporta. Le righe si possono aggiungere solo entro 10 minuti dalla creazione e solo dall'autore. I costi
correnti si stimano solo per i titoli con ISIN collegato a un dato verificato di un documento corrente, con la fonte;
la quota non coperta è dichiarata. Nessun prezzo di mercato viene scaricato.

## D-22 Previdenza in termini reali — DECISA (M8)
Il calcolo lavora con rendimenti reali (al netto dell'inflazione indicata), rendita anticipata mensile per gli anni di
erogazione indicati, nessuna fiscalità. La pensione pubblica è un dato inserito dal consulente con la sua fonte
(es. simulazione INPS): Finance Desk non la stima.

## D-23 Calendario senza promemoria esterni — DECISA (M8)
Gli appuntamenti vivono solo in Finance Desk; nessun invito, sincronizzazione o messaggio al cliente. Il titolare e
l'amministratore possono fissare appuntamenti per un collega attivo; gli altri solo per sé, con i propri clienti.
Orari salvati in UTC e mostrati nel fuso di Roma.

## D-24 Backup cifrato in un solo file — DECISA (M8)
AES-256-GCM, chiave da passphrase con scrypt, manifesto con conteggi e impronte; ogni ripristino si verifica da solo
e scrive solo in cartelle vuote. Il ripristino non sovrascrive mai i dati in uso: lo scambio delle cartelle è manuale,
ad app ferma.

## D-25 Import dei contenuti di BG PRODOTTI (`kb.js`) — AUTORIZZATA DAL TITOLARE il 14/12/2026
Il titolare ha scritto: "questa è un app personale tra consulenti quindi ci può essere tutto sopra". I contenuti di
`kb.js` (32 prodotti, 11 categorie, 59 fonti, schede banca, case PAC) si importano con uno script che legge il file
al momento dell'import e scrive solo nel database (fuori da git). Il file e i suoi contenuti non entrano mai nel
repository, nei test o nei seed. I dati importati restano "non verificati" e marcati come provenienti da BG PRODOTTI;
non compaiono come fonte nei PDF per i clienti finché non sono collegati a un documento ufficiale. Rischio residuo,
decisione del titolare: parte delle fonti è riservata; la condivisione con altri consulenti va valutata con la banca.

## D-26 Catalogo gestito solo dal titolare — DECISA dal titolare il 14/12/2026
Nessun ruolo può creare prodotti, caricare documenti, verificare dati o modificare fonti dall'app web: `isWriter` restituisce
sempre falso e le azioni rifiutano anche se chiamate direttamente. Il catalogo si aggiorna solo con gli script
(`import:bg`, `import:pdfs`, `organize:bg`, `range:bg`) lanciati dal titolare tramite Claude, e con il controllo automatico delle fonti.

## D-27 Secondo fattore con impronta / Face ID (passkey) al posto dell'app Authenticator — DECISA dal titolare il 14/12/2026
Si usa il fattore WebAuthn di Supabase Auth (livello aal2, quindi `decideAccess` non cambia). Chi ha già l'Authenticator inserisce
un ultimo codice, registra la passkey e il fattore TOTP viene rimosso. La passkey è legata al dominio: in produzione va registrata
di nuovo sul dominio definitivo. Va attivato WebAuthn nel pannello Supabase (Authentication → Multi-Factor).

## D-28 Pianificazione con l'AI — DECISA dal titolare il 14/12/2026
Il titolare chiede un assistente con cui ragionare sul piano di un cliente. Confini: parla con il consulente, non con il cliente;
propone ipotesi di lavoro usando solo il catalogo (strumenti di ricerca) e fa i numeri solo con il motore deterministico
(strumenti di simulazione); non dichiara un prodotto "adatto/adeguato" (la valutazione di adeguatezza resta al consulente);
blocca nomi e dati personali (guardia esistente); rispetta interruttore e budget mensile; ogni scambio va nel registro AI.

## D-29 Radar prodotti — DECISA dal titolare il 14/12/2026
Ogni versione di una fonte controllata è conservata in `source_versions` (migrazione 0020): niente sovrascritture
silenziose. Il confronto è testuale (frase, poi parola) e mette in evidenza percentuali e importi cambiati; non
interpreta il significato e non aggiorna da solo i dati verificati delle schede. Solo titolare o amministratore segnano
un cambiamento come visto (regola nel database). La prima versione di ogni fonte è la base e non conta come cambiamento.
Cambiare il modo in cui si estrae il testo dalle pagine farebbe risultare "cambiate" tutte le fonti: va evitato o
accompagnato da una nuova base.

## D-30 Scheda in breve e confronto — DECISA dal titolare il 15/12/2026
La scheda e il confronto a schermo uniscono archivio interno e documenti ufficiali, ma ogni valore dichiara la sua
provenienza: verificato, da verificare (lettura automatica, con documento e pagina) o archivio interno (non verificato,
con il titolo della fonte quando c'è). I dati da verificare non sono presentati come certi. I PDF per il cliente
continuano a usare solo dati verificati sui documenti ufficiali: l'archivio interno non compare mai nei documenti per i clienti.

## D-31 Ricerca automatica dei KID ufficiali — DECISA il 17/12/2026 (richiesta del titolare "potenziamolo")
L'app cerca i KID sulle pagine pubbliche degli emittenti elencate in `KID_SITES` (oggi BG Vita): solo pagine pubbliche,
robots.txt rispettato, user agent dichiarato, una richiesta ogni 1,5 s, al massimo una ricerca al giorno, nessun login né
modulo. Un documento è collegato a un prodotto solo se il nome della pagina coincide col nome nel catalogo (un nome simile
non basta). I dati letti restano "da verificare". Il KID vero (riconosciuto dal contenuto) è sempre il documento corrente
del prodotto; gli altri documenti ufficiali gli stanno dietro. Le vecchie fonti non vengono cancellate: la loro storia resta
nel Radar. Il sito di LUX IM oggi ha un certificato non valido: non viene letto finché non è sistemato.

## D-32 Stampa: si legge solo l'articolo — DECISA il 17/12/2026 (richiesta del titolare)
Per le fonti non ufficiali si conserva solo il corpo dell'articolo (contenitori tipici dei siti di notizie, poi l'<article>
più lungo, poi <main>; se non si trova nulla di sensato, la pagina intera). Cambiare il metodo di lettura farebbe risultare
cambiate tutte le fonti (vedi D-29): per questo, dopo ogni cambio di metodo, si esegue `radar:rebaseline`, che registra il
nuovo testo come versione di partenza già vista. Le fonti ufficiali non cambiano metodo.

## D-33 · Listino fondi dalle relazioni ufficiali (17/12/2026)
I rendimenti dei fondi si calcolano dal valore della quota pubblicato nelle relazioni annuali e semestrali della società di
gestione, non da siti di terzi che vietano la copia dei dati. Conseguenza: lo storico parte dagli anni presenti nelle
relazioni oggi online e cresce di un anno a ogni nuova relazione. Le classi a distribuzione sono escluse dal calcolo.

## D-34 · Mercati: dati BCE, quotazioni solo con link (17/12/2026)
Tassi, rendimenti dei titoli di Stato, cambi e inflazione vengono dalle statistiche pubbliche della BCE, il cui riutilizzo è
consentito citando la fonte. Indici, azioni ed ETF restano collegamenti alle pagine di Borsa Italiana e TradingView, che vietano
la copia automatica; un fornitore di quotazioni con licenza è a pagamento e va attivato dal titolare. Collegamenti al sito del
titolare, Il Caffè della Finanza.

## D-35 · Colleghi solo su invito del titolare (17/12/2026)
Il titolare ha scelto "solo su invito" (sostituisce "solo il mio account, senza registrazioni"). Nessuna registrazione
libera: l'invito nasce dalla riga di comando (tramite Claude), vale 7 giorni e una volta. Al momento della registrazione il
collega inserisce i dati che compaiono sui suoi report; poi si modificano solo tramite Claude. L'account di accesso è creato
lato server con la chiave di servizio Supabase, che resta solo nel file locale di configurazione.
