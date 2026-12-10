/**
 * Tipos del motor de cálculo.
 *
 * Los valores numéricos de entrada aceptan number o string ("1234.56").
 * Internamente todo se calcula con aritmética decimal (decimal.js).
 */

export type Numero = number | string;

export type Moneda = "ARS" | "USD";

/** Etapas de merma de kilos, en el orden en que se aplican. */
export type EtapaMerma = "limpieza" | "humedad" | "otras" | "volatil";

/** Unidad de peso para precios: tonelada, quintal (100 kg) o kilogramo. */
export type UnidadPeso = "t" | "qq" | "kg";

/**
 * Eslabones de la cadena de kilos, en orden de cálculo.
 * - entregado: peso de origen (carta de porte).
 * - recepcion_bruto / recepcion_neto: balanza de destino.
 * - post_humedad: después de la merma por humedad.
 * - post_mermas: después de las demás mermas.
 * - liquidable: el peso que se paga (igual a post_mermas).
 */
export type BaseKg =
  | "entregado"
  | "recepcion_bruto"
  | "recepcion_neto"
  | "post_humedad"
  | "post_mermas"
  | "liquidable";

/** Bases monetarias: valor bruto (kg liquidables × precio) o valor ajustado por calidad. */
export type BaseValor = "valor_bruto" | "valor_ajustado";

/**
 * confirmado: se calcula. pendiente: dato desconocido, nunca se trata como cero; el resultado queda incompleto.
 * no_aplica: el concepto no corresponde a esta operación; se muestra pero no afecta el resultado.
 */
export type EstadoRegla = "confirmado" | "pendiente" | "no_aplica";

/**
 * Efecto económico de una regla monetaria.
 * - bonificacion / rebaja: ajustan el valor de la mercadería (calidad).
 * - cargo / credito: gastos o ingresos comerciales y logísticos.
 * - impuesto: impuesto definitivo (costo económico).
 * - retencion: retención o percepción recuperable: afecta el cobro, no el resultado.
 */
export type Efecto = "bonificacion" | "rebaja" | "cargo" | "credito" | "impuesto" | "retencion";

export type Categoria =
  | "comercial"
  | "acondicionamiento"
  | "logistica"
  | "almacenaje"
  | "calidad"
  | "impositivo"
  | "otro";

/** Unidades para cargos monetarios. */
export type UnidadCargo =
  | "por_t"
  | "por_qq"
  | "por_kg"
  | "fijo_operacion"
  | "por_camion"
  | "por_contrato"
  | "por_km"
  | "por_t_km"
  | "por_dia"
  | "por_t_dia"
  | "por_t_mes";

interface ReglaBase {
  id: string;
  concepto: string;
  estado: EstadoRegla;
  /** Posición dentro de su etapa. Menor primero. Empates: orden de carga. */
  orden?: number;
  categoria?: Categoria;
  nota?: string;
  /** Por qué está pendiente (por ejemplo, "Faltan los puntos libres"). */
  motivoPendiente?: string;
}

/** Merma porcentual de kilos (volátil, manipuleo, limpieza, contractual, etc.). */
export interface ReglaMermaPorcentaje extends ReglaBase {
  tipo: "merma_porcentaje";
  porcentaje: Numero;
  /** "remanente" = sobre los kilos que quedan al momento de aplicarla. */
  sobre?: BaseKg | "remanente";
  /**
   * Etapa según el orden de la Cámara Arbitral (Circular CAC 10/86):
   * limpieza → humedad (secado) → otras (manipuleo y contractuales) → volatil (siempre al final).
   * Por defecto: otras.
   */
  etapa?: EtapaMerma;
}

/**
 * Merma por humedad según tabla oficial o contractual.
 * La tabla debe cargarse desde la fuente verificada; el motor no trae valores propios.
 */
export interface ReglaMermaHumedadTabla extends ReglaBase {
  tipo: "merma_humedad_tabla";
  /** Filas humedad (%) → merma (%). Se busca la humedad de destino redondeada a 1 decimal. */
  tabla: { humedad: Numero; merma: Numero }[];
  /** Humedad base comercial: a esa humedad o menos, la merma es cero. */
  humedadBase: Numero;
  /** Porcentaje de manipuleo que se adiciona cuando corresponde merma por tabla. */
  manipuleo?: Numero;
  fuente: string;
  vigencia?: string;
  sobre?: BaseKg | "remanente";
}

/** Merma por humedad por fórmula de balance de materia seca, más manipuleo opcional. */
export interface ReglaMermaHumedadFormula extends ReglaBase {
  tipo: "merma_humedad_formula";
  humedadFinal: Numero;
  /** Porcentaje de manipuleo adicional, solo si hay secado. */
  manipuleo?: Numero;
  sobre?: BaseKg | "remanente";
}

/** Cargo o crédito monetario por unidad física (t, qq, camión, km, días...). */
export interface ReglaMonto extends ReglaBase {
  tipo: "monto";
  efecto: Efecto;
  valor: Numero;
  moneda: Moneda;
  unidad: UnidadCargo;
  /** Kilos sobre los que se aplica, si la unidad es por peso. Por defecto: recepcion_neto. */
  sobreKg?: BaseKg;
  /** Días libres de cargo (unidades por día o por mes). */
  diasLibres?: number;
  /** Para por_t_mes: "proporcional" (días/30) o "mes_completo" (cada fracción cuenta como mes). */
  fraccionMes?: "proporcional" | "mes_completo";
  minimo?: Numero;
  maximo?: Numero;
}

/** Porcentaje sobre un valor monetario (comisiones, impuestos, retenciones). */
export interface ReglaPorcentajeValor extends ReglaBase {
  tipo: "porcentaje_valor";
  efecto: Efecto;
  porcentaje: Numero;
  sobre: BaseValor;
  /** Moneda de mínimo y máximo, si se informan. */
  monedaTopes?: Moneda;
  minimo?: Numero;
  maximo?: Numero;
}

/** Tramo de tarifa de secada, por rango de humedad. hasta vacío = sin límite. */
export interface TramoSecada {
  desde: Numero;
  hasta?: Numero;
  /** Tarifa por punto y por unidad de peso. */
  valor: Numero;
}

/** Servicio de secada (cargo monetario). Independiente de la merma de kilos. */
export interface ReglaSecada extends ReglaBase {
  tipo: "secada";
  humedadBase: Numero;
  /** Puntos de humedad sin cargo. */
  puntosLibres?: Numero;
  /**
   * excedente: se cobran solo los puntos por encima de los libres.
   * todos_al_superar: superados los libres, se cobran todos los puntos.
   */
  modo: "excedente" | "todos_al_superar";
  /**
   * escalonado: cada punto paga la tarifa del tramo en que cae.
   * tramo_unico: todos los puntos pagan la tarifa del tramo de la humedad final.
   */
  modoTramos?: "escalonado" | "tramo_unico";
  tramos: TramoSecada[];
  moneda: Moneda;
  unidad: "por_t_punto" | "por_qq_punto";
  sobreKg?: BaseKg;
  minimo?: Numero;
  maximo?: Numero;
}

export type Regla =
  | ReglaMermaPorcentaje
  | ReglaMermaHumedadTabla
  | ReglaMermaHumedadFormula
  | ReglaMonto
  | ReglaPorcentajeValor
  | ReglaSecada;

/** La mercadería y el contexto comunes a todas las alternativas que se comparan. */
export interface Mercaderia {
  cultivo: string;
  kgEntregados: Numero;
  kgRecepcionBruto?: Numero;
  kgRecepcionNeto?: Numero;
  humedadOrigen?: Numero;
  /** Humedad determinada en destino. Si falta y una regla la necesita, esa regla queda pendiente. */
  humedadDestino?: Numero;
  camiones?: number;
  contratos?: number;
  /** Tipo de cambio de la operación: pesos por dólar, con su fecha. Siempre editable. */
  tipoCambio: { arsPorUsd: Numero; fecha: string };
  /** Tasa nominal anual (%) para descontar los días de cobro. Sin tasa, no hay costo financiero. */
  tasaAnual?: Numero;
  /** Precio de referencia (por ejemplo, pizarra de la Cámara de Rosario del día). */
  precioReferencia?: { valor: Numero; moneda: Moneda; unidad: UnidadPeso };
}

/** Las condiciones de un operador aplicadas sobre la mercadería. */
export interface Condicion {
  id: string;
  nombre: string;
  precio: { valor: Numero; moneda: Moneda; unidad: UnidadPeso };
  reglas: Regla[];
  distanciaKm?: Numero;
  diasAlmacenaje?: number;
  /**
   * Días desde la entrega hasta el cobro. Sin informar: si hay tasa anual, el plazo queda pendiente;
   * si tampoco hay tasa, el plazo no se considera.
   */
  diasCobro?: number;
}

export interface OpcionesCalculo {
  /** Decimales de redondeo de importes (por concepto). Por defecto 2. */
  decimalesImporte?: number;
  /** Decimales de redondeo de kilos. Por defecto 0. */
  decimalesKg?: number;
}

export interface LineaResultado {
  id: string;
  concepto: string;
  tipo: Regla["tipo"];
  estado: EstadoRegla;
  categoria?: Categoria;
  /** Efecto monetario (vacío en mermas). */
  efecto?: Efecto;
  /** Kilos descontados (solo mermas). */
  kg?: number;
  /** Equivalente monetario de los kilos descontados, informativo (solo mermas). */
  equivalenteMonetario?: number | null;
  /** Importe positivo en la moneda de cálculo. null si está pendiente o no se pudo calcular. */
  importe: number | null;
  /** Explicación del cálculo, para "ver cálculo". */
  detalle: string;
}

export interface TotalesEnMoneda {
  valorBruto: number;
  bonificaciones: number;
  rebajas: number;
  valorAjustado: number;
  cargos: number;
  creditos: number;
  resultadoComercial: number;
  impuestos: number;
  resultadoDespuesDeImpuestos: number;
  retenciones: number;
  importeACobrar: number;
  netoPorTonEntregada: number;
  netoPorQqEntregado: number;
  /** Costo de cobrar a plazo: resultado comercial − valor actualizado. */
  costoFinanciero: number;
  /** Resultado comercial descontado al día de entrega (interés simple). */
  netoActualizado: number;
  netoActualizadoPorTon: number;
}

/**
 * Descomposición, por tonelada entregada, de la diferencia entre el precio de referencia
 * y lo que queda: referencia − neto actualizado = precio + mermas + gastos + plazo.
 */
export interface BrechaReferencia {
  referenciaPorTon: number;
  /** Lo que paga por debajo (positivo) o por encima (negativo) de la referencia, sobre kilos liquidables. */
  precio: number;
  /** Kilos descontados por mermas, valorados a la referencia. */
  mermas: number;
  /** Gastos netos de créditos y bonificaciones. */
  gastos: number;
  plazo: number;
  total: number;
}

export interface Resultado {
  condicionId: string;
  nombre: string;
  monedaCalculo: Moneda;
  kg: Record<BaseKg, number>;
  lineas: LineaResultado[];
  ARS: TotalesEnMoneda;
  USD: TotalesEnMoneda;
  /** false si hay conceptos pendientes: los totales incluyen solo lo conocido. */
  completo: boolean;
  pendientes: { id: string; concepto: string; motivo: string }[];
  tipoCambio: { arsPorUsd: number; fecha: string };
  /** Días de cobro informados; null si no se informaron. */
  diasCobro: number | null;
  /**
   * considerado: se descontó con tasa y días. no_considerado: sin tasa ni días, no se analiza el plazo.
   * pendiente: falta la tasa o los días (figura en pendientes).
   */
  plazo: "considerado" | "no_considerado" | "pendiente";
  /** Presente solo si la mercadería tiene precio de referencia. */
  referencia?: Record<Moneda, BrechaReferencia>;
}
