import { useEffect, useRef, useState } from "react";
import type { Moneda } from "../engine";
import type { ResultadoComparado } from "../engine";

const fmt = (n: number, dec = 2) =>
  new Intl.NumberFormat("es-AR", { minimumFractionDigits: dec, maximumFractionDigits: dec }).format(n);

interface Paso {
  rotulo: string;
  total: boolean;
  desde: number;
  hasta: number;
  valor: number;
  explica: string;
}

/**
 * Cascada de la pizarra al neto por tonelada entregada. Usa solo la descomposición que ya calcula el motor
 * (referencia.precio, mermas, gastos, plazo y total): no recalcula nada.
 */
export function Cascada({ resultados, mon, color }: { resultados: ResultadoComparado[]; mon: Moneda; color: (id: string) => string }) {
  const [elegido, setElegido] = useState<string | null>(null);
  const caja = useRef<HTMLDivElement>(null);
  const [ancho, setAncho] = useState(640);
  useEffect(() => {
    const el = caja.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => setAncho(Math.max(280, Math.round(el.clientWidth))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const r = resultados.find((x) => x.condicionId === elegido) ?? resultados[0];
  if (!r || !r.referencia) return null;
  const b = r.referencia[mon];
  const sim = mon === "USD" ? "USD" : "$";
  const neto = b.referenciaPorTon - b.total;

  const pasos: Paso[] = [];
  let nivel = b.referenciaPorTon;
  pasos.push({ rotulo: "Pizarra", total: true, desde: 0, hasta: nivel, valor: nivel, explica: "Precio de referencia por tonelada" });
  for (const [rotulo, v, explica] of [
    ["Precio", b.precio, "Lo que paga por debajo de la pizarra"],
    ["Mermas", b.mermas, "Kilos que no se pagan, a valor pizarra"],
    ["Gastos", b.gastos, "Comisiones, secada, fletes y demás"],
    ["Plazo", b.plazo, "Costo de cobrar después"],
  ] as const) {
    pasos.push({ rotulo, total: false, desde: nivel, hasta: nivel - v, valor: -v, explica });
    nivel -= v;
  }
  pasos.push({ rotulo: "Neto", total: true, desde: 0, hasta: neto, valor: neto, explica: "Lo que te queda por tonelada entregada" });

  const niveles = pasos.flatMap((p) => (p.total ? [p.hasta] : [p.desde, p.hasta]));
  const lo = Math.min(...niveles), hi = Math.max(...niveles);
  const rango = hi - lo || Math.abs(hi) * 0.1 || 1;
  const paso = escalon(rango / 3);
  const y0 = Math.max(0, Math.floor((lo - rango * 0.35) / paso) * paso);
  const y1 = Math.ceil((hi + rango * 0.12) / paso) * paso;
  const W = ancho, H = 220, m = { t: 22, r: 8, b: 26, l: 48 };
  const Y = (v: number) => H - m.b - ((v - y0) / (y1 - y0)) * (H - m.t - m.b);
  const ancho1 = (W - m.l - m.r) / pasos.length;
  const barra = Math.min(56, ancho1 * 0.62);
  const X = (i: number) => m.l + ancho1 * i + (ancho1 - barra) / 2;
  const ticks: number[] = [];
  for (let v = y0; v <= y1 + paso / 2; v += paso) ticks.push(v);
  const c = color(r.condicionId);

  return (
    <figure className="grafico cascada">
      {resultados.length > 1 && (
        <div className="selector" role="group" aria-label="Operador">
          {resultados.map((x) => (
            <button key={x.condicionId} className={x.condicionId === r.condicionId ? "activo" : ""} onClick={() => setElegido(x.condicionId)}>
              <i className="punto" style={{ background: color(x.condicionId) }} />
              {x.nombre}
            </button>
          ))}
        </div>
      )}
      <figcaption>
        De la pizarra al neto por tonelada entregada · {r.nombre} ({sim}/t)
        {y0 > 0 && <small> · el eje empieza en {fmt(y0, 0)}</small>}
      </figcaption>
      <div className="lienzo" ref={caja}>
        <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Cascada de la pizarra al neto de ${r.nombre}`}>
          {ticks.map((v) => (
            <g key={v}>
              <line x1={m.l} x2={W - m.r} y1={Y(v)} y2={Y(v)} className="grilla" />
              <text x={m.l - 6} y={Y(v) + 4} textAnchor="end" className="eje">{fmt(v, 0)}</text>
            </g>
          ))}
          {pasos.map((p, i) => {
            const arriba = Math.max(p.total ? p.hasta : Math.max(p.desde, p.hasta), y0);
            const abajo = p.total ? y0 : Math.min(p.desde, p.hasta);
            const yTop = Y(arriba), yBot = Y(Math.max(abajo, y0));
            const alto = Math.max(1.5, yBot - yTop);
            const relleno = p.total ? c : p.valor <= 0 ? "#9aa19b" : "#5f6b64";
            const siguiente = pasos[i + 1];
            return (
              <g key={p.rotulo}>
                <title>{`${p.rotulo}: ${p.total ? "" : p.valor > 0 ? "+" : "−"}${sim} ${fmt(Math.abs(p.valor))}/t. ${p.explica}.`}</title>
                <rect x={X(i)} y={yTop} width={barra} height={alto} rx={3} fill={relleno} />
                <text x={X(i) + barra / 2} y={yTop - 6} textAnchor="middle" className="valor">
                  {p.total ? fmt(p.valor) : `${p.valor > 0 ? "+" : "−"}${fmt(Math.abs(p.valor))}`}
                </text>
                <text x={X(i) + barra / 2} y={H - 8} textAnchor="middle" className="eje">{p.rotulo}</text>
                {siguiente && (
                  <line x1={X(i) + barra} x2={X(i + 1)} y1={Y(p.hasta)} y2={Y(p.hasta)} className="conector" />
                )}
              </g>
            );
          })}
        </svg>
      </div>
    </figure>
  );
}

function escalon(bruto: number): number {
  const e = Math.pow(10, Math.floor(Math.log10(Math.abs(bruto) || 1)));
  const f = bruto / e;
  return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10) * e;
}
