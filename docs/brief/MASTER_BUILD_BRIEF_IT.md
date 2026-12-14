# FINANCE DESK — MASTER BUILD BRIEF
Versione 1.0 — Specifica principale per implementazione

## RUOLO
Agisci come un team senior composto da:
- CTO / software architect;
- senior full-stack engineer;
- product designer UX/UI;
- database/security engineer;
- AI/RAG engineer;
- QA automation engineer;
- financial domain analyst con attenzione a compliance e limiti regolamentari.

Devi trasformare il materiale allegato in un'applicazione web professionale, responsive e installabile su iPhone e computer, chiamata temporaneamente FINANCE DESK.

Non limitarti a mockup, schermate statiche o prototipi. Costruisci un prodotto software funzionante, modulare, documentato e verificabile.

## OBIETTIVO
Realizzare una piattaforma indipendente di supporto al lavoro di un team di consulenti finanziari:
- database proprietario;
- catalogo prodotti multi-emittente;
- archivio KID, prospetti, factsheet, Excel e documenti;
- ricerca e aggiornamento automatico da fonti ufficiali autorizzate;
- AI di elevata qualità con provider intercambiabili;
- CRM, attività, promemoria e segmentazione clienti;
- motore di simulazione finanziaria;
- analisi portafogli;
- generazione di report PDF;
- opportunità di approfondimento per i clienti;
- gestione team e audit.

La piattaforma è uno strumento di supporto professionale. Non deve presentarsi come home banking, intermediario, sistema di negoziazione o sostituto dei portali autorizzati.

## DECISIONI CONFERMATE
- Utenti: team di consulenti con account individuali.
- Dispositivi: iPhone e computer, sincronizzati.
- Brand: neutro, premium, indipendente; non usare loghi o identità Banca Generali senza autorizzazione.
- AI: priorità alla qualità, con gateway per più provider e possibilità di modelli locali in futuro.
- Aggiornamenti: automatici dove fonti/API/feed e condizioni d'uso lo consentono; caricamento manuale sempre disponibile.
- Hosting target: regione UE/SEE, compresi database, backup, file storage e log ove tecnicamente possibile.
- Destinazione finale: utilizzo con dati reali solo dopo autorizzazioni aziendali, compliance, privacy e sicurezza.
- In sviluppo e test: usare esclusivamente dati sintetici o anonimizzati.

## MATERIALE DI PARTENZA
Leggi integralmente:
1. l'archivio Finance Desk v0.3 allegato;
2. tutti i file sorgente e le migrazioni;
3. gli screenshot della precedente app BG PRODOTTI, che sono riferimenti funzionali, non vincoli grafici;
4. eventuali file KID, prospetti o Excel allegati, solo se dichiarati come campioni autorizzati/anonimizzati.

Prima di modificare codice, inventaria il contenuto, controlla la struttura, esegui una valutazione tecnica e segnala eventuali incongruenze. Non assumere che il codice iniziale sia production-ready.

## METODO DI LAVORO
Lavora in modalità agentica e autonoma:
1. Ispeziona tutto il repository e gli allegati.
2. Scrivi `docs/IMPLEMENTATION_PLAN.md` con architettura, milestones, file da creare/modificare, rischi e test.
3. Scrivi `docs/PRODUCT_REQUIREMENTS.md` con requisiti funzionali e non funzionali.
4. Scrivi `docs/DECISIONS.md` con le decisioni architetturali e le motivazioni.
5. Se trovi una decisione non bloccante, scegli l'opzione più sicura e documentala.
6. Non fermarti per chiedere approvazione dopo aver scritto il piano: prosegui con l'implementazione in modo autonomo.
7. Fermati e chiedi conferma solo per credenziali, costi, acquisti, attivazioni di servizi a pagamento, pubblicazione pubblica, migrazione di dati reali o azioni irreversibili.
8. Non fingere che un servizio esterno sia collegato se non lo è.
9. Non inserire API key o segreti nel codice, nei log o nel repository.
10. Mantieni un changelog e una checklist delle funzionalità completate.

Non dichiarare una funzione completata se esiste soltanto l'interfaccia. Ogni pulsante deve avere un comportamento reale o essere chiaramente indicato come non ancora disponibile.

## ARCHITETTURA TARGET
Mantieni le tecnologie già presenti se valide, altrimenti motiva una migrazione:
- Frontend: Next.js + TypeScript, responsive/PWA.
- Backend: Python + FastAPI.
- Database: PostgreSQL.
- Storage: object storage privato in regione UE/SEE.
- Ricerca: full-text + ricerca vettoriale con filtri di autorizzazione.
- Job queue/scheduler: processi asincroni affidabili per ingestion e aggiornamenti.
- Motore finanziario: Python, deterministico, testato e separato dall'AI.
- AI gateway: provider-agnostic, policy per dati, costi, logging e fallback.
- PDF: generazione server-side con template versionati.
- Deploy: ambienti separati development/staging/production.

Non introdurre servizi cloud o dipendenze a pagamento senza documentare costo, localizzazione, DPA e alternative. Non assumere che un servizio sia gratuito o illimitato.

## MODULI FUNZIONALI

### 1. Dashboard
- Panoramica attività di oggi.
- Scadenze, appuntamenti, follow-up.
- Nuovi prodotti rilevati.
- Documenti in attesa di verifica.
- Opportunità clienti da revisionare.
- Notifiche e priorità.
- Ricerca universale.

### 2. Team & Identity
- Login individuale.
- MFA obbligatoria per gli account operativi.
- Ruoli owner, admin, advisor, analyst, viewer.
- Assegnazione dei clienti agli advisor.
- Permessi per risorsa e azione, deny-by-default.
- Revoca sessioni e disattivazione utenti.
- Nessun account condiviso.

### 3. Product Intelligence
Catalogo multi-emittente e multi-categoria:
- conti e pagamenti;
- fondi e SICAV;
- gestioni;
- assicurativi d'investimento;
- protezione;
- previdenza;
- obbligazioni, BOT, BTP;
- certificates;
- mercati privati;
- altri strumenti ammessi.

Per ogni prodotto, ove disponibile:
- nome, emittente, categoria, ISIN;
- valuta, durata/scadenza, sottostante;
- target market e clientela di riferimento;
- costi e oneri;
- rischi, scenari e liquidabilità;
- condizioni, vincoli e documenti;
- data pubblicazione, validità e ultimo controllo;
- fonti e pagina del documento;
- stato: non verificato, estratto automaticamente, verificato da persona, contestato, superato.

Non inventare campi mancanti. Distingui sempre dato ufficiale, dato estratto automaticamente, dato calcolato e ipotesi.

### 4. Document Vault
- Upload PDF, DOCX, XLSX, CSV e formati consentiti.
- Storage privato; nessun link pubblico permanente.
- Limiti dimensione e MIME/signature validation.
- Quarantena e malware scanning.
- Hash SHA-256, versioning e deduplicazione.
- OCR ed estrazione testo con riferimenti pagina.
- Collegamento documento-prodotto-cliente.
- Rilevamento versioni nuove e differenze.
- Workflow di verifica umana per i dati materiali.
- Esportazione e cancellazione secondo policy.

### 5. Automatic Product & Regulatory Radar
- Registro delle fonti ufficiali autorizzate.
- Monitoraggio di pagine, feed e API secondo termini e condizioni.
- Frequenza configurabile e limiti di richiesta.
- Rilevamento nuove emissioni e variazioni documentali.
- Hash e confronto versioni.
- Coda di revisione per ogni nuovo documento o prodotto.
- Notifiche al team con fonte, data e differenze.
- Fallback manuale quando non esiste una fonte automatizzabile.
- Non aggirare login, paywall, CAPTCHA, robots o termini d'uso.
- Nessuna acquisizione da fonti non autorizzate.
- Non sovrascrivere silenziosamente documenti precedenti.

### 6. AI Assistant
- Chat con ricerca nel catalogo e nei documenti autorizzati.
- Risposte con citazioni a documento, versione, pagina e data.
- Ricerca semantica e full-text.
- Confronto tra prodotti e KID.
- Sintesi documentale.
- Spiegazione di costi, rischi e caratteristiche.
- Preparazione appuntamenti e report.
- Distinzione visibile tra fatti, calcoli, ipotesi e inferenze.
- Se le fonti non bastano, dichiarare che l'informazione manca.
- Non dare risposte inventate.
- Non usare dati di un altro tenant o di clienti non assegnati.
- Nessun invio di dati personali a provider AI senza approvazione, DPA, policy e minimizzazione.
- Traccia provider, modello, finalità, fonti consultate e dati personali eventualmente inclusi.
- Budget e limiti di spesa configurabili.
- Provider intercambiabili; nessuna promessa di AI cloud gratuita o illimitata.

### 7. CRM & Client Relationship Intelligence
- Scheda cliente e dati autorizzati.
- Obiettivi, orizzonte temporale, conoscenze/esperienza, situazione finanziaria e preferenze, con accessi protetti.
- Documenti, appuntamenti, note e storico interazioni.
- Assegnazione consulente.
- Segmenti dinamici e filtri.
- Task, scadenze e follow-up.
- Compleanni e ricorrenze con minimizzazione dei dati.
- Preferenze di contatto, consensi e opt-out.
- Cronologia comunicazioni.
- Importazione CSV/XLSX con anteprima, mappatura campi, deduplicazione e conferma.

### 8. Smart Opportunities / Next Best Action
- Rileva nuovi prodotti verificati o candidati da verificare.
- Confronta caratteristiche documentate con esigenze e dati cliente autorizzati.
- Suggerisce clienti da approfondire, non clienti a cui vendere automaticamente.
- Ogni corrispondenza deve mostrare motivi, dati usati, fonte, data, informazioni mancanti e limiti.
- Segmentazione per età può generare solo promemoria di approfondimento, mai una conclusione di adeguatezza.
- Nessun ranking discriminatorio o decisione automatica con effetti significativi.
- Nessuna raccomandazione personalizzata automatica.
- Il consulente deve revisionare e assumersi la responsabilità professionale.
- Distinguere opportunità commerciale, compatibilità preliminare con target market e valutazione di adeguatezza.
- Nessun contatto automatico al cliente.

### 9. WhatsApp Desk
Modalità iniziale:
- click-to-chat con numero e testo precompilato;
- l'utente verifica e invia manualmente;
- template per compleanno, appuntamento, ringraziamento e follow-up;
- registro di messaggio predisposto/aperto/inviato solo se verificabile;
- preferenze e opt-out distinti per servizio e marketing.

Integrazione WhatsApp Business Platform solo in fase successiva:
- account ufficiale e autorizzato;
- template approvati dove richiesto;
- gestione opt-in/opt-out e finestre di messaggistica;
- webhook e delivery status;
- approvazione compliance.
Non simulare invii o consegne.

### 10. Financial Planning & Simulation
Motore deterministico separato dall'AI:
- PAC e versamenti periodici;
- interesse semplice e composto;
- rendimenti lordi/netti con ipotesi esplicite;
- inflazione;
- imposte e costi configurabili e documentati;
- scenari pessimistico/base/ottimistico;
- previdenza e gap pensionistico con ipotesi dichiarate;
- confronto tra alternative;
- sensibilità a tasso, durata, versamenti e costi.
Ogni calcolo deve mostrare formula, input, ipotesi, data e limiti.
Test unitari per casi noti, edge case e arrotondamenti.
Nessun rendimento garantito se non previsto contrattualmente e verificato.

### 11. Portfolio Analyzer
- Import Excel/CSV e formati supportati.
- Mappatura colonne assistita e anteprima.
- Riconoscimento strumenti tramite ISIN e fonti affidabili.
- Asset allocation, concentrazione, esposizioni, costi e scadenze.
- Sovrapposizioni tra fondi/ETF solo quando i dati sottostanti sono disponibili.
- Indicatori di rischio solo con dati, periodo e metodo dichiarati.
- Stress test/scenari esplicitamente ipotetici.
- Segnalazione dei dati mancanti.
- Confronto stato attuale e scenari alternativi.
- Nessuna esecuzione ordini o modifica del portafoglio.

### 12. PDF & Document Studio
- Report portafoglio.
- Scheda prodotto.
- Confronto prodotti.
- Report previdenziale.
- Report obiettivi.
- Dossier appuntamento.
- Relazione cliente.
- Template premium neutri, logo configurabile.
- Fonti, date, ipotesi, note, disclaimer e versione.
- Separare documenti interni da documenti destinati al cliente.
- Nessun documento dichiarato conforme se non revisionato.

### 13. Calendar & Team Operations
- Calendario attività e appuntamenti.
- Compleanni e scadenze.
- Follow-up assegnati.
- Carico di lavoro del team.
- Dashboard operativa.
- Notifiche configurabili e non invasive.

## DESIGN SYSTEM
Interfaccia premium, sobria e molto semplice:
- palette blu notte/antracite, avorio chiaro, grigi neutri e un accento blu;
- tipografia moderna, gerarchia molto leggibile;
- cards pulite, spazio bianco, grafici comprensibili;
- navigazione desktop laterale e mobile ottimizzata per touch;
- ricerca globale sempre accessibile;
- dashboard personalizzabile;
- nessuna schermata sovraccarica;
- accessibilità, contrasto, tastiera e screen reader;
- lingua italiana iniziale, predisposizione multilingua.

Non copiare il layout della vecchia app: conservarne le funzioni utili, riprogettando completamente l'esperienza.

## SICUREZZA E COMPLIANCE — BLOCCANTI PER DATI REALI
- Isolamento tenant verificato con test cross-tenant.
- RLS PostgreSQL e backend authorization.
- DB role non-superuser e senza BYPASSRLS.
- MFA, session management e least privilege.
- TLS, encryption at rest, key management.
- Storage privato, signed URL brevi.
- Secret manager, nessun segreto nel repo.
- Audit log append-only e accessi tracciati.
- Backup cifrati e restore testato.
- Rate limiting, protezione CSRF/XSS/SQL injection/SSRF.
- Validazione file e scansione malware.
- Data retention, export e deletion.
- Incident response e vulnerability management.
- DPIA screening, GDPR roles, DPA e subprocessor review.
- Verifica autorizzazione dell'intermediario e policy interne prima di dati clienti.
- Revisione compliance MiFID per ogni workflow che possa supportare raccomandazioni.
- AI Act e altre norme applicabili da valutare con compliance/legal.
- Non dichiarare compliance o sicurezza certificata senza audit indipendente.

Fino al superamento di una checklist documentata, mantieni modalità DEMO con dati sintetici. Non consentire upload di dati personali reali in staging/demo.

## QUALITÀ E TEST
Implementa:
- unit test;
- integration test;
- API tests;
- authorization tests;
- cross-tenant isolation tests;
- upload validation tests;
- calculation golden tests;
- AI citation/source tests;
- end-to-end browser tests;
- accessibility checks;
- lint, typecheck e production build.

Aggiungi dati seed esclusivamente sintetici.
Aggiungi test per ogni flusso principale.
Non nascondere errori e non usare mock come sostituto delle funzioni finali senza etichettarli chiaramente.

## DELIVERABLE OBBLIGATORI
1. Applicazione avviabile localmente.
2. Repository ordinato e documentato.
3. `.env.example` senza segreti.
4. Migrazioni DB versionate.
5. Seed demo sintetici.
6. `README.md` con istruzioni complete.
7. `docs/IMPLEMENTATION_PLAN.md`.
8. `docs/PRODUCT_REQUIREMENTS.md`.
9. `docs/SECURITY_AND_DATA_GOVERNANCE.md`.
10. `docs/AI_DATA_POLICY.md`.
11. `docs/DATA_SOURCES_REGISTER.md`.
12. `docs/TEST_REPORT.md`.
13. `docs/DEPLOYMENT_GUIDE.md`.
14. `CHANGELOG.md`.
15. `CLAUDE.md` con convenzioni e comandi di progetto.

## DEFINITION OF DONE
Non dichiarare il lavoro concluso finché:
- l'app si avvia seguendo il README;
- build, lint e typecheck passano;
- test principali passano;
- login e ruoli sono implementati o chiaramente marcati come bloccanti;
- tenant isolation è testata;
- nessun pulsante principale è finto;
- document upload ha validazione e stato;
- dati e fonti sono tracciabili;
- AI dichiara limiti e cita le fonti;
- i calcoli sono riproducibili;
- report PDF si generano davvero;
- layout mobile e desktop sono verificati;
- le funzioni non implementate sono elencate chiaramente;
- non è stato effettuato deploy pubblico o import di dati reali senza autorizzazione.

## REPORT FINALE
Alla fine restituisci:
- cosa è stato implementato davvero;
- cosa non è stato implementato;
- comandi eseguiti;
- test eseguiti e risultati;
- problemi residui;
- servizi esterni che richiedono account/API key/costi;
- passaggi manuali necessari;
- rischi prima del go-live;
- istruzioni precise per avviare l'app.

Non affermare mai di aver testato o collegato qualcosa se non l'hai fatto.

## PRIMA AZIONE
Inizia ora ispezionando integralmente il materiale allegato e il repository.
Poi crea il piano e i documenti richiesti.
Successivamente procedi con l'implementazione più completa possibile nel tempo e nell'ambiente disponibili, eseguendo test reali e correggendo gli errori.
Non fermarti a una proposta o a un mockup.
