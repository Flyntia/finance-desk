# Changelog

## 1.19.1
- Listino fondi: la quota del giorno arriva ogni mattina dalle pagine ufficiali dei comparti LUX IM (link trovati sulla pagina prodotti di BG Fund Management Lux).
- Rimosso il link a Borsa Italiana che non trovava i fondi: ora punta al sito ufficiale.

## 1.19.0 — 19/12/2026 · Schede prodotto con fonti ufficiali, listino aggiornato ogni giorno, simulatori dal vivo

- **Schede prodotto**: in alto il link alla pagina ufficiale del prodotto; sezione «Come funziona, come si apre, esempi»
  sempre visibile; i numeri del KID in riquadri, con link alla fonte ufficiale. Tolti dalla scheda i file PDF caricati,
  i nomi dei file e i pulsanti «Scheda PDF»: il KID si carica ancora (menu «Aggiorna i dati dal KID») ma serve solo a
  leggere i numeri.
- **Listino fondi**: schede per fondo con ultimo valore della quota e data, rendimento da inizio anno, degli ultimi 3 anni,
  anno migliore e peggiore, grafico dell'andamento; la tabella per anno resta in «Tabella anni». L'aggiornamento
  giornaliero legge l'ultima quota dalle pagine ufficiali dei fondi della società di gestione (rispettando robots.txt),
  non più solo dalle relazioni semestrali.
- **Simulatori dal vivo**: cursori al posto dei moduli, risultati e grafico che cambiano subito; PAC e versamento unico con
  tre scenari (prudente, medio, favorevole) con il metodo di BG PRODOTTI (`scenarioBand` nel motore). Aliquote IRPEF 2026: 23/33/43%.

## 1.18.1 — 18/12/2026

- Accesso solo con email e password (decisione del titolare): tolta la verifica con impronta/Face ID, che Supabase non permette più di attivare sul progetto. Inviti e sessioni registrate restano invariati.

## 1.18.0 — 17/12/2026 · Pronta per andare online gratis, installabile sul telefono

- **Online senza costi** (guida in `docs/ONLINE.md`): app su Vercel, database e file su Supabase (regione UE),
  aggiornamento giornaliero automatico su GitHub Actions. Il Mac non serve più per tenere aggiornati fonti, KID,
  listino fondi e mercati.
- File (KID, report, allegati della chat) salvati nel database online, leggibili solo dal server (migrazione 0025).
  Tabelle dell'app escluse dall'accesso pubblico di Supabase.
- Avviso negli "Spunti di oggi" se l'aggiornamento automatico si ferma per 3 giorni.
- Copia iniziale dei dati **senza i dati dei clienti** (`npm run cloud:copia`), con prova a secco.
- **App sul telefono**: si aggiunge alla schermata Home (icona Finance Desk, si apre a tutto schermo come
  un'app). Niente zoom: né con le dita, né toccando un campo (testo dei campi a 16 px sul telefono); tabelle larghe
  scorrevoli invece di allargare la pagina.

## 1.17.0 — 17/12/2026 · Spunti di oggi (gratuiti, senza AI)

- In **Home** e in **Opportunità** il riquadro **"Spunti di oggi"**: regole fisse sui tuoi dati, ognuna con la sua fonte e
  un link per agire:
  - documento ufficiale cambiato negli ultimi 30 giorni per un prodotto che i tuoi clienti hanno in portafoglio;
  - titoli in scadenza entro 60 giorni (con importo e numero di clienti);
  - appuntamenti dei prossimi 7 giorni da preparare con il dossier;
  - clienti senza contatti registrati da oltre 12 mesi;
  - attività scadute;
  - portafogli con almeno il 30% in liquidità o monetario, messi accanto al tasso BCE sui depositi.
- Contano solo l'ultimo portafoglio di ogni cliente e i clienti che puoi vedere. Nessun costo, nessuna AI; non sono
  raccomandazioni né valutazioni di adeguatezza e nessun cliente viene contattato.
- Piano della fase 6 aggiornato con la decisione: per ora solo gratuito, poi un'unica soluzione da 20–50 €/mese.

## 1.16.0 — 17/12/2026 · Fase 5, parte 2: chat tra consulenti

- **Nuova voce "Chat"** nel menu, con il numero dei messaggi non letti in rosso:
  - conversazioni a due con ogni collega dello studio e il gruppo **"Tutto lo studio"**;
  - **documenti** allegati (PDF, PNG, JPEG fino a 10 MB, tipo controllato sul contenuto del file) oppure **un proprio report**
    già generato, scelto da un elenco;
  - **notifiche del browser** (pulsante "Attiva le notifiche"): con l'app aperta, anche in un'altra scheda, arriva l'avviso con
    mittente e anteprima; un clic apre la conversazione. Il titolo della scheda mostra i non letti.
- **Riservatezza** (migrazione 0024): ogni conversazione la leggono e scrivono solo i suoi partecipanti, regola imposta dal
  database; nessuno può scrivere a nome di un altro, modificare messaggi o allegare file di un altro studio; chi è in sola
  lettura legge ma non scrive. Gli allegati si scaricano solo da chi partecipa alla conversazione.
- Corretta la classe `sr-only`, che mancava: le etichette nascoste (es. ricerca del Listino fondi) ora non si vedono.

## 1.15.0 — 17/12/2026 · Fase 5, parte 1: colleghi su invito

- **Inviti** solo dal titolare tramite Claude: `npm run consulente:invita -- --email <email> --nome "Nome Cognome"`
  stampa un link personale, valido 7 giorni e usabile una volta; `--revoca` lo annulla. Un nuovo invito sostituisce il
  precedente. Nel database resta solo l'impronta (SHA-256) del link (migrazione 0023, invisibile all'app).
- **Registrazione con i dati del consulente**: dal link il collega inserisce nome, qualifica, sede, telefono, email da
  mostrare nei report, sito e logo facoltativi, poi sceglie la password (almeno 12 caratteri). Al primo accesso registra
  l'impronta o il Face ID come tutti. I dati finiscono sui suoi report; dopo la registrazione si cambiano solo tramite Claude.
- **Sicurezza**: l'account di accesso viene creato dal server con la chiave di servizio di Supabase
  (`SUPABASE_SERVICE_ROLE_KEY` in `apps/web/.env.local`, mai inviata al browser); se la registrazione non si completa
  l'account appena creato viene cancellato. Senza la chiave la pagina risponde "registrazioni non ancora attive".
- La pagina di accesso ora dice che si entra solo con l'invito del titolare.

## 1.14.0 — 17/12/2026 · Fase 4: aspetto professionale e report del consulente

- **Report col consulente che ha fatto l'accesso**: in alto a destra nella prima pagina di ogni PDF (proposte, schede prodotto,
  confronti, portafogli, previdenza, agenda) compaiono nome, qualifica, ufficio, telefono, email e sito del consulente
  collegato, sotto una linea rossa; nome e recapiti anche nel piè di pagina di ogni pagina. Il logo è quello del consulente,
  altrimenti quello dello studio. PDF nei colori del nuovo tema (nero, grigio, rosso).
- **Profili dei consulenti** (migrazione 0022, sola lettura dall'app): si impostano solo tramite Claude con
  `npm run consulente:profilo -- --utente <email> --titolo … --telefono … --email … --ufficio … --sito … --logo <png/jpg>`.
- **Immagini**: illustrazioni originali (nessun logo o foto di terzi) nelle testate di Home, Prodotti, Listino fondi, Mercati
  e Novità; in Home quattro riquadri illustrati per arrivare subito a Prodotti, Listino fondi, Mercati e Novità.
  Su telefono l'immagine resta dietro al testo, scurita.

## 1.13.0 — 17/12/2026 · Fase 3: Mercati

- **Nuova pagina "Mercati"** (nel menu dopo Listino fondi), in quattro categorie:
  - **Tassi e BCE**: tasso sui depositi BCE, rendimento dei titoli di Stato area euro a 1 anno (riferimento per i BOT);
  - **Titoli di Stato**: BTP e Bund a 10 anni e spread in punti, con link alle aste MEF e alle quotazioni di BOT e BTP sul MOT;
  - **Cambi e inflazione**: euro/dollaro, inflazione Italia e area euro;
  - **Indici, azioni, ETF e fondi**: collegamenti a Borsa Italiana, TradingView e al nostro Listino fondi.
- **Il Caffè della Finanza** (www.ilcaffedellafinanza.it): collegamenti alle sezioni In diretta, Dal mondo, Impara,
  Calcolatori e Archivio.
- **Un esempio pratico per ogni categoria**, con i numeri del giorno: cosa rendono 10.000 € al tasso BCE, cosa vale lo spread
  in euro di interessi, cosa fa l'inflazione a 100 €, come funziona un ETF. Calcoli nel motore (`spreadBps`, `yearlyInterest`).
- **Fonte**: statistiche pubbliche della BCE (data.ecb.europa.eu, riutilizzo consentito citando la fonte), lette in
  sottofondo all'avvio e ogni 6 ore; la pagina non aspetta mai il servizio BCE e tiene l'ultimo valore buono di ogni serie.
- Le quotazioni di indici, azioni ed ETF non vengono copiate: i siti che le pubblicano lo vietano. Si apre la loro pagina.

## 1.12.0 — 17/12/2026 · Fase 2: Listino fondi

- **Nuova pagina "Listino fondi"** (nel menu dopo Prodotti): per ogni comparto LUX IM il rendimento di ogni anno solare,
  da inizio anno, la media annua e il rendimento annualizzato, con il link alla relazione ufficiale e alla quotazione.
  Ricerca per nome o ISIN; le altre classi di ogni fondo si aprono con «Altre classi».
- **Fonte ufficiale**: le relazioni annuali e semestrali pubblicate da BG Fund Management Luxembourg (bgfml.lu). Il worker
  legge il valore della quota di ogni classe (`POST /fund-report`), l'app lo salva (migrazione 0021, sola lettura per gli
  utenti) e lo ricontrolla ogni giorno: quando esce una nuova relazione il listino si allunga da solo.
- **Calcoli nel motore** (`fundReturns`), con test su valori calcolati a mano. Le classi a distribuzione non hanno il
  rendimento calcolato (la quota scende quando paga la cedola).
- Primo caricamento: `npm run listino:aggiorna` (app ferma, worker acceso). Letti 711 classi di 123 comparti.
- **Limite**: le relazioni ufficiali pubblicate oggi coprono dal 31/12/2023 al 30/06/2026, quindi il listino parte con 2024,
  2025 e 2026 da inizio anno. Dieci anni di storico non sono pubblicati da nessuna fonte ufficiale consultabile in
  automatico; i siti che li mostrano (Borsa Italiana, Morningstar) ne vietano la copia.

## 1.11.0 — 17/12/2026 · Fase 1 del piano 2.x: prodotti e KID online

- **Menu essenziale**: Home, Prodotti, Novità, Simulatori, Clienti, Calendario, Opportunità, Messaggi, Pianifica (AI).
  Tolte Academy, Assistente (doppione di Pianifica), Team e Studio; Conoscenze resta raggiungibile solo dalla ricerca;
  tolto il link "Consulenze" che portava a una pagina vuota (le consulenze restano nella scheda cliente).
- **Modifiche solo tramite Claude**: oltre al catalogo (già bloccato), anche team e impostazioni sono chiusi: le pagine
  rimandano alla home e i loro moduli vengono rifiutati dal server.
- **Appunti personali nascosti** ovunque: schede prodotto, conteggi, ricerca, assistente AI. I file restano in archivio
  (nulla è stato cancellato).
- **"Apri il file ufficiale ↗"** su ogni documento scaricato da una pagina ufficiale (KID, DIP, condizioni…), sia nella
  scheda prodotto sia nella pagina del documento. Nella scheda la data "in vigore dal" prende il posto del nome del file.
- **Esempio pratico** in ogni scheda: un caso tipico per categoria e, se c'è il KID, quanto pesano i costi annui su
  10.000 € nel periodo consigliato (calcolo nel motore, con test).

## 1.10.2 — 17/12/2026

- Completato il nuovo aspetto: tolti gli ultimi colori blu del vecchio stile (chat di "Pianifica", riquadri, etichette,
  grafico del portafoglio). Chat con messaggi neri e avvisi con bordo rosso; pulsante "Invia" grigio quando non è
  utilizzabile. Barra in alto ordinata (ricerca larga, pulsanti su una riga) e menu su una riga sola, scorrevole se non c'è spazio.

## 1.10.1 — 17/12/2026

- **Pagine di giornale: solo il corpo dell'articolo.** Per le fonti di stampa il Radar legge l'articolo e scarta menu,
  colonne laterali, "articoli correlati", "più letti", commenti, pulsanti di condivisione, piè di pagina e la data del
  giorno stampata in testa. Così un nuovo articolo nella colonna laterale non risulta più come novità. Le fonti ufficiali
  sono lette come prima.
- Nuovo comando `npm run radar:rebaseline` (app ferma): rilegge le pagine di stampa col nuovo metodo e le prende come nuovo
  punto di partenza, senza creare falsi "cambiamenti". Eseguito: testo ridotto per esempio da 26.700 a 7.000 caratteri su
  BeBeez e da 30.000 a 13.600 su FondiOnline.

## 1.10.0 — 17/12/2026

- **Nuovo aspetto in stile sito Banca Generali Private**: intestazione nera, pagine bianche, rosso come colore d'accento,
  titoli marcati, angoli squadrati, menu a testo senza icone. Nessun logo o carattere della banca: solo lo stile.
- **Pagina delle novità riscritta in parole semplici**: niente più elenco di cifre, codici ISIN, orari al minuto o testo
  barrato parola per parola. Mostra "In breve" (cifre aggiornate, piccole modifiche alla pagina) e, solo se ci sono, le
  frasi nuove leggibili con "Testo nuovo" / "Al posto di". Menu, elenchi di fondi o società, codici e date del giorno
  vengono solo contati. Date scritte per esteso ("17 dicembre 2026").
- Tolto il pallino "N" degli strumenti di sviluppo che compariva sopra le pagine.

## 1.9.1 — 17/12/2026

- **Due prodotti BG Vita aggiunti al catalogo**: BG Custody Futuro Plus 2024 e BG Previdenza Attiva (chiuso a nuove
  adesioni), con la descrizione presa dalle pagine ufficiali. Il KID di BG Custody Futuro Plus 2024 e i documenti ufficiali
  di BG Previdenza Attiva (condizioni, regolamento) si sono collegati da soli.
- **Costi di uscita non più "0%" quando non è vero**: se il KID dice che i costi di uscita si pagano solo uscendo prima
  (es. nei primi 3 anni), la scheda lo scrive così invece di mostrare 0%. Corretti BG Custody Combo, BG Custody Futuro Plus
  2024 e BG Stile Esclusivo Special.
- **Un DIP non è un KID**: il DIP cita il KID nel testo e veniva scambiato per un KID. Ora conta come KID solo un documento
  che si apre con il titolo "Documento contenente le informazioni chiave".

## 1.9.0 — 17/12/2026

- **KID ufficiali trovati da soli**: l'app legge una volta al giorno le pagine pubbliche dei prodotti BG Vita (robots.txt
  rispettato, una richiesta ogni 1,5 secondi, nessun accesso riservato), trova il KID ufficiale e gli altri documenti
  ufficiali (DIP, condizioni di assicurazione, scheda costi, regolamento; mai i moduli), li scarica, li legge e li collega
  al prodotto con lo stesso nome. I nomi che non corrispondono a un prodotto del catalogo vengono solo segnalati.
  Prima prova: KID ufficiali di BG Stile Esclusivo, BG Stile Esclusivo Special, BG Custody Combo e BG Oltre, più 12 altri
  documenti ufficiali. Comando per farlo subito: `npm run kid:find` (app ferma, lettore avviato).
- **Il KID resta il documento di riferimento** del prodotto: condizioni e DIP aggiunti dopo non nascondono più i suoi dati.
- **Polizze multiopzione**: rischio ("da 1 a 5 su 7") e periodo consigliato ("da 2 a 6 anni") registrati come intervallo,
  non più ridotti a un solo numero.
- Nuovi tipi di documento: DIP, Condizioni di assicurazione, Scheda dei costi.

## 1.8.0 — 15/12/2026

- **Lettura dei KID migliorata** (lettore v2): riconosce le etichette spezzate su più righe, "livello N su 7", "Data del
  documento", "Compagnia", e legge i costi dalla tabella "Composizione dei costi" prendendo il valore della colonna (non le
  cifre della spiegazione). Per le polizze multiopzione registra l'intervallo (es. 2,26–2,29%, "secondo l'opzione scelta")
  invece di inventare un numero unico.
- **Niente dati da documenti che non sono KID**: un file conta come KID solo se lo dichiara in prima pagina. Tolti 12 dati
  letti per errore da presentazioni e listini (es. un codice di edizione scambiato per nome del prodotto).
- **Tipo di documento dal contenuto**: 7 file chiamati "KID" sono in realtà presentazioni "Specifiche di prodotto"; ora
  sono mostrati come tali, con l'avviso che al cliente va consegnato il KID ufficiale.
- Nuovo comando `npm run reextract:kid` (app ferma, lettore avviato): rilegge i PDF già caricati e sostituisce solo i dati
  letti in automatico, mai quelli già esaminati da una persona.

## 1.7.0 — 15/12/2026

- **Scheda in breve** in cima a ogni prodotto, con gli stessi campi per tutti: cos'è, a cosa serve, a chi si rivolge,
  cassetto, costi (ognuno con la sua fonte e il link), ISIN, rischio SRI, orizzonte, costi di ingresso/uscita/correnti/
  transazione/performance quando ci sono, rischi principali, documenti. Ogni dato dice da dove viene: **verificato**,
  **da verificare** (letto in automatico dal documento, con nome e pagina) o archivio interno. Elenco di cosa manca.
- **Confronto prodotti** su tutti i campi della scheda (prima mostrava solo i dati KID verificati, quasi sempre vuoti);
  righe vuote per tutti nascoste; colonna dei nomi fissa sul telefono.
- **"Confronta con un altro prodotto"** direttamente dalla scheda, con i prodotti della stessa categoria in cima.
- I PDF per il cliente restano solo con dati verificati sui documenti ufficiali (D-30).

## 1.6.0 — 14/12/2026

- **Radar prodotti** (pagina Novità): ogni versione delle fonti controllate viene conservata, mai sovrascritta. Per ogni
  cambiamento si vedono data, prodotti collegati, testo tolto (barrato rosso) e aggiunto (verde), e le **cifre cambiate**
  (percentuali e importi) in evidenza. Contatori: fonti controllate, cambiamenti degli ultimi 30 giorni, da guardare,
  non raggiungibili. Il titolare segna i cambiamenti come visti (D-29).
- La scheda prodotto mostra i cambiamenti recenti delle sue fonti.
- Documenti allineati allo stato reale dell'app (README con tabella "Cosa funziona oggi e cosa no", roadmap 2.0).

## 1.5.0 — 14/12/2026

- **Accesso con impronta o Face ID** (passkey) al posto dell'app Authenticator; passaggio automatico per chi l'aveva già.
- **Catalogo bloccato**: nessuno carica file, crea prodotti o modifica fonti dall'app; si aggiorna solo dal titolare (D-26).
- **Documenti spiegati**: ogni file mostra che cos'è (KID, Documento di sintesi, Foglio informativo, Regolamento, appunti…) e a cosa serve.
- **Domande dei clienti con risposta**: 67 risposte scritte per i 32 prodotti dell'archivio; domande di ripasso con risposta, spiegazione ed esempio.
- **Pianifica con l'AI**: chat per costruire un'ipotesi di piano per un cliente con prodotti della gamma e calcoli deterministici (D-28).
- **Simulatori**: PAC, versamento unico, PAC o unico, durata di un capitale (decumulo), tasse risparmiate con la previdenza.
- **Gamma completa**: confronto con il sito ufficiale Banca Generali Private; aggiunti 11 prodotti e servizi mancanti (Soluzioni Multibrand, Carte, Conto di base, Financial Advisory, Family Protection & Planning, Real Estate Advisory, Corporate Advisory, Generfid, BG Conio, Digital Wealth Management, Offerta ESG); le loro pagine ufficiali sono controllate in automatico. Tolto il prodotto demo.

## 1.4.0 — 14/12/2026

- Due modalità: **Semplice** (caratteri grandi, 5 voci, una ricerca) e **Pro** (tutti i moduli, ricerca in alto con il tasto "/", catalogo in tabella con area, sintesi e numero di documenti). Il cambio si ricorda per un anno.
- Ricerca più intelligente: riconosce le forme della stessa parola (costa/costi/costo), mette per primo il prodotto nominato nella domanda e mostra il campo che risponde (es. "Costi: canone annuo 50 €, azzerabile…"). Il primo risultato è evidenziato.
- Scheda prodotto: campi in ordine di lettura (in breve, a cosa serve, per chi, come funziona, costi, rischi…), senza codici interni della vecchia app; leggibile da telefono.
- Aggiornamento automatico delle fonti pubbliche all'avvio e ogni 6 ore, nello stesso processo dell'app.
- Correzione: una sola istanza del database locale per processo (prima l'aggiornamento automatico poteva danneggiarlo); gli script da riga di comando si rifiutano se l'app è accesa.
- Ricostruzione ripetibile del database: `db:reset`, `link:owner`, `import:bg`, `import:pdfs`, `organize:bg`.

## 1.3.0 — 2026-12-14 — Ricerca unica, modalità Semplice/Pro, aggiornamento automatico

- **Cerca tutto** (home e `/cerca`): una casella che trova prodotti, schede, pagine dei documenti caricati, aree banca,
  PAC e fonti pubbliche; ignora parole vuote e accenti; risultati con estratto e collegamento. Nessuna AI, nessun costo.
- **Modalità Semplice** (predefinita: caratteri grandi, 5 voci di menu, ricerca al centro) e **Pro** (menu completo,
  ricerca sempre in alto con tasto `/`, vista tabella e confronto dei prodotti). Si cambia con un pulsante in alto.
- **Catalogo a schede** raggruppato per area, con "in breve" e "a cosa serve"; la sintesi è in cima alla scheda prodotto.
- **Aggiornamento automatico** (`/novita`): ogni 6 ore il server rilegge le fonti pubbliche non controllate da 20 ore
  (rispetta robots.txt, una richiesta ogni 1,5 s); se un PDF ufficiale cambia lo scarica e lo aggiunge al prodotto.
  Si spegne con `FINANCE_DESK_SYNC=off`.
- Import di `kb.js` e dei PDF locali (`npm run import:bg`, `npm run import:pdfs`). Migrazioni `0018`, `0019`.

## 1.2.0 — 2026-12-14 — M8 Portafogli, previdenza, calendario, backup

### Aggiunto
- **Portafogli** (scheda cliente → Importa portafoglio): import da CSV/Excel esportato dalla banca con anteprima e
  colonne modificabili; analisi con totale, ripartizione per classe e valuta, concentrazione (prima posizione, prime 5,
  indice HHI, posizioni equivalenti), avvisi, costi correnti stimati solo dove esiste un dato verificato con fonte,
  scadenze nei 12 mesi, dati mancanti. PDF per il cliente e interno.
- **Calcolo previdenziale** (scheda cliente → Calcolo previdenziale): stima del divario tra reddito desiderato e
  pensione pubblica indicata dal consulente, in termini reali, con 1-3 scenari di rendimento e risparmio mensile
  aggiuntivo necessario. PDF. Non sostituisce l'estratto conto INPS.
- **Calendario** (`/calendario`): due settimane con appuntamenti, attività in scadenza, compleanni e scadenze dei titoli;
  nuovo appuntamento (titolare/amministratore anche per un collega), svolto/annullato; orari di Roma.
- **Carico del team** per titolare e amministratore: attività aperte, in ritardo, appuntamenti a 7 giorni (solo numeri).
- **Dossier appuntamento**: PDF interno di preparazione con contatti, attività, consulenze, portafogli e ultimi contatti.
- **Logo dello studio** (`/studio`) nei nuovi PDF; modello dei PDF `report-tpl-1.1`.
- **Backup cifrato** con verifica e ripristino: `npm run db:backup`, `db:backup:verify`, `db:restore`
  (`docs/BACKUP_AND_RESTORE.md`).
- `docs/GO_LIVE_CHECKLIST.md`, compilata voce per voce.
- Migrazione `0017`.

## 1.1.0 — 2026-12-14 — M7 Opportunità e assistente AI

### Aggiunto
- **Opportunità** (`/opportunita`): regole fisse (non AI) che segnalano i clienti da approfondire per un prodotto, solo se quanto dichiarato in una consulenza finalizzata è compatibile con i dati verificati del prodotto. Per ogni cliente: motivi, dati usati con fonte, informazioni mancanti, limiti. Ordine alfabetico, nessuna classifica, nessun contatto automatico. Il consulente decide: in valutazione, contatto pianificato, crea attività, scarta (firmato e registrato). Il database rifiuta qualsiasi esito di adeguatezza.
- **Assistente documentale** (`/assistente`, pacchetto `packages/assistant`): domande sui documenti di prodotto dello studio con risposte citate (prodotto, file, data, pagina o "dati verificati"). Spento di default: serve `AI_PROVIDER=anthropic` sul server e l'attivazione del titolare. Modello Claude Opus 5.5 con riserva automatica del fornitore in caso di rifiuto.
- **Protezioni dell'assistente**: le domande con nomi di clienti (anche di clienti che il consulente non vede), codice fiscale, IBAN, email, telefono o date di nascita non vengono inviate; senza documenti pertinenti non parte nessuna richiesta; budget mensile per studio che blocca prima di superarlo.
- **Registro AI** in sola aggiunta: chi, quando, fornitore, modello, scopo, documenti usati, citazioni, token, costo, esito. Il titolare vede il registro dello studio.
- Migrazioni `0015` e `0016`.

## 1.0.0 — 2026-12-14 — M6 Consulenza guidata e PDF

### Aggiunto
- **Consulenza guidata** (`/consulenze/[id]`, dalla scheda cliente): obiettivo, orizzonte, importo, ripartizione, scenari scritti dal consulente (nessun valore predefinito), fino a 4 prodotti discussi e/o costi a mano, note interne. Il calcolo applica gli stessi scenari ai costi verificati di ciascun prodotto: mostra l'effetto dei costi, senza classifiche né raccomandazioni. I prodotti senza costi verificati restano fuori dal calcolo, con il motivo.
- **Finalizzazione**: dati, fonti, ipotesi, formula e risultati vengono congelati; una consulenza finalizzata non si può più modificare (registro).
- **PDF** (pacchetto `packages/reports`, pdf-lib, nessun servizio esterno): proposta per il cliente o interna (le note solo nella versione interna), confronto prodotti, scheda prodotto. Ogni PDF riporta fonti con documento, data e pagina, ipotesi, avvertenze, versione del template (`report-tpl-1.0`), riferimento e "non revisionato dalla compliance".
- **Archivio PDF**: ogni documento è registrato con impronta SHA-256 (non modificabile né cancellabile dall'app); il download viene bloccato se il file non corrisponde. Rendering deterministico: stesso contenuto = stesso file.
- Migrazione `0014`; la prova end-to-end rilegge il PDF con il servizio documenti e controlla fonti e valori.

## 0.9.0 — 2026-12-14 — M5 Clienti, attività, compleanni, WhatsApp

### Aggiunto
- **Oggi** (home): attività in scadenza assegnate a te e compleanni del giorno, con link per preparare gli auguri.
- **Clienti** (`/clienti`): elenco con ricerca, creazione (il consulente diventa titolare del cliente che crea), scheda con dati, preferenze, compleanno, attività, storico contatti e messaggi.
- **Consenso WhatsApp**: si registra con data e fonte (obbligatorie, controllate dal database); la revoca prevale e blocca subito nuovi messaggi; ogni cambio finisce nel registro.
- **WhatsApp con messaggio precompilato**: solo con modello approvato e consenso; il consulente rivede il testo, apre WhatsApp e invia lui, poi registra l'esito ("inviato" crea anche il contatto nello storico). Il testo non viene salvato.
- **Modelli messaggi** (`/modelli`): bozze dai consulenti, approvazione solo di titolare/amministratore; modificare un testo approvato lo riporta in bozza.
- **Import CSV** (`/clienti/importa`): anteprima con errori riga per riga, nulla salvato prima della conferma; telefono, email e date validati; duplicati saltati; i consensi non si importano.
- Migrazione `0013`; dati demo con soli numeri inesistenti (+39 000…).

## 0.8.0 — 2026-12-14 — M4 Catalogo e Academy

### Aggiunto
- **Catalogo** (`/prodotti`): tabella con rischio (SRI), costi annui, costi di ingresso e periodo raccomandato, ciascuno con documento e pagina; filtri per testo o ISIN, emittente, categoria, SRI massimo e costi massimi. Un dato non verificato compare come "non verificato", mai con il valore letto automaticamente.
- **Confronto prodotti** (`/prodotti/confronta`): da 2 a 4 prodotti affiancati, solo dati verificati con fonte.
- **Academy** (`/academy`): quiz a scelta multipla e flashcard generati dai soli dati verificati, fonte sempre indicata, risposta controllata sul server; ripasso a intervalli 1-3-7-14-30 giorni (meccanica di BG PRODOTTI; nessuna domanda di `kb.js` riutilizzata). Un dato sostituito da una nuova versione del KID esce dalle domande finché non viene riverificato.
- Migrazione `0012`: progressi Academy personali (ognuno vede solo i propri), solo su dati verificati dello stesso studio.
- La prova end-to-end ora include anche una domanda dell'Academy.

## 0.7.0 — 2026-12-14 — M3 KID end-to-end

### Aggiunto
- **Caricamento dei KID** dalla scheda prodotto (titolari, amministratori, analisti): PDF fino a 10 MB, firma del file controllata, impronta SHA-256, stesso file mai duplicato.
- **Worker documenti** (`apps/api`, `npm run worker`): testo pagina per pagina e lettura dei dati standard del KID (ISIN con cifra di controllo, nome, ideatore, SRI, periodo raccomandato, costi di ingresso/uscita/gestione/transazione/performance, data). Senza intelligenza artificiale: se una frase non ha la forma attesa, il dato non viene creato. PDF cifrati o senza testo rifiutati con spiegazione.
- **Verifica umana**: ogni dato letto nasce "da verificare", con pagina e riga di origine; si conferma, si corregge (il valore letto resta visibile) o si segna come non corretto con una nota. Tutto nel registro attività.
- **Versioni**: il nuovo KID sostituisce il precedente; pagina di confronto con dati cambiati, nuovi e scomparsi.
- **Scheda prodotto**: mostra solo i dati verificati del documento in vigore, ciascuno con documento, pagina, chi l'ha verificato e quando.
- Migrazione `0011`: solo titolari, amministratori e analisti scrivono documenti e dati di prodotto; un dato non può nascere già verificato; la provenienza di un dato non si può modificare.
- Prova end-to-end (worker reale via HTTP + database con regole di accesso) dentro `npm run check`.

## 0.6.0 — 2026-12-14 — M2 Motore di calcolo

### Aggiunto
- **Registro delle ipotesi** (`packages/engine/src/assumptions.ts`): aliquote, bollo, previdenza e limite di deducibilità con fonte e stato; ogni risultato elenca le ipotesi usate e segnala quelle **da verificare**. Nessun valore fiscale è più scritto dentro i calcoli.
- **PAC** (`pac.ts`): calendario dei versamenti (iniziale anticipato o aggiuntivo, 6 frequenze), 7 modelli di commissione d'ingresso, sconto, percentuale e diritti fissi per rata, valorizzazione mese per mese con costo annuo del fondo, bollo, costo fisso annuo, imposta sul guadagno (26% o 12,5%), previdenza con ritenuta finale e risparmio IRPEF.
- **Scenari dalla storia** (`scenarios.ts`): peggiore, medio e migliore su finestre mobili; la serie storica richiede sempre una fonte.
- **Pianificatore** (`planner.ts`): proiezione capitale o versamenti mensili con mix di classi e scenari definiti dall'utente.
- **Ripartizione nei cassetti** (`buckets.ts`): pesi e soglie minime in input, totale conservato; **nessuna scelta di prodotto**.
- 23 nuovi golden test (38 nel motore), valori attesi da un'implementazione indipendente in Perl a 40 cifre (`packages/engine/test/reference/golden_m2.pl`).

### Corretto rispetto a BG PRODOTTI
- Pianificatore, modalità mensile: i versamenti dell'anno ricevevano mezzo anno di rendimento e poi di nuovo un anno intero. Esempio: 100 € al mese per un anno al 5% davano 1.291,50 € invece di circa 1.230 €.

### Non portato di proposito
- La scelta automatica dei prodotti nella proposta per età e nei suggerimenti (raccomandazione: vietata dalle regole del progetto).
- I dati delle 23 case prodotto, commissioni, TER e rendimenti storici: arriveranno con fonte dai documenti (M3-M4).

## 0.5.0 — 2026-12-11 — M1 Identità e accesso

### Aggiunto
- Login con Supabase Auth e **verifica in due passaggi (TOTP) obbligatoria** per ogni account; nessuna registrazione libera.
- Pagine `/login`, `/mfa` (attivazione con codice QR o verifica), uscita da `/logout`; `proxy.ts` aggiorna il cookie di sessione.
- Controllo unico `requireIdentity()` su ogni pagina protetta: token verificato, livello `aal2`, sessione registrata e non revocata, ruolo letto dal database.
- Migrazione `0008`: dal soggetto autenticato all'utente Finance Desk (solo utenti attivi).
- Migrazione `0009`: registro delle sessioni, revoca irreversibile, "disconnetti ovunque", rimozione di un membro (ruolo, assegnazioni, sessioni) senza mai togliere l'ultimo titolare.
- Migrazione `0010` e pagina **Team** (solo titolari e amministratori): cambio ruolo, clienti assegnati, disconnessione, rimozione; ogni operazione finisce nel registro attività.
- `packages/db`: `resolveIdentity`, `withTenant`, `audit`, `decideAccess`, sessioni e funzioni del team.
- 37 nuovi test database (64 in totale).

### Corretto (sicurezza)
- Un amministratore poteva declassare un titolare e l'ultimo titolare poteva declassarsi: la regola controllava solo il ruolo di arrivo.
- Le assegnazioni non verificavano che cliente e persona appartenessero allo stesso studio.
- `npm run db:reset` non partiva (sintassi TypeScript non eseguibile da Node): attivato `erasableSyntaxOnly` e aggiunto `db:reset` a `npm run check`.
- I messaggi della pagina di login viaggiano come codici fissi, non come testo libero nell'indirizzo.

## 0.4.0 — 2026-12-11 — M0 Fondamenta

### Aggiunto
- Monorepo npm workspaces: `apps/web`, `packages/engine`, `packages/db`; worker Python in `apps/api`.
- Migrazione `0004_access_hardening.sql`:
  - ruolo applicativo `finance_desk_app` (no superuser, no BYPASSRLS);
  - ruolo dell'utente ricavato dal database (`app_current_role()`), utenti disattivati esclusi;
  - tabella `client_assignments`: gli advisor vedono solo i clienti assegnati;
  - policy restrittive su tutte le tabelle tenant: appartenenza obbligatoria, viewer in sola lettura;
  - RLS su `organizations`, `users`, `products`, `memberships` (solo owner nomina owner);
  - registro di audit append-only (trigger + revoca privilegi);
  - validazione mese/giorno del compleanno.
- Runner migrazioni con controllo checksum; database locale embedded (PGlite), nessun Docker necessario.
- Seed demo con soli dati sintetici (`db/seed/demo_seed.sql`).
- 27 test database (isolamento tra studi e tra consulenti, ruoli, audit, validazioni) e 15 golden test del motore.
- `npm run check`: protezione segreti/contenuti riservati, lint, typecheck, test JS e Python, build.
- Header di sicurezza HTTP di base nell'app web.

- Migrazione `0005_lock_public_api.sql`: nessun permesso a `anon`/`authenticated` (API REST di Supabase); funzioni eseguibili solo dal ruolo applicativo.
- Migrazione `0006_app_role_membership.sql`: il ruolo di migrazione può assumere il ruolo applicativo (necessario su Supabase / PostgreSQL ≥ 16).
- Migrazione `0007_pin_function_search_path.sql`: `search_path` fissato su tutte le funzioni.
- Progetto Supabase `finance-desk` (Francoforte, piano gratuito) con migrazioni 0001-0007 applicate e verificate.

### Modificato
- `db/schema.sql` → `db/migrations/0001_initial.sql`; rimossa la dipendenza da `pgcrypto` (`gen_random_uuid()` è nativo).
- Next.js 15.2.4 → 16.5.1, React 19.0.0 → 19.3.1 (le versioni precedenti avevano vulnerabilità note).
- Dipendenze Python aggiornate e fissate; testate su Python 3.15.
- Pagina iniziale: rimossi i pulsanti "Apri modulo" che non aprivano nulla; ogni modulo mostra la milestone di rilascio.
- Brief e istruzioni originali spostati in `docs/brief/`.

### Rimosso
- Endpoint Python `/calculations/monthly-savings`: il calcolo vive solo in `packages/engine` (decisione D-02).

## 0.3.0 — Relationship intelligence (starter)
## 0.2.0 — Security foundation (starter)
## 0.1.0 — Starter iniziale
