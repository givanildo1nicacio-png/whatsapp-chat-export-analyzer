import { Actor } from 'apify';
import { analyzeChats } from './analyzer.js';

await Actor.init();
const input = (await Actor.getInput()) ?? {};
const { rows, summary } = analyzeChats(input);

await Actor.pushData(rows);
await Actor.setValue('SUMMARY', summary);

// Monetization (see README "Pricing"): output rows are summaries, not one
// row per message, so this Actor charges a custom pay-per-event event named
// "message-analyzed" (US$0.001 per event = US$1.00 per 1,000 messages),
// defined in the Apify monetization wizard. Charging happens after the data
// is saved; unparseable input yields chargeableMessages = 0 and is free.
if (summary.chargeableMessages > 0) {
  try {
    await Actor.charge({ eventName: 'message-analyzed', count: summary.chargeableMessages });
  } catch (error) {
    // No price configured yet (e.g. private development runs): keep the run
    // successful, but make the missing billing visible in the log.
    console.warn(`Charging skipped: ${error?.message ?? error}`);
  }
}

console.log(
  `Analyzed ${summary.messagesAnalyzed} messages in ${summary.conversations} conversations ` +
  `(${summary.unansweredConversations} unanswered)`,
);
await Actor.exit();
