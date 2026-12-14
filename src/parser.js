const INVISIBLE = /[\u200e\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g;

const HEADER_PATTERNS = [
  // iOS: [13/12/2026, 22:05:31] Name: message  /  [12/13/26, 10:05:31 PM] Name: message
  /^\[(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4}),?\s+(\d{1,2}):(\d{2})(?::(\d{2}))?\s*([AaPp]\.?[Mm]\.?)?\]\s?(.*)$/,
  // Android: 13/12/2026, 22:05 - Name: message  /  12/13/26, 10:05 PM - Name: message
  /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4}),?\s+(\d{1,2}):(\d{2})(?::(\d{2}))?\s*([AaPp]\.?[Mm]\.?)?\s+-\s+(.*)$/,
];

const SYSTEM_PATTERNS = [
  /messages? (and calls )?are end-to-end encrypted/i,
  /mensagens? (e liga[cç][oõ]es )?(est[aã]o|s[aã]o) protegidas? com (a )?criptografia de ponta a ponta/i,
  /los mensajes? (y las llamadas )?est[aá]n cifrados? de extremo a extremo/i,
  /created (this )?group/i,
  /criou (este|o) grupo/i,
  /cre[oó] (este|el) grupo/i,
  /\badded\b.+\bto the group\b/i,
  /\badicionou\b/i,
  /\ba[nñ]adi[oó]\b/i,
  /\bleft\b$/i,
  /\bsaiu\b/i,
  /\bsali[oó]\b/i,
  /changed the (group )?(subject|name|description|icon|settings)/i,
  /alterou (o nome|a descri[cç][aã]o|o [ií]cone|as configura[cç][oõ]es)/i,
  /cambi[oó] (el nombre|la descripci[oó]n|el [ií]cono|los ajustes)/i,
  /security code (with|changed)/i,
  /c[oó]digo de seguran[cç]a/i,
  /c[oó]digo de seguridad/i,
  /joined using (this|a) group/i,
  /entrou usando (este|o) link/i,
  /se uni[oó] (a trav[eé]s|mediante)/i,
  /this chat is with a business account/i,
  /esta conversa [eé] com uma conta comercial/i,
  /este chat es con una cuenta de empresa/i,
];

const MEDIA_PATTERNS = [
  { type: 'image', pattern: /(<|)(image|imagem|imagen|photo|foto)( omitted| omitida| omitido| ocultada| ocultado| oculta| oculto)?(>|$)/i },
  { type: 'video', pattern: /(<|)(video|v[ií]deo)( omitted| omitido| ocultado| oculto)?(>|$)/i },
  { type: 'audio', pattern: /(<|)(audio|[aá]udio|voice message|mensagem de voz|mensaje de voz|ptt)( omitted| omitido| ocultado| oculto)?(>|$)/i },
  { type: 'sticker', pattern: /(<|)(sticker|figurinha|pegatina)( omitted| omitida| omitido| ocultada| ocultado| oculta| oculto)?(>|$)/i },
  { type: 'gif', pattern: /(<|)(gif)( omitted| omitido| ocultado| oculto)?(>|$)/i },
  { type: 'document', pattern: /(<|)(document|documento)( omitted| omitido| ocultado| oculto)?(>|$)/i },
  { type: 'location', pattern: /(<|)(location|localiza[cç][aã]o|ubicaci[oó]n)( omitted| omitida| omitido| ocultada| ocultado| oculta| oculto)?(>|$)/i },
  { type: 'contact', pattern: /(<|)(contact|contato|contacto)( omitted| omitido| ocultado| oculto)?(>|$)/i },
  { type: 'media', pattern: /(<|)(media|m[ií]dia|multimedia|archivo multimedia)( omitted| omitida| omitido| ocultada| ocultado| oculta| oculto)?(>|$)/i },
];

const DELETED_PATTERNS = [
  /this message was deleted/i,
  /you deleted this message/i,
  /esta mensagem foi apagada/i,
  /voc[eê] apagou esta mensagem/i,
  /este mensaje fue eliminado/i,
  /eliminaste este mensaje/i,
];

export function normalizeText(value = '') {
  return String(value)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

function matchHeader(line) {
  for (const pattern of HEADER_PATTERNS) {
    const match = line.match(pattern);
    if (match) {
      return {
        first: Number(match[1]),
        second: Number(match[2]),
        year: Number(match[3]),
        hour: Number(match[4]),
        minute: Number(match[5]),
        secondOfMinute: Number(match[6] ?? 0),
        meridiem: match[7] ? match[7].replace(/\./g, '').toUpperCase() : null,
        rest: match[8] ?? '',
      };
    }
  }
  return null;
}

function inferDateOrder(headers, language) {
  if (headers.some((h) => h.first > 12 && h.second <= 12)) return { order: 'DMY', assumed: false };
  if (headers.some((h) => h.second > 12 && h.first <= 12)) return { order: 'MDY', assumed: false };
  // Ambiguous dates: Portuguese/Spanish exports are day-first; English defaults to US month-first.
  return { order: language === 'en' ? 'MDY' : 'DMY', assumed: headers.length > 0 };
}

function toDate(header, order) {
  const day = order === 'DMY' ? header.first : header.second;
  const month = order === 'DMY' ? header.second : header.first;
  let year = header.year;
  if (year < 100) year += year >= 70 ? 1900 : 2000;
  let hour = header.hour;
  if (header.meridiem === 'PM' && hour < 12) hour += 12;
  if (header.meridiem === 'AM' && hour === 12) hour = 0;
  if (month < 1 || month > 12 || day < 1 || day > 31 || hour > 23 || header.minute > 59 || header.secondOfMinute > 59) {
    return null;
  }
  // Exports carry local wall-clock time with no timezone. Build a UTC date from the
  // wall-clock fields so hour/weekday metrics match what the user sees in the chat,
  // regardless of the timezone of the machine running the Actor.
  const date = new Date(Date.UTC(year, month - 1, day, hour, header.minute, header.secondOfMinute));
  if (date.getUTCDate() !== day || date.getUTCMonth() !== month - 1) return null;
  return date;
}

function classifyContent(text) {
  const trimmed = text.trim();
  if (DELETED_PATTERNS.some((pattern) => pattern.test(trimmed))) {
    return { kind: 'deleted', mediaType: null };
  }
  for (const { type, pattern } of MEDIA_PATTERNS) {
    if (pattern.test(trimmed) && trimmed.length <= 60) {
      return { kind: 'media', mediaType: type };
    }
  }
  return { kind: 'text', mediaType: null };
}

function isSystemText(text) {
  return SYSTEM_PATTERNS.some((pattern) => pattern.test(text));
}

/**
 * Parse one exported WhatsApp chat (.txt content) into messages.
 * Returns { messages, systemMessages, orphanLines, invalidHeaders, dateOrder, dateOrderAssumed }.
 * Each message: { timestamp: Date, sender: string|null, text, kind: 'text'|'media'|'deleted'|'system', mediaType }.
 */
export function parseChatExport(chatText, { language = 'auto' } = {}) {
  const raw = String(chatText ?? '').replace(INVISIBLE, '').replace(/\u00a0/g, ' ');
  const lines = raw.split(/\r\n|\r|\n/);

  const headers = [];
  for (const line of lines) {
    const header = matchHeader(line);
    if (header) headers.push(header);
  }
  const { order, assumed } = inferDateOrder(headers, language);

  const messages = [];
  let orphanLines = 0;
  let invalidHeaders = 0;
  let current = null;

  for (const line of lines) {
    const header = matchHeader(line);
    if (header) {
      const timestamp = toDate(header, order);
      if (!timestamp) {
        invalidHeaders += 1;
        current = null;
        continue;
      }
      const rest = header.rest;
      const colonIndex = rest.indexOf(': ');
      let sender = null;
      let text = rest;
      if (colonIndex > 0 && colonIndex <= 80) {
        sender = rest.slice(0, colonIndex).trim();
        text = rest.slice(colonIndex + 2);
      }
      if (!sender || isSystemText(rest)) {
        current = { timestamp, sender: null, text: rest, kind: 'system', mediaType: null };
      } else {
        const { kind, mediaType } = classifyContent(text);
        current = { timestamp, sender, text, kind, mediaType };
      }
      messages.push(current);
    } else if (current) {
      // Multiline message continuation.
      current.text += `\n${line}`;
      if (current.kind === 'text') {
        const { kind, mediaType } = classifyContent(current.text);
        current.kind = kind;
        current.mediaType = mediaType;
      }
    } else if (line.trim()) {
      orphanLines += 1;
    }
  }

  messages.sort((a, b) => a.timestamp - b.timestamp);
  return {
    messages,
    systemMessages: messages.filter((m) => m.kind === 'system').length,
    orphanLines,
    invalidHeaders,
    dateOrder: order,
    dateOrderAssumed: assumed,
  };
}
