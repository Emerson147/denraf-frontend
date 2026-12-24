/**
 * Pure financial and tax calculation rules (IGV-inclusive pricing).
 * Zero framework dependencies — directly unit-testable.
 */

export interface TaxBreakdown {
  readonly subtotal: number;
  readonly tax: number;
  readonly total: number;
}

/**
 * Splits a tax-inclusive final amount into taxable base (subtotal) and tax (IGV).
 * Example: total = 118, taxRate = 0.18 -> subtotal = 100, tax = 18.
 */
export function calculateTaxBreakdown(totalInclusive: number, taxRate: number): TaxBreakdown {
  const safeTotal = Number.isFinite(totalInclusive) && totalInclusive > 0 ? totalInclusive : 0;
  const safeRate = Number.isFinite(taxRate) && taxRate >= 0 ? taxRate : 0;

  if (safeRate === 0) {
    return { subtotal: safeTotal, tax: 0, total: safeTotal };
  }

  const subtotal = safeTotal / (1 + safeRate);
  const tax = safeTotal - subtotal;
  return { subtotal, tax, total: safeTotal };
}

/**
 * Calculates unit gross profit (sale price minus unit cost).
 */
export function calculateProfit(salePrice: number, costPrice: number): number {
  const sale = Number.isFinite(salePrice) ? salePrice : 0;
  const cost = Number.isFinite(costPrice) ? costPrice : 0;
  return sale - cost;
}

/**
 * Calculates gross margin percentage relative to sale price.
 */
export function calculateMarginPercent(salePrice: number, costPrice: number): number {
  if (!Number.isFinite(salePrice) || salePrice <= 0) {
    return 0;
  }
  return (calculateProfit(salePrice, costPrice) / salePrice) * 100;
}
