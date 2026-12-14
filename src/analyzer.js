import { parseChatExport, normalizeText } from './parser.js';
import { detectTopics, TOPICS, TOPIC_LABELS } from './topics.js';

const LANGUAGE_MARKERS = {
  pt: ['obrigado', 'obrigada', 'quanto custa', 'entrega', 'agendar', 'endereco', 'mensagem', 'voce', 'preco', 'horario'],
  en: ['thank you', 'how much', 'delivery', 'appointment', 'address', 'message', 'price', 'please', 'hello'],
  es: ['gracias', 'cuanto cuesta', 'entrega a domicilio', 'cita', 'direccion', 'mensaje', 'precio', 'hola', 'por favor'],
};

function detectLanguage(texts) {
  const joined = normalizeText(texts.join(' '));
  let best = 'pt';
  let bestScore = -1;
  for (const [language, markers] of Object.entries(LANGUAGE_MARKERS)) {
    const score = markers.reduce((sum, marker) => sum + (joined.includes(marker) ? 1 : 0), 0);
    if (score > bestScore) {
      best = language;
      bestScore = score;
    }
  }
  return best;
}

function percentile(values, p) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const index = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
  return sorted[Math.max(0, index)];
}

function median(values) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

function round(value, digits = 1) {
  if (value === null || value === undefined || Number.isNaN(value)) return null;
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

function parseBusinessHours(businessHours) {
  if (!businessHours || typeof businessHours !== 'object') return null;
  const start = String(businessHours.start ?? '09:00');
  const end = String(businessHours.end ?? '18:00');
  const toMinutes = (value) => {
    const match = value.match(/^(\d{1,2}):(\d{2})$/);
    return match ? Number(match[1]) * 60 + Number(match[2]) : null;
  };
  const startMinutes = toMinutes(start);
  const endMinutes = toMinutes(end);
  if (startMinutes === null || endMinutes === null) return null;
  const days = Array.isArray(businessHours.days) && businessHours.days.length
    ? businessHours.days.map(Number).filter((d) => d >= 0 && d <= 6)
    : [1, 2, 3, 4, 5];
  return { startMinutes, endMinutes, days };
}

function isWithinBusinessHours(date, businessHours) {
  if (!businessHours) return null;
  const minutes = date.getUTCHours() * 60 + date.getUTCMinutes();
  const { startMinutes, endMinutes, days } = businessHours;
  if (!days.includes(date.getUTCDay())) return false;
  if (endMinutes > startMinutes) return minutes >= startMinutes && minutes < endMinutes;
  // Overnight window, e.g. 18:00-02:00.
  return minutes >= startMinutes || minutes < endMinutes;
}

const FINDING_TEXT = {
  pt: {
    unanswered: (n, total) => `${n} de ${total} conversas ficaram sem resposta da equipe.`,
    median: (m) => `Tempo mediano da primeira resposta: ${m} minutos.`,
    slow: (pct) => `${pct}% das conversas com cliente foram respondidas em até 30 minutos.`,
    peak: (hour) => `Horário de pico dos clientes: ${hour}h.`,
    topTopic: (label, n) => `Assunto mais pedido pelos clientes: ${label} (${n} mensagens).`,
    awaiting: (n) => `${n} conversas terminaram com mensagem do cliente aguardando retorno.`,
    afterHours: (pct) => `${pct}% das mensagens de clientes chegaram fora do horário comercial.`,
    none: () => 'Nenhuma mensagem foi reconhecida. Confira se o texto é uma conversa exportada do WhatsApp.',
  },
  en: {
    unanswered: (n, total) => `${n} of ${total} conversations received no team reply.`,
    median: (m) => `Median first-response time: ${m} minutes.`,
    slow: (pct) => `${pct}% of customer conversations were answered within 30 minutes.`,
    peak: (hour) => `Peak customer hour: ${hour}:00.`,
    topTopic: (label, n) => `Most requested customer topic: ${label} (${n} messages).`,
    awaiting: (n) => `${n} conversations ended with a customer message awaiting a reply.`,
    afterHours: (pct) => `${pct}% of customer messages arrived outside business hours.`,
    none: () => 'No messages were recognised. Check that the text is an exported WhatsApp chat.',
  },
  es: {
    unanswered: (n, total) => `${n} de ${total} conversaciones quedaron sin respuesta del equipo.`,
    median: (m) => `Tiempo mediano de primera respuesta: ${m} minutos.`,
    slow: (pct) => `${pct}% de las conversaciones de clientes se respondieron en hasta 30 minutos.`,
    peak: (hour) => `Hora pico de clientes: ${hour}:00.`,
    topTopic: (label, n) => `Tema más pedido por los clientes: ${label} (${n} mensajes).`,
    awaiting: (n) => `${n} conversaciones terminaron con un mensaje del cliente esperando respuesta.`,
    afterHours: (pct) => `${pct}% de los mensajes de clientes llegaron fuera del horario comercial.`,
    none: () => 'No se reconoció ningún mensaje. Verifica que el texto sea un chat exportado de WhatsApp.',
  },
};

/**
 * Analyze exported WhatsApp chats.
 * Input: { chats: [{chatName, chatText}], teamNames, language, sessionGapHours,
 *          businessHours, maskNames, includeMessageText, maxMessages }
 * Returns { rows, summary } where rows are dataset rows and summary is the
 * key-value SUMMARY object (which also contains the summary row fields).
 */
export function analyzeChats(input = {}) {
  const chatsInput = Array.isArray(input.chats) ? input.chats.slice(0, 100) : [];
  const languageInput = ['pt', 'en', 'es'].includes(input.language) ? input.language : 'auto';
  const sessionGapHours = Number.isFinite(Number(input.sessionGapHours)) && Number(input.sessionGapHours) > 0
    ? Number(input.sessionGapHours)
    : 6;
  const maskNames = input.maskNames !== false;
  const includeMessageText = input.includeMessageText === true;
  const maxMessages = Number.isFinite(Number(input.maxMessages)) && Number(input.maxMessages) > 0
    ? Math.min(Number(input.maxMessages), 200000)
    : 50000;
  const businessHours = parseBusinessHours(input.businessHours);

  const warnings = [];
  const parsedChats = chatsInput.map((chat, index) => {
    const chatName = String(chat?.chatName ?? `Chat ${index + 1}`);
    const parsed = parseChatExport(chat?.chatText ?? '', { language: languageInput });
    if (parsed.dateOrderAssumed) warnings.push(`chat ${index + 1}: ambiguous dates read as ${parsed.dateOrder}`);
    if (parsed.orphanLines) warnings.push(`chat ${index + 1}: ${parsed.orphanLines} unrecognised line(s) ignored`);
    if (parsed.invalidHeaders) warnings.push(`chat ${index + 1}: ${parsed.invalidHeaders} invalid date line(s) ignored`);
    return { chatName, ...parsed };
  });

  // Apply the global message cap (system messages do not count towards it).
  let remaining = maxMessages;
  let truncated = false;
  for (const chat of parsedChats) {
    const kept = [];
    for (const message of chat.messages) {
      if (message.kind === 'system') {
        kept.push(message);
      } else if (remaining > 0) {
        kept.push(message);
        remaining -= 1;
      } else {
        truncated = true;
      }
    }
    chat.messages = kept;
  }
  if (truncated) warnings.push(`message cap of ${maxMessages} reached; extra messages were not analysed`);

  const allMessages = parsedChats.flatMap((chat) => chat.messages);
  const userMessages = allMessages.filter((m) => m.kind !== 'system' && m.sender);
  const language = languageInput === 'auto'
    ? detectLanguage(userMessages.slice(0, 500).map((m) => m.text))
    : languageInput;

  // Team side: explicit teamNames, or infer the most frequent sender.
  const teamNameSet = new Set((Array.isArray(input.teamNames) ? input.teamNames : []).map(normalizeText).filter(Boolean));
  let teamNamesInferred = false;
  if (!teamNameSet.size && userMessages.length) {
    const counts = new Map();
    for (const message of userMessages) {
      const key = normalizeText(message.sender);
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    const [topSender] = [...counts.entries()].sort((a, b) => b[1] - a[1])[0];
    teamNameSet.add(topSender);
    teamNamesInferred = true;
    warnings.push('teamNames was empty; the most frequent sender was treated as the team side');
  }
  const sideOf = (sender) => (teamNameSet.has(normalizeText(sender)) ? 'team' : 'customer');

  // Masked labels are stable within the run and reveal no real names.
  const senderLabels = new Map();
  let customerCounter = 0;
  const labelOf = (sender) => {
    if (!maskNames) return sender;
    const key = normalizeText(sender);
    if (!senderLabels.has(key)) {
      senderLabels.set(key, sideOf(sender) === 'team' ? 'Team' : `Customer ${++customerCounter}`);
    }
    return senderLabels.get(key);
  };

  const conversationRows = [];
  const firstResponseMinutesAll = [];
  const responseMinutesAll = [];
  const firstResponseInHours = [];
  const firstResponseAfterHours = [];
  const topicTotals = new Map(TOPICS.map((t) => [t.id, { messages: 0, conversations: new Set() }]));
  const hourly = Array.from({ length: 24 }, (_, hour) => ({ hour, customerMessages: 0, teamMessages: 0, conversationsStarted: 0 }));
  const weekday = Array.from({ length: 7 }, (_, day) => ({ weekday: day, customerMessages: 0, teamMessages: 0, conversationsStarted: 0 }));
  const senderStats = new Map();

  let totalConversations = 0;
  let customerConversations = 0;
  let unansweredConversations = 0;
  let awaitingReplyConversations = 0;
  let lastWordByCustomer = 0;
  let answeredWithin5 = 0;
  let answeredWithin30 = 0;
  let answeredWithin60 = 0;
  let customerMessagesInHours = 0;
  let customerMessagesAfterHours = 0;

  parsedChats.forEach((chat, chatIndex) => {
    const chatLabel = maskNames ? `Chat ${chatIndex + 1}` : chat.chatName;
    const messages = chat.messages.filter((m) => m.kind !== 'system' && m.sender);

    // Session segmentation by silence gap.
    const sessions = [];
    for (const message of messages) {
      const current = sessions[sessions.length - 1];
      if (!current || (message.timestamp - current[current.length - 1].timestamp) / 3600000 > sessionGapHours) {
        sessions.push([message]);
      } else {
        current.push(message);
      }
    }

    sessions.forEach((session, sessionIndex) => {
      totalConversations += 1;
      const startedAt = session[0].timestamp;
      const endedAt = session[session.length - 1].timestamp;
      hourly[startedAt.getUTCHours()].conversationsStarted += 1;
      weekday[startedAt.getUTCDay()].conversationsStarted += 1;

      let customerCount = 0;
      let teamCount = 0;
      let firstCustomerAt = null;
      let firstResponseMinutes = null;
      let pendingCustomerSince = null;
      const sessionTopics = new Map();
      const mediaCounts = {};

      for (const message of session) {
        const side = sideOf(message.sender);
        const hourBucket = hourly[message.timestamp.getUTCHours()];
        const dayBucket = weekday[message.timestamp.getUTCDay()];
        if (side === 'customer') {
          customerCount += 1;
          hourBucket.customerMessages += 1;
          dayBucket.customerMessages += 1;
          if (!firstCustomerAt) firstCustomerAt = message.timestamp;
          if (!pendingCustomerSince) pendingCustomerSince = message.timestamp;
          if (businessHours) {
            if (isWithinBusinessHours(message.timestamp, businessHours)) customerMessagesInHours += 1;
            else customerMessagesAfterHours += 1;
          }
          if (message.kind === 'text') {
            for (const topicId of detectTopics(message.text)) {
              sessionTopics.set(topicId, (sessionTopics.get(topicId) ?? 0) + 1);
              const total = topicTotals.get(topicId);
              total.messages += 1;
              total.conversations.add(`${chatIndex}:${sessionIndex}`);
            }
          }
        } else {
          teamCount += 1;
          hourBucket.teamMessages += 1;
          dayBucket.teamMessages += 1;
          if (pendingCustomerSince) {
            const minutes = (message.timestamp - pendingCustomerSince) / 60000;
            responseMinutesAll.push(minutes);
            if (firstResponseMinutes === null && firstCustomerAt) {
              firstResponseMinutes = (message.timestamp - firstCustomerAt) / 60000;
            }
            pendingCustomerSince = null;
          }
        }
        if (message.kind === 'media' && message.mediaType) {
          mediaCounts[message.mediaType] = (mediaCounts[message.mediaType] ?? 0) + 1;
        }
        const label = labelOf(message.sender);
        const stats = senderStats.get(label) ?? { sender: label, side, messages: 0, lastWordCount: 0 };
        stats.messages += 1;
        senderStats.set(label, stats);
      }

      const lastMessage = session[session.length - 1];
      const lastSenderSide = sideOf(lastMessage.sender);
      senderStats.get(labelOf(lastMessage.sender)).lastWordCount += 1;
      if (lastSenderSide === 'customer') lastWordByCustomer += 1;

      const hasCustomer = customerCount > 0;
      const answered = firstResponseMinutes !== null;
      const awaitingReply = lastSenderSide === 'customer';
      if (hasCustomer) {
        customerConversations += 1;
        if (!answered) unansweredConversations += 1;
        if (awaitingReply) awaitingReplyConversations += 1;
        if (answered) {
          firstResponseMinutesAll.push(firstResponseMinutes);
          if (firstResponseMinutes <= 5) answeredWithin5 += 1;
          if (firstResponseMinutes <= 30) answeredWithin30 += 1;
          if (firstResponseMinutes <= 60) answeredWithin60 += 1;
          if (businessHours && firstCustomerAt) {
            if (isWithinBusinessHours(firstCustomerAt, businessHours)) firstResponseInHours.push(firstResponseMinutes);
            else firstResponseAfterHours.push(firstResponseMinutes);
          }
        }
      }

      const row = {
        type: 'conversation',
        chat: chatLabel,
        conversationIndex: sessionIndex + 1,
        startedAt: startedAt.toISOString(),
        endedAt: endedAt.toISOString(),
        messageCount: session.length,
        customerMessages: customerCount,
        teamMessages: teamCount,
        participants: new Set(session.map((m) => normalizeText(m.sender))).size,
        teamInitiated: sideOf(session[0].sender) === 'team',
        answered: hasCustomer ? answered : null,
        awaitingReply: hasCustomer ? awaitingReply : null,
        firstResponseMinutes: round(firstResponseMinutes),
        lastSenderSide,
        topics: Object.fromEntries(sessionTopics),
        urgency: Boolean(sessionTopics.get('complaint') || sessionTopics.get('cancellation_refund')),
        mediaCounts,
        startedWithinBusinessHours: businessHours ? isWithinBusinessHours(startedAt, businessHours) : null,
      };
      if (includeMessageText) {
        row.messages = session.map((m) => ({
          timestamp: m.timestamp.toISOString(),
          sender: labelOf(m.sender),
          side: sideOf(m.sender),
          kind: m.kind,
          text: m.text,
        }));
      }
      conversationRows.push(row);
    });
  });

  const customerMessages = userMessages.filter((m) => sideOf(m.sender) === 'customer').length;
  const teamMessages = userMessages.length - customerMessages;
  const mediaMessages = userMessages.filter((m) => m.kind === 'media').length;
  const deletedMessages = userMessages.filter((m) => m.kind === 'deleted').length;
  const systemMessages = allMessages.filter((m) => m.kind === 'system').length;
  const timestamps = userMessages.map((m) => m.timestamp.getTime());
  const peakHourBucket = [...hourly].sort((a, b) => b.customerMessages - a.customerMessages)[0];
  const peakWeekdayBucket = [...weekday].sort((a, b) => b.customerMessages - a.customerMessages)[0];
  const pct = (part, total) => (total ? round((part / total) * 100) : null);

  const summary = {
    type: 'summary',
    language,
    chats: parsedChats.length,
    chatsWithMessages: parsedChats.filter((c) => c.messages.some((m) => m.kind !== 'system')).length,
    messagesAnalyzed: userMessages.length,
    chargeableMessages: userMessages.length,
    systemMessages,
    mediaMessages,
    deletedMessages,
    conversations: totalConversations,
    customerConversations,
    customerMessages,
    teamMessages,
    teamNamesInferred,
    medianFirstResponseMinutes: round(median(firstResponseMinutesAll)),
    p90FirstResponseMinutes: round(percentile(firstResponseMinutesAll, 90)),
    medianResponseMinutes: round(median(responseMinutesAll)),
    answeredWithin5MinPct: pct(answeredWithin5, customerConversations),
    answeredWithin30MinPct: pct(answeredWithin30, customerConversations),
    answeredWithin60MinPct: pct(answeredWithin60, customerConversations),
    unansweredConversations,
    awaitingReplyConversations,
    lastWordByCustomerConversations: lastWordByCustomer,
    peakCustomerHour: customerMessages ? peakHourBucket.hour : null,
    peakCustomerWeekday: customerMessages ? peakWeekdayBucket.weekday : null,
    dateFrom: timestamps.length ? new Date(Math.min(...timestamps)).toISOString() : null,
    dateTo: timestamps.length ? new Date(Math.max(...timestamps)).toISOString() : null,
    customerMessagesWithinBusinessHours: businessHours ? customerMessagesInHours : null,
    customerMessagesOutsideBusinessHours: businessHours ? customerMessagesAfterHours : null,
    medianFirstResponseWithinBusinessHours: businessHours ? round(median(firstResponseInHours)) : null,
    medianFirstResponseOutsideBusinessHours: businessHours ? round(median(firstResponseAfterHours)) : null,
    truncated,
    parseWarnings: warnings,
  };

  const topicRows = TOPICS.map((topic) => {
    const total = topicTotals.get(topic.id);
    return {
      type: 'topic',
      topic: topic.id,
      label: TOPIC_LABELS[topic.id],
      customerMessages: total.messages,
      shareOfCustomerMessagesPct: pct(total.messages, customerMessages),
      conversations: total.conversations.size,
    };
  }).sort((a, b) => b.customerMessages - a.customerMessages);

  const hourlyRows = hourly.map((bucket) => ({
    type: 'hourly',
    hour: bucket.hour,
    customerMessages: bucket.customerMessages,
    teamMessages: bucket.teamMessages,
    totalMessages: bucket.customerMessages + bucket.teamMessages,
    conversationsStarted: bucket.conversationsStarted,
  }));

  const weekdayRows = weekday.map((bucket) => ({
    type: 'weekday',
    weekday: bucket.weekday,
    customerMessages: bucket.customerMessages,
    teamMessages: bucket.teamMessages,
    totalMessages: bucket.customerMessages + bucket.teamMessages,
    conversationsStarted: bucket.conversationsStarted,
  }));

  const senderRows = [...senderStats.values()]
    .sort((a, b) => b.messages - a.messages)
    .map((stats) => ({
      type: 'sender',
      sender: stats.sender,
      side: stats.side,
      messageCount: stats.messages,
      shareOfMessagesPct: pct(stats.messages, userMessages.length),
      lastWordCount: stats.lastWordCount,
    }));

  const text = FINDING_TEXT[language] ?? FINDING_TEXT.pt;
  const findings = [];
  if (!userMessages.length) {
    findings.push(text.none());
  } else {
    if (customerConversations) findings.push(text.unanswered(unansweredConversations, customerConversations));
    if (summary.medianFirstResponseMinutes !== null) findings.push(text.median(summary.medianFirstResponseMinutes));
    if (summary.answeredWithin30MinPct !== null) findings.push(text.slow(summary.answeredWithin30MinPct));
    if (awaitingReplyConversations) findings.push(text.awaiting(awaitingReplyConversations));
    if (summary.peakCustomerHour !== null) findings.push(text.peak(summary.peakCustomerHour));
    const topTopic = topicRows.find((row) => row.customerMessages > 0);
    if (topTopic) findings.push(text.topTopic(topTopic.label, topTopic.customerMessages));
    if (businessHours && customerMessages) {
      findings.push(text.afterHours(pct(customerMessagesAfterHours, customerMessages)));
    }
  }
  summary.findings = findings.slice(0, 5);

  return {
    rows: [summary, ...conversationRows, ...topicRows, ...hourlyRows, ...weekdayRows, ...senderRows],
    summary,
  };
}
