export const CATEGORIES = [
  { id: 'food', name: 'Comida', color: 'var(--color-category-food)' },
  { id: 'transport', name: 'Transporte', color: 'var(--color-category-transport)' },
  { id: 'utilities', name: 'Servicios', color: 'var(--color-category-utilities)' },
  { id: 'entertainment', name: 'Entretenimiento', color: 'var(--color-category-entertainment)' },
  { id: 'health', name: 'Salud', color: 'var(--color-category-health)' },
  { id: 'home', name: 'Hogar', color: 'var(--color-category-home)' },
  { id: 'housing', name: 'Vivienda', color: 'var(--color-category-housing)' },
  { id: 'education', name: 'Educación', color: 'var(--color-category-education)' },
  { id: 'debt', name: 'Deudas', color: 'var(--color-category-debt)' },
  { id: 'savings', name: 'Ahorro', color: 'var(--color-category-savings)' },
  { id: 'other', name: 'Otros', color: 'var(--color-category-other)' },
];

export const EXPENSE_TYPES = [
  { id: 'need', label: 'Necesidad', color: 'var(--color-type-need)' },
  { id: 'want', label: 'Deseo', color: 'var(--color-type-want)' },
  { id: 'savings', label: 'Ahorro', color: 'var(--color-type-savings)' },
  { id: 'debt', label: 'Deuda', color: 'var(--color-type-debt)' },
];

export const PAYMENT_METHODS = [
  { id: 'cash', label: 'Efectivo' },
  { id: 'transfer', label: 'Transferencia' },
  { id: 'qr', label: 'QR / Billetera virtual' },
  { id: 'debit', label: 'Tarjeta de débito' },
  { id: 'credit', label: 'Tarjeta de crédito' },
  { id: 'auto_debit', label: 'Débito automático' },
  { id: 'savings', label: 'Ahorros' },
  { id: 'other', label: 'Otro' },
];

export function expensePaymentParts(entry) {
  if (Array.isArray(entry?.payments) && entry.payments.length > 0) {
    return entry.payments.map(p => ({
      method: p.method || (p.card ? 'credit' : ''),
      card: p.card || '',
      amount: Number(p.amount) || 0,
    }));
  }
  if (entry?.fromSavings) {
    return [{ method: 'savings', card: '', amount: Number(entry.amount) || 0 }];
  }
  const method = entry?.paymentMethod || (entry?.card ? 'credit' : '');
  return [{ method, card: entry?.card || '', amount: Number(entry?.amount) || 0 }];
}

function singleMethodLabel(method, card) {
  if (card) return card;
  if (method) {
    return PAYMENT_METHODS.find(m => m.id === method)?.label || method;
  }
  return '';
}

export function paymentMethodLabel(entry) {
  if (Array.isArray(entry?.payments) && entry.payments.length > 1) {
    const labels = entry.payments
      .map(p => singleMethodLabel(p.method, p.card))
      .filter(Boolean);
    if (!labels.length) return '';
    if (labels.length <= 2) return labels.join(' + ');
    return `${labels.slice(0, 2).join(' + ')} +${labels.length - 2}`;
  }
  const base = singleMethodLabel(entry?.paymentMethod, entry?.card);
  if (entry?.fromSavings) {
    return base && base !== 'Ahorros' ? `Ahorros · ${base}` : 'Ahorros';
  }
  return base;
}
