# Finance Desk online (gratuito: Vercel + Supabase + GitHub Actions)

Indirizzo: **https://finance-desk-consulenti.vercel.app** (pubblicato il 18/12/2026; progetto Vercel `finance-desk`,
server a Francoforte). Ogni push su `main` del repository pubblico ripubblica l'app.

Uso attuale: il titolare e 2-3 colleghi invitati. Se il progetto si conferma, si passa a una piattaforma a pagamento
(obiettivo 20–50 €/mese tutto incluso, vedi `PIANO_FASE_6.md`).

| Pezzo | Dove | Costo |
|---|---|---|
| App (pagine e funzioni) | Vercel, piano Hobby, progetto collegato a GitHub (cartella `apps/web`) | 0 |
| Database e file (tabella `stored_files`) | Supabase, progetto `finance-desk`, regione UE | 0 (500 MB) |
| Accesso (password + passkey) | Supabase Auth, stesso progetto | 0 |
| Aggiornamento giornaliero (fonti, KID, listino fondi, mercati BCE) | GitHub Actions, `.github/workflows/aggiornamento.yml`, ogni mattina | 0 sui repository pubblici |

Niente dipende dal Mac. Se l'aggiornamento giornaliero si ferma per 3 giorni, la Home lo segnala negli "Spunti di oggi".

## Una volta sola (il titolare: sono credenziali)
1. Supabase → progetto finance-desk → Connect → **Session pooler** → copia l'indirizzo e metti la password del
   database (Database → Settings → Reset password, se non la ricordi).
2. Incolla l'indirizzo in tre posti, come `DATABASE_URL`:
   - file `finance-desk/.env.cloud` sul Mac (solo per la copia iniziale dei dati; mai nel repository);
   - Vercel → progetto finance-desk → Settings → Environment Variables;
   - GitHub → Flyntia/finance-desk → Settings → Secrets and variables → Actions → New repository secret.
3. Dopo la pubblicazione, la passkey va creata di nuovo sul nuovo indirizzo (Supabase → Authentication → Users →
   rimuovi il fattore vecchio; al primo accesso l'app chiede di crearne uno).

## Comandi (Claude)
- Copia iniziale, senza i dati dei clienti: `npm run cloud:copia --workspace @finance-desk/db` con `DATABASE_URL`
  (prova a secco: `-- --prova <cartella nuova>`). Rifiuta di copiare se il database online contiene già dati.
- Aggiornamento a mano: GitHub → Actions → "Aggiornamento giornaliero" → Run workflow.

## Limiti noti del piano gratuito
- Supabase gratuito si sospende dopo 7 giorni senza attività: l'aggiornamento giornaliero lo tiene attivo.
- GitHub sospende le attività pianificate dopo 60 giorni senza modifiche al repository: riattivarle da Actions.
- Supabase gratuito non fa backup automatici: prima di modifiche importanti Claude esegue un `pg_dump`.
- I log di GitHub Actions sono pubblici: lo script stampa solo conteggi, mai contenuti.
