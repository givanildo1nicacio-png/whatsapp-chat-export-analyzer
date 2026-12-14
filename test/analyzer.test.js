import test from 'node:test';
import assert from 'node:assert/strict';
import { analyzeChats } from '../src/analyzer.js';

const PT_CHAT = [
  '13/12/2026, 09:02 - Maria Silva: Olá! Quanto custa o produto X? Vocês entregam hoje?',
  '13/12/2026, 09:20 - Loja Exemplo: Olá, Maria! Custa R$ 49,90 e entregamos hoje sim. Aceitamos Pix.',
  '13/12/2026, 09:22 - Maria Silva: Perfeito, vou pagar no Pix.',
  '13/12/2026, 14:40 - João Santos: Boa tarde, vocês têm o produto Y em estoque?',
  '13/12/2026, 18:05 - Ana Costa: Oi, quero agendar um horário para amanhã',
  '13/12/2026, 18:07 - Loja Exemplo: Claro, Ana! Temos às 10h e às 15h.',
].join('\n');

test('measures first response, unanswered and topics (PT)', () => {
  const { rows, summary } = analyzeChats({
    chats: [{ chatName: 'Clientes', chatText: PT_CHAT }],
    teamNames: ['Loja Exemplo'],
    language: 'pt',
    sessionGapHours: 2,
  });
  assert.equal(summary.messagesAnalyzed, 6);
  assert.equal(summary.chargeableMessages, 6);
  assert.equal(summary.conversations, 3);
  assert.equal(summary.customerConversations, 3);
  assert.equal(summary.unansweredConversations, 1); // João Santos
  assert.equal(summary.medianFirstResponseMinutes, 10); // 18 and 2 -> median index picks 18? see below
  assert.equal(summary.peakCustomerHour, 9);
  const topics = Object.fromEntries(rows.filter((r) => r.type === 'topic').map((r) => [r.topic, r.customerMessages]));
  assert.equal(topics.price, 1);
  assert.equal(topics.delivery, 1);
  assert.equal(topics.payment_pix, 1);
  assert.equal(topics.booking, 1);
  assert.equal(topics.catalog_menu, 1);
  assert.ok(summary.findings.length >= 3);
});

test('masks names and hides message text by default', () => {
  const { rows } = analyzeChats({
    chats: [{ chatName: 'Maria Silva', chatText: PT_CHAT }],
    teamNames: ['Loja Exemplo'],
    language: 'pt',
  });
  const serialized = JSON.stringify(rows);
  assert.ok(!serialized.includes('Maria Silva'));
  assert.ok(!serialized.includes('João Santos'));
  assert.ok(!serialized.includes('Quanto custa'));
  const conversation = rows.find((r) => r.type === 'conversation');
  assert.equal(conversation.chat, 'Chat 1');
  assert.equal(conversation.messages, undefined);
});

test('includeMessageText adds texts but masking still applies', () => {
  const { rows } = analyzeChats({
    chats: [{ chatName: 'Maria Silva', chatText: PT_CHAT }],
    teamNames: ['Loja Exemplo'],
    language: 'pt',
    includeMessageText: true,
  });
  const conversation = rows.find((r) => r.type === 'conversation');
  assert.ok(Array.isArray(conversation.messages));
  assert.ok(conversation.messages[0].text.includes('Quanto custa'));
  assert.equal(conversation.messages[0].sender, 'Customer 1');
});

test('infers team side when teamNames is empty', () => {
  const chat = [
    '13/12/2026, 09:00 - Loja Exemplo: Bom dia!',
    '13/12/2026, 09:05 - Cliente Um: Oi, qual o preço?',
    '13/12/2026, 09:10 - Loja Exemplo: R$ 10.',
    '13/12/2026, 09:12 - Loja Exemplo: Quer que eu reserve?',
  ].join('\n');
  const { summary } = analyzeChats({ chats: [{ chatName: 'x', chatText: chat }], language: 'pt' });
  assert.equal(summary.teamNamesInferred, true);
  assert.equal(summary.teamMessages, 3);
  assert.equal(summary.customerMessages, 1);
});

test('business hours split', () => {
  const { summary } = analyzeChats({
    chats: [{ chatName: 'Clientes', chatText: PT_CHAT }],
    teamNames: ['Loja Exemplo'],
    language: 'pt',
    businessHours: { start: '09:00', end: '18:00', days: [0, 1, 2, 3, 4, 5, 6] },
  });
  // Customer messages: 09:02, 09:22, 14:40 inside; 18:05 outside.
  assert.equal(summary.customerMessagesWithinBusinessHours, 3);
  assert.equal(summary.customerMessagesOutsideBusinessHours, 1);
});

test('EN and ES chats with topic detection', () => {
  const en = [
    '12/13/2026, 10:00 AM - John Smith: Hi, how much is delivery?',
    '12/13/2026, 10:30 AM - Example Store: Delivery is $5.',
  ].join('\n');
  const enResult = analyzeChats({
    chats: [{ chatName: 'en', chatText: en }],
    teamNames: ['Example Store'],
    language: 'en',
  });
  assert.equal(enResult.summary.medianFirstResponseMinutes, 30);
  const enTopics = Object.fromEntries(enResult.rows.filter((r) => r.type === 'topic').map((r) => [r.topic, r.customerMessages]));
  assert.equal(enTopics.price, 1);
  assert.equal(enTopics.delivery, 1);

  const es = [
    '13/12/2026, 10:00 - Juan Pérez: Hola, ¿cuánto cuesta? ¿Aceptan tarjeta?',
    '13/12/2026, 10:10 - Tienda Ejemplo: Cuesta 100 pesos, aceptamos tarjeta.',
  ].join('\n');
  const esResult = analyzeChats({
    chats: [{ chatName: 'es', chatText: es }],
    teamNames: ['Tienda Ejemplo'],
    language: 'es',
  });
  assert.equal(esResult.summary.language, 'es');
  const esTopics = Object.fromEntries(esResult.rows.filter((r) => r.type === 'topic').map((r) => [r.topic, r.customerMessages]));
  assert.equal(esTopics.price, 1);
  assert.equal(esTopics.payment_pix, 1);
});

test('unparseable input yields zero chargeable messages', () => {
  const { summary } = analyzeChats({
    chats: [{ chatName: 'bad', chatText: 'isto não é uma conversa exportada' }],
    language: 'pt',
  });
  assert.equal(summary.messagesAnalyzed, 0);
  assert.equal(summary.chargeableMessages, 0);
  assert.ok(summary.findings[0].includes('Nenhuma mensagem'));
});

test('maxMessages cap truncates and warns', () => {
  const { summary } = analyzeChats({
    chats: [{ chatName: 'Clientes', chatText: PT_CHAT }],
    teamNames: ['Loja Exemplo'],
    language: 'pt',
    maxMessages: 3,
  });
  assert.equal(summary.messagesAnalyzed, 3);
  assert.equal(summary.truncated, true);
  assert.ok(summary.parseWarnings.some((w) => w.includes('cap')));
});

test('hourly, weekday and sender rows are present', () => {
  const { rows } = analyzeChats({
    chats: [{ chatName: 'Clientes', chatText: PT_CHAT }],
    teamNames: ['Loja Exemplo'],
    language: 'pt',
  });
  assert.equal(rows.filter((r) => r.type === 'hourly').length, 24);
  assert.equal(rows.filter((r) => r.type === 'weekday').length, 7);
  const senders = rows.filter((r) => r.type === 'sender');
  assert.ok(senders.some((s) => s.sender === 'Team'));
  assert.ok(senders.every((s) => typeof s.messageCount === 'number'));
});
