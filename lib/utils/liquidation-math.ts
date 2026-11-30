export function calculateLiquidationAmount(baseValue: number, percentage: number): number {
  const base = Number(baseValue);
  const rate = Number(percentage);
  if (!Number.isFinite(base) || !Number.isFinite(rate) || base <= 0 || rate <= 0) return 0;
  return Math.round((base * rate / 100 + Number.EPSILON) * 100) / 100;
}

/**
 * Detect values written by the legacy path that calculated a participant's
 * amount from the activity's applied total instead of that line's base value.
 * We only normalize when the persisted value exactly matches that old formula.
 */
export function isLegacyAppliedValueCalculation(input: {
  storedAmount: number;
  baseValue: number;
  appliedValue: number;
  percentage: number;
}): boolean {
  const { storedAmount, baseValue, appliedValue, percentage } = input;
  const values = [storedAmount, baseValue, appliedValue, percentage].map(Number);
  if (!values.every(Number.isFinite)) return false;
  if (baseValue <= 0 || appliedValue <= 0 || percentage <= 0) return false;
  if (Math.abs(baseValue - appliedValue) <= 0.01) return false;

  return Math.abs(storedAmount - calculateLiquidationAmount(appliedValue, percentage)) <= 0.01;
}

export interface ReceiptConceptsInput {
  /** Suma canónica de netos aprobados de actividades, mantenimientos y visitas (no recorridos). */
  totalNoRecorridosAprobados: number;
  /** Suma canónica de recorridos aprobados (nunca tienen descuento por tardanza). */
  totalRecorridos: number;
  /** Suma canónica de descuentos por tardanza aplicados a los ítems aprobados. */
  descuentoValor: number;
  /** Extra líder aprobado canónico. */
  extraLider: number;
  /** Total neto canónico a pagar. */
  total: number;
  /** Suma de valores brutos aprobados de visitas técnicas (antes de tardanza). */
  approvedVisitGross?: number;
  /** Suma de valores brutos aprobados de recorridos. */
  approvedRouteGross?: number;
}

export interface ReceiptConcepts {
  /** Bruto aprobado de actividades grupales y mantenimientos (antes de tardanza). */
  totalAuxilio: number;
  /** Bruto aprobado de recorridos y visitas técnicas (antes de tardanza). */
  totalRodamiento: number;
  /** Descuento total por tardanza. */
  totalDescuentoTardanza: number;
  /** Extra líder aprobado. */
  totalExtraLider: number;
  /** Total neto canónico a pagar: totalAuxilio + totalRodamiento - totalDescuentoTardanza + totalExtraLider === grandTotal. */
  grandTotal: number;
}

function roundMoney(value: number): number {
  const num = Number(value);
  if (!Number.isFinite(num)) return 0;
  return Math.round((num + Number.EPSILON) * 100) / 100;
}

/**
 * Calcula los renglones del comprobante (tarjeta, modal, PDF y Excel) a partir
 * del resumen canónico de la API, mostrando Auxilio y Rodamiento en BRUTO para
 * que siempre se cumpla exactamente:
 *   Auxilio + Rodamiento - Descuento + Extra líder === Total neto
 */
export function calculateReceiptConcepts(input: ReceiptConceptsInput): ReceiptConcepts {
  const totalDescuentoTardanza = roundMoney(Math.max(0, Number(input.descuentoValor) || 0));
  const totalExtraLider = roundMoney(Math.max(0, Number(input.extraLider) || 0));
  const grandTotal = roundMoney(Math.max(0, Number(input.total) || 0));

  const canonicalRouteApproved = roundMoney(Math.max(0, Number(input.totalRecorridos) || 0));
  const visitGross = roundMoney(Math.max(0, Number(input.approvedVisitGross) || 0));
  const routeGross = input.approvedRouteGross != null
    ? roundMoney(Math.max(0, Number(input.approvedRouteGross) || 0))
    : canonicalRouteApproved;

  // Total bruto aprobado (sin extra líder) = neto aprobado + descuento por tardanza.
  const approvedActivitiesNet = roundMoney(Math.max(0, grandTotal - totalExtraLider));
  const totalApprovedGross = roundMoney(approvedActivitiesNet + totalDescuentoTardanza);

  const totalRodamiento = roundMoney(Math.min(totalApprovedGross, Math.max(0, routeGross + visitGross)));
  const totalAuxilio = roundMoney(Math.max(0, totalApprovedGross - totalRodamiento));

  return {
    totalAuxilio,
    totalRodamiento,
    totalDescuentoTardanza,
    totalExtraLider,
    grandTotal,
  };
}

/**
 * Verifica la invariante del comprobante:
 *   Auxilio (bruto) + Rodamiento (bruto) - Descuento + Extra líder === Total neto
 */
export function assertReceiptConceptsReconcile(concepts: ReceiptConcepts, tolerance = 1): void {
  const formulaTotal = roundMoney(
    Number(concepts.totalAuxilio || 0)
    + Number(concepts.totalRodamiento || 0)
    - Number(concepts.totalDescuentoTardanza || 0)
    + Number(concepts.totalExtraLider || 0),
  );
  const grandTotal = roundMoney(Number(concepts.grandTotal || 0));
  if (Math.abs(formulaTotal - grandTotal) > tolerance) {
    throw new Error(
      `Los conceptos del comprobante (${formulaTotal}) no suman el total a pagar (${grandTotal}).`,
    );
  }
}
