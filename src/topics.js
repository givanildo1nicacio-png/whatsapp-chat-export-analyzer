import { normalizeText } from './parser.js';

// Transparent keyword dictionaries (PT/EN/ES). Matching is accent-insensitive and
// counts at most one hit per topic per message. These are rules, not AI sentiment.
export const TOPICS = [
  {
    id: 'price',
    label: 'Price / quote',
    keywords: [
      'preco', 'valor', 'quanto custa', 'quanto e', 'quanto fica', 'orcamento', 'promocao', 'desconto',
      'price', 'how much', 'cost', 'quote', 'discount', 'precio', 'cuanto cuesta', 'cuanto vale', 'presupuesto', 'descuento',
    ],
  },
  {
    id: 'delivery',
    label: 'Delivery / shipping',
    keywords: [
      'entrega', 'entregam', 'frete', 'envio', 'enviam', 'prazo de entrega', 'retirada', 'retirar',
      'delivery', 'shipping', 'ship', 'deliver', 'pickup', 'envio', 'entrega a domicilio', 'reparto',
    ],
  },
  {
    id: 'payment_pix',
    label: 'Payment / Pix',
    keywords: [
      'pix', 'pagamento', 'pagar', 'cartao', 'boleto', 'transferencia', 'parcelado', 'parcelas',
      'payment', 'pay', 'card', 'cash', 'pago', 'tarjeta', 'efectivo', 'transferencia bancaria',
    ],
  },
  {
    id: 'booking',
    label: 'Booking / appointment',
    keywords: [
      'agendar', 'agendamento', 'marcar horario', 'marcar um horario', 'reserva', 'reservar', 'consulta',
      'appointment', 'booking', 'book', 'schedule', 'reserve', 'cita', 'reservar', 'turno',
    ],
  },
  {
    id: 'complaint',
    label: 'Complaint / problem',
    keywords: [
      'reclamacao', 'reclamar', 'problema', 'atraso', 'atrasado', 'errado', 'defeito', 'quebrado', 'insatisfeito',
      'complaint', 'problem', 'late', 'delay', 'wrong', 'broken', 'queja', 'reclamo', 'problema', 'retraso', 'tarde',
    ],
  },
  {
    id: 'cancellation_refund',
    label: 'Cancellation / refund',
    keywords: [
      'cancelar', 'cancelamento', 'reembolso', 'devolucao', 'devolver', 'estorno', 'troca',
      'cancel', 'refund', 'return', 'exchange', 'cancelar', 'reembolso', 'devolucion', 'cambio',
    ],
  },
  {
    id: 'hours_location',
    label: 'Hours / location',
    keywords: [
      'endereco', 'onde fica', 'localizacao', 'horario de funcionamento', 'que horas abre', 'que horas fecha', 'aberto', 'funcionamento',
      'address', 'where are you', 'location', 'opening hours', 'what time do you open', 'direccion', 'donde estan', 'ubicacion', 'horario de atencion',
    ],
  },
  {
    id: 'catalog_menu',
    label: 'Catalog / menu / availability',
    keywords: [
      'cardapio', 'catalogo', 'menu', 'produtos', 'tem disponivel', 'disponibilidade', 'estoque', 'tamanhos',
      'catalog', 'menu', 'products', 'available', 'in stock', 'sizes', 'catalogo', 'productos', 'disponible', 'tallas',
    ],
  },
  {
    id: 'praise',
    label: 'Praise / thanks',
    keywords: [
      'obrigado', 'obrigada', 'parabens', 'excelente', 'maravilhoso', 'recomendo', 'adorei', 'muito bom',
      'thank you', 'thanks', 'excellent', 'amazing', 'recommend', 'great', 'gracias', 'excelente', 'recomiendo', 'muy bueno',
    ],
  },
];

const COMPILED = TOPICS.map((topic) => ({
  ...topic,
  patterns: topic.keywords.map((keyword) => {
    const escaped = normalizeText(keyword).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return new RegExp(`(^|[^a-z0-9])${escaped}([^a-z0-9]|$)`);
  }),
}));

/** Return the list of topic ids found in one message text. */
export function detectTopics(text) {
  const normalized = normalizeText(text);
  if (!normalized) return [];
  const found = [];
  for (const topic of COMPILED) {
    if (topic.patterns.some((pattern) => pattern.test(normalized))) found.push(topic.id);
  }
  return found;
}

export const TOPIC_LABELS = Object.fromEntries(TOPICS.map((t) => [t.id, t.label]));
