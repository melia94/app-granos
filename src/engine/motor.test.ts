/**
 * Pruebas del motor. Cada resultado esperado está calculado a mano en el comentario.
 * Mercadería base: 30.000 kg entregados, tipo de cambio 1.000 ARS/USD.
 */
import { describe, expect, it } from "vitest";
import { calcular, comparar, ErrorDeConfiguracion, reduccionFisicaHumedad, TABLA_MERMA_MAIZ_CAC, TABLA_MERMA_SOJA, TABLA_MERMA_TRIGO } from "./index";
import type { Condicion, Mercaderia, Regla } from "./index";

const merc = (extra: Partial<Mercaderia> = {}): Mercaderia => ({
  cultivo: "soja",
  kgEntregados: 30000,
  tipoCambio: { arsPorUsd: 1000, fecha: "2026-12-09" },
  ...extra,
});

const cond = (reglas: Regla[], extra: Partial<Condicion> = {}): Condicion => ({
  id: "c1",
  nombre: "Acopio de prueba",
  precio: { valor: 200, moneda: "USD", unidad: "t" },
  reglas,
  ...extra,
});

const linea = (r: ReturnType<typeof calcular>, id: string) => {
  const l = r.lineas.find((x) => x.id === id);
  if (!l) throw new Error(`No existe la línea ${id}`);
  return l;
};

describe("ejemplo de la tesis", () => {
  it("30 t, merma 2 %, USD 200/t, servicio USD 3/t recibida → USD 5.790 y USD 193/t", () => {
    // 30.000 kg × 2 % = 600 kg → 29.400 kg liquidables × USD 0,2/kg = 5.880
    // Servicio: 30 t recibidas × 3 = 90 → 5.880 − 90 = 5.790 → 5.790 / 30 t = 193
    const r = calcular(
      merc(),
      cond([
        { id: "merma", concepto: "Merma", estado: "confirmado", tipo: "merma_porcentaje", porcentaje: 2, sobre: "entregado" },
        { id: "serv", concepto: "Acondicionamiento", estado: "confirmado", tipo: "monto", efecto: "cargo", valor: 3, moneda: "USD", unidad: "por_t", sobreKg: "recepcion_neto" },
      ]),
    );
    expect(r.kg.liquidable).toBe(29400);
    expect(r.USD.valorBruto).toBe(5880);
    expect(r.USD.cargos).toBe(90);
    expect(r.USD.resultadoComercial).toBe(5790);
    expect(r.USD.netoPorTonEntregada).toBe(193);
    expect(r.USD.netoPorQqEntregado).toBe(19.3);
    expect(r.ARS.resultadoComercial).toBe(5790000);
    expect(r.completo).toBe(true);
    expect(linea(r, "merma").kg).toBe(600);
    expect(linea(r, "merma").equivalenteMonetario).toBe(120);
  });
});

describe("comisiones y gastos", () => {
  it("comisión porcentual sobre valor bruto: 1 % de 6.000 = 60", () => {
    const r = calcular(merc(), cond([
      { id: "com", concepto: "Comisión", estado: "confirmado", tipo: "porcentaje_valor", efecto: "cargo", porcentaje: 1, sobre: "valor_bruto" },
    ]));
    expect(linea(r, "com").importe).toBe(60);
    expect(r.USD.resultadoComercial).toBe(5940);
    expect(r.USD.netoPorTonEntregada).toBe(198);
  });

  it("comisión porcentual sobre kilos liquidables (tras merma): 1 % de 29.400 kg × 0,2 = 58,80", () => {
    const r = calcular(merc(), cond([
      { id: "m", concepto: "Merma", estado: "confirmado", tipo: "merma_porcentaje", porcentaje: 2 },
      { id: "com", concepto: "Comisión", estado: "confirmado", tipo: "porcentaje_valor", efecto: "cargo", porcentaje: 1, sobre: "valor_bruto" },
    ]));
    expect(linea(r, "com").importe).toBe(58.8);
  });

  it("comisión fija en dólares con precio en pesos: USD 50 × 1.000 = ARS 50.000", () => {
    // Bruto: 30 t × 200.000 = 6.000.000 ARS → 6.000.000 − 50.000 = 5.950.000
    const r = calcular(merc(), cond([
      { id: "com", concepto: "Comisión fija", estado: "confirmado", tipo: "monto", efecto: "cargo", valor: 50, moneda: "USD", unidad: "fijo_operacion" },
    ], { precio: { valor: 200000, moneda: "ARS", unidad: "t" } }));
    expect(r.monedaCalculo).toBe("ARS");
    expect(linea(r, "com").importe).toBe(50000);
    expect(r.ARS.resultadoComercial).toBe(5950000);
    expect(r.USD.resultadoComercial).toBe(5950);
  });

  it("gasto en pesos por quintal: 300 qq × ARS 150 = ARS 45.000", () => {
    const r = calcular(merc(), cond([
      { id: "g", concepto: "Paritaria", estado: "confirmado", tipo: "monto", efecto: "cargo", valor: 150, moneda: "ARS", unidad: "por_qq", sobreKg: "liquidable" },
    ], { precio: { valor: 200000, moneda: "ARS", unidad: "t" } }));
    expect(linea(r, "g").importe).toBe(45000);
    expect(r.ARS.resultadoComercial).toBe(5955000);
  });

  it("flete en pesos por tonelada con precio en dólares: 30 t × ARS 25.000 = USD 750", () => {
    // 6.000 − 750 = 5.250 → 175 USD/t
    const r = calcular(merc(), cond([
      { id: "f", concepto: "Flete", estado: "confirmado", tipo: "monto", efecto: "cargo", categoria: "logistica", valor: 25000, moneda: "ARS", unidad: "por_t", sobreKg: "entregado" },
    ]));
    expect(linea(r, "f").importe).toBe(750);
    expect(r.USD.netoPorTonEntregada).toBe(175);
    expect(r.ARS.netoPorTonEntregada).toBe(175000);
  });

  it("gasto fijo por camión: 2 camiones × ARS 30.000 = USD 60", () => {
    const r = calcular(merc({ camiones: 2 }), cond([
      { id: "c", concepto: "Descarga", estado: "confirmado", tipo: "monto", efecto: "cargo", valor: 30000, moneda: "ARS", unidad: "por_camion" },
    ]));
    expect(linea(r, "c").importe).toBe(60);
  });

  it("gasto por camión sin cantidad de camiones queda pendiente, no en cero", () => {
    const r = calcular(merc(), cond([
      { id: "c", concepto: "Descarga", estado: "confirmado", tipo: "monto", efecto: "cargo", valor: 30000, moneda: "ARS", unidad: "por_camion" },
    ]));
    expect(linea(r, "c").importe).toBeNull();
    expect(r.completo).toBe(false);
    expect(r.pendientes[0]?.motivo).toBe("Falta la cantidad de camiones");
  });

  it("mínimo: comisión 1 % (60) con mínimo USD 100 → 100", () => {
    const r = calcular(merc(), cond([
      { id: "com", concepto: "Comisión", estado: "confirmado", tipo: "porcentaje_valor", efecto: "cargo", porcentaje: 1, sobre: "valor_bruto", minimo: 100 },
    ]));
    expect(linea(r, "com").importe).toBe(100);
  });

  it("mínimo en dólares sobre precio en pesos: USD 100 → ARS 100.000", () => {
    const r = calcular(merc(), cond([
      { id: "com", concepto: "Comisión", estado: "confirmado", tipo: "porcentaje_valor", efecto: "cargo", porcentaje: 1, sobre: "valor_bruto", minimo: 100, monedaTopes: "USD" },
    ], { precio: { valor: 200000, moneda: "ARS", unidad: "t" } }));
    expect(linea(r, "com").importe).toBe(100000);
  });

  it("precio por quintal: USD 20/qq equivale a USD 200/t", () => {
    const r = calcular(merc(), cond([], { precio: { valor: 20, moneda: "USD", unidad: "qq" } }));
    expect(r.USD.valorBruto).toBe(6000);
  });
});

describe("secada y mermas", () => {
  const secada = (extra: Partial<Extract<Regla, { tipo: "secada" }>> = {}): Regla => ({
    id: "sec",
    concepto: "Secada",
    estado: "confirmado",
    tipo: "secada",
    humedadBase: 13.5,
    puntosLibres: 2,
    modo: "excedente",
    tramos: [{ desde: 13.5, valor: 2 }],
    moneda: "USD",
    unidad: "por_t_punto",
    ...extra,
  });

  it("secada con 2 puntos libres, cobra el excedente: 16,5 % → 1 punto × USD 2 × 30 t = 60", () => {
    const r = calcular(merc({ humedadDestino: 16.5 }), cond([secada()]));
    expect(linea(r, "sec").importe).toBe(60);
    // Secada monetaria sin merma adicional: los kilos no cambian.
    expect(r.kg.liquidable).toBe(30000);
    expect(r.USD.resultadoComercial).toBe(5940);
  });

  it("secada que cobra todos los puntos al superar los libres: 3 puntos × 2 × 30 = 180", () => {
    const r = calcular(merc({ humedadDestino: 16.5 }), cond([secada({ modo: "todos_al_superar" })]));
    expect(linea(r, "sec").importe).toBe(180);
  });

  it("secada dentro de los puntos libres: sin cargo", () => {
    const r = calcular(merc({ humedadDestino: 15 }), cond([secada({ modo: "todos_al_superar" })]));
    expect(linea(r, "sec").importe).toBe(0);
  });

  it("secada con tarifas escalonadas: 1,5 × 1 + 2 × 2 + 0,5 × 3 = 7 USD/t × 30 t = 210", () => {
    const r = calcular(merc({ humedadDestino: 17.5 }), cond([
      secada({
        puntosLibres: 0,
        modoTramos: "escalonado",
        tramos: [{ desde: 13.5, hasta: 15, valor: 1 }, { desde: 15, hasta: 17, valor: 2 }, { desde: 17, valor: 3 }],
      }),
    ]));
    expect(linea(r, "sec").importe).toBe(210);
  });

  it("secada sin humedad de destino queda pendiente", () => {
    const r = calcular(merc(), cond([secada()]));
    expect(linea(r, "sec").importe).toBeNull();
    expect(r.completo).toBe(false);
  });

  it("merma física sin gasto monetario: fórmula a 13,5 % + manipuleo 0,25 %", () => {
    // (16,5 − 13,5) / 86,5 × 100 = 3,4682 % + 0,25 % = 3,7182 % × 30.000 = 1.115,46 → 1.115 kg
    // 28.885 kg × 0,2 = 5.777
    const r = calcular(merc({ humedadDestino: 16.5 }), cond([
      { id: "mh", concepto: "Merma por humedad", estado: "confirmado", tipo: "merma_humedad_formula", humedadFinal: 13.5, manipuleo: 0.25 },
    ]));
    expect(linea(r, "mh").kg).toBe(1115);
    expect(linea(r, "mh").importe).toBeNull();
    expect(linea(r, "mh").equivalenteMonetario).toBe(223);
    expect(r.kg.post_humedad).toBe(28885);
    expect(r.USD.cargos).toBe(0);
    expect(r.USD.resultadoComercial).toBe(5777);
  });

  it("merma por tabla: busca la fila exacta (tabla ficticia de prueba)", () => {
    const tabla = { id: "mt", concepto: "Merma por humedad", estado: "confirmado" as const, tipo: "merma_humedad_tabla" as const,
      humedadBase: 13.5, fuente: "TABLA FICTICIA SOLO PARA PRUEBAS",
      tabla: [{ humedad: 14, merma: 0.69 }, { humedad: 14.5, merma: 1.27 }] };
    // 30.000 × 1,27 % = 381 kg
    expect(linea(calcular(merc({ humedadDestino: 14.5 }), cond([tabla])), "mt").kg).toBe(381);
    // Por debajo de la base: sin merma
    expect(linea(calcular(merc({ humedadDestino: 13 }), cond([tabla])), "mt").kg).toBe(0);
    // Fuera de la tabla: pendiente
    const fuera = calcular(merc({ humedadDestino: 15 }), cond([tabla]));
    expect(linea(fuera, "mt").kg).toBeUndefined();
    expect(fuera.completo).toBe(false);
  });

  it("merma sobre kilos remanentes con recepción distinta del origen", () => {
    // Recepción 29.800; 0,25 % = 74,5 → 75 kg (redondeo mitad hacia arriba) → 29.725 kg × 0,2 = 5.945
    // Por tonelada originalmente entregada: 5.945 / 30 = 198,1667 → 198,17
    const r = calcular(merc({ kgRecepcionNeto: 29800 }), cond([
      { id: "mv", concepto: "Merma volátil", estado: "confirmado", tipo: "merma_porcentaje", porcentaje: 0.25 },
    ]));
    expect(linea(r, "mv").kg).toBe(75);
    expect(r.kg.liquidable).toBe(29725);
    expect(r.USD.netoPorTonEntregada).toBe(198.17);
  });

  it("reducción física de humedad: de 16,5 % a 13,5 % = 3,4682 %", () => {
    expect(reduccionFisicaHumedad(16.5, 13.5).toDecimalPlaces(4).toNumber()).toBe(3.4682);
    expect(reduccionFisicaHumedad(13, 13.5).toNumber()).toBe(0);
  });
});

describe("calidad, créditos, almacenaje", () => {
  it("bonificación por calidad ajusta el valor y la comisión sobre el valor ajustado la toma", () => {
    // Bruto 6.000 + bonificación 30 t × 3 = 90 → 6.090; comisión 1 % = 60,90 → 6.029,10 → 200,97/t
    const r = calcular(merc(), cond([
      { id: "com", concepto: "Comisión", estado: "confirmado", tipo: "porcentaje_valor", efecto: "cargo", porcentaje: 1, sobre: "valor_ajustado" },
      { id: "bon", concepto: "Bonificación proteína", estado: "confirmado", tipo: "monto", efecto: "bonificacion", categoria: "calidad", valor: 3, moneda: "USD", unidad: "por_t", sobreKg: "liquidable" },
    ]));
    expect(r.USD.valorAjustado).toBe(6090);
    expect(linea(r, "com").importe).toBe(60.9);
    expect(r.USD.resultadoComercial).toBe(6029.1);
    expect(r.USD.netoPorTonEntregada).toBe(200.97);
  });

  it("contraflete como crédito suma y como cargo resta", () => {
    const base = { id: "cf", concepto: "Contraflete", estado: "confirmado" as const, tipo: "monto" as const, valor: 5, moneda: "USD" as const, unidad: "por_t" as const, sobreKg: "entregado" as const };
    expect(calcular(merc(), cond([{ ...base, efecto: "credito" }])).USD.resultadoComercial).toBe(6150);
    expect(calcular(merc(), cond([{ ...base, efecto: "cargo" }])).USD.resultadoComercial).toBe(5850);
  });

  it("almacenaje con 30 días libres: 75 días → 45 cobrables = 1,5 meses × 30 t × 0,5 = 22,50", () => {
    const alm = { id: "alm", concepto: "Almacenaje", estado: "confirmado" as const, tipo: "monto" as const, efecto: "cargo" as const,
      valor: 0.5, moneda: "USD" as const, unidad: "por_t_mes" as const, diasLibres: 30 };
    expect(linea(calcular(merc(), cond([alm], { diasAlmacenaje: 75 })), "alm").importe).toBe(22.5);
    // Mes completo: 1,5 → 2 meses = 30
    expect(linea(calcular(merc(), cond([{ ...alm, fraccionMes: "mes_completo" }], { diasAlmacenaje: 75 })), "alm").importe).toBe(30);
    // Dentro del período libre: 0
    expect(linea(calcular(merc(), cond([alm], { diasAlmacenaje: 20 })), "alm").importe).toBe(0);
  });
});

describe("tipo de cambio, impuestos y retenciones", () => {
  it("el mismo flete en pesos cambia con el tipo de cambio", () => {
    // TC 1.200: 750.000 / 1.200 = 625 → 6.000 − 625 = 5.375 → 179,17/t
    const flete: Regla = { id: "f", concepto: "Flete", estado: "confirmado", tipo: "monto", efecto: "cargo", valor: 25000, moneda: "ARS", unidad: "por_t", sobreKg: "entregado" };
    const r = calcular(merc({ tipoCambio: { arsPorUsd: 1200, fecha: "2026-12-10" } }), cond([flete]));
    expect(r.USD.resultadoComercial).toBe(5375);
    expect(r.USD.netoPorTonEntregada).toBe(179.17);
    expect(r.tipoCambio.fecha).toBe("2026-12-10");
  });

  it("retención recuperable no reduce el resultado comercial, sí el importe a cobrar", () => {
    // Impuesto 1,2 % = 72 → 5.928; retención 2 % = 120 → a cobrar 5.808
    const r = calcular(merc(), cond([
      { id: "imp", concepto: "Impuesto", estado: "confirmado", tipo: "porcentaje_valor", efecto: "impuesto", porcentaje: 1.2, sobre: "valor_bruto" },
      { id: "ret", concepto: "Retención", estado: "confirmado", tipo: "porcentaje_valor", efecto: "retencion", porcentaje: 2, sobre: "valor_bruto" },
    ]));
    expect(r.USD.resultadoComercial).toBe(6000);
    expect(r.USD.resultadoDespuesDeImpuestos).toBe(5928);
    expect(r.USD.importeACobrar).toBe(5808);
    expect(r.USD.netoPorTonEntregada).toBe(200);
  });
});

describe("conceptos pendientes", () => {
  it("un gasto pendiente no se trata como cero: resultado incompleto", () => {
    const r = calcular(merc(), cond([
      { id: "p", concepto: "Gastos administrativos", estado: "pendiente", tipo: "monto", efecto: "cargo", valor: 0, moneda: "USD", unidad: "fijo_operacion" },
    ]));
    expect(linea(r, "p").importe).toBeNull();
    expect(r.completo).toBe(false);
    expect(r.pendientes).toEqual([{ id: "p", concepto: "Gastos administrativos", motivo: "Concepto pendiente de confirmación" }]);
  });
});

describe("validaciones", () => {
  it("rechaza una merma calculada sobre el peso liquidable (circular)", () => {
    expect(() => calcular(merc(), cond([
      { id: "m", concepto: "Merma", estado: "confirmado", tipo: "merma_porcentaje", porcentaje: 1, sobre: "liquidable" },
    ]))).toThrow(ErrorDeConfiguracion);
  });

  it("rechaza una bonificación porcentual sobre el valor ajustado (circular)", () => {
    expect(() => calcular(merc(), cond([
      { id: "b", concepto: "Bonificación", estado: "confirmado", tipo: "porcentaje_valor", efecto: "bonificacion", porcentaje: 1, sobre: "valor_ajustado" },
    ]))).toThrow(ErrorDeConfiguracion);
  });

  it("rechaza tramos de secada superpuestos y valores negativos", () => {
    expect(() => calcular(merc({ humedadDestino: 16 }), cond([
      { id: "s", concepto: "Secada", estado: "confirmado", tipo: "secada", humedadBase: 13.5, modo: "excedente", moneda: "USD", unidad: "por_t_punto",
        tramos: [{ desde: 13.5, hasta: 16, valor: 1 }, { desde: 15, valor: 2 }] },
    ]))).toThrow(ErrorDeConfiguracion);
    expect(() => calcular(merc(), cond([
      { id: "n", concepto: "Flete", estado: "confirmado", tipo: "monto", efecto: "cargo", valor: -5, moneda: "USD", unidad: "por_t" },
    ]))).toThrow(ErrorDeConfiguracion);
  });
});

describe("comparador", () => {
  const a = cond([{ id: "f", concepto: "Flete", estado: "confirmado", tipo: "monto", efecto: "cargo", valor: 5, moneda: "USD", unidad: "por_t", sobreKg: "entregado" }], { id: "a", nombre: "Acopio local" });
  const b = cond([{ id: "f", concepto: "Flete", estado: "confirmado", tipo: "monto", efecto: "cargo", valor: 12, moneda: "USD", unidad: "por_t", sobreKg: "entregado" }], { id: "b", nombre: "Exportador", precio: { valor: 205, moneda: "USD", unidad: "t" } });

  it("un precio mayor puede dar un ingreso neto menor", () => {
    // A: 6.000 − 150 = 5.850 → 195/t. B: 6.150 − 360 = 5.790 → 193/t
    const c = comparar(merc(), [b, a]);
    expect(c.resultados.map((r) => r.condicionId)).toEqual(["a", "b"]);
    expect(c.mejorId).toBe("a");
    expect(c.resultados[1]?.diferenciaPorTonVsMejor).toBe(-2);
    expect(c.resultados[1]?.diferenciaTotalVsMejor).toBe(-60);
  });

  it("no elige mejor alternativa si hay pendientes", () => {
    const conPendiente = { ...b, reglas: [...b.reglas, { id: "p", concepto: "Paritaria", estado: "pendiente" as const, tipo: "monto" as const, efecto: "cargo" as const, valor: 0, moneda: "USD" as const, unidad: "por_t" as const }] };
    const c = comparar(merc(), [a, conPendiente]);
    expect(c.mejorId).toBeNull();
    expect(c.motivoSinMejor).toContain("Exportador");
  });
});

describe("orden de mermas de la Cámara", () => {
  it("limpieza → humedad → volátil, sin importar el orden de carga", () => {
    // Limpieza 1 % de 30.000 = 300 → 29.700
    // Humedad 16,5 → 13,5: 3,4682 % de 29.700 = 1.030,06 → 1.030 → 28.670
    // Volátil 0,5 % de 28.670 = 143,35 → 143 → 28.527
    const r = calcular(merc({ humedadDestino: 16.5 }), cond([
      { id: "vol", concepto: "Merma volátil", estado: "confirmado", tipo: "merma_porcentaje", porcentaje: 0.5, etapa: "volatil" },
      { id: "hum", concepto: "Merma por humedad", estado: "confirmado", tipo: "merma_humedad_formula", humedadFinal: 13.5 },
      { id: "lim", concepto: "Merma por limpieza", estado: "confirmado", tipo: "merma_porcentaje", porcentaje: 1, etapa: "limpieza" },
    ]));
    expect(linea(r, "lim").kg).toBe(300);
    expect(linea(r, "hum").kg).toBe(1030);
    expect(r.kg.post_humedad).toBe(28670);
    expect(linea(r, "vol").kg).toBe(143);
    expect(r.kg.liquidable).toBe(28527);
    expect(r.lineas.map((l) => l.id).slice(0, 3)).toEqual(["lim", "hum", "vol"]);
  });
});

describe("plazo de cobro", () => {
  it("7 días al 36 % anual: 6.000 / (1 + 0,36 × 7 / 365) = 5.958,86 → 198,63/t", () => {
    const r = calcular(merc({ tasaAnual: 36 }), cond([], { diasCobro: 7 }));
    expect(r.USD.resultadoComercial).toBe(6000);
    expect(r.USD.netoActualizado).toBe(5958.86);
    expect(r.USD.costoFinanciero).toBe(41.14);
    expect(r.USD.netoActualizadoPorTon).toBe(198.63);
  });

  it("sin tasa ni días: el plazo no se considera y el resultado está completo", () => {
    const r = calcular(merc(), cond([]));
    expect(r.plazo).toBe("no_considerado");
    expect(r.completo).toBe(true);
    expect(r.USD.netoActualizado).toBe(6000);
  });

  it("días sin tasa queda pendiente, no se toma la tasa como cero", () => {
    const r = calcular(merc(), cond([], { diasCobro: 30 }));
    expect(r.plazo).toBe("pendiente");
    expect(r.completo).toBe(false);
    expect(r.pendientes[0]?.motivo).toBe("Falta la tasa anual para descontar el plazo");
  });

  it("tasa sin días queda pendiente, no se toman los días como cero", () => {
    const r = calcular(merc({ tasaAnual: 36 }), cond([]));
    expect(r.plazo).toBe("pendiente");
    expect(r.pendientes[0]?.motivo).toBe("Faltan los días de cobro");
  });

  it("0 días informados con tasa: plazo considerado, sin costo", () => {
    const r = calcular(merc({ tasaAnual: 36 }), cond([], { diasCobro: 0 }));
    expect(r.plazo).toBe("considerado");
    expect(r.completo).toBe(true);
    expect(r.USD.costoFinanciero).toBe(0);
  });

  it("0 días sin tasa: no hace falta tasa", () => {
    expect(calcular(merc(), cond([], { diasCobro: 0 })).completo).toBe(true);
  });

  it("costo financiero con precio en pesos: $ 6.000.000 a 30 días al 40 % = $ 190.981,43 de costo", () => {
    // 6.000.000 / (1 + 0,40 × 30 / 365) = 6.000.000 / 1,0328767 = 5.809.018,57 → costo 190.981,43
    const r = calcular(merc({ tasaAnual: 40 }), cond([], { diasCobro: 30, precio: { valor: 200000, moneda: "ARS", unidad: "t" } }));
    expect(r.ARS.netoActualizado).toBe(5809018.57);
    expect(r.ARS.costoFinanciero).toBe(190981.43);
    expect(r.USD.costoFinanciero).toBe(190.98);
  });

  it("el comparador ordena por el neto actualizado", () => {
    // A: 200 a 60 días al 60 %: 6.000 / 1,0986 = 5.461,47 → 182,05/t. B: 195 en el día → 195/t
    const a = cond([], { id: "a", nombre: "Paga más, a 60 días", diasCobro: 60 });
    const b = cond([], { id: "b", nombre: "Paga menos, en el día", diasCobro: 0, precio: { valor: 195, moneda: "USD", unidad: "t" } });
    const c = comparar(merc({ tasaAnual: 60 }), [a, b]);
    expect(c.mejorId).toBe("b");
  });
});

describe("brecha contra la pizarra", () => {
  it("ejemplo de la tesis contra pizarra USD 210: 17/t = precio 9,80 + mermas 4,20 + gastos 3", () => {
    // Precio: (210 − 200) × 29,4 t = 294 → 9,80/t. Mermas: 600 kg × 0,21 = 126 → 4,20/t. Gastos: 90 → 3/t.
    const r = calcular(
      merc({ precioReferencia: { valor: 210, moneda: "USD", unidad: "t" } }),
      cond([
        { id: "merma", concepto: "Merma", estado: "confirmado", tipo: "merma_porcentaje", porcentaje: 2, sobre: "entregado" },
        { id: "serv", concepto: "Acondicionamiento", estado: "confirmado", tipo: "monto", efecto: "cargo", valor: 3, moneda: "USD", unidad: "por_t" },
      ]),
    );
    expect(r.referencia?.USD).toEqual({ referenciaPorTon: 210, precio: 9.8, mermas: 4.2, gastos: 3, plazo: 0, total: 17 });
    expect(r.referencia?.ARS.total).toBe(17000);
  });

  it("pizarra en pesos con precio en dólares: $ 210.000/t a 1.000 = USD 210", () => {
    const r = calcular(merc({ precioReferencia: { valor: 210000, moneda: "ARS", unidad: "t" } }), cond([]));
    expect(r.referencia?.USD.precio).toBe(10);
    expect(r.referencia?.USD.total).toBe(10);
  });
});

describe("tabla oficial de merma de maíz (CAC)", () => {
  const regla = { id: "mh", concepto: "Merma por humedad", estado: "confirmado" as const, ...TABLA_MERMA_MAIZ_CAC };
  it("15,0 % → 1,73 % + 0,25 % de manipuleo = 1,98 % × 30.000 = 594 kg", () => {
    expect(linea(calcular(merc({ cultivo: "maíz", humedadDestino: 15 }), cond([regla])), "mh").kg).toBe(594);
  });
  it("hasta 14,5 % no hay merma ni manipuleo", () => {
    expect(linea(calcular(merc({ cultivo: "maíz", humedadDestino: 14.5 }), cond([regla])), "mh").kg).toBe(0);
  });
  it("fuera de la tabla (25,1 %) queda pendiente", () => {
    expect(calcular(merc({ cultivo: "maíz", humedadDestino: 25.1 }), cond([regla])).completo).toBe(false);
  });
});

describe("tablas de soja y trigo", () => {
  it("soja 15 % → 2,30 % + 0,25 % = 2,55 % × 30.000 = 765 kg", () => {
    const r = calcular(merc({ humedadDestino: 15 }), cond([{ id: "mh", concepto: "Merma", estado: "confirmado", ...TABLA_MERMA_SOJA }]));
    expect(linea(r, "mh").kg).toBe(765);
  });
  it("soja 13,5 %: sin merma", () => {
    const r = calcular(merc({ humedadDestino: 13.5 }), cond([{ id: "mh", concepto: "Merma", estado: "confirmado", ...TABLA_MERMA_SOJA }]));
    expect(linea(r, "mh").kg).toBe(0);
  });
  it("trigo 15 % → 1,73 % + 0,10 % = 1,83 % × 30.000 = 549 kg", () => {
    const r = calcular(merc({ cultivo: "trigo", humedadDestino: 15 }), cond([{ id: "mh", concepto: "Merma", estado: "confirmado", ...TABLA_MERMA_TRIGO }]));
    expect(linea(r, "mh").kg).toBe(549);
  });
});

describe("tarifa CATAC", () => {
  it("280 km: 47.178,13 × 1,14 = 53.783,07; menos 10 % = 48.404,76", async () => {
    const { tarifaCatac } = await import("./index");
    expect(tarifaCatac(280)).toBe(53783.07);
    expect(tarifaCatac(280, -10)).toBe(48404.76);
    expect(tarifaCatac(5)).toBe(9636.69); // 8.453,24 × 1,14
    expect(tarifaCatac(1501)).toBeUndefined();
  });
});

describe("no aplica y motivo de pendiente", () => {
  it("un concepto que no aplica no afecta el resultado ni lo deja incompleto", () => {
    const r = calcular(merc(), cond([
      { id: "x", concepto: "Almacenaje", estado: "no_aplica", tipo: "monto", efecto: "cargo", valor: 0, moneda: "USD", unidad: "fijo_operacion" },
      { id: "m", concepto: "Merma volátil", estado: "no_aplica", tipo: "merma_porcentaje", porcentaje: 0 },
    ]));
    expect(r.completo).toBe(true);
    expect(r.USD.resultadoComercial).toBe(6000);
    expect(linea(r, "x").estado).toBe("no_aplica");
    expect(linea(r, "x").importe).toBeNull();
    expect(linea(r, "m").kg).toBeUndefined();
  });

  it("el motivo del pendiente llega al resultado", () => {
    const r = calcular(merc({ humedadDestino: 16 }), cond([
      { id: "s", concepto: "Secada", estado: "pendiente", motivoPendiente: "Faltan los puntos libres", tipo: "secada", humedadBase: 13.5, modo: "excedente", tramos: [{ desde: 13.5, valor: 2 }], moneda: "USD", unidad: "por_t_punto" },
    ]));
    expect(r.pendientes[0]?.motivo).toBe("Faltan los puntos libres");
    expect(linea(r, "s").importe).toBeNull();
  });

  it("valor cero confirmado es cero, no pendiente", () => {
    const r = calcular(merc(), cond([
      { id: "c", concepto: "Comisión", estado: "confirmado", tipo: "porcentaje_valor", efecto: "cargo", porcentaje: 0, sobre: "valor_bruto" },
    ]));
    expect(linea(r, "c").importe).toBe(0);
    expect(r.completo).toBe(true);
  });
});

describe("contratos", () => {
  const regla: Regla = { id: "c", concepto: "Gasto por contrato", estado: "confirmado", tipo: "monto", efecto: "cargo", valor: 50, moneda: "USD", unidad: "por_contrato" };
  it("sin contratos informados el motor toma 1", () => {
    expect(linea(calcular(merc(), cond([regla])), "c").importe).toBe(50);
  });
  it("2 contratos: 2 × 50 = 100", () => {
    expect(linea(calcular(merc({ contratos: 2 }), cond([regla])), "c").importe).toBe(100);
  });
});
