/** Pruebas de la traducción de la pantalla al motor. */
import { describe, expect, it } from "vitest";
import { calcular } from "../engine";
import { aCondicion, aMercaderia, aRegla, camionesEstimados, ejemplo, faltanteDe, gastoAtajo, gastoVacio, num, reglaMermaComun, resumenGasto, supuestosDeSimulacion, usaCamiones, usaContratos } from "./modelo";
import type { GastoUI } from "./modelo";

describe("números con formato argentino", () => {
  it.each([
    ["560.000,50", 560000.5],
    ["560.000", 560000],
    ["1.500", 1500],
    ["1.234.567,89", 1234567.89],
    ["13,5", 13.5],
    ["13.5", 13.5],
    ["0,25", 0.25],
    ["0.25", 0.25],
    ["-10", -10],
    ["  1200 ", 1200],
    ["0", 0],
  ])("%s → %d", (texto, esperado) => {
    expect(num(texto)).toBe(esperado);
  });

  it.each(["", "   ", "abc", "1,2,3", "12,5.3"])("'%s' no es un número: undefined, nunca cero", (texto) => {
    expect(num(texto)).toBeUndefined();
  });
});

describe("datos vacíos: pendiente, nunca un valor supuesto", () => {
  const g = (p: Partial<GastoUI>): GastoUI => ({ ...gastoVacio(), concepto: "X", ...p });

  it("secada sin puntos libres queda pendiente con su motivo", () => {
    const r = aRegla(g({ clase: "secada", valor: "2", humedadBase: "13,5", puntosLibres: "" }));
    expect(r.estado).toBe("pendiente");
    expect(r.motivoPendiente).toBe("Faltan los puntos libres");
  });

  it("secada sin humedad base queda pendiente (antes se tomaba 13,5)", () => {
    const r = aRegla(g({ clase: "secada", valor: "2", humedadBase: "", puntosLibres: "0" }));
    expect(r.estado).toBe("pendiente");
    expect(r.motivoPendiente).toBe("Falta la humedad base de secada");
  });

  it("secada con 0 puntos libres escritos es un cero real", () => {
    expect(aRegla(g({ clase: "secada", valor: "2", humedadBase: "13,5", puntosLibres: "0" })).estado).toBe("confirmado");
  });

  it("almacenaje por t·mes sin días libres queda pendiente", () => {
    expect(faltanteDe(g({ clase: "monto", valor: "1", unidad: "por_t_mes", diasLibres: "" }))).toBe("Faltan los días libres");
  });

  it("flete CATAC con ajuste 'otro %' vacío queda pendiente (antes se tomaba CATAC llena)", () => {
    const r = aRegla(g({ clase: "flete_catac", km: "100", ajusteCatac: "" }));
    expect(r.estado).toBe("pendiente");
    expect(r.motivoPendiente).toBe("Falta el ajuste sobre CATAC");
  });

  it("flete sin km propios ni del operador queda pendiente", () => {
    expect(aRegla(g({ clase: "flete_catac", ajusteCatac: "0" })).motivoPendiente).toBe("Faltan los km");
  });

  it("merma común por fórmula sin humedad de condición queda pendiente (antes se tomaba 13,5)", () => {
    const r = reglaMermaComun({ ...ejemplo().mercaderia, mermaModo: "formula", humedadFinal: "", manipuleo: "0,25" });
    expect(r?.estado).toBe("pendiente");
  });

  it("merma común por fórmula sin manipuleo queda pendiente (antes se tomaba 0)", () => {
    const r = reglaMermaComun({ ...ejemplo().mercaderia, mermaModo: "formula", humedadFinal: "13,5", manipuleo: "" });
    expect(r?.motivoPendiente).toBe("Falta el manipuleo");
  });

  it("'no aplica' se envía como no_aplica aunque falten datos", () => {
    expect(aRegla(g({ clase: "monto", valor: "", noAplica: true })).estado).toBe("no_aplica");
  });

  it("días de cobro vacíos llegan al motor como no informados", () => {
    const op = { ...ejemplo().operadores[0]!, diasCobro: "" };
    const c = aCondicion(op, null);
    expect("falta" in c ? null : c.diasCobro).toBeUndefined();
  });

  it("tasa vacía llega al motor como no informada", () => {
    const m = aMercaderia({ ...ejemplo().mercaderia, tasaAnual: "" });
    expect("faltan" in m ? null : m.mercaderia.tasaAnual).toBeUndefined();
  });
});

describe("flete y contraflete CATAC desde la pantalla", () => {
  const merc = { cultivo: "soja", kgEntregados: 30000, tipoCambio: { arsPorUsd: 1000, fecha: "2026-12-10" } };
  const precio = { valor: 200000, moneda: "ARS" as const, unidad: "t" as const };

  it("flete CATAC −10 % a 15 km: $ 9.730,44/t × 30 t entregadas = $ 291.913,20", () => {
    const flete = { ...gastoAtajo("flete", "13,5"), ajusteCatac: "-10", km: "15" };
    const r = calcular(merc, { id: "a", nombre: "A", precio, reglas: [aRegla(flete)] });
    expect(r.lineas[0]?.importe).toBe(291913.2);
    expect(r.ARS.resultadoComercial).toBe(6000000 - 291913.2);
  });

  it("contraflete como crédito suma; como cargo resta (CATAC llena 40 km = $ 16.356,13/t)", () => {
    const base = { ...gastoAtajo("contraflete", "13,5"), ajusteCatac: "0", km: "40" };
    const credito = calcular(merc, { id: "a", nombre: "A", precio, reglas: [aRegla({ ...base, efecto: "credito" })] });
    const cargo = calcular(merc, { id: "a", nombre: "A", precio, reglas: [aRegla(base)] });
    expect(credito.ARS.resultadoComercial).toBe(6000000 + 490683.9);
    expect(cargo.ARS.resultadoComercial).toBe(6000000 - 490683.9);
  });

  it("el flete usa los km del operador si el concepto no tiene km propios", () => {
    const flete = { ...gastoAtajo("flete", "13,5"), ajusteCatac: "0" };
    expect(aRegla(flete, 40).estado).toBe("confirmado");
  });

  it("tarifa propia: $ 20.000/t × 30 t = $ 600.000", () => {
    const flete = { ...gastoAtajo("flete", "13,5"), tarifaPropia: true, valor: "20.000", moneda: "ARS" as const };
    const r = calcular(merc, { id: "a", nombre: "A", precio, reglas: [aRegla(flete)] });
    expect(r.lineas[0]?.importe).toBe(600000);
  });
});

describe("resumen de conceptos cerrados", () => {
  const g = (p: Partial<GastoUI>): GastoUI => ({ ...gastoVacio(), concepto: "X", ...p });
  it.each([
    [g({ clase: "porcentaje", valor: "1,5" }), "1,5 % sobre valor bruto"],
    [g({ clase: "monto", valor: "1200", moneda: "ARS", unidad: "por_t" }), "$ 1.200/t"],
    [g({ clase: "secada", valor: "2", humedadBase: "13,5", puntosLibres: "0" }), "USD 2/t/punto · base 13,5 % · 0 puntos libres"],
    [g({ clase: "flete_catac", ajusteCatac: "-10", km: "15" }), "CATAC −10 % · 15 km · $ 9.730,44/t"],
    [g({ clase: "flete_catac", ajusteCatac: "0", km: "40", efecto: "credito" }), "CATAC llena · 40 km · $ 16.356,13/t · te paga"],
    [g({ clase: "monto", valor: "" }), "importe sin cargar"],
  ])("%#", (gasto, esperado) => {
    expect(resumenGasto(gasto)).toBe(esperado);
  });
});

describe("supuestos de simulación: visibles, sin volver provisorio el resultado", () => {
  const conPorContrato = () => {
    const e = ejemplo();
    e.operadores[0]!.gastos.push({ ...gastoVacio(), concepto: "Gasto de contrato", clase: "monto", valor: "50", moneda: "USD", unidad: "por_contrato" });
    return e;
  };

  it("kilos recibidos vacíos: se usan los entregados, figura como supuesto y el resultado sigue completo", () => {
    const e = ejemplo();
    e.mercaderia.kgRecepcionNeto = "";
    const sup = supuestosDeSimulacion(e);
    expect(sup.map((s) => s.rotulo)).toContain("Kilos recibidos");
    expect(sup.find((s) => s.rotulo === "Kilos recibidos")?.valor).toBe("Iguales a los entregados (30.000 kg)");
    const m = aMercaderia(e.mercaderia);
    if ("faltan" in m) throw new Error("incompleto");
    const r = calcular(m.mercaderia, { id: "a", nombre: "A", precio: { valor: 200, moneda: "USD", unidad: "t" }, diasCobro: 0, reglas: [] });
    expect(r.kg.recepcion_neto).toBe(30000);
    expect(r.completo).toBe(true);
  });

  it("kilos recibidos informados: no hay supuesto", () => {
    const e = ejemplo();
    e.mercaderia.kgRecepcionNeto = "29.800";
    expect(supuestosDeSimulacion(e).map((s) => s.rotulo)).not.toContain("Kilos recibidos");
  });

  it("sin conceptos por contrato no se pide la cantidad de contratos", () => {
    expect(usaContratos(ejemplo())).toBe(false);
    expect(supuestosDeSimulacion(ejemplo()).map((s) => s.rotulo)).not.toContain("Contratos");
  });

  it("con un concepto por contrato se pide la cantidad; vacía = 1 contrato como supuesto visible", () => {
    const e = conPorContrato();
    expect(usaContratos(e)).toBe(true);
    expect(supuestosDeSimulacion(e).find((s) => s.rotulo === "Contratos")?.valor).toBe("1 contrato");
    const m = aMercaderia(e.mercaderia);
    expect("faltan" in m ? null : m.mercaderia.contratos).toBe(1);
  });

  it("un concepto por contrato que no aplica no pide contratos", () => {
    const e = conPorContrato();
    e.operadores[0]!.gastos.at(-1)!.noAplica = true;
    expect(usaContratos(e)).toBe(false);
  });

  it("3 contratos: USD 50 × 3 = USD 150, y ya no figura como supuesto", () => {
    const e = conPorContrato();
    e.mercaderia.contratos = "3";
    expect(supuestosDeSimulacion(e).map((s) => s.rotulo)).not.toContain("Contratos");
    const m = aMercaderia(e.mercaderia);
    if ("faltan" in m) throw new Error("incompleto");
    const g = e.operadores[0]!.gastos.at(-1)!;
    const r = calcular(m.mercaderia, { id: "a", nombre: "A", precio: { valor: 200, moneda: "USD", unidad: "t" }, diasCobro: 0, reglas: [aRegla(g)] });
    expect(r.lineas[0]?.importe).toBe(150);
    expect(r.completo).toBe(true);
  });

  it("contratos vacíos: USD 50 × 1 = USD 50, resultado completo (no es un dato pendiente)", () => {
    const e = conPorContrato();
    const m = aMercaderia(e.mercaderia);
    if ("faltan" in m) throw new Error("incompleto");
    const r = calcular(m.mercaderia, { id: "a", nombre: "A", precio: { valor: 200, moneda: "USD", unidad: "t" }, diasCobro: 0, reglas: [aRegla(e.operadores[0]!.gastos.at(-1)!)] });
    expect(r.lineas[0]?.importe).toBe(50);
    expect(r.completo).toBe(true);
  });
});

describe("gastos por camión, por contrato y sellado", () => {
  const merc = { cultivo: "soja", kgEntregados: 45000, camiones: 2, tipoCambio: { arsPorUsd: 1000, fecha: "2026-12-10" } };
  const cond = (reglas: ReturnType<typeof aRegla>[]) => ({ id: "a", nombre: "A", precio: { valor: 200, moneda: "USD" as const, unidad: "t" as const }, diasCobro: 0, reglas });

  it.each([
    [30000, 1],
    [30001, 2],
    [45000, 2],
    [90000, 3],
  ])("camiones estimados: %d kg → %d (1 cada 30 t)", (kg, n) => {
    expect(camionesEstimados(kg)).toBe(n);
  });

  it("análisis por camión en pesos se reparte por tonelada: 2 × $ 30.000 = USD 60 → USD 1,33/t sobre 45 t", () => {
    const g = { ...gastoAtajo("por_camion", "13,5"), valor: "30.000" };
    const r = calcular(merc, cond([aRegla(g)]));
    expect(r.lineas[0]?.importe).toBe(60);
    expect(r.USD.netoPorTonEntregada).toBe(Math.round(((9000 - 60) / 45) * 100) / 100);
  });

  it("sellado como % del valor bruto: 1 % de USD 9.000 = USD 90", () => {
    const g = { ...gastoAtajo("sellado", "13,5"), valor: "1" };
    expect(calcular(merc, cond([aRegla(g)])).lineas[0]?.importe).toBe(90);
  });

  it("sellado fijo por contrato en dólares: 2 contratos × USD 25 = USD 50", () => {
    const g = { ...gastoAtajo("otro", "13,5"), concepto: "Sellado", valor: "25", moneda: "USD" as const, unidad: "por_contrato" as const };
    expect(calcular({ ...merc, contratos: 2 }, cond([aRegla(g)])).lineas[0]?.importe).toBe(50);
  });

  it("los atajos nuevos quedan a confirmar hasta que se cargue el valor", () => {
    expect(aRegla(gastoAtajo("por_camion", "13,5")).estado).toBe("pendiente");
    expect(aRegla(gastoAtajo("sellado", "13,5")).estado).toBe("pendiente");
  });

  it("camiones vacíos con un gasto por camión: estimación visible como supuesto y resultado completo", () => {
    const e = ejemplo();
    e.mercaderia.camiones = "";
    e.mercaderia.kgEntregados = "45000";
    e.operadores[0]!.gastos.push({ ...gastoAtajo("por_camion", "13,5"), valor: "30000" });
    expect(usaCamiones(e)).toBe(true);
    expect(supuestosDeSimulacion(e).find((s) => s.rotulo === "Camiones")?.valor).toBe("2 camiones (1 cada 30 t)");
    const m = aMercaderia(e.mercaderia);
    expect("faltan" in m ? null : m.mercaderia.camiones).toBe(2);
  });

  it("camiones informados: no hay supuesto y se usa el valor cargado", () => {
    const e = ejemplo();
    e.mercaderia.camiones = "3";
    e.operadores[0]!.gastos.push({ ...gastoAtajo("por_camion", "13,5"), valor: "30000" });
    expect(supuestosDeSimulacion(e).map((s) => s.rotulo)).not.toContain("Camiones");
    const m = aMercaderia(e.mercaderia);
    expect("faltan" in m ? null : m.mercaderia.camiones).toBe(3);
  });

  it("sin gastos por camión no aparece el supuesto", () => {
    const e = ejemplo();
    e.mercaderia.camiones = "";
    expect(usaCamiones(e)).toBe(false);
    expect(supuestosDeSimulacion(e).map((s) => s.rotulo)).not.toContain("Camiones");
  });
});

describe("resumen de un porcentaje vacío", () => {
  it("dice 'porcentaje sin cargar', no 'importe'", () => {
    expect(resumenGasto(gastoAtajo("sellado", "13,5"))).toBe("porcentaje sin cargar sobre valor bruto");
  });
});

describe("empezar de cero", () => {
  it("no arrastra datos del ejemplo: tasa, pizarra, tipo de cambio, kilos y humedad vacíos", async () => {
    const { estadoVacio } = await import("./modelo");
    const m = estadoVacio().mercaderia;
    expect([m.tasaAnual, m.refValor, m.tc, m.kgEntregados, m.humedadDestino, m.camiones, m.contratos]).toEqual(["", "", "", "", "", "", ""]);
  });
});

describe("tarifa CATAC en el resumen", () => {
  it("siempre con dos decimales: 15 km CATAC llena = $ 10.811,60/t", () => {
    expect(resumenGasto({ ...gastoAtajo("flete", "13,5"), ajusteCatac: "0", km: "15" })).toBe("CATAC llena · 15 km · $ 10.811,60/t");
  });
});
