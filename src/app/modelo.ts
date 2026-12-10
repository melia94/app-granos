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
  /** El concepto no corresponde a esta operación: se muestra pero no se calcula. */
  noAplica: boolean;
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
  /** Cantidad de contratos; vacío = 1 (supuesto de simulación). Solo se pide si un concepto se cobra por contrato. */
  contratos: string;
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

/**
 * Convierte texto a número con formato argentino. Vacío o inválido → undefined (nunca cero).
 * - Con coma: la coma es decimal y los puntos son de miles ("560.000,50" → 560000.5; "13,5" → 13.5).
 * - Sin coma, con grupos de tres dígitos separados por punto: miles ("560.000" → 560000; "1.500" → 1500).
 * - Sin coma y con un punto que no forma grupos de miles: decimal ("13.5" → 13.5; "0.25" → 0.25).
 */
export function num(texto: string | undefined): number | undefined {
  const t = (texto ?? "").trim().replace(/\s/g, "");
  if (t === "") return undefined;
  let normal: string;
  if (t.includes(",")) {
    if (!/^-?[\d.]*,\d*$/.test(t)) return undefined;
    normal = t.replace(/\./g, "").replace(",", ".");
  } else if (/^-?\d{1,3}(\.\d{3})+$/.test(t)) {
    normal = t.replace(/\./g, "");
  } else {
    normal = t;
  }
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
    humedadBase: "",
    puntosLibres: "",
    modoSecada: "excedente",
    diasLibres: "",
    etapaMerma: "otras",
    km: "",
    ajusteCatac: "0",
    tarifaPropia: false,
    noAplica: false,
  };
}

export type Atajo = "comision" | "paritaria" | "secada" | "flete_corto" | "flete" | "contraflete" | "por_camion" | "sellado" | "otro";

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
    case "por_camion":
      return { ...g, concepto: "Análisis por camión", clase: "monto", moneda: "ARS", unidad: "por_camion" };
    case "sellado":
      return { ...g, concepto: "Sellado", clase: "porcentaje", sobreValor: "valor_bruto" };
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

const UNIDADES_CON_DIAS: UnidadCargo[] = ["por_dia", "por_t_dia", "por_t_mes"];

/** Primer dato obligatorio que falta en un gasto, o undefined si está completo. */
export function faltanteDe(g: GastoUI, kmOperador?: number): string | undefined {
  switch (g.clase) {
    case "porcentaje":
      return num(g.valor) === undefined ? "Falta el porcentaje" : undefined;
    case "merma":
      return num(g.valor) === undefined ? "Falta el porcentaje de merma" : undefined;
    case "secada":
      if (num(g.valor) === undefined) return "Falta la tarifa de secada";
      if (num(g.humedadBase) === undefined) return "Falta la humedad base de secada";
      if (num(g.puntosLibres) === undefined) return "Faltan los puntos libres";
      return undefined;
    case "monto":
      if (num(g.valor) === undefined) return "Falta el importe";
      if (UNIDADES_CON_DIAS.includes(g.unidad) && num(g.diasLibres) === undefined) return "Faltan los días libres";
      return undefined;
    case "flete_catac": {
      if (g.tarifaPropia) return num(g.valor) === undefined ? "Falta la tarifa por tonelada" : undefined;
      const km = num(g.km) ?? kmOperador;
      if (km === undefined) return "Faltan los km";
      const ajuste = num(g.ajusteCatac);
      if (ajuste === undefined) return "Falta el ajuste sobre CATAC";
      if (tarifaCatac(km, ajuste) === undefined) return "Distancia fuera de la tabla CATAC (1 a 1.500 km)";
      return undefined;
    }
  }
}

/**
 * Traduce un gasto de la pantalla a una regla del motor.
 * Nunca completa un dato vacío con un valor supuesto: si falta algo, la regla queda pendiente con su motivo.
 */
export function aRegla(g: GastoUI, kmOperador?: number): Regla {
  const falta = faltanteDe(g, kmOperador);
  const estado = g.noAplica ? "no_aplica" : g.pendiente || falta ? "pendiente" : "confirmado";
  const motivoPendiente = estado === "pendiente" ? (g.pendiente ? "Marcado a confirmar" : falta) : undefined;
  const v = num(g.valor) ?? 0; // solo se usa si la regla está confirmada (valor presente)
  const base = { id: g.id, concepto: g.concepto.trim() || "Concepto sin nombre", estado, motivoPendiente } as const;
  switch (g.clase) {
    case "porcentaje":
      return { ...base, tipo: "porcentaje_valor", efecto: g.efecto, porcentaje: v, sobre: g.sobreValor };
    case "merma":
      return { ...base, tipo: "merma_porcentaje", porcentaje: v, sobre: "remanente", etapa: g.etapaMerma };
    case "secada": {
      const hb = num(g.humedadBase) ?? 0;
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
      const efecto = g.efecto === "credito" ? "credito" : "cargo";
      if (g.tarifaPropia) {
        return {
          ...base,
          concepto: `${g.concepto.trim() || "Flete"} (tarifa propia)`,
          tipo: "monto",
          efecto,
          valor: v,
          moneda: g.moneda,
          unidad: "por_t",
          sobreKg: "entregado",
          categoria: "logistica",
        };
      }
      const km = num(g.km) ?? kmOperador;
      const ajuste = num(g.ajusteCatac);
      const tarifa = km !== undefined && ajuste !== undefined ? tarifaCatac(km, ajuste) : undefined;
      const etiqueta = ajuste !== undefined ? etiquetaCatac(ajuste) : "CATAC";
      return {
        ...base,
        concepto: `${g.concepto.trim() || "Flete"} (${etiqueta}${km !== undefined ? `, ${km} km` : ""})`,
        tipo: "monto",
        efecto,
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
  const concepto = "Merma por humedad (común a todos)";
  if (m.mermaModo === "tabla_cac" && tabla) {
    return { id: ID_MERMA_COMUN, concepto, estado: "confirmado", ...tabla };
  }
  if (m.mermaModo === "formula") {
    const hf = num(m.humedadFinal);
    const manip = num(m.manipuleo);
    const falta = hf === undefined ? "Falta la humedad de condición Cámara" : manip === undefined ? "Falta el manipuleo" : undefined;
    return {
      id: ID_MERMA_COMUN,
      concepto,
      estado: falta ? "pendiente" : "confirmado",
      motivoPendiente: falta,
      tipo: "merma_humedad_formula",
      humedadFinal: hf ?? 0,
      manipuleo: manip ?? 0,
    };
  }
  if (m.mermaModo === "porcentaje") {
    const p = num(m.mermaPct);
    return {
      id: ID_MERMA_COMUN,
      concepto,
      estado: p === undefined ? "pendiente" : "confirmado",
      motivoPendiente: p === undefined ? "Falta el porcentaje de merma común" : undefined,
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
      contratos: num(m.contratos) ?? 1,
      humedadDestino: num(m.humedadDestino),
      camiones: num(m.camiones) ?? camionesEstimados(num(m.kgEntregados)),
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
      contratos: "",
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
    mercaderia: { ...e.mercaderia, kgEntregados: "", humedadDestino: "", camiones: "", tc: "", refValor: "", tasaAnual: "", contratos: "" },
    operadores: [operadorVacio(1), operadorVacio(2)],
  };
}

/** Completa con valores por defecto un estado guardado con una versión anterior de la pantalla. */
export function normalizar(e: Estado): Estado {
  const porDefecto: MercaderiaUI = { ...ejemplo().mercaderia, tasaAnual: "", refValor: "", contratos: "" };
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

const fmtAR = (n: number) => new Intl.NumberFormat("es-AR", { maximumFractionDigits: 2 }).format(n);
const sim = (m: Moneda) => (m === "USD" ? "USD" : "$");
const UNIDAD_CORTA: Record<UnidadCargo, string> = {
  por_t: "/t",
  por_qq: "/qq",
  por_kg: "/kg",
  fijo_operacion: " fijo por operación",
  por_camion: " por camión",
  por_contrato: " por contrato",
  por_km: "/km",
  por_t_km: "/t·km",
  por_dia: "/día",
  por_t_dia: "/t·día",
  por_t_mes: "/t·mes",
};
const EFECTO_CORTO: Record<string, string> = { credito: " · te paga", bonificacion: " · bonificación", rebaja: " · rebaja" };

/** Resumen de una línea para el concepto cerrado, por ejemplo "1,5 % sobre valor bruto" o "CATAC −10 % · 15 km". */
export function resumenGasto(g: GastoUI, kmOperador?: number): string {
  const v = num(g.valor);
  const val = (pre: string, suf: string, falta = "importe sin cargar") => (v === undefined ? falta : `${pre}${fmtAR(v)}${suf}`);
  const efecto = EFECTO_CORTO[g.efecto] ?? "";
  switch (g.clase) {
    case "porcentaje":
      return `${val("", " %", "porcentaje sin cargar")} sobre ${g.sobreValor === "valor_bruto" ? "valor bruto" : "valor ajustado"}${efecto}`;
    case "monto":
      return `${val(`${sim(g.moneda)} `, UNIDAD_CORTA[g.unidad])}${efecto}`;
    case "merma":
      return `${val("", " %", "porcentaje sin cargar")} (${g.etapaMerma === "volatil" ? "volátil" : g.etapaMerma === "limpieza" ? "limpieza" : "manipuleo u otra"})`;
    case "secada": {
      const hb = num(g.humedadBase);
      const pl = num(g.puntosLibres);
      return [
        val(`${sim(g.moneda)} `, "/t/punto"),
        hb !== undefined ? `base ${fmtAR(hb)} %` : "base sin cargar",
        pl !== undefined ? `${fmtAR(pl)} ${pl === 1 ? "punto libre" : "puntos libres"}` : "puntos libres sin cargar",
        ...(g.modoSecada === "todos_al_superar" ? ["cobra todos al superar"] : []),
      ].join(" · ");
    }
    case "flete_catac": {
      const credito = g.efecto === "credito" ? " · te paga" : "";
      if (g.tarifaPropia) return `${val(`${sim(g.moneda)} `, "/t")} (tarifa propia)${credito}`;
      const ajuste = num(g.ajusteCatac);
      const km = num(g.km) ?? kmOperador;
      const tarifa = km !== undefined && ajuste !== undefined ? tarifaCatac(km, ajuste) : undefined;
      return [
        ajuste !== undefined ? etiquetaCatac(ajuste) : "CATAC, ajuste sin cargar",
        km !== undefined ? `${fmtAR(km)} km` : "km sin cargar",
        ...(tarifa !== undefined ? [`$ ${new Intl.NumberFormat("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(tarifa)}/t`] : []),
      ].join(" · ") + credito;
    }
  }
}

/** Capacidad supuesta de un camión para estimar la cantidad cuando no se informa. */
export const TONELADAS_POR_CAMION = 30;

/** Supuesto de simulación: un camión cada 30 t entregadas (redondeado hacia arriba). */
export function camionesEstimados(kgEntregados: number | undefined): number | undefined {
  if (kgEntregados === undefined || kgEntregados <= 0) return undefined;
  return Math.ceil(kgEntregados / (TONELADAS_POR_CAMION * 1000));
}

/** ¿Algún operador tiene un concepto activo que se cobra por camión? */
export function usaCamiones(e: Estado): boolean {
  return e.operadores.some((o) => o.gastos.some((g) => g.clase === "monto" && g.unidad === "por_camion" && !g.noAplica));
}

/** ¿Algún operador tiene un concepto activo que se cobra por contrato? */
export function usaContratos(e: Estado): boolean {
  return e.operadores.some((o) => o.gastos.some((g) => g.clase === "monto" && g.unidad === "por_contrato" && !g.noAplica));
}

/** Supuesto de simulación: razonable y visible. A diferencia de un dato comercial desconocido, no vuelve provisorio el resultado. */
export interface Supuesto {
  rotulo: string;
  valor: string;
  detalle: string;
}

/** Supuestos de simulación vigentes según lo cargado. */
export function supuestosDeSimulacion(e: Estado): Supuesto[] {
  const out: Supuesto[] = [];
  const m = e.mercaderia;
  const entregados = num(m.kgEntregados);
  if (num(m.kgRecepcionNeto) === undefined) {
    out.push({
      rotulo: "Kilos recibidos",
      valor: `Iguales a los entregados${entregados !== undefined ? ` (${fmtAR(entregados)} kg)` : ""}`,
      detalle: "No se informaron kilos recibidos en destino. Cargalos si querés simular una diferencia de balanza.",
    });
  }
  if (usaCamiones(e) && num(m.camiones) === undefined) {
    const n = camionesEstimados(entregados);
    out.push({
      rotulo: "Camiones",
      valor: n !== undefined ? `${n} ${n === 1 ? "camión" : "camiones"} (1 cada ${TONELADAS_POR_CAMION} t)` : "Sin estimar",
      detalle: "Hay gastos por camión. Cargá la cantidad real de camiones en la mercadería si es distinta.",
    });
  }
  if (usaContratos(e) && num(m.contratos) === undefined) {
    out.push({
      rotulo: "Contratos",
      valor: "1 contrato",
      detalle: "Hay conceptos que se cobran por contrato. Cambiá la cantidad en la mercadería si son más.",
    });
  }
  return out;
}
