# Finance Desk — Relationship Intelligence (v0.3)

## Modules
- Smart Opportunities: new product discovery -> product fact extraction -> candidate client matches -> advisor review -> task.
- CRM: client segments, assignments, interactions, tasks, follow-ups.
- Reminders: birthdays, appointments, maturity dates, contribution checks, document/review reminders.
- WhatsApp Desk: prepare a personalized message and open the official WhatsApp app with a prefilled draft; the advisor presses Send.
- WhatsApp Business Platform: optional later integration for approved templates and permitted outbound messages.

## Matching policy
Client age bands or broad segments can create a prompt to review a client, but must never by themselves be treated as evidence of product suitability.
The match engine should use only current, authorized, purpose-appropriate client data and verified product facts. Each match must show:
- why the client was surfaced;
- which data points were used;
- which facts are missing or stale;
- product target-market information and source document/version;
- an explicit "not a suitability assessment" status until the regulated process is completed.

The platform must not auto-contact clients or auto-recommend/execute transactions.

## WhatsApp
Support two distinct modes:
1. Manual click-to-chat: open WhatsApp with a prefilled message; user reviews and sends.
2. Official Business Platform: only after account setup, approved templates where required, channel permissions/opt-in, opt-out handling, message logging, and legal/compliance approval.

Maintain separate client preferences for service and marketing communications. A birthday greeting should be treated as a relationship/service communication only if consistent with the customer's expectations, applicable law, firm policy and recorded preferences. Avoid adding product marketing to a birthday greeting by default.

## Data minimization
Birthday reminders do not normally need the year of birth. Store month/day only if sufficient. Store the year only where justified and authorized. Apply retention and access controls.

## Suggested daily workflow
- Morning dashboard: today's birthdays, due follow-ups, upcoming maturities, documents awaiting review.
- New product alert: source and document diff, candidate matches, missing data.
- Advisor review: accept, dismiss, assign, or request more information.
- Contact preparation: draft approved message or call agenda.
- After interaction: save outcome and next task.
