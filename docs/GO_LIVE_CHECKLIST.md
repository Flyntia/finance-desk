# Checklist go-live — compilata il 14/12/2026 (versione 1.2.0)

Legenda: ✅ fatto e verificato · ⚠️ parziale · ❌ non fatto · 👤 decisione o azione del titolare.
Oggi Finance Desk funziona **solo in locale con dati sintetici**. Non è pronto per dati reali di clienti.

## Accesso e sicurezza
| Voce | Stato | Note |
|---|---|---|
| Accesso solo per l'utente autorizzato, senza registrazioni | ⚠️ | Email + password + codice dell'app di autenticazione obbligatorio; account creati solo da un amministratore, nessuna registrazione. Da verificare sul progetto Supabase che le registrazioni pubbliche restino disattivate e che esista solo l'account autorizzato 👤. |
| Isolamento tra studi e tra consulenti (RLS) | ✅ | Test su ogni tabella dello studio (`packages/db/test`). |
| Registro attività in sola aggiunta | ✅ | Test. |
| HTTPS, intestazioni di sicurezza, cookie sicuri | ⚠️ | Intestazioni e cookie impostati; HTTPS dipende dall'hosting, non ancora scelto. |
| Revisione di sicurezza indipendente | ❌ | 👤 Consigliata prima dei dati reali. |
| Segreti fuori dal codice | ✅ | `.env.local` ignorato da git; nessun segreto nei commit. |

## Dati e privacy
| Voce | Stato | Note |
|---|---|---|
| Solo dati sintetici in sviluppo | ✅ | |
| Registro dei trattamenti, informativa clienti, base giuridica | ❌ | 👤 Con il consulente privacy. |
| DPA con hosting, database e (se attivato) Anthropic | ❌ | 👤 |
| Migrazione dati reali dal vecchio BG PRODOTTI | ❌ | Richiede autorizzazione esplicita. Contenuti di `kb.js` esclusi per riservatezza. |
| Conservazione e cancellazione dei dati | ⚠️ | Archiviazione e revoca consensi presenti; politica di conservazione da definire 👤. |

## Database e backup
| Voce | Stato | Note |
|---|---|---|
| Migrazioni 0001-0017 applicate e verificate in locale | ✅ | |
| Migrazioni sul progetto Supabase | ❌ | La connessione SQL al progetto fallisce (autenticazione). Da riprovare dopo aver ripristinato l'accesso. |
| Backup cifrato e ripristino provato | ✅ | Solo installazione locale; vedi `docs/BACKUP_AND_RESTORE.md`. |
| Backup pianificati e copia fuori sede | ❌ | 👤 |

## Contenuti e calcoli
| Voce | Stato | Note |
|---|---|---|
| Calcoli deterministici con formula, ipotesi e limiti | ✅ | Test con valori indipendenti. |
| Dati di prodotto con fonte e revisione | ✅ | I dati estratti restano non verificati finché non revisionati. |
| Revisione dei testi di avvertenza dei PDF | ❌ | 👤 Con compliance. |
| Nessuna raccomandazione, adeguatezza, ordine o contatto automatico | ✅ | Vincoli nel database e test. |

## Servizi esterni
| Voce | Stato | Note |
|---|---|---|
| Hosting dell'app | ❌ | 👤 Non scelto; nessun deploy pubblico eseguito. |
| Assistente AI | ⚠️ | Pronto ma spento. Attivarlo: account Anthropic a pagamento, chiave in `.env.local`, budget. Mai provato con una chiamata reale. |
| Invio WhatsApp/email | — | Volutamente assente: solo bozze che il consulente copia. |

## Operatività
| Voce | Stato | Note |
|---|---|---|
| `npm run check` verde | ✅ | Vedi `docs/TEST_REPORT.md`, M8. |
| Monitoraggio errori e disponibilità | ❌ | 👤 Dipende dall'hosting. |
| Prova d'uso con il titolare su dati sintetici | ❌ | 👤 Consigliata: un giro completo cliente → consulenza → PDF → calendario. |
