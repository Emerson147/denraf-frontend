import {
  calculateMarginPercent,
  calculateProfit,
  calculateTaxBreakdown,
} from './money.rules';

describe('money.rules', () => {
  it('splits an IGV-inclusive total (18%) into taxable base and tax', () => {
    const result = calculateTaxBreakdown(118, 0.18);
    expect(result.subtotal).toBeCloseTo(100, 4);
    expect(result.tax).toBeCloseTo(18, 4);
    expect(result.total).toBe(118);
  });

  it('handles 0% tax rate cleanly', () => {
    const result = calculateTaxBreakdown(250, 0);
    expect(result).toEqual({ subtotal: 250, tax: 0, total: 250 });
  });

  it('guards against negative or non-finite inputs', () => {
    expect(calculateTaxBreakdown(-50, 0.18)).toEqual({ subtotal: 0, tax: 0, total: 0 });
    expect(calculateTaxBreakdown(Number.NaN, 0.18)).toEqual({ subtotal: 0, tax: 0, total: 0 });
  });

  it('calculates gross profit and margin percentage accurately', () => {
    expect(calculateProfit(150, 90)).toBe(60);
    expect(calculateMarginPercent(150, 90)).toBeCloseTo(40, 4);
    expect(calculateMarginPercent(0, 50)).toBe(0);
  });
});
