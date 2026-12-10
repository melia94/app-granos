import Decimal from "decimal.js";
import type {
  BaseKg,
  BrechaReferencia,
  EtapaMerma,
  Condicion,
  Efecto,
  LineaResultado,
  Mercaderia,
  Moneda,
  Numero,
  OpcionesCalculo,
  Regla,
  ReglaMermaHumedadFormula,
  ReglaMermaHumedadTabla,
  ReglaMermaPorcentaje,
  ReglaMonto,
  ReglaPorcentajeValor,
  ReglaSecada,
  Resultado,
  TotalesEnMoneda,
} from "./tipos";

// Instancia propia para no alterar la configuración global de decimal.js.
const Dec = Decimal.clone({ precision: 40, rounding: Decimal.ROUND_HALF_UP });
type D = Decimal;
type Entrada = Numero | Decimal;
const D = (n: Entrada): D => new Dec(n);
const CERO = D(0);

export class ErrorDeConfiguracion extends Error {
  constructor(mensaje: string) {
    super(mensaje);
    this.name = "ErrorDeConfiguracion";
  }
}

/** Kilogramos por unidad de peso. 1 t = 10 qq = 1.000 kg. */
export const KG_POR = { t: 1000, qq: 100, kg: 1 } as const;

const NOMBRE_BASE_KG: Record<BaseKg, string> = {
  entregado: "peso entregado",
  recepcion_bruto: "peso bruto de recepción",
  recepcion_neto: "peso neto de recepción",
  post_humedad: "peso después de merma por humedad",
  post_mermas: "peso después de mermas",
  liquidable: "peso liquidable",
};

const BASES_ETAPA_HUMEDAD: BaseKg[] = ["entregado", "recepcion_bruto", "recepcion_neto"];
const BASES_ETAPA_OTRAS: BaseKg[] = [...BASES_ETAPA_HUMEDAD, "post_humedad"];

type ReglaMerma = ReglaMermaPorcentaje | ReglaMermaHumedadTabla | ReglaMermaHumedadFormula;
type ReglaMonetaria = ReglaMonto | ReglaPorcentajeValor | ReglaSecada;

function esMerma(r: Regla): r is ReglaMerma {
  return r.tipo === "merma_porcentaje" || r.tipo === "merma_humedad_tabla" || r.tipo === "merma_humedad_formula";
}

/** Orden de la Cámara Arbitral (Circular CAC 10/86): limpieza → secado → manipuleo → volátil al final. */
const ETAPAS: EtapaMerma[] = ["limpieza", "humedad", "otras", "volatil"];

function etapaDe(r: ReglaMerma): EtapaMerma {
  if (r.tipo === "merma_humedad_tabla" || r.tipo === "merma_humedad_formula") return "humedad";
  return r.etapa ?? "otras";
}

function efectoDe(r: ReglaMonetaria): Efecto {
  return r.tipo === "secada" ? "cargo" : r.efecto;
}

/** Convierte un importe entre pesos y dólares con el tipo de cambio de la operación. */
export function convertir(monto: Entrada, de: Moneda, a: Moneda, arsPorUsd: Entrada): D {
  const m = D(monto);
  if (de === a) return m;
  return de === "USD" ? m.mul(D(arsPorUsd)) : m.div(D(arsPorUsd));
}

/**
 * Reducción física de peso necesaria para llevar el grano de una humedad a otra
 * (balance de materia seca). No es la merma comercial: esa la fija la tabla o el contrato.
 * Devuelve el porcentaje de reducción.
 */
export function reduccionFisicaHumedad(humedadInicial: Entrada, humedadFinal: Entrada): D {
  const hi = D(humedadInicial);
  const hf = D(humedadFinal);
  if (hi.lte(hf)) return CERO;
  return hi.minus(hf).div(D(100).minus(hf)).mul(100);
}

/** Valida la configuración de una condición. Lanza ErrorDeConfiguracion si algo no tiene sentido. */
export function validarCondicion(cond: Condicion): void {
  const ids = new Set<string>();
  for (const r of cond.reglas) {
    if (ids.has(r.id)) throw new ErrorDeConfiguracion(`Regla con id repetido: ${r.id}`);
    ids.add(r.id);

    if (esMerma(r) && r.sobre && r.sobre !== "remanente") {
      const e = etapaDe(r);
      const permitidas = e === "limpieza" || e === "humedad" ? BASES_ETAPA_HUMEDAD : BASES_ETAPA_OTRAS;
      if (!permitidas.includes(r.sobre)) {
        throw new ErrorDeConfiguracion(
          `"${r.concepto}": una merma no puede calcularse sobre "${r.sobre}", que todavía no existe en esa etapa (dependencia circular).`,
        );
      }
    }

    if (r.tipo === "porcentaje_valor" && (r.efecto === "bonificacion" || r.efecto === "rebaja") && r.sobre === "valor_ajustado") {
      throw new ErrorDeConfiguracion(
        `"${r.concepto}": una bonificación o rebaja no puede calcularse sobre el valor ajustado, que depende de ella (dependencia circular).`,
      );
    }

    const noNegativos: [string, Numero | undefined][] = [];
    if (r.tipo === "merma_porcentaje") noNegativos.push(["porcentaje", r.porcentaje]);
    if (r.tipo === "monto") noNegativos.push(["valor", r.valor], ["mínimo", r.minimo], ["máximo", r.maximo]);
    if (r.tipo === "porcentaje_valor") noNegativos.push(["porcentaje", r.porcentaje], ["mínimo", r.minimo], ["máximo", r.maximo]);
    if (r.tipo === "secada") r.tramos.forEach((t) => noNegativos.push(["tarifa", t.valor]));
    for (const [campo, v] of noNegativos) {
      if (v !== undefined && D(v).isNegative()) {
        throw new ErrorDeConfiguracion(`"${r.concepto}": ${campo} negativo. El signo se define con el efecto (cargo o crédito).`);
      }
    }

    if ((r.tipo === "monto" || r.tipo === "porcentaje_valor" || r.tipo === "secada") && r.minimo !== undefined && r.maximo !== undefined) {
      if (D(r.minimo).gt(D(r.maximo))) throw new ErrorDeConfiguracion(`"${r.concepto}": el mínimo supera al máximo.`);
    }

    if (r.tipo === "secada") {
      if (r.tramos.length === 0) throw new ErrorDeConfiguracion(`"${r.concepto}": la secada necesita al menos un tramo de tarifa.`);
      const tramos = [...r.tramos].sort((a, b) => D(a.desde).cmp(D(b.desde)));
      tramos.forEach((t, i) => {
        if (t.hasta !== undefined && D(t.hasta).lte(D(t.desde))) {
          throw new ErrorDeConfiguracion(`"${r.concepto}": tramo con "hasta" menor o igual que "desde".`);
        }
        const sig = tramos[i + 1];
        if (sig && (t.hasta === undefined || D(t.hasta).gt(D(sig.desde)))) {
          throw new ErrorDeConfiguracion(`"${r.concepto}": tramos de secada superpuestos.`);
        }
      });
    }
  }
}

function ordenarReglas<T extends Regla>(reglas: Regla[], filtro: (r: Regla) => r is T): T[];
function ordenarReglas(reglas: Regla[], filtro: (r: Regla) => boolean): Regla[];
function ordenarReglas(reglas: Regla[], filtro: (r: Regla) => boolean): Regla[] {
  return reglas
    .map((r, i) => ({ r, i }))
    .filter(({ r }) => filtro(r))
    .sort((a, b) => (a.r.orden ?? 0) - (b.r.orden ?? 0) || a.i - b.i)
    .map(({ r }) => r);
}

function fmt(d: D, dec = 2): string {
  return d.toDecimalPlaces(dec).toString();
}

/**
 * Calcula el resultado económico de una condición comercial aplicada a una mercadería.
 * Función pura: no lee base de datos ni pantalla.
 */
export function calcular(merc: Mercaderia, cond: Condicion, opciones: OpcionesCalculo = {}): Resultado {
  validarCondicion(cond);

  const decI = opciones.decimalesImporte ?? 2;
  const decK = opciones.decimalesKg ?? 0;
  const rI = (d: D) => d.toDecimalPlaces(decI);
  const rK = (d: D) => d.toDecimalPlaces(decK);

  const tc = D(merc.tipoCambio.arsPorUsd);
  if (tc.lte(0)) throw new ErrorDeConfiguracion("El tipo de cambio debe ser mayor que cero.");
  const entregado = D(merc.kgEntregados);
  if (entregado.lte(0)) throw new ErrorDeConfiguracion("Los kilos entregados deben ser mayores que cero.");

  const moneda = cond.precio.moneda;
  const aMoneda = (monto: D, de: Moneda) => convertir(monto, de, moneda, tc);
  const precioKg = D(cond.precio.valor).div(KG_POR[cond.precio.unidad]);

  const lineas: LineaResultado[] = [];
  const pendientes: Resultado["pendientes"] = [];
  const pendiente = (r: Regla, motivo: string) => pendientes.push({ id: r.id, concepto: r.concepto, motivo });

  // ---------- 1. Cadena de kilos ----------
  const kgRecBruto = merc.kgRecepcionBruto !== undefined ? D(merc.kgRecepcionBruto) : entregado;
  const kgRecNeto = merc.kgRecepcionNeto !== undefined ? D(merc.kgRecepcionNeto) : kgRecBruto;
  const kg: Partial<Record<BaseKg, D>> = {
    entregado,
    recepcion_bruto: kgRecBruto,
    recepcion_neto: kgRecNeto,
  };
  let remanente = kgRecNeto;
  const humedad = merc.humedadDestino !== undefined ? D(merc.humedadDestino) : null;

  const aplicarMerma = (r: ReglaMerma) => {
    const sobre = r.sobre ?? "remanente";
    const base = sobre === "remanente" ? remanente : (kg[sobre] as D);
    const nombreBase = sobre === "remanente" ? "kilos remanentes" : NOMBRE_BASE_KG[sobre];
    const linea: LineaResultado = {
      id: r.id,
      concepto: r.concepto,
      tipo: r.tipo,
      estado: r.estado,
      categoria: r.categoria,
      importe: null,
      equivalenteMonetario: null,
      detalle: "",
    };

    if (r.estado === "no_aplica") {
      linea.detalle = "No aplica a esta operación.";
      lineas.push(linea);
      return;
    }
    if (r.estado === "pendiente") {
      linea.detalle = `${r.motivoPendiente ?? "Pendiente de confirmación"}: no se descontaron kilos.`;
      pendiente(r, r.motivoPendiente ?? "Concepto pendiente de confirmación");
      lineas.push(linea);
      return;
    }

    let pct: D | null = null;
    let detalle = "";
    if (r.tipo === "merma_porcentaje") {
      pct = D(r.porcentaje);
      detalle = `${fmt(pct, 4)} % sobre ${nombreBase}`;
    } else if (humedad === null) {
      linea.detalle = "Falta la humedad de destino: no se pudo calcular la merma.";
      pendiente(r, "Falta la humedad de destino");
      lineas.push(linea);
      return;
    } else if (r.tipo === "merma_humedad_tabla") {
      const h = humedad.toDecimalPlaces(1);
      const hBase = D(r.humedadBase);
      if (h.lte(hBase)) {
        pct = CERO;
        detalle = `Humedad ${fmt(h, 1)} % ≤ base ${fmt(hBase, 1)} %: sin merma`;
      } else {
        const fila = r.tabla.find((f) => D(f.humedad).toDecimalPlaces(1).eq(h));
        if (!fila) {
          linea.detalle = `La tabla (${r.fuente}) no tiene la humedad ${fmt(h, 1)} %.`;
          pendiente(r, `La tabla de merma no contempla ${fmt(h, 1)} % de humedad`);
          lineas.push(linea);
          return;
        }
        const manip = r.manipuleo !== undefined ? D(r.manipuleo) : CERO;
        pct = D(fila.merma).plus(manip);
        detalle =
          `${r.fuente}${r.vigencia ? ` (vigencia ${r.vigencia})` : ""}: humedad ${fmt(h, 1)} % → merma ${fmt(D(fila.merma), 2)} %` +
          (manip.gt(0) ? ` + manipuleo ${fmt(manip, 2)} %` : "") + ` sobre ${nombreBase}`;
      }
    } else {
      const hf = D(r.humedadFinal);
      if (humedad.lte(hf)) {
        pct = CERO;
        detalle = `Humedad ${fmt(humedad, 2)} % ≤ ${fmt(hf, 2)} %: sin merma`;
      } else {
        const fisica = reduccionFisicaHumedad(humedad, hf);
        const manip = r.manipuleo !== undefined ? D(r.manipuleo) : CERO;
        pct = fisica.plus(manip);
        detalle = `(${fmt(humedad, 2)} − ${fmt(hf, 2)}) / (100 − ${fmt(hf, 2)}) × 100 = ${fmt(fisica, 4)} %` +
          (manip.gt(0) ? ` + manipuleo ${fmt(manip, 4)} %` : "") + ` sobre ${nombreBase}`;
      }
    }

    const kgDesc = rK(base.mul(pct).div(100));
    remanente = remanente.minus(kgDesc);
    linea.kg = kgDesc.toNumber();
    linea.equivalenteMonetario = rI(kgDesc.mul(precioKg)).toNumber();
    linea.detalle = `${detalle}: ${fmt(base, decK)} kg × ${fmt(pct, 4)} % = ${fmt(kgDesc, decK)} kg`;
    lineas.push(linea);
  };

  for (const etapa of ETAPAS) {
    ordenarReglas(cond.reglas, (r): r is ReglaMerma => esMerma(r) && etapaDe(r) === etapa).forEach(aplicarMerma);
    if (etapa === "humedad") kg.post_humedad = remanente;
  }
  kg.post_mermas = remanente;
  kg.liquidable = remanente;

  if (remanente.isNegative()) throw new ErrorDeConfiguracion("Las mermas superan los kilos recibidos.");

  // ---------- 2. Valores ----------
  const valorBruto = rI(remanente.mul(precioKg));
  const valores: { valor_bruto: D; valor_ajustado?: D } = { valor_bruto: valorBruto };
  const acumulado: Record<Efecto, D> = {
    bonificacion: CERO,
    rebaja: CERO,
    cargo: CERO,
    credito: CERO,
    impuesto: CERO,
    retencion: CERO,
  };

  const conTopes = (monto: D, r: { minimo?: Numero; maximo?: Numero }): { monto: D; nota: string } => {
    if (r.minimo !== undefined && monto.lt(D(r.minimo))) return { monto: D(r.minimo), nota: ` → mínimo ${r.minimo}` };
    if (r.maximo !== undefined && monto.gt(D(r.maximo))) return { monto: D(r.maximo), nota: ` → máximo ${r.maximo}` };
    return { monto, nota: "" };
  };

  /** Devuelve el importe en la moneda de la regla, o un motivo de pendiente. */
  const calcularMonto = (r: ReglaMonto): { monto: D; detalle: string } | { motivo: string } => {
    const v = D(r.valor);
    const sobre = r.sobreKg ?? "recepcion_neto";
    const kgBase = kg[sobre] as D;
    const etiqueta = `${r.valor} ${r.moneda}`;
    const diasEfectivos = (): D | null => {
      if (cond.diasAlmacenaje === undefined) return null;
      return Dec.max(0, D(cond.diasAlmacenaje).minus(r.diasLibres ?? 0));
    };
    switch (r.unidad) {
      case "por_t":
        return { monto: kgBase.div(1000).mul(v), detalle: `${etiqueta}/t × ${fmt(kgBase.div(1000), 3)} t (${NOMBRE_BASE_KG[sobre]})` };
      case "por_qq":
        return { monto: kgBase.div(100).mul(v), detalle: `${etiqueta}/qq × ${fmt(kgBase.div(100), 2)} qq (${NOMBRE_BASE_KG[sobre]})` };
      case "por_kg":
        return { monto: kgBase.mul(v), detalle: `${etiqueta}/kg × ${fmt(kgBase, decK)} kg (${NOMBRE_BASE_KG[sobre]})` };
      case "fijo_operacion":
        return { monto: v, detalle: `${etiqueta} fijo por operación` };
      case "por_camion":
        if (merc.camiones === undefined) return { motivo: "Falta la cantidad de camiones" };
        return { monto: v.mul(merc.camiones), detalle: `${etiqueta} × ${merc.camiones} camiones` };
      case "por_contrato": {
        const n = merc.contratos ?? 1;
        return { monto: v.mul(n), detalle: `${etiqueta} × ${n} contrato(s)` };
      }
      case "por_km":
        if (cond.distanciaKm === undefined) return { motivo: "Falta la distancia" };
        return { monto: v.mul(D(cond.distanciaKm)), detalle: `${etiqueta}/km × ${cond.distanciaKm} km` };
      case "por_t_km": {
        if (cond.distanciaKm === undefined) return { motivo: "Falta la distancia" };
        const t = kgBase.div(1000);
        return { monto: v.mul(t).mul(D(cond.distanciaKm)), detalle: `${etiqueta}/t·km × ${fmt(t, 3)} t × ${cond.distanciaKm} km` };
      }
      case "por_dia": {
        const d = diasEfectivos();
        if (d === null) return { motivo: "Faltan los días de almacenaje" };
        return { monto: v.mul(d), detalle: `${etiqueta}/día × ${d} días (libres: ${r.diasLibres ?? 0})` };
      }
      case "por_t_dia": {
        const d = diasEfectivos();
        if (d === null) return { motivo: "Faltan los días de almacenaje" };
        const t = kgBase.div(1000);
        return { monto: v.mul(t).mul(d), detalle: `${etiqueta}/t·día × ${fmt(t, 3)} t × ${d} días (libres: ${r.diasLibres ?? 0})` };
      }
      case "por_t_mes": {
        const d = diasEfectivos();
        if (d === null) return { motivo: "Faltan los días de almacenaje" };
        const meses = r.fraccionMes === "mes_completo" ? d.div(30).ceil() : d.div(30);
        const t = kgBase.div(1000);
        return {
          monto: v.mul(t).mul(meses),
          detalle: `${etiqueta}/t·mes × ${fmt(t, 3)} t × ${fmt(meses, 4)} meses (${d} días cobrables, libres: ${r.diasLibres ?? 0})`,
        };
      }
    }
  };

  const calcularSecada = (r: ReglaSecada): { monto: D; detalle: string } | { motivo: string } => {
    if (humedad === null) return { motivo: "Falta la humedad de destino" };
    const hBase = D(r.humedadBase);
    const libres = D(r.puntosLibres ?? 0);
    const puntos = Dec.max(0, humedad.minus(hBase));
    const sobre = r.sobreKg ?? "recepcion_neto";
    const cantidad = (kg[sobre] as D).div(r.unidad === "por_t_punto" ? 1000 : 100);
    const unidadTxt = r.unidad === "por_t_punto" ? "t" : "qq";

    if (puntos.lte(libres)) {
      return { monto: CERO, detalle: `${fmt(puntos, 2)} puntos sobre base ${fmt(hBase, 2)} %, dentro de ${fmt(libres, 2)} puntos libres: sin cargo` };
    }
    const desde = r.modo === "excedente" ? hBase.plus(libres) : hBase;
    const tramos = [...r.tramos].sort((a, b) => D(a.desde).cmp(D(b.desde)));
    let tarifaPorUnidad = CERO; // suma de puntos × tarifa
    let explicacion = "";

    if ((r.modoTramos ?? "tramo_unico") === "tramo_unico") {
      const tramo = tramos.find((t) => humedad.gt(D(t.desde)) && (t.hasta === undefined || humedad.lte(D(t.hasta))));
      if (!tramo) return { motivo: `No hay tarifa de secada para ${fmt(humedad, 2)} % de humedad` };
      const pCobrables = humedad.minus(desde);
      tarifaPorUnidad = pCobrables.mul(D(tramo.valor));
      explicacion = `${fmt(pCobrables, 2)} puntos × ${tramo.valor} ${r.moneda}`;
    } else {
      let cubiertos = CERO;
      const partes: string[] = [];
      for (const t of tramos) {
        const ini = Dec.max(desde, D(t.desde));
        const fin = t.hasta === undefined ? humedad : Dec.min(humedad, D(t.hasta));
        if (fin.gt(ini)) {
          const p = fin.minus(ini);
          cubiertos = cubiertos.plus(p);
          tarifaPorUnidad = tarifaPorUnidad.plus(p.mul(D(t.valor)));
          partes.push(`${fmt(p, 2)} pts × ${t.valor}`);
        }
      }
      if (!cubiertos.eq(humedad.minus(desde))) {
        return { motivo: `Los tramos de secada no cubren toda la humedad entre ${fmt(desde, 2)} % y ${fmt(humedad, 2)} %` };
      }
      explicacion = `(${partes.join(" + ")}) ${r.moneda}`;
    }

    const monto = tarifaPorUnidad.mul(cantidad);
    const modoTxt = r.modo === "excedente" ? `excedente de ${fmt(libres, 2)} puntos libres` : `todos los puntos al superar ${fmt(libres, 2)} libres`;
    return {
      monto,
      detalle: `Humedad ${fmt(humedad, 2)} %, base ${fmt(hBase, 2)} %, ${modoTxt}: ${explicacion} por ${unidadTxt} × ${fmt(cantidad, 3)} ${unidadTxt} (${NOMBRE_BASE_KG[sobre]})`,
    };
  };

  const aplicarMonetaria = (r: ReglaMonetaria) => {
    const efecto = efectoDe(r);
    const linea: LineaResultado = {
      id: r.id,
      concepto: r.concepto,
      tipo: r.tipo,
      estado: r.estado,
      categoria: r.categoria,
      efecto,
      importe: null,
      detalle: "",
    };
    if (r.estado === "no_aplica") {
      linea.detalle = "No aplica a esta operación.";
      lineas.push(linea);
      return;
    }
    if (r.estado === "pendiente") {
      linea.detalle = `${r.motivoPendiente ?? "Pendiente de confirmación"}: importe desconocido, no se considera cero.`;
      pendiente(r, r.motivoPendiente ?? "Concepto pendiente de confirmación");
      lineas.push(linea);
      return;
    }

    let enMonedaCalculo: D;
    let detalle: string;
    if (r.tipo === "porcentaje_valor") {
      const base = r.sobre === "valor_bruto" ? valores.valor_bruto : (valores.valor_ajustado as D);
      const bruto = base.mul(D(r.porcentaje)).div(100);
      const monTopes = r.monedaTopes ?? moneda;
      const topes = {
        minimo: r.minimo !== undefined ? convertir(r.minimo, monTopes, moneda, tc).toString() : undefined,
        maximo: r.maximo !== undefined ? convertir(r.maximo, monTopes, moneda, tc).toString() : undefined,
      };
      const t = conTopes(bruto, topes);
      enMonedaCalculo = t.monto;
      detalle = `${r.porcentaje} % × ${r.sobre === "valor_bruto" ? "valor bruto" : "valor ajustado"} ${fmt(base, decI)} ${moneda}${t.nota}`;
    } else {
      const res = r.tipo === "monto" ? calcularMonto(r) : calcularSecada(r);
      if ("motivo" in res) {
        linea.detalle = `${res.motivo}: importe desconocido.`;
        pendiente(r, res.motivo);
        lineas.push(linea);
        return;
      }
      const t = conTopes(res.monto, r);
      const monedaRegla = r.moneda;
      enMonedaCalculo = aMoneda(t.monto, monedaRegla);
      detalle = res.detalle + t.nota + (monedaRegla !== moneda ? ` = ${fmt(t.monto, decI)} ${monedaRegla} a ${merc.tipoCambio.arsPorUsd} ARS/USD` : "");
    }

    const importe = rI(enMonedaCalculo);
    acumulado[efecto] = acumulado[efecto].plus(importe);
    linea.importe = importe.toNumber();
    linea.detalle = `${detalle} = ${fmt(importe, decI)} ${moneda}`;
    lineas.push(linea);
  };

  const esMonetaria = (r: Regla): r is ReglaMonetaria => !esMerma(r);
  const esAjusteDeValor = (r: ReglaMonetaria) => {
    const e = efectoDe(r);
    return e === "bonificacion" || e === "rebaja";
  };
  ordenarReglas(cond.reglas, (r): r is ReglaMonetaria => esMonetaria(r) && esAjusteDeValor(r)).forEach(aplicarMonetaria);
  valores.valor_ajustado = valorBruto.plus(acumulado.bonificacion).minus(acumulado.rebaja);
  ordenarReglas(cond.reglas, (r): r is ReglaMonetaria => esMonetaria(r) && !esAjusteDeValor(r)).forEach(aplicarMonetaria);

  // ---------- 3. Totales ----------
  const valorAjustado = valores.valor_ajustado;
  const resultadoComercial = valorAjustado.minus(acumulado.cargo).plus(acumulado.credito);
  const despuesImpuestos = resultadoComercial.minus(acumulado.impuesto);
  const aCobrar = despuesImpuestos.minus(acumulado.retencion);

  // Plazo de cobro: interés simple con la tasa nominal anual de la mercadería.
  // Un dato faltante nunca se reemplaza por cero: tasa sin días, o días (> 0) sin tasa, quedan pendientes.
  const diasCobro = cond.diasCobro;
  if (diasCobro !== undefined && diasCobro < 0) throw new ErrorDeConfiguracion("Los días de cobro no pueden ser negativos.");
  const tasaInformada = merc.tasaAnual !== undefined;
  let plazo: Resultado["plazo"] = "considerado";
  let factor = D(1);
  if (diasCobro === undefined && !tasaInformada) {
    plazo = "no_considerado";
  } else if (diasCobro === undefined) {
    plazo = "pendiente";
    pendientes.push({ id: "plazo-cobro", concepto: "Plazo de cobro", motivo: "Faltan los días de cobro" });
  } else if (!tasaInformada) {
    if (diasCobro > 0) {
      plazo = "pendiente";
      pendientes.push({ id: "plazo-cobro", concepto: "Plazo de cobro", motivo: "Falta la tasa anual para descontar el plazo" });
    }
  } else {
    factor = D(1).plus(D(merc.tasaAnual as Numero).div(100).mul(diasCobro).div(365));
  }
  const actualizado = resultadoComercial.div(factor);
  const costoFinanciero = resultadoComercial.minus(actualizado);
  const tEntregadas = entregado.div(1000);

  const totales = (a: Moneda): TotalesEnMoneda => {
    const c = (d: D) => rI(convertir(d, moneda, a, tc));
    const rc = c(resultadoComercial);
    return {
      valorBruto: c(valorBruto).toNumber(),
      bonificaciones: c(acumulado.bonificacion).toNumber(),
      rebajas: c(acumulado.rebaja).toNumber(),
      valorAjustado: c(valorAjustado).toNumber(),
      cargos: c(acumulado.cargo).toNumber(),
      creditos: c(acumulado.credito).toNumber(),
      resultadoComercial: rc.toNumber(),
      impuestos: c(acumulado.impuesto).toNumber(),
      resultadoDespuesDeImpuestos: c(despuesImpuestos).toNumber(),
      retenciones: c(acumulado.retencion).toNumber(),
      importeACobrar: c(aCobrar).toNumber(),
      netoPorTonEntregada: rI(convertir(resultadoComercial, moneda, a, tc).div(entregado.div(1000))).toNumber(),
      netoPorQqEntregado: rI(convertir(resultadoComercial, moneda, a, tc).div(entregado.div(100))).toNumber(),
      costoFinanciero: c(costoFinanciero).toNumber(),
      netoActualizado: c(actualizado).toNumber(),
      netoActualizadoPorTon: rI(convertir(actualizado, moneda, a, tc).div(tEntregadas)).toNumber(),
    };
  };

  // Brecha contra el precio de referencia, por tonelada entregada.
  let referencia: Resultado["referencia"];
  if (merc.precioReferencia) {
    const ref = merc.precioReferencia;
    const refKg = convertir(ref.valor, ref.moneda, moneda, tc).div(KG_POR[ref.unidad]);
    const liquidable = kg.liquidable as D;
    const total = refKg.mul(entregado).minus(actualizado);
    const mermas = refKg.mul(entregado.minus(liquidable));
    const gastos = valorBruto.minus(resultadoComercial);
    const plazo = costoFinanciero;
    const precio = total.minus(mermas).minus(gastos).minus(plazo);
    const brecha = (a: Moneda): BrechaReferencia => {
      const pt = (d: D) => rI(convertir(d, moneda, a, tc).div(tEntregadas)).toNumber();
      return {
        referenciaPorTon: rI(convertir(refKg.mul(1000), moneda, a, tc)).toNumber(),
        precio: pt(precio),
        mermas: pt(mermas),
        gastos: pt(gastos),
        plazo: pt(plazo),
        total: pt(total),
      };
    };
    referencia = { ARS: brecha("ARS"), USD: brecha("USD") };
  }

  const kgSalida = Object.fromEntries(
    (Object.keys(NOMBRE_BASE_KG) as BaseKg[]).map((b) => [b, rK(kg[b] as D).toNumber()]),
  ) as Record<BaseKg, number>;

  return {
    condicionId: cond.id,
    nombre: cond.nombre,
    monedaCalculo: moneda,
    kg: kgSalida,
    lineas,
    ARS: totales("ARS"),
    USD: totales("USD"),
    completo: pendientes.length === 0,
    pendientes,
    tipoCambio: { arsPorUsd: tc.toNumber(), fecha: merc.tipoCambio.fecha },
    diasCobro: diasCobro ?? null,
    plazo,
    referencia,
  };
}
