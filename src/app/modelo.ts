/**
 * Estado de la pantalla y su traducción a los tipos del motor.
 * Los campos numéricos se guardan como texto para aceptar "13,5" y campos vacíos.
 */
import { PIZARRA_ROSARIO, TABLA_MERMA_MAIZ_CAC, TABLA_MERMA_SOJA, TABLA_MERMA_TRIGO, tarifaCatac } from "../engine";

/** Tablas oficiales de merma por secado disponibles, por cultivo. */
export const TABLAS_MERMA = { soja: TABLA_MERMA_SOJA, "maíz": TABLA_MERMA_MAIZ_CAC, trigo: TABLA_MERMA_TRIGO } as const;
export const tablaDe = (cultivo: string) => (TABLAS_MERMA as Record<string, (typeof TABLAS_MERMA)[keyof typeof TABLAS_MERMA]>)[cultivo];
import type { BaseKg, BaseValor, Condicion, EtapaMerma, Mercaderia, Moneda, Regla, UnidadCargo, UnidadPeso } from "../engine";

export type Clase = "porcentaje" | "monto" | "secada" | "merma" | "flete_catac";
export type EfectoUI = "cargo" | "credito" | "bonificacion" | "rebaja";

export interface GastoUI {
  id: string;
  concepto: string;
  clase: Clase;
  efecto: EfectoUI;
  valor: string;
  moneda: Moneda;
  unidad: UnidadCargo;
  sobreValor: BaseValor;
  sobreKg: BaseKg;
  pendiente: boolean;
  humedadBase: string;
  puntosLibres: string;
  modoSecada: "excedente" | "todos_al_superar";
  diasLibres: string;
  etapaMerma: Exclude<EtapaMerma, "humedad">;
  /** Flete por km: distancia (vacío = la del operador) y ajuste sobre CATAC en % (−10 = CATAC menos 10 %). */
  km: string;
  ajusteCatac: string;
  /** Viaje con tarifa propia en $/t (en lugar de CATAC). */
  tarifaPropia: boolean;
}

export interface OperadorUI {
  id: string;
  nombre: string;
  precio: string;
  moneda: Moneda;
  unidad: UnidadPeso;
  distanciaKm: string;
  diasAlmacenaje: string;
  diasCobro: string;
  gastos: GastoUI[];
}

export interface MercaderiaUI {
  cultivo: string;
  kgEntregados: string;
  kgRecepcionNeto: string;
  humedadDestino: string;
  camiones: string;
  tc: string;
  fecha: string;
  mermaModo: "ninguna" | "formula" | "porcentaje" | "tabla_cac";
  humedadFinal: string;
  manipuleo: string;
  mermaPct: string;
  tasaAnual: string;
  refValor: string;
  refMoneda: Moneda;
  refUnidad: UnidadPeso;
}

export interface Estado {
  mercaderia: MercaderiaUI;
  operadores: OperadorUI[];
  monedaVista: Moneda;
}

export const ID_MERMA_COMUN = "comun-humedad";

/** Cultivos de la app: soja y maíz. */
export const CULTIVOS = ["soja", "maíz"];
/** Humedad de la condición Cámara y rango de la barra de humedad, por cultivo. */
export const HUMEDAD_POR_CULTIVO: Record<string, { camara: string; rango: [number, number] }> = {
  soja: { camara: "13,5", rango: [12.5, 22] },
  "maíz": { camara: "14,5", rango: [13.5, 25] },
};

let contador = 0;
export const nuevoId = (prefijo: string) => `${prefijo}-${Date.now().toString(36)}-${(contador++).toString(36)}`;

/** Convierte texto a número aceptando coma decimal ("13,5", "1.234,5"). Vacío → undefined. */
export function num(texto: string): number | undefined {
  const t = texto.trim();
  if (t === "") return undefined;
  const normal = t.includes(",") ? t.replace(/\./g, "").replace(",", ".") : t;
  const n = Number(normal);
  return Number.isFinite(n) ? n : undefined;
}

export function gastoVacio(clase: Clase = "monto"): GastoUI {
  return {
    id: nuevoId("g"),
    concepto: "",
    clase,
    efecto: "cargo",
    valor: "",
    moneda: "USD",
    unidad: "por_t",
    sobreValor: "valor_bruto",
    sobreKg: "recepcion_neto",
    pendiente: false,
    humedadBase: "13,5",
    puntosLibres: "0",
    modoSecada: "excedente",
    diasLibres: "",
    etapaMerma: "otras",
    km: "",
    ajusteCatac: "0",
    tarifaPropia: false,
  };
}

export type Atajo = "comision" | "paritaria" | "secada" | "flete_corto" | "flete" | "contraflete" | "otro";

/** Conceptos frecuentes con lo mínimo ya completo; el importe queda vacío (a confirmar) hasta que lo cargues. */
export function gastoAtajo(a: Atajo, humedadBase: string): GastoUI {
  const g = gastoVacio();
  switch (a) {
    case "comision":
      return { ...g, concepto: "Comisión", clase: "porcentaje" };
    case "paritaria":
      return { ...g, concepto: "Paritaria", clase: "monto", moneda: "ARS", unidad: "por_t" };
    case "secada":
      return { ...g, concepto: "Secada", clase: "secada", humedadBase };
    case "flete_corto":
      return { ...g, concepto: "Flete corto", clase: "flete_catac" };
    case "flete":
      return { ...g, concepto: "Flete", clase: "flete_catac" };
    case "contraflete":
      return { ...g, concepto: "Contraflete", clase: "flete_catac" };
    case "otro":
      return g;
  }
}

export function etiquetaCatac(ajuste: number): string {
  return ajuste === 0 ? "CATAC llena" : `CATAC ${ajuste > 0 ? "+" : "−"}${String(Math.abs(ajuste)).replace(".", ",")} %`;
}

export function operadorVacio(n: number): OperadorUI {
  return {
    id: nuevoId("op"),
    nombre: `Operador ${n}`,
    precio: "",
    moneda: "USD",
    unidad: "t",
    distanciaKm: "",
    diasAlmacenaje: "",
    diasCobro: "",
    gastos: [],
  };
}

/** Traduce un gasto de la pantalla a una regla del motor. Valor vacío = pendiente, nunca cero. */
export function aRegla(g: GastoUI, kmOperador?: number): Regla {
  const valor = num(g.valor);
  const estado = g.pendiente || valor === undefined ? "pendiente" : "confirmado";
  const v = valor ?? 0;
  const base = { id: g.id, concepto: g.concepto.trim() || "Concepto sin nombre", estado } as const;
  switch (g.clase) {
    case "porcentaje":
      return { ...base, tipo: "porcentaje_valor", efecto: g.efecto, porcentaje: v, sobre: g.sobreValor };
    case "merma":
      return { ...base, tipo: "merma_porcentaje", porcentaje: v, sobre: "remanente", etapa: g.etapaMerma };
    case "secada": {
      const hb = num(g.humedadBase) ?? 13.5;
      return {
        ...base,
        tipo: "secada",
        humedadBase: hb,
        puntosLibres: num(g.puntosLibres) ?? 0,
        modo: g.modoSecada,
        tramos: [{ desde: hb, valor: v }],
        moneda: g.moneda,
        unidad: "por_t_punto",
        categoria: "acondicionamiento",
      };
    }
    case "flete_catac": {
      if (g.tarifaPropia) {
        return {
          id: g.id,
          concepto: `${g.concepto.trim() || "Flete"} (tarifa propia)`,
          estado,
          tipo: "monto",
          efecto: g.efecto === "credito" ? "credito" : "cargo",
          valor: v,
          moneda: g.moneda,
          unidad: "por_t",
          sobreKg: "entregado",
          categoria: "logistica",
        };
      }
      const km = num(g.km) ?? kmOperador;
      const ajuste = num(g.ajusteCatac) ?? 0;
      const tarifa = km !== undefined ? tarifaCatac(km, ajuste) : undefined;
      const falta = km === undefined ? ", falta km" : tarifa === undefined ? ", fuera de la tabla" : `, ${km} km`;
      return {
        id: g.id,
        concepto: `${g.concepto.trim() || "Flete"} (${etiquetaCatac(ajuste)}${falta})`,
        estado: g.pendiente || tarifa === undefined ? "pendiente" : "confirmado",
        tipo: "monto",
        efecto: g.efecto === "credito" ? "credito" : "cargo",
        valor: tarifa ?? 0,
        moneda: "ARS",
        unidad: "por_t",
        sobreKg: "entregado",
        categoria: "logistica",
      };
    }
    case "monto":
      return {
        ...base,
        tipo: "monto",
        efecto: g.efecto,
        valor: v,
        moneda: g.moneda,
        unidad: g.unidad,
        sobreKg: g.sobreKg,
        diasLibres: num(g.diasLibres),
      };
  }
}

export function reglaMermaComun(m: MercaderiaUI): Regla | null {
  const tabla = tablaDe(m.cultivo);
  if (m.mermaModo === "tabla_cac" && tabla) {
    return { id: ID_MERMA_COMUN, concepto: "Merma por humedad (común a todos)", estado: "confirmado", ...tabla };
  }
  if (m.mermaModo === "formula") {
    return {
      id: ID_MERMA_COMUN,
      concepto: "Merma por humedad (común a todos)",
      estado: "confirmado",
      tipo: "merma_humedad_formula",
      humedadFinal: num(m.humedadFinal) ?? 13.5,
      manipuleo: num(m.manipuleo) ?? 0,
    };
  }
  if (m.mermaModo === "porcentaje") {
    const p = num(m.mermaPct);
    return {
      id: ID_MERMA_COMUN,
      concepto: "Merma por humedad (común a todos)",
      estado: p === undefined ? "pendiente" : "confirmado",
      tipo: "merma_porcentaje",
      porcentaje: p ?? 0,
      etapa: "humedad",
    };
  }
  return null;
}

/** Devuelve la mercadería para el motor, o la lista de datos que faltan. */
export function aMercaderia(m: MercaderiaUI): { mercaderia: Mercaderia } | { faltan: string[] } {
  const faltan: string[] = [];
  const kg = num(m.kgEntregados);
  const tc = num(m.tc);
  if (!kg || kg <= 0) faltan.push("kilos entregados");
  if (!tc || tc <= 0) faltan.push("tipo de cambio");
  if (faltan.length) return { faltan };
  return {
    mercaderia: {
      cultivo: m.cultivo,
      kgEntregados: kg!,
      kgRecepcionNeto: num(m.kgRecepcionNeto),
      humedadDestino: num(m.humedadDestino),
      camiones: num(m.camiones),
      tipoCambio: { arsPorUsd: tc!, fecha: m.fecha },
      tasaAnual: num(m.tasaAnual),
      precioReferencia: num(m.refValor) ? { valor: num(m.refValor)!, moneda: m.refMoneda, unidad: m.refUnidad } : undefined,
    },
  };
}

export function aCondicion(op: OperadorUI, comun: Regla | null): Condicion | { falta: string } {
  const precio = num(op.precio);
  if (precio === undefined || precio <= 0) return { falta: "precio" };
  return {
    id: op.id,
    nombre: op.nombre.trim() || "Sin nombre",
    precio: { valor: precio, moneda: op.moneda, unidad: op.unidad },
    distanciaKm: num(op.distanciaKm),
    diasAlmacenaje: num(op.diasAlmacenaje),
    diasCobro: num(op.diasCobro),
    reglas: [...(comun ? [comun] : []), ...op.gastos.map((g) => aRegla(g, num(op.distanciaKm)))],
  };
}

/** Ejemplo ilustrativo con valores ficticios, para ver la app funcionando. */
export function ejemplo(): Estado {
  const g = (p: Partial<GastoUI>): GastoUI => ({ ...gastoVacio(), ...p });
  return {
    monedaVista: "USD",
    mercaderia: {
      cultivo: "soja",
      kgEntregados: "30000",
      kgRecepcionNeto: "",
      humedadDestino: "14,5",
      camiones: "1",
      tc: "1645",
      fecha: new Date().toISOString().slice(0, 10),
      mermaModo: "tabla_cac",
      humedadFinal: "13,5",
      manipuleo: "0,25",
      mermaPct: "",
      tasaAnual: "40",
      refValor: String(PIZARRA_ROSARIO.precios.soja),
      refMoneda: "ARS",
      refUnidad: "t",
    },
    operadores: [
      {
        id: nuevoId("op"),
        nombre: "Acopio local (ejemplo)",
        precio: "560000",
        moneda: "ARS",
        unidad: "t",
        distanciaKm: "15",
        diasAlmacenaje: "",
        diasCobro: "5",
        gastos: [
          g({ concepto: "Comisión acopio", clase: "porcentaje", valor: "1,5" }),
          g({ concepto: "Paritaria", clase: "monto", valor: "1200", moneda: "ARS", unidad: "por_t" }),
          g({ concepto: "Secada", clase: "secada", valor: "2", humedadBase: "13,5", puntosLibres: "0" }),
          g({ concepto: "Flete", clase: "flete_catac", ajusteCatac: "-10" }),
        ],
      },
      {
        id: nuevoId("op"),
        nombre: "Exportador vía corredor (ejemplo)",
        precio: "572000",
        moneda: "ARS",
        unidad: "t",
        distanciaKm: "280",
        diasAlmacenaje: "",
        diasCobro: "7",
        gastos: [
          g({ concepto: "Comisión corredor", clase: "porcentaje", valor: "1" }),
          g({ concepto: "Secada", clase: "secada", valor: "2,5", humedadBase: "13,5", puntosLibres: "0" }),
          g({ concepto: "Flete", clase: "flete_catac", ajusteCatac: "-15" }),
          g({ concepto: "Merma volátil", clase: "merma", valor: "0,1", etapaMerma: "volatil" }),
        ],
      },
      {
        id: nuevoId("op"),
        nombre: "Cooperativa (ejemplo)",
        precio: "563000",
        moneda: "ARS",
        unidad: "t",
        distanciaKm: "40",
        diasAlmacenaje: "",
        diasCobro: "6",
        gastos: [
          g({ concepto: "Comisión", clase: "porcentaje", valor: "1" }),
          g({ concepto: "Secada (1 punto libre)", clase: "secada", valor: "2", humedadBase: "13,5", puntosLibres: "1" }),
          g({ concepto: "Flete", clase: "flete_catac", ajusteCatac: "0" }),
          g({ concepto: "Gastos administrativos", clase: "monto", valor: "", unidad: "fijo_operacion", pendiente: true }),
        ],
      },
    ],
  };
}

export function estadoVacio(): Estado {
  const e = ejemplo();
  return {
    monedaVista: "USD",
    mercaderia: { ...e.mercaderia, kgEntregados: "", humedadDestino: "", camiones: "", tc: "", refValor: "" },
    operadores: [operadorVacio(1), operadorVacio(2)],
  };
}

/** Completa con valores por defecto un estado guardado con una versión anterior de la pantalla. */
export function normalizar(e: Estado): Estado {
  const porDefecto: MercaderiaUI = { ...ejemplo().mercaderia, tasaAnual: "", refValor: "" };
  return {
    monedaVista: e.monedaVista ?? "USD",
    mercaderia: { ...porDefecto, ...e.mercaderia, cultivo: CULTIVOS.includes(e.mercaderia?.cultivo) ? e.mercaderia.cultivo : "soja" },
    operadores: (e.operadores ?? []).map((o) => ({
      ...operadorVacio(1),
      ...o,
      gastos: (o.gastos ?? []).map((g) => ({ ...gastoVacio(), ...g })),
    })),
  };
}
