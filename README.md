# WhatsApp Chat Analyzer — Response Time & Unanswered Customers

Turn exported WhatsApp chats into a clear sales/support report: **first-response time, unanswered conversations, peak hours, who has the last word, and what customers ask for** (price, delivery, Pix/payment, booking, complaints and more).

No WhatsApp login, no scraping, no message sending. You paste a chat export you already have; the Actor returns **metrics only by default**, with names masked.

*Analisador de conversas do WhatsApp: tempo de resposta e clientes sem resposta. Resumo em português no final desta página.*

## What it does

- Parses Android (`14/12/2026, 09:02 - Name: message`) and iOS (`[14/12/2026, 09:02:31] Name: message`) exports, including US month-first dates and 12-hour AM/PM times, multiline messages, system messages and media placeholders.
- Splits each chat into conversation sessions by silence gap (default 6 hours).
- Measures **first-response time** (median and p90), share answered within 5/30/60 minutes, **unanswered conversations** and conversations still awaiting a reply.
- Finds **peak customer hours and weekdays** for staffing, and sender balance / last-word counts.
- Counts customer **intent topics** with transparent PT/EN/ES keyword rules (not fake AI): price, delivery, payment/Pix, booking, complaint, cancellation/refund, hours/location, catalog/menu, praise.
- Optional business-hours split: how many customer messages arrive after hours, and how response time changes.
- Returns a plain-language **top findings** list you can forward to the owner.

## Input

| Field | Description |
| --- | --- |
| **Exported chats** (required) | Array of `{ "chatName": "...", "chatText": "..." }`. Paste the full `.txt` export content into `chatText`. Up to 100 chats per run. |
| **Team / business names** | Names/numbers of the business side as they appear in the exports, e.g. `["Loja Exemplo"]`. If empty, the most frequent sender is treated as the team and the output says so. |
| **Language** | `auto` (detects PT/EN/ES), `pt`, `en` or `es`. |
| **New conversation after silence (hours)** | Session gap, default `6`. |
| **Business hours (optional)** | `{ "start": "09:00", "end": "18:00", "days": [1,2,3,4,5] }` (0 = Sunday). Times are the local wall-clock time shown in the export. |
| **Mask names** | Default on: output uses `Chat 1`, `Team`, `Customer 1`, etc. |
| **Include message text** | Default off (metrics only). Enable only if you need texts in conversation rows. |
| **Maximum messages per run** | Safety cap, default `50000`. |

### Example input (synthetic)

```json
{
  "chats": [
    {
      "chatName": "Example customer",
      "chatText": "14/12/2026, 09:02 - Maria Silva: Olá! Quanto custa o produto X? Vocês entregam hoje?\n14/12/2026, 09:20 - Loja Exemplo: Olá, Maria! Custa R$ 49,90 e entregamos hoje sim. Aceitamos Pix.\n14/12/2026, 09:22 - Maria Silva: Perfeito, vou pagar no Pix.\n14/12/2026, 14:40 - João Santos: Boa tarde, vocês têm o produto Y em estoque?\n14/12/2026, 18:05 - Ana Costa: Oi, quero agendar um horário para amanhã\n14/12/2026, 18:07 - Loja Exemplo: Claro, Ana! Temos às 10h e às 15h."
    }
  ],
  "teamNames": ["Loja Exemplo"],
  "language": "pt",
  "sessionGapHours": 2
}
```

To export a chat: open the conversation in WhatsApp → ⋮ / contact name → **Export chat** → **Without media**. Then paste the `.txt` content.

## Output

Dataset rows, distinguished by the `type` field (downloadable as JSON, CSV, Excel and more):

- **`summary`** — one row per run: chats, messages analysed, conversations, median/p90 first-response minutes, % answered within 5/30/60 min, unanswered and awaiting-reply counts, last-word-by-customer count, peak hour/weekday, date range, business-hours split, parse warnings and plain-language findings.
- **`conversation`** — one row per session: chat label (masked), start/end, message counts by side, answered/awaiting flags, first-response minutes, last sender side, topic counts, urgency flag, media counts.
- **`topic`** — one row per intent topic: customer messages mentioning it, share of customer messages, conversations containing it.
- **`hourly`** / **`weekday`** — customer vs team messages and conversations started per hour (0–23) and weekday (0 = Sunday).
- **`sender`** — masked sender balance: messages, share, last-word count.

A `SUMMARY` key-value JSON record mirrors the summary row for easy API/agent use.

### Example summary (synthetic)

```json
{
  "type": "summary",
  "language": "pt",
  "chats": 1,
  "messagesAnalyzed": 6,
  "conversations": 3,
  "customerConversations": 3,
  "medianFirstResponseMinutes": 10,
  "answeredWithin30MinPct": 66.7,
  "unansweredConversations": 1,
  "awaitingReplyConversations": 2,
  "peakCustomerHour": 9,
  "findings": [
    "1 de 3 conversas ficaram sem resposta da equipe.",
    "Tempo mediano da primeira resposta: 10 minutos."
  ]
}
```

## Privacy

- **Metrics only by default.** Message text is not included in the output unless you explicitly enable *Include message text*.
- **Names are masked by default** (`Chat 1`, `Team`, `Customer 1`). Turn masking off only if you need real names in your own report.
- The Actor does not log into WhatsApp, scrape anything, send messages, or store chats anywhere beyond the run's own dataset/key-value outputs, which belong to your Apify account.
- Chat exports contain personal data. Only analyse conversations you have a lawful basis to process (for example, your own business chats), and follow LGPD/GDPR and your local rules. This Actor does not check whether a number has an active WhatsApp account and makes no such claim.

## Pricing

Pay per event: **US$1.00 per 1,000 messages analysed** (US$0.001 per message), plus the standard Actor start fee. A 5,000-message export costs about US$5.00. System messages are not counted, and unparseable input (no recognised messages) is not charged.

## Limitations

- Topic detection is keyword-based (PT/EN/ES dictionaries): fast and transparent, but it can miss slang, typos and irony. Treat topic counts as signals, not exact classification.
- Timestamps are read as the local wall-clock time printed in the export; no timezone conversion is applied.
- Ambiguous dates (both numbers ≤ 12) are read day-first for PT/ES and month-first for EN, and a parse warning is reported.
- Voice notes and media are counted as placeholders; there is no transcription.
- If `teamNames` is empty, the most frequent sender is assumed to be the team — in a chat where a customer writes more than the business, set `teamNames` explicitly for correct response metrics.
- This Actor reports conversation metrics only. It does not attribute sales, profile customers, or judge message quality.

---

## Resumo em português

**Analisador de conversas do WhatsApp: tempo de resposta e clientes sem resposta.**

Você cola a conversa exportada do WhatsApp (exportar conversa → sem mídia) e recebe um relatório simples:

- tempo mediano da primeira resposta e % respondido em até 5/30/60 minutos;
- quantas conversas ficaram **sem resposta** e quantas aguardam retorno;
- **horários de pico** dos clientes, para organizar a equipe;
- assuntos mais pedidos: preço, entrega, Pix/pagamento, agendamento, reclamação, endereço/horário, cardápio/catálogo;
- mensagens fora do horário comercial, se você informar o horário de funcionamento.

Não entra no seu WhatsApp, não envia mensagem e não faz spam. Por padrão, o resultado traz **só números, sem o texto das mensagens e com os nomes escondidos**. Preço: **US$ 1,00 a cada 1.000 mensagens analisadas**; conversa que não for reconhecida não é cobrada.
