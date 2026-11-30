import assert from "node:assert/strict";
import test from "node:test";
import {
  assertReceiptConceptsReconcile,
  calculateLiquidationAmount,
  calculateReceiptConcepts,
  isLegacyAppliedValueCalculation,
} from "../../lib/utils/liquidation-math.ts";

test("liquidation percentages apply to the line base, not the activity applied value", () => {
  assert.equal(calculateLiquidationAmount(120_000, 40), 48_000);
  assert.equal(calculateLiquidationAmount(15_000, 50), 7_500);
  assert.equal(calculateLiquidationAmount(15_000, 100), 15_000);
});

test("rounds fractional currency to cents", () => {
  assert.equal(calculateLiquidationAmount(10_001, 33.33), 3_333.33);
});

test("recognizes only a stored value produced from the wrong applied total", () => {
  assert.equal(isLegacyAppliedValueCalculation({
    storedAmount: 96_000,
    baseValue: 120_000,
    appliedValue: 240_000,
    percentage: 40,
  }), true);
  assert.equal(isLegacyAppliedValueCalculation({
    storedAmount: 48_000,
    baseValue: 120_000,
    appliedValue: 240_000,
    percentage: 40,
  }), false);
  assert.equal(isLegacyAppliedValueCalculation({
    storedAmount: 48_000,
    baseValue: 120_000,
    appliedValue: 120_000,
    percentage: 40,
  }), false);
});

test("receipt concepts use gross auxilio and rodamiento so lines always sum to canonical total (Kevin 30%)", () => {
  const concepts = calculateReceiptConcepts({
    totalNoRecorridosAprobados: 7_350,
    totalRecorridos: 0,
    descuentoValor: 3_150,
    extraLider: 0,
    total: 7_350,
    approvedVisitGross: 0,
    approvedRouteGross: 0,
  });
  assert.equal(concepts.totalAuxilio, 10_500);
  assert.equal(concepts.totalRodamiento, 0);
  assert.equal(concepts.totalDescuentoTardanza, 3_150);
  assert.equal(concepts.grandTotal, 7_350);
  assert.equal(
    concepts.totalAuxilio + concepts.totalRodamiento - concepts.totalDescuentoTardanza + concepts.totalExtraLider,
    concepts.grandTotal,
  );
});

test("receipt concepts reconcile gross auxilio, visits, routes, tardiness (Santiago 5%) and leader extra", () => {
  // 588.000 actividades/mant (5% desc = 29.400 -> 558.600 neto)
  // + 20.000 visita (5% desc = 1.000 -> 19.000 neto)
  // + 10.000 recorrido (0% desc -> 10.000 neto)
  // + 25.000 extra líder
  const concepts = calculateReceiptConcepts({
    totalNoRecorridosAprobados: 558_600 + 19_000,
    totalRecorridos: 10_000,
    descuentoValor: 29_400 + 1_000,
    extraLider: 25_000,
    total: 558_600 + 19_000 + 10_000 + 25_000,
    approvedVisitGross: 20_000,
    approvedRouteGross: 10_000,
  });
  assert.equal(concepts.totalAuxilio, 588_000);
  assert.equal(concepts.totalRodamiento, 30_000);
  assert.equal(concepts.totalDescuentoTardanza, 30_400);
  assert.equal(concepts.totalExtraLider, 25_000);
  assert.equal(concepts.grandTotal, 612_600);
  assert.equal(
    concepts.totalAuxilio + concepts.totalRodamiento - concepts.totalDescuentoTardanza + concepts.totalExtraLider,
    concepts.grandTotal,
  );
});

test("receipt concepts handle leader with only extraLider and zero activities", () => {
  const concepts = calculateReceiptConcepts({
    totalNoRecorridosAprobados: 0,
    totalRecorridos: 0,
    descuentoValor: 0,
    extraLider: 50_000,
    total: 50_000,
  });
  assert.equal(concepts.totalAuxilio, 0);
  assert.equal(concepts.totalRodamiento, 0);
  assert.equal(concepts.totalDescuentoTardanza, 0);
  assert.equal(concepts.totalExtraLider, 50_000);
  assert.equal(concepts.grandTotal, 50_000);
  assertReceiptConceptsReconcile(concepts);
});

test("receipt concepts reconcile under 100% tardiness, visit-only, and route-only edge cases", () => {
  const fullDiscount = calculateReceiptConcepts({
    totalNoRecorridosAprobados: 0,
    totalRecorridos: 0,
    descuentoValor: 100_000,
    extraLider: 0,
    total: 0,
    approvedVisitGross: 0,
    approvedRouteGross: 0,
  });
  assert.equal(fullDiscount.totalAuxilio, 100_000);
  assert.equal(fullDiscount.totalRodamiento, 0);
  assert.equal(fullDiscount.totalDescuentoTardanza, 100_000);
  assert.equal(fullDiscount.grandTotal, 0);
  assertReceiptConceptsReconcile(fullDiscount);

  const visitOnly = calculateReceiptConcepts({
    totalNoRecorridosAprobados: 18_000,
    totalRecorridos: 0,
    descuentoValor: 2_000,
    extraLider: 0,
    total: 18_000,
    approvedVisitGross: 20_000,
    approvedRouteGross: 0,
  });
  assert.equal(visitOnly.totalAuxilio, 0);
  assert.equal(visitOnly.totalRodamiento, 20_000);
  assertReceiptConceptsReconcile(visitOnly);

  const routeFallbackWhenReportsUnloaded = calculateReceiptConcepts({
    totalNoRecorridosAprobados: 0,
    totalRecorridos: 35_000,
    descuentoValor: 0,
    extraLider: 0,
    total: 35_000,
  });
  assert.equal(routeFallbackWhenReportsUnloaded.totalAuxilio, 0);
  assert.equal(routeFallbackWhenReportsUnloaded.totalRodamiento, 35_000);
  assertReceiptConceptsReconcile(routeFallbackWhenReportsUnloaded);
});

test("assertReceiptConceptsReconcile throws if net auxilio is paired with tardiness discount again", () => {
  assert.throws(() => {
    assertReceiptConceptsReconcile({
      totalAuxilio: 7_350, // error antiguo: neto en vez de bruto
      totalRodamiento: 0,
      totalDescuentoTardanza: 3_150,
      totalExtraLider: 0,
      grandTotal: 7_350,
    });
  }, /no suman el total a pagar/);
});
