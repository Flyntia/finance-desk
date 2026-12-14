# Backup e ripristino

Riguarda l'installazione locale (database incorporato in `.data/pglite` e file archiviati in `.data/files`:
documenti di prodotto, PDF generati, logo). Per un database PostgreSQL gestito (es. Supabase) valgono i backup del
fornitore o `pg_dump`, più una copia dei file: i comandi qui sotto si rifiutano se è impostato `DATABASE_URL`.

## Cosa contiene un backup
Un solo file `.fdbk` cifrato con AES-256-GCM; chiave derivata con scrypt dalla passphrase
`FINANCE_DESK_BACKUP_PASSPHRASE` (almeno 16 caratteri). Dentro: copia completa del database, tutti i file, e un
manifesto con il numero di righe di ogni tabella, l'elenco delle migrazioni e l'impronta SHA-256 di ogni file.
Qualsiasi modifica al file di backup lo rende illeggibile (autenticazione GCM): non si ripristina un backup alterato.

**Senza la passphrase il backup è perso.** Conservala in un gestore di password, separata dai backup.

## Comandi (con l'app ferma)
```bash
npm run db:backup                                   # .data/backups/finance-desk-<data>.fdbk
npm run db:backup:verify -- <file.fdbk>             # ripristino di prova in una cartella temporanea, confronto, pulizia
npm run db:restore -- <file.fdbk> <cartella-vuota>  # ripristina e verifica; poi sposta pglite/ e files/ al posto di .data/
```
`verify` e `restore` controllano: righe di ogni tabella, migrazioni, impronta di ogni file. Escono con errore se
qualcosa non corrisponde. `restore` non scrive mai in una cartella non vuota.

## Cosa manca (da decidere prima del go-live)
- **Copia fuori dal computer**: il comando crea il file in locale; copiarlo su un disco esterno o su uno spazio
  cifrato è un passo manuale (o da automatizzare con lo strumento di backup del sistema).
- **Pianificazione**: nessun backup automatico. Suggerito: ogni giorno lavorativo, con verifica settimanale.
- **Conservazione**: nessuna rotazione automatica dei vecchi backup.

## Prove eseguite
- Test automatici (`packages/db/test/backup.test.ts`): ripristino completo con conteggi e impronte identiche; rifiuto
  di passphrase errata, file alterato, file estraneo, passphrase corta, cartella non vuota; nessun testo in chiaro.
- Prova manuale del 14/12/2026 sull'installazione locale (solo dati sintetici): backup, verifica e ripristino in una
  cartella nuova riusciti (30 tabelle, 59 righe, migrazioni fino a 0017); passphrase errata rifiutata.
