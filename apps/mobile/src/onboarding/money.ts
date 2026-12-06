// Rupee amounts as people in India write them (₹5,00,000), and back to paise.
const RUPEE_PAISE = 100;
const format = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 0 });

export function formatRupees(paise: number): string {
  return `₹${format.format(Math.round(paise / RUPEE_PAISE))}`;
}

/** Whole rupees typed by the user ("5,00,000", "₹ 500000") to paise, or null. */
export function parseRupees(text: string): number | null {
  const digits = text.replace(/[₹,\s]/g, '');
  if (!/^\d{1,12}$/.test(digits)) return null;
  return Number(digits) * RUPEE_PAISE;
}
