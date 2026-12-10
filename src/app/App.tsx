import { useEffect, useMemo, useState } from "react";
import { CATAC_VIGENTE, comparar, convertir, PIZARRA_ROSARIO, tarifaCatac, validarCondicion } from "../engine";
import { Cascada } from "./Cascada";
import { colorDe, motivosProvisorio, Tablero } from "./Tablero";
import type { DatoReferencia } from "./Tablero";
import type { BaseKg, Condicion, LineaResultado, Moneda, Resultado, UnidadCargo, UnidadPeso } from "../engine";
import {
  aCondicion,
  aMercaderia,
  ejemplo,
  CULTIVOS,
  estadoVacio,
  etiquetaCatac,
  HUMEDAD_POR_CULTIVO,
  gastoAtajo,
  ID_MERMA_COMUN,
  normalizar,
  faltanteDe,
  num,
  operadorVacio,
  resumenGasto,
  supuestosDeSimulacion,
  usaContratos,
  reglaMermaComun,
  tablaDe,
} from "./modelo";
import type { Atajo, Clase, EfectoUI, Estado, GastoUI, MercaderiaUI, OperadorUI } from "./modelo";

const CLAVE = "comparador-granos-v1";

/** Humedad de la condición Cámara (normas de calidad): soja 13,5 %, maíz 14,5 %. Editable. */
const HUMEDAD_CAMARA: Record<string, string> = Object.fromEntries(Object.entries(HUMEDAD_POR_CULTIVO).map(([c, v]) => [c, v.camara]));

function cargarGuardado(): Estado | null {
  try {
    const t = localStorage.getItem(CLAVE);
    return t ? normalizar(JSON.parse(t) as Estado) : null;
  } catch {
    return null;
  }
}

function guardar(e: Estado) {
  try {
    localStorage.setItem(CLAVE, JSON.stringify(e));
  } catch {
    // Sin almacenamiento disponible: la app funciona igual, sin recordar los datos.
  }
}

const fmt = (n: number, dec = 2) =>
  new Intl.NumberFormat("es-AR", { minimumFractionDigits: dec, maximumFractionDigits: dec }).format(n);
const simbolo = (m: Moneda) => (m === "USD" ? "USD" : "$");

const UNIDADES: { v: UnidadCargo; t: string }[] = [
  { v: "por_t", t: "por tonelada" },
  { v: "por_qq", t: "por quintal" },
  { v: "por_kg", t: "por kg" },
  { v: "fijo_operacion", t: "fijo por operación" },
  { v: "por_camion", t: "por camión" },
  { v: "por_contrato", t: "por contrato" },
  { v: "por_km", t: "por km" },
  { v: "por_t_km", t: "por t·km" },
  { v: "por_t_dia", t: "por t·día" },
  { v: "por_t_mes", t: "por t·mes" },
];
const POR_PESO: UnidadCargo[] = ["por_t", "por_qq", "por_kg", "por_t_km", "por_t_dia", "por_t_mes"];
const POR_TIEMPO: UnidadCargo[] = ["por_t_dia", "por_t_mes"];
const BASES_KG: { v: BaseKg; t: string }[] = [
  { v: "recepcion_neto", t: "kilos recibidos" },
  { v: "entregado", t: "kilos entregados" },
  { v: "liquidable", t: "kilos liquidables" },
];
const CLASES: { v: Clase; t: string }[] = [
  { v: "monto", t: "Importe" },
  { v: "porcentaje", t: "% sobre el valor" },
  { v: "secada", t: "Secada" },
  { v: "merma", t: "Merma de kilos" },
];
const ATAJOS: { a: Atajo; t: string }[] = [
  { a: "comision", t: "Comisión" },
  { a: "paritaria", t: "Paritaria" },
  { a: "secada", t: "Secada" },
  { a: "flete_corto", t: "Flete corto" },
  { a: "flete", t: "Flete" },
  { a: "contraflete", t: "Contraflete" },
  { a: "por_camion", t: "Análisis por camión" },
  { a: "sellado", t: "Sellado" },
  { a: "otro", t: "Otro" },
];
const fechaCorta = (iso: string) => iso.split("-").reverse().join("/");
const EFECTOS: { v: EfectoUI; t: string }[] = [
  { v: "cargo", t: "Te cobra" },
  { v: "credito", t: "Te paga (crédito)" },
  { v: "rebaja", t: "Rebaja por calidad" },
  { v: "bonificacion", t: "Bonificación por calidad" },
];

/** Lo que cada operador te cobra, sin la merma común: gastos − créditos + rebajas − bonificaciones + mermas propias. */
function teCobra(r: Resultado, a: Moneda): number {
  let total = 0;
  for (const l of r.lineas) {
    if (l.id === ID_MERMA_COMUN) continue;
    if (l.kg !== undefined) total += l.equivalenteMonetario ?? 0;
    else if (l.importe !== null) {
      if (l.efecto === "cargo" || l.efecto === "rebaja" || l.efecto === "impuesto") total += l.importe;
      if (l.efecto === "credito" || l.efecto === "bonificacion") total -= l.importe;
    }
  }
  return convertir(total, r.monedaCalculo, a, r.tipoCambio.arsPorUsd).toDecimalPlaces(2).toNumber();
}

function importeLinea(l: LineaResultado, r: Resultado, a: Moneda): string {
  if (l.estado === "no_aplica") return "No aplica";
  if (l.estado === "pendiente" || (l.importe === null && l.kg === undefined)) return "A confirmar";
  const monto = l.kg !== undefined ? (l.equivalenteMonetario ?? 0) : (l.importe ?? 0);
  const enVista = convertir(monto, r.monedaCalculo, a, r.tipoCambio.arsPorUsd).toNumber();
  const signo = l.efecto === "credito" || l.efecto === "bonificacion" ? "+" : "−";
  const kg = l.kg !== undefined ? `${fmt(l.kg, 0)} kg · ` : "";
  return `${kg}${signo} ${simbolo(a)} ${fmt(enVista)}`;
}

export function App() {
  const [estado, setEstado] = useState<Estado>(() => cargarGuardado() ?? ejemplo());
  const [abiertos, setAbiertos] = useState<Set<string>>(() => new Set());
  const alternarGasto = (id: string, abierto: boolean) =>
    setAbiertos((a) => {
      const n = new Set(a);
      if (abierto) n.add(id);
      else n.delete(id);
      return n;
    });
  useEffect(() => guardar(estado), [estado]);

  const setMerc = (p: Partial<MercaderiaUI>) => setEstado((e) => ({ ...e, mercaderia: { ...e.mercaderia, ...p } }));
  const setOp = (id: string, p: Partial<OperadorUI>) =>
    setEstado((e) => ({ ...e, operadores: e.operadores.map((o) => (o.id === id ? { ...o, ...p } : o)) }));
  const setGasto = (opId: string, gId: string, p: Partial<GastoUI>) =>
    setEstado((e) => ({
      ...e,
      operadores: e.operadores.map((o) =>
        o.id === opId ? { ...o, gastos: o.gastos.map((g) => (g.id === gId ? { ...g, ...p } : g)) } : o,
      ),
    }));

  const calculo = useMemo(() => {
    const m = aMercaderia(estado.mercaderia);
    if ("faltan" in m) return { aviso: `Completá en la mercadería: ${m.faltan.join(" y ")}.` } as const;
    const comun = reglaMermaComun(estado.mercaderia);
    const conds: Condicion[] = [];
    const avisos: string[] = [];
    const noEvaluados: string[] = [];
    for (const op of estado.operadores) {
      const c = aCondicion(op, comun);
      if ("falta" in c) {
        avisos.push(`${op.nombre || "Un operador"}: falta el precio, no se pudo evaluar.`);
        noEvaluados.push(op.nombre || "Un operador");
        continue;
      }
      try {
        validarCondicion(c);
        conds.push(c);
      } catch (err) {
        avisos.push(`${op.nombre}: ${(err as Error).message} No se pudo evaluar.`);
        noEvaluados.push(op.nombre);
      }
    }
    if (conds.length === 0) return { aviso: avisos[0] ?? "Cargá al menos un operador con precio." } as const;
    return { comp: comparar(m.mercaderia, conds, estado.monedaVista), avisos, noEvaluados, kgEntregados: num(estado.mercaderia.kgEntregados)!, mercaderia: m.mercaderia, conds };
  }, [estado]);

  const referencias = useMemo(() => datosDeReferencia(estado), [estado]);

  const mon = estado.monedaVista;
  const m = estado.mercaderia;

  return (
    <div className="pagina">
      <header className="encabezado">
        <div>
          <h1>Comparador de condiciones comerciales</h1>
          <p className="sub">Versión de prueba. Los datos quedan solo en este navegador.</p>
        </div>
        <div className="acciones">
          <button className="sec" onClick={() => setEstado(ejemplo())}>Cargar ejemplo</button>
          <button className="sec" onClick={() => setEstado(estadoVacio())}>Empezar de cero</button>
        </div>
      </header>

      <div className="columnas">
        <main className="carga">
          <section className="tarjeta">
            <h2>Mercadería</h2>
            <p className="ayuda">La misma para todos los operadores.</p>
            <div className="grilla">
              <Campo etiqueta="Cultivo">
                <select value={m.cultivo} onChange={(e) => {
                  const c = e.target.value;
                  const h = HUMEDAD_CAMARA[c];
                  const modo = tablaDe(c) ? "tabla_cac" : m.mermaModo === "tabla_cac" ? "formula" : m.mermaModo;
                  const pizAnterior = PIZARRA_ROSARIO.precios[m.cultivo];
                  const pizNueva = PIZARRA_ROSARIO.precios[c];
                  const usabaPizarra = pizAnterior !== undefined && m.refValor === String(pizAnterior);
                  setMerc({
                    cultivo: c,
                    mermaModo: modo,
                    ...(h ? { humedadFinal: h } : {}),
                    ...(usabaPizarra ? { refValor: pizNueva !== undefined ? String(pizNueva) : "" } : {}),
                  });
                }}>
                  {CULTIVOS.map((c) => <option key={c}>{c}</option>)}
                </select>
              </Campo>
              <Campo etiqueta="Kilos entregados"><Num valor={m.kgEntregados} cambia={(v) => setMerc({ kgEntregados: v })} /></Campo>
              <Campo etiqueta="Kilos recibidos (opcional)"><Num valor={m.kgRecepcionNeto} placeholder="iguales a los entregados" cambia={(v) => setMerc({ kgRecepcionNeto: v })} /></Campo>
              {usaContratos(estado) && (
                <Campo etiqueta="Contratos"><Num valor={m.contratos} placeholder="1" cambia={(v) => setMerc({ contratos: v })} /></Campo>
              )}
              <Campo etiqueta="Humedad (%)"><Num valor={m.humedadDestino} cambia={(v) => setMerc({ humedadDestino: v })} /></Campo>
              <Campo etiqueta="Camiones"><Num valor={m.camiones} placeholder="1 cada 30 t" cambia={(v) => setMerc({ camiones: v })} /></Campo>
              <Campo etiqueta="Tipo de cambio ($ por USD)"><Num valor={m.tc} cambia={(v) => setMerc({ tc: v })} /></Campo>
              <Campo etiqueta="Fecha del tipo de cambio">
                <input type="date" value={m.fecha} onChange={(e) => setMerc({ fecha: e.target.value })} />
              </Campo>
              <Campo etiqueta="Pizarra de referencia (opcional)" ancho>
                <div className="combo">
                  <Num valor={m.refValor} cambia={(v) => setMerc({ refValor: v })} />
                  <select value={m.refMoneda} onChange={(e) => setMerc({ refMoneda: e.target.value as Moneda })}>
                    <option value="ARS">$</option>
                    <option value="USD">USD</option>
                  </select>
                  <select value={m.refUnidad} onChange={(e) => setMerc({ refUnidad: e.target.value as UnidadPeso })}>
                    <option value="t">/ t</option>
                    <option value="qq">/ qq</option>
                  </select>
                </div>
              </Campo>
              {PIZARRA_ROSARIO.precios[m.cultivo] !== undefined && (
                <div className="campo">
                  <span>&nbsp;</span>
                  <button className="sec" onClick={() => setMerc({ refValor: String(PIZARRA_ROSARIO.precios[m.cultivo]), refMoneda: "ARS", refUnidad: "t" })}>
                    Usar pizarra Rosario {fechaCorta(PIZARRA_ROSARIO.fecha)}: $ {fmt(PIZARRA_ROSARIO.precios[m.cultivo]!, 0)}
                  </button>
                </div>
              )}
              <Campo etiqueta="Tasa anual para el plazo (%)"><Num valor={m.tasaAnual} placeholder="sin tasa: no se analiza el plazo" cambia={(v) => setMerc({ tasaAnual: v })} /></Campo>
            </div>
            <div className="bloque">
              <h3>Merma por humedad común</h3>
              <p className="ayuda">Se aplica igual a todos. Por eso no cuenta en lo que te cobra cada uno.</p>
              <div className="grilla">
                <Campo etiqueta="Cómo se calcula">
                  <select value={m.mermaModo} onChange={(e) => setMerc({ mermaModo: e.target.value as MercaderiaUI["mermaModo"] })}>
                    {tablaDe(m.cultivo) && <option value="tabla_cac">Tabla oficial de merma ({m.cultivo})</option>}
                    <option value="formula">Fórmula (secado a condición Cámara)</option>
                    <option value="porcentaje">Porcentaje fijo</option>
                    <option value="ninguna">Sin merma común</option>
                  </select>
                </Campo>
                {m.mermaModo === "formula" && (
                  <>
                    <Campo etiqueta="Humedad condición Cámara (%)"><Num valor={m.humedadFinal} cambia={(v) => setMerc({ humedadFinal: v })} /></Campo>
                    <Campo etiqueta="Manipuleo (%)"><Num valor={m.manipuleo} cambia={(v) => setMerc({ manipuleo: v })} /></Campo>
                  </>
                )}
                {m.mermaModo === "porcentaje" && (
                  <Campo etiqueta="Merma (%)"><Num valor={m.mermaPct} cambia={(v) => setMerc({ mermaPct: v })} /></Campo>
                )}
              </div>
              <p className="ayuda">
                {m.mermaModo === "tabla_cac" && tablaDe(m.cultivo)
                  ? `${tablaDe(m.cultivo)!.fuente}: sin merma hasta ${String(tablaDe(m.cultivo)!.humedadBase).replace(".", ",")} %, más ${String(tablaDe(m.cultivo)!.manipuleo).replace(".", ",")} % de manipuleo cuando corresponde. Hasta 25 % de humedad.`
                  : "Humedad según norma de calidad: soja 13,5 %, maíz 14,5 %, trigo 14 %, girasol 11 %. Hay tablas oficiales para soja, maíz y trigo."}
              </p>
            </div>
          </section>

          {estado.operadores.map((op) => (
            <section className="tarjeta" key={op.id}>
              <div className="fila-titulo">
                <input className="nombre" value={op.nombre} onChange={(e) => setOp(op.id, { nombre: e.target.value })} aria-label="Nombre del operador" />
                <button className="peligro" onClick={() => setEstado((e) => ({ ...e, operadores: e.operadores.filter((o) => o.id !== op.id) }))}>Quitar</button>
              </div>
              <div className="grilla">
                <Campo etiqueta="Precio" ancho>
                  <div className="combo">
                    <Num valor={op.precio} cambia={(v) => setOp(op.id, { precio: v })} />
                    <select value={op.moneda} onChange={(e) => setOp(op.id, { moneda: e.target.value as Moneda })}>
                      <option value="USD">USD</option>
                      <option value="ARS">$</option>
                    </select>
                    <select value={op.unidad} onChange={(e) => setOp(op.id, { unidad: e.target.value as UnidadPeso })}>
                      <option value="t">/ t</option>
                      <option value="qq">/ qq</option>
                      <option value="kg">/ kg</option>
                    </select>
                  </div>
                </Campo>
                <Campo etiqueta="Distancia (km)"><Num valor={op.distanciaKm} cambia={(v) => setOp(op.id, { distanciaKm: v })} /></Campo>
                <Campo etiqueta="Días de cobro"><Num valor={op.diasCobro} placeholder="sin informar" cambia={(v) => setOp(op.id, { diasCobro: v })} /></Campo>
                <Campo etiqueta="Días de almacenaje"><Num valor={op.diasAlmacenaje} cambia={(v) => setOp(op.id, { diasAlmacenaje: v })} /></Campo>
              </div>

              <h3>Gastos y condiciones</h3>
              {op.gastos.length === 0 && <p className="ayuda">Sin gastos cargados.</p>}
              {op.gastos.map((g) => (
                <FilaGasto
                  key={g.id}
                  g={g}
                  kmOperador={op.distanciaKm}
                  abierto={abiertos.has(g.id)}
                  alternar={(a) => alternarGasto(g.id, a)}
                  cambia={(p) => setGasto(op.id, g.id, p)}
                  quitar={() => setOp(op.id, { gastos: op.gastos.filter((x) => x.id !== g.id) })}
                />
              ))}
              <div className="atajos">
                <span>Agregar:</span>
                {ATAJOS.map((x) => (
                  <button key={x.a} className="sec chico" onClick={() => {
                    const nuevo = gastoAtajo(x.a, m.humedadFinal);
                    setOp(op.id, { gastos: [...op.gastos, nuevo] });
                    alternarGasto(nuevo.id, true);
                  }}>
                    + {x.t}
                  </button>
                ))}
              </div>
            </section>
          ))}
          <button className="principal" onClick={() => setEstado((e) => ({ ...e, operadores: [...e.operadores, operadorVacio(e.operadores.length + 1)] }))}>
            + Agregar operador
          </button>
        </main>

        <aside className="resultado">
          <section className="tarjeta pegajosa">
            <div className="fila-titulo">
              <h2>Resultado</h2>
              <div className="conmutador" role="group" aria-label="Moneda">
                {(["USD", "ARS"] as Moneda[]).map((x) => (
                  <button key={x} className={mon === x ? "activo" : ""} onClick={() => setEstado((e) => ({ ...e, monedaVista: x }))}>
                    {x === "USD" ? "USD" : "Pesos"}
                  </button>
                ))}
              </div>
            </div>

            {"aviso" in calculo ? (
              <p className="aviso">{calculo.aviso}</p>
            ) : (
              <>
                <Tablero
                  comp={calculo.comp}
                  mercaderia={calculo.mercaderia}
                  condiciones={calculo.conds}
                  ordenIds={estado.operadores.map((o) => o.id)}
                  mon={mon}
                  humedad={num(m.humedadDestino)}
                  rango={(HUMEDAD_POR_CULTIVO[m.cultivo] ?? HUMEDAD_POR_CULTIVO.soja!).rango}
                  cambiarHumedad={(h) => setMerc({ humedadDestino: h })}
                  noEvaluados={calculo.noEvaluados}
                  referencias={referencias}
                />
                <Resultados
                  comp={calculo.comp}
                  avisos={calculo.avisos}
                  mon={mon}
                  kgEntregados={calculo.kgEntregados}
                  ordenIds={estado.operadores.map((o) => o.id)}
                  definitivo={motivosProvisorio(calculo.comp, calculo.noEvaluados).length === 0 && calculo.comp.mejorId !== null}
                />
              </>
            )}
          </section>
        </aside>
      </div>
    </div>
  );
}

function Resultados({ comp, avisos, mon, kgEntregados, ordenIds, definitivo }: {
  comp: ReturnType<typeof comparar>;
  avisos: string[];
  mon: Moneda;
  kgEntregados: number;
  ordenIds: string[];
  definitivo: boolean;
}) {
  const punto = (id: string) => <i className="punto" style={{ background: colorDe(ordenIds, id) }} />;
  const t = kgEntregados / 1000;
  const conRef = comp.resultados.some((r) => r.referencia);
  return (
    <>
      {avisos.map((a) => <p className="aviso" key={a}>{a}</p>)}

      <div className="tabla-scroll">
        <table>
          <thead>
            <tr>
              <th>Operador</th>
              <th className="num">Te cobra por t</th>
              <th className="num">Neto por t entregada</th>
              {conRef && <th className="num">Debajo de pizarra por t</th>}
              <th className="num">Diferencia por t</th>
            </tr>
          </thead>
          <tbody>
            {comp.resultados.map((r) => (
              <tr key={r.condicionId} className={definitivo && r.condicionId === comp.mejorId ? "mejor" : ""}>
                <td>
                  {punto(r.condicionId)}{r.nombre}
                  {!definitivo && r.posicion === 1 && <span className="etiqueta">Provisorio</span>}
                  {!r.completo && <span className="etiqueta">Incompleto</span>}
                </td>
                <td className="num">{fmt(teCobra(r, mon) / t)}</td>
                <td className="num fuerte">{fmt(r[mon].netoActualizadoPorTon)}</td>
                {conRef && <td className="num">{r.referencia ? fmt(r.referencia[mon].total) : ""}</td>}
                <td className="num">{r.posicion === 1 ? "—" : fmt(r.diferenciaPorTonVsMejor)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="ayuda">Valores en {mon === "USD" ? "dólares" : "pesos"}. "Te cobra" suma gastos, secada y mermas propias de cada operador, sin la merma común. El neto descuenta el plazo de cobro si cargaste una tasa.</p>

      {conRef && (
        <>
          <h3>Dónde se va la diferencia con la pizarra</h3>
          <Cascada resultados={comp.resultados.filter((r) => r.referencia)} mon={mon} color={(id) => colorDe(ordenIds, id)} />
          <div className="tabla-scroll">
            <table>
              <thead>
                <tr>
                  <th>Por tonelada entregada</th>
                  <th className="num">Precio</th>
                  <th className="num">Mermas</th>
                  <th className="num">Gastos</th>
                  <th className="num">Plazo</th>
                  <th className="num">Total</th>
                </tr>
              </thead>
              <tbody>
                {comp.resultados.filter((r) => r.referencia).map((r) => {
                  const b = r.referencia![mon];
                  return (
                    <tr key={r.condicionId}>
                      <td>{punto(r.condicionId)}{r.nombre}</td>
                      <td className="num">{fmt(b.precio)}</td>
                      <td className="num">{fmt(b.mermas)}</td>
                      <td className="num">{fmt(b.gastos)}</td>
                      <td className="num">{fmt(b.plazo)}</td>
                      <td className="num fuerte">{fmt(b.total)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p className="ayuda">
            Pizarra {simbolo(mon)} {fmt(comp.resultados[0]!.referencia![mon].referenciaPorTon)} por t. Precio: lo que paga por debajo de la pizarra.
            Mermas: kilos que no te pagan, a valor pizarra (incluye la merma común). Gastos: comisiones, secada, flete y demás. Plazo: costo de cobrar después.
          </p>
        </>
      )}

      <h3>Qué te cobra cada uno</h3>
      {comp.resultados.map((r) => (
        <details key={r.condicionId} className="detalle">
          <summary>
            <span>{punto(r.condicionId)}{r.nombre}</span>
            <span className="num">{simbolo(mon)} {fmt(teCobra(r, mon))}</span>
          </summary>
          <ul>
            <li className="linea base">
              <span>Valor bruto ({fmt(r.kg.liquidable, 0)} kg liquidables)</span>
              <span className="num">{simbolo(mon)} {fmt(r[mon].valorBruto)}</span>
            </li>
            {r.lineas.map((l) => (
              <li key={l.id} className={`linea ${l.id === ID_MERMA_COMUN ? "comun" : ""} ${l.estado === "no_aplica" ? "na" : l.estado === "pendiente" || (l.importe === null && l.kg === undefined) ? "pend" : ""}`}>
                <div>
                  <span>{l.concepto}</span>
                  <small>{l.detalle.replace(/(\d)\.(\d)/g, "$1,$2")}</small>
                </div>
                <span className="num">{importeLinea(l, r, mon)}</span>
              </li>
            ))}
            <li className="linea total">
              <span>Neto</span>
              <span className="num">{simbolo(mon)} {fmt(r[mon].resultadoComercial)}</span>
            </li>
            {r[mon].costoFinanciero > 0 && (
              <>
                <li className="linea">
                  <span>Costo de cobrar a {r.diasCobro} días</span>
                  <span className="num">− {simbolo(mon)} {fmt(r[mon].costoFinanciero)}</span>
                </li>
                <li className="linea total">
                  <span>Neto actualizado</span>
                  <span className="num">{simbolo(mon)} {fmt(r[mon].netoActualizado)}</span>
                </li>
              </>
            )}
          </ul>
          {r.pendientes.length > 0 && (
            <p className="aviso">Falta confirmar: {r.pendientes.map((p) => `${p.concepto} (${p.motivo.toLowerCase()})`).join("; ")}.</p>
          )}
        </details>
      ))}
    </>
  );
}

function FilaGasto({ g, kmOperador, abierto, alternar, cambia, quitar }: {
  g: GastoUI;
  kmOperador: string;
  abierto: boolean;
  alternar: (abierto: boolean) => void;
  cambia: (p: Partial<GastoUI>) => void;
  quitar: () => void;
}) {
  const kmFlete = num(g.km) ?? num(kmOperador);
  const ajuste = num(g.ajusteCatac);
  const tarifa = g.clase === "flete_catac" && !g.tarifaPropia && kmFlete !== undefined && ajuste !== undefined ? tarifaCatac(kmFlete, ajuste) : undefined;
  const ajusteFijo = ["0", "-10", "-15"].includes(g.ajusteCatac);
  const faltante = faltanteDe(g, num(kmOperador));
  const pendiente = !g.noAplica && (g.pendiente || faltante !== undefined);
  return (
    <details
      className={`gasto ${g.noAplica ? "na" : pendiente ? "pend" : ""}`}
      open={abierto}
      onToggle={(e) => {
        const o = (e.currentTarget as HTMLDetailsElement).open;
        if (o !== abierto) alternar(o);
      }}
    >
      <summary className="resumen-gasto">
        <span className="nombre-gasto">{g.concepto.trim() || "Concepto sin nombre"}</span>
        <span className="detalle-gasto">{resumenGasto(g, num(kmOperador))}</span>
        {g.noAplica ? <span className="etiqueta gris">No aplica</span> : pendiente ? <span className="etiqueta">A confirmar</span> : null}
      </summary>
      <div className="grilla">
        <Campo etiqueta="Concepto">
          <input value={g.concepto} placeholder="Ej.: comisión, flete, paritaria" onChange={(e) => cambia({ concepto: e.target.value })} />
        </Campo>
        {g.clase !== "flete_catac" && (
          <Campo etiqueta="Tipo">
            <select value={g.clase} onChange={(e) => cambia({ clase: e.target.value as Clase })}>
              {CLASES.map((c) => <option key={c.v} value={c.v}>{c.t}</option>)}
            </select>
          </Campo>
        )}
        {(g.clase === "monto" || g.clase === "porcentaje") && (
          <Campo etiqueta="Efecto">
            <select value={g.efecto} onChange={(e) => cambia({ efecto: e.target.value as EfectoUI })}>
              {EFECTOS.map((x) => <option key={x.v} value={x.v}>{x.t}</option>)}
            </select>
          </Campo>
        )}

        {g.clase === "porcentaje" && (
          <>
            <Campo etiqueta="Porcentaje (%)"><Num valor={g.valor} cambia={(v) => cambia({ valor: v })} /></Campo>
            <Campo etiqueta="Sobre">
              <select value={g.sobreValor} onChange={(e) => cambia({ sobreValor: e.target.value as GastoUI["sobreValor"] })}>
                <option value="valor_bruto">valor bruto</option>
                <option value="valor_ajustado">valor con bonificaciones y rebajas</option>
              </select>
            </Campo>
          </>
        )}

        {g.clase === "monto" && (
          <>
            <Campo etiqueta="Importe" ancho>
              <div className="combo">
                <Num valor={g.valor} cambia={(v) => cambia({ valor: v })} />
                <select value={g.moneda} onChange={(e) => cambia({ moneda: e.target.value as Moneda })}>
                  <option value="USD">USD</option>
                  <option value="ARS">$</option>
                </select>
              </div>
            </Campo>
            <Campo etiqueta="Unidad">
              <select value={g.unidad} onChange={(e) => cambia({ unidad: e.target.value as UnidadCargo })}>
                {UNIDADES.map((u) => <option key={u.v} value={u.v}>{u.t}</option>)}
              </select>
            </Campo>
            {POR_PESO.includes(g.unidad) && (
              <Campo etiqueta="Sobre">
                <select value={g.sobreKg} onChange={(e) => cambia({ sobreKg: e.target.value as BaseKg })}>
                  {BASES_KG.map((b) => <option key={b.v} value={b.v}>{b.t}</option>)}
                </select>
              </Campo>
            )}
            {POR_TIEMPO.includes(g.unidad) && (
              <Campo etiqueta="Días libres"><Num valor={g.diasLibres} cambia={(v) => cambia({ diasLibres: v })} /></Campo>
            )}
          </>
        )}

        {g.clase === "secada" && (
          <>
            <Campo etiqueta="Tarifa por t y punto" ancho>
              <div className="combo">
                <Num valor={g.valor} cambia={(v) => cambia({ valor: v })} />
                <select value={g.moneda} onChange={(e) => cambia({ moneda: e.target.value as Moneda })}>
                  <option value="USD">USD</option>
                  <option value="ARS">$</option>
                </select>
              </div>
            </Campo>
            <Campo etiqueta="Humedad base (%)"><Num valor={g.humedadBase} cambia={(v) => cambia({ humedadBase: v })} /></Campo>
            <Campo etiqueta="Puntos libres"><Num valor={g.puntosLibres} cambia={(v) => cambia({ puntosLibres: v })} /></Campo>
            <Campo etiqueta="Al superar los libres cobra">
              <select value={g.modoSecada} onChange={(e) => cambia({ modoSecada: e.target.value as GastoUI["modoSecada"] })}>
                <option value="excedente">solo el excedente</option>
                <option value="todos_al_superar">todos los puntos</option>
              </select>
            </Campo>
          </>
        )}

        {g.clase === "flete_catac" && (
          <>
            <Campo etiqueta="Tarifa">
              <select
                value={g.tarifaPropia ? "propia" : ajusteFijo ? g.ajusteCatac : "otro"}
                onChange={(e) => {
                  const v = e.target.value;
                  if (v === "propia") cambia({ tarifaPropia: true, moneda: "ARS" });
                  else cambia({ tarifaPropia: false, ajusteCatac: v === "otro" ? "-5" : v });
                }}
              >
                <option value="0">CATAC llena</option>
                <option value="-10">CATAC −10 %</option>
                <option value="-15">CATAC −15 %</option>
                <option value="otro">CATAC otro %</option>
                <option value="propia">Tarifa propia por t</option>
              </select>
            </Campo>
            {g.tarifaPropia ? (
              <Campo etiqueta="Tarifa por t" ancho>
                <div className="combo">
                  <Num valor={g.valor} cambia={(v) => cambia({ valor: v })} />
                  <select value={g.moneda} onChange={(e) => cambia({ moneda: e.target.value as Moneda })}>
                    <option value="ARS">$</option>
                    <option value="USD">USD</option>
                  </select>
                </div>
              </Campo>
            ) : (
              <Campo etiqueta="Km">
                <input inputMode="decimal" value={g.km} placeholder={kmOperador ? `${kmOperador} (del operador)` : ""} onChange={(e) => cambia({ km: e.target.value })} />
              </Campo>
            )}
            {!g.tarifaPropia && !ajusteFijo && (
              <Campo etiqueta="Ajuste sobre CATAC (%)"><Num valor={g.ajusteCatac} cambia={(v) => cambia({ ajusteCatac: v })} /></Campo>
            )}
            <Campo etiqueta="Efecto">
              <select value={g.efecto === "credito" ? "credito" : "cargo"} onChange={(e) => cambia({ efecto: e.target.value as EfectoUI })}>
                <option value="cargo">Te cobra</option>
                <option value="credito">Te paga (crédito)</option>
              </select>
            </Campo>
            <p className="ayuda tarifa">
              {g.tarifaPropia
                ? "Tarifa negociada, por tonelada entregada."
                : tarifa !== undefined && ajuste !== undefined
                ? `${etiquetaCatac(ajuste)}: $ ${fmt(tarifa)} por t (${CATAC_VIGENTE.nombre}).`
                : kmFlete === undefined
                  ? "Cargá los km acá o en la distancia del operador."
                  : ajuste === undefined
                    ? "Cargá el ajuste sobre CATAC en %."
                    : "Distancia fuera de la tabla CATAC (1 a 1.500 km)."}
            </p>
          </>
        )}

        {g.clase === "merma" && (
          <>
            <Campo etiqueta="Merma (%)"><Num valor={g.valor} cambia={(v) => cambia({ valor: v })} /></Campo>
            <Campo etiqueta="Tipo de merma">
              <select value={g.etapaMerma} onChange={(e) => cambia({ etapaMerma: e.target.value as GastoUI["etapaMerma"] })}>
                <option value="limpieza">Limpieza (antes del secado)</option>
                <option value="otras">Manipuleo u otra</option>
                <option value="volatil">Volátil (va al final)</option>
              </select>
            </Campo>
          </>
        )}
      </div>
      {!g.noAplica && (g.pendiente || faltante) && (
        <p className="aviso">{g.pendiente ? "Marcado a confirmar: no se cuenta como cero." : `${faltante}: queda a confirmar, no se cuenta como cero.`}</p>
      )}
      <div className="pie-gasto">
        <label className="check">
          Estado
          <select
            value={g.noAplica ? "na" : g.pendiente ? "pend" : "ok"}
            onChange={(e) => cambia({ pendiente: e.target.value === "pend", noAplica: e.target.value === "na" })}
          >
            <option value="ok">Cargado</option>
            <option value="pend">A confirmar</option>
            <option value="na">No aplica</option>
          </select>
        </label>
        <button className="enlace" onClick={quitar}>Quitar</button>
      </div>
    </details>
  );
}

function Campo({ etiqueta, ancho, children }: { etiqueta: string; ancho?: boolean; children: React.ReactNode }) {
  return (
    <label className={ancho ? "campo ancho" : "campo"}>
      <span>{etiqueta}</span>
      {children}
    </label>
  );
}

function Num({ valor, cambia, placeholder }: { valor: string; cambia: (v: string) => void; placeholder?: string }) {
  const invalido = valor.trim() !== "" && num(valor) === undefined;
  return <input inputMode="decimal" value={valor} placeholder={placeholder} aria-invalid={invalido} onChange={(e) => cambia(e.target.value)} />;
}

/** Datos de referencia usados en el cálculo, con fecha, fuente y si se cargaron a mano. */
function datosDeReferencia(e: Estado): DatoReferencia[] {
  const m = e.mercaderia;
  const out: DatoReferencia[] = [];
  const preset = PIZARRA_ROSARIO.precios[m.cultivo];
  const ref = num(m.refValor);
  const fechaPiz = fechaCorta(PIZARRA_ROSARIO.fecha);
  if (ref === undefined) {
    out.push({ rotulo: "Pizarra", valor: "Sin pizarra", detalle: "Cargala para ver la brecha y la cascada por operador." });
  } else {
    const esPreset = preset !== undefined && m.refMoneda === "ARS" && m.refUnidad === "t" && ref === preset;
    out.push({
      rotulo: "Pizarra",
      valor: `${m.refMoneda === "USD" ? "USD" : "$"} ${fmt(ref, ref % 1 ? 2 : 0)}/${m.refUnidad} (${m.cultivo})`,
      detalle: esPreset
        ? `Mercado de Rosario, ${PIZARRA_ROSARIO.fuente}, ${fechaPiz}. Fuente: Bolsa de Comercio de Rosario.`
        : `Valor modificado.${preset !== undefined ? ` La pizarra de Rosario del ${fechaPiz} es $ ${fmt(preset, 0)}/t; podés restaurarla con el botón.` : ""}`,
      manual: !esPreset,
    });
  }
  const tc = num(m.tc);
  out.push({
    rotulo: "Tipo de cambio",
    valor: tc !== undefined ? `$ ${fmt(tc)} por USD` : "Sin cargar",
    detalle: `Al ${m.fecha ? fechaCorta(m.fecha) : "—"}. No hay valor precargado: lo cargás vos.`,
    manual: true,
  });
  const usaCatac = e.operadores.some((o) => o.gastos.some((g) => g.clase === "flete_catac" && !g.tarifaPropia && !g.noAplica));
  if (usaCatac) {
    out.push({
      rotulo: "Tarifa CATAC",
      valor: CATAC_VIGENTE.nombre,
      detalle: "Vigente desde abril 2026: cuadro del 31/01/2026 + 14 % comunicado por CATAC. Fuente: CATAC. Los ajustes y las tarifas propias se cargan en cada viaje sin cambiar la tabla.",
    });
  }
  const tabla = tablaDe(m.cultivo);
  out.push({
    rotulo: "Merma por humedad",
    valor:
      m.mermaModo === "tabla_cac" && tabla
        ? "Tabla oficial"
        : m.mermaModo === "formula"
          ? "Fórmula de secado"
          : m.mermaModo === "porcentaje"
            ? "Porcentaje fijo"
            : "Sin merma común",
    detalle:
      m.mermaModo === "tabla_cac" && tabla
        ? `${tabla.fuente}, más ${String(tabla.manipuleo).replace(".", ",")} % de manipuleo.`
        : m.mermaModo === "formula"
          ? "(humedad − condición) / (100 − condición) × 100 + manipuleo. Cargada por vos."
          : "Cargada por vos.",
    manual: !(m.mermaModo === "tabla_cac" && tabla),
  });
  for (const s of supuestosDeSimulacion(e)) out.push({ ...s, supuesto: true });
  const tasa = num(m.tasaAnual);
  out.push({
    rotulo: "Tasa para el plazo",
    valor: tasa !== undefined ? `${fmt(tasa)} % anual` : "Sin tasa",
    detalle: tasa !== undefined ? "Cargada por vos. Interés simple sobre los días de cobro de cada operador." : "El plazo de cobro no se analiza.",
    manual: tasa !== undefined,
  });
  return out;
}
