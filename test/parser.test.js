import test from 'node:test';
import assert from 'node:assert/strict';
import { parseChatExport } from '../src/parser.js';

test('parses Android PT export with system and media messages', () => {
  const text = [
    '13/12/2026, 09:00 - As mensagens e ligações são protegidas com a criptografia de ponta a ponta.',
    '13/12/2026, 09:02 - Maria Silva: Olá! Quanto custa?',
    '13/12/2026, 09:03 - Maria Silva: <Mídia oculta>',
    '13/12/2026, 09:20 - Loja Exemplo: Custa R$ 49,90.',
  ].join('\n');
  const parsed = parseChatExport(text, { language: 'pt' });
  assert.equal(parsed.messages.length, 4);
  assert.equal(parsed.systemMessages, 1);
  assert.equal(parsed.dateOrder, 'DMY');
  const user = parsed.messages.filter((m) => m.kind !== 'system');
  assert.equal(user[0].sender, 'Maria Silva');
  assert.equal(user[0].timestamp.getUTCDate(), 13);
  assert.equal(user[0].timestamp.getUTCMonth(), 11);
  assert.equal(user[1].kind, 'media');
});

test('parses iOS export with seconds', () => {
  const text = [
    '[13/12/2026, 22:05:31] Ana Costa: Oi, quero agendar um horário',
    '[13/12/2026, 22:07:00] Clínica Exemplo: Claro! Amanhã às 10h?',
  ].join('\n');
  const parsed = parseChatExport(text, { language: 'pt' });
  assert.equal(parsed.messages.length, 2);
  assert.equal(parsed.messages[0].timestamp.getUTCHours(), 22);
  assert.equal(parsed.messages[0].timestamp.getUTCSeconds(), 31);
});

test('parses US month-first dates with AM/PM', () => {
  const text = [
    '12/13/26, 10:05 PM - John Smith: Hi, how much is delivery?',
    '12/13/26, 10:20 PM - Example Store: Delivery is free today.',
    '12/14/26, 12:05 AM - John Smith: Great, thanks!',
  ].join('\n');
  const parsed = parseChatExport(text, { language: 'en' });
  assert.equal(parsed.dateOrder, 'MDY');
  assert.equal(parsed.messages[0].timestamp.getUTCMonth(), 11);
  assert.equal(parsed.messages[0].timestamp.getUTCDate(), 13);
  assert.equal(parsed.messages[0].timestamp.getUTCHours(), 22);
  assert.equal(parsed.messages[2].timestamp.getUTCHours(), 0);
});

test('keeps multiline messages together', () => {
  const text = [
    '13/12/2026, 09:02 - Maria Silva: Olá, preciso de ajuda',
    'com o pedido de ontem, por favor',
    '13/12/2026, 09:10 - Loja Exemplo: Claro, vou verificar.',
  ].join('\n');
  const parsed = parseChatExport(text, { language: 'pt' });
  assert.equal(parsed.messages.length, 2);
  assert.match(parsed.messages[0].text, /pedido de ontem/);
});

test('classifies deleted messages and counts orphan lines', () => {
  const text = [
    'linha solta sem data',
    '13/12/2026, 09:02 - Maria Silva: Esta mensagem foi apagada',
  ].join('\n');
  const parsed = parseChatExport(text, { language: 'pt' });
  assert.equal(parsed.orphanLines, 1);
  assert.equal(parsed.messages[0].kind, 'deleted');
});
