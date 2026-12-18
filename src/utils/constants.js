export const CATEGORIES = [
  { id: 'food', name: 'Comida', color: 'var(--color-category-food)' },
  { id: 'transport', name: 'Transporte', color: 'var(--color-category-transport)' },
  { id: 'utilities', name: 'Servicios', color: 'var(--color-category-utilities)' },
  { id: 'entertainment', name: 'Entretenimiento', color: 'var(--color-category-entertainment)' },
  { id: 'health', name: 'Salud', color: 'var(--color-category-health)' },
  { id: 'home', name: 'Hogar', color: 'var(--color-category-home)' },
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
  { id: 'other', label: 'Otro' },
];

export function paymentMethodLabel(entry) {
  if (entry?.card) return entry.card;
  if (entry?.paymentMethod) {
    return PAYMENT_METHODS.find(m => m.id === entry.paymentMethod)?.label || entry.paymentMethod;
  }
  return '';
}
