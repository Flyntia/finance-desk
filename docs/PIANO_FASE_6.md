# Fase 6 — Finance Desk online e AI per il consulente (piano, 17/12/2026)

Nulla di questo piano è attivo: ogni servizio a pagamento, la pubblicazione e lo spostamento di dati reali partono solo
con il via libera esplicito del titolare. Prezzi controllati il 17/12/2026 sulle pagine dei fornitori; quelli segnati "da
confermare" vanno riletti al momento dell'attivazione.

## Decisione del titolare (17/12/2026)
- **Per ora solo ciò che è gratuito**: nessun servizio a pagamento viene attivato.
- Più avanti si cerca **un'unica soluzione da 20–50 €/mese che includa tutto** (server, database, file, backup, AI).
  Le opzioni A e B qui sotto (≈ 50–55 $ più AI) superano il tetto. Da valutare al momento, con prezzi verificati:
  - un solo server virtuale in UE che ospita app, lettore PDF, PostgreSQL e file, con backup giornalieri su uno spazio
    separato: indicativamente 5–20 €/mese, lasciando margine per l'AI;
  - AI con un modello economico (Haiku) e tetto di spesa mensile fissato sulla console, così il totale resta nel budget.
- Già fatto gratis: spunti a regole fisse in Home e Opportunità (1.17.0).

## 1. Cosa serve e perché
Oggi l'app gira sul Mac: database (PGlite) e file in `.data/`, lettore PDF Python accanto, aggiornamenti automatici ogni
6 ore dentro il server. Per i colleghi servono un indirizzo internet, un database condiviso, i file e i lavori automatici
sempre accesi.

| Pezzo | Oggi | Online |
|---|---|---|
| App (Next.js) + lettore PDF (Python) | Mac | un servizio sempre acceso in Europa (Francoforte) |
| Database | PGlite sul Mac | PostgreSQL su Supabase, regione UE (il codice lo supporta già con `DATABASE_URL`) |
| File (KID, report, allegati chat) | `.data/files` | disco del servizio o Supabase Storage, con copia di sicurezza |
| Accesso (password + passkey) | Supabase | invariato |
| Notifiche ad app chiusa | — | Web Push (gratuito, chiavi generate da noi) |

## 2. Opzioni e costi mensili

**Opzione A — consigliata: Render (Francoforte) + Supabase Pro**
- Render, un servizio con app e lettore PDF insieme: piano Starter **7 $/mese** (512 MB RAM) non basta per leggere le
  relazioni da 40 MB; serve il piano superiore con 2 GB (**circa 25 $/mese, da confermare**). Disco per i file
  **0,25 $/GB al mese** (10 GB = 2,50 $).
- Supabase Pro **25 $/mese**: database da 8 GB, 100 GB di file, backup giornalieri, nessuna sospensione; include 10 $ di
  calcolo (un'istanza Micro). Il piano gratuito sospende il progetto dopo giorni di inattività e non ha backup: non adatto.
- Lavori automatici (fonti, KID, listino, mercati) restano dentro il servizio sempre acceso: nessun costo in più.
- **Totale ≈ 50–55 $/mese** (≈ 47–52 €), più l'AI se attivata.

**Opzione B — Vercel Pro + Supabase Pro + lettore PDF separato**
- Vercel Pro **20 $/mese per persona del team** (il piano gratuito Hobby è solo per uso personale non commerciale).
- Le funzioni Vercel hanno limiti di durata (300 s, fino a 800 s su Pro) e di dimensione delle richieste: il lettore PDF e
  i lavori lunghi vanno comunque su un altro servizio (es. Render Starter 7 $), più un pianificatore per i lavori automatici.
- **Totale ≈ 52 $/mese** con più pezzi da gestire. Sconsigliata per questa app.

**Facoltativo**: un dominio tuo (es. `desk.tuodominio.it`) ≈ 10–15 €/anno.

## 3. AI che propone spunti al consulente
Funziona in due livelli:
1. **Spunti a regole fisse (gratis, sempre attivi)**: scadenze KID e documenti cambiati per i prodotti dei clienti
   seguiti, clienti con liquidità ferma rispetto ai tassi BCE, ricorrenze, appuntamenti senza preparazione, fondi del
   listino con andamento molto diverso dalla media. Ogni spunto cita la fonte.
2. **Assistente AI collegato al database (a pagamento, API Anthropic)**: risponde a domande in italiano usando catalogo,
   KID, listino, mercati, novità e agenda del consulente, sempre con le fonti, da computer e telefono. Costo per domanda
   (≈ 8.000 parole-token di contesto + risposta), prezzi Anthropic correnti:

| Modello | Prezzo (input / output per milione di token) | Costo per domanda | 10 consulenti × 20 domande × 22 giorni |
|---|---|---|---|
| Claude Haiku 5.5 | 0,10 $ / 0,50 $ | ≈ 0,001 $ | ≈ 5 $/mese |
| Claude Sonnet 5.5 | 2 $ / 10 $ | ≈ 0,025 $ | ≈ 105 $/mese |
| Claude Opus 5.5 (oggi impostato nel codice) | 4 $ / 20 $ | ≈ 0,05 $ | ≈ 210 $/mese |

Con la cache dei prompt il costo reale scende. Sulla console Anthropic si fissa un **tetto di spesa mensile**: superato,
l'AI si ferma e restano gli spunti gratuiti. Il conto API è separato dall'abbonamento Claude.
Regole che restano: l'AI non raccomanda prodotti ai clienti, non valuta l'adeguatezza, non contatta nessuno; i calcoli
restano nel motore, non nell'AI; **i dati personali dei clienti non vengono inviati all'AI** (solo dati di prodotto e
mercato, e i dati del cliente in forma anonima se il titolare lo decide).

## 4. Dati personali e conformità (da decidere prima di caricare dati reali)
- Regione UE per database e server; accordi sul trattamento dati (DPA) di Supabase, Render e Anthropic da accettare dal
  titolare.
- **Da verificare con la compliance di Banca Generali** se le regole per i consulenti finanziari consentono di tenere dati
  dei clienti in uno strumento esterno alla banca. Finché non c'è risposta, online vanno solo dati di prodotto, mercati,
  agenda senza dati sensibili e chat interna.
- Lo spostamento dei dati attuali dal Mac al database online è un'operazione da approvare a parte (backup prima, verifica
  dopo).

## 5. Passi, in ordine
| # | Passo | Costo | Chi |
|---|---|---|---|
| 6.1 | Preparazione: contenitore unico app + lettore, file su disco o Storage, Web Push, controlli di salute, backup | 0 | Claude |
| 6.2 | Prova completa in locale contro un database PostgreSQL vuoto con dati finti | 0 | Claude |
| 6.3 | Attivazione Supabase Pro (regione UE) e Render | ≈ 50–55 $/mese | **titolare** (pagamento e accettazione dei termini) |
| 6.4 | Chiavi e segreti inseriti nei pannelli dei servizi | 0 | **titolare** (Claude non tocca chiavi) |
| 6.5 | Pubblicazione, dominio, prova di accesso con passkey | 0–15 €/anno | Claude con via libera |
| 6.6 | Dati: solo prodotti/mercati, oppure anche clienti dopo l'ok della compliance | 0 | via libera del titolare |
| 6.7 | Inviti ai colleghi | 0 | titolare tramite Claude |
| 6.8 | Spunti a regole fisse | 0 | Claude |
| 6.9 | Assistente AI: chiave API, modello e tetto di spesa scelti dal titolare | da 5 $/mese | titolare + Claude |

## Fonti dei prezzi
Vercel: https://vercel.com/pricing e https://vercel.com/docs/plans/hobby · Supabase: https://supabase.com/pricing e
https://supabase.com/docs/guides/platform/billing-faq · Render: https://render.com/pricing · Anthropic: listino API dei
modelli Claude (novembre 2026).
