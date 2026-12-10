/**
 * Estado de la pantalla y su traducción a los tipos del motor.
 * Los campos numéricos se guardan como texto para aceptar "13,5" y campos vacíos.
 */
import type { BaseKg, BaseValor, Condicion, Mercaderia, Moneda, Regla, UnidadCargo, UnidadPeso } from "../engine";

export type Clase = "porcentaje" | "monto" | "secada" | "merma";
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
}

export interface OperadorUI {
  id: string;
  nombre: string;
  precio: string;
  moneda: Moneda;
  unidad: UnidadPeso;
  distanciaKm: string;
  diasAlmacenaje: string;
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
  mermaModo: "ninguna" | "formula" | "porcentaje";
  humedadFinal: string;
  manipuleo: string;
  mermaPct: string;
}

export interface Estado {
  mercaderia: MercaderiaUI;
  operadores: OperadorUI[];
  monedaVista: Moneda;
}

export const ID_MERMA_COMUN = "comun-humedad";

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
  };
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
    gastos: [],
  };
}

/** Traduce un gasto de la pantalla a una regla del motor. Valor vacío = pendiente, nunca cero. */
export function aRegla(g: GastoUI): Regla {
  const valor = num(g.valor);
  const estado = g.pendiente || valor === undefined ? "pendiente" : "confirmado";
  const v = valor ?? 0;
  const base = { id: g.id, concepto: g.concepto.trim() || "Concepto sin nombre", estado } as const;
  switch (g.clase) {
    case "porcentaje":
      return { ...base, tipo: "porcentaje_valor", efecto: g.efecto, porcentaje: v, sobre: g.sobreValor };
    case "merma":
      return { ...base, tipo: "merma_porcentaje", porcentaje: v, sobre: "remanente", etapa: "otras" };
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
    reglas: [...(comun ? [comun] : []), ...op.gastos.map(aRegla)],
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
      tc: "1000",
      fecha: new Date().toISOString().slice(0, 10),
      mermaModo: "formula",
      humedadFinal: "13,5",
      manipuleo: "0,25",
      mermaPct: "",
    },
    operadores: [
      {
        id: nuevoId("op"),
        nombre: "Acopio local (ejemplo)",
        precio: "200",
        moneda: "USD",
        unidad: "t",
        distanciaKm: "15",
        diasAlmacenaje: "",
        gastos: [
          g({ concepto: "Comisión acopio", clase: "porcentaje", valor: "1,5" }),
          g({ concepto: "Paritaria", clase: "monto", valor: "1200", moneda: "ARS", unidad: "por_t" }),
          g({ concepto: "Secada", clase: "secada", valor: "2", humedadBase: "13,5", puntosLibres: "0" }),
          g({ concepto: "Flete corto", clase: "monto", valor: "9000", moneda: "ARS", unidad: "por_t", sobreKg: "entregado" }),
        ],
      },
      {
        id: nuevoId("op"),
        nombre: "Exportador vía corredor (ejemplo)",
        precio: "205",
        moneda: "USD",
        unidad: "t",
        distanciaKm: "280",
        diasAlmacenaje: "",
        gastos: [
          g({ concepto: "Comisión corredor", clase: "porcentaje", valor: "1" }),
          g({ concepto: "Secada", clase: "secada", valor: "2,5", humedadBase: "13,5", puntosLibres: "0" }),
          g({ concepto: "Flete largo", clase: "monto", valor: "38000", moneda: "ARS", unidad: "por_t", sobreKg: "entregado" }),
          g({ concepto: "Merma volátil", clase: "merma", valor: "0,1" }),
        ],
      },
      {
        id: nuevoId("op"),
        nombre: "Cooperativa (ejemplo)",
        precio: "201",
        moneda: "USD",
        unidad: "t",
        distanciaKm: "40",
        diasAlmacenaje: "",
        gastos: [
          g({ concepto: "Comisión", clase: "porcentaje", valor: "1" }),
          g({ concepto: "Secada (1 punto libre)", clase: "secada", valor: "2", humedadBase: "13,5", puntosLibres: "1" }),
          g({ concepto: "Flete", clase: "monto", valor: "14000", moneda: "ARS", unidad: "por_t", sobreKg: "entregado" }),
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
    mercaderia: { ...e.mercaderia, kgEntregados: "", humedadDestino: "", camiones: "", tc: "" },
    operadores: [operadorVacio(1), operadorVacio(2)],
  };
}
