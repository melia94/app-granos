import { useEffect, useMemo, useRef, useState } from "react";
import { comparar } from "../engine";
import type { Comparacion, Condicion, Mercaderia, Moneda } from "../engine";

/** Colores categóricos en orden fijo: el color sigue al operador, no a su posición. */
export const COLORES = ["#257de0", "#f47230", "#00b894", "#f2a600", "#ee7fac", "#008a17", "#6a4ce2", "#ec4647"];

const fmt = (n: number, dec = 2) =>
  new Intl.NumberFormat("es-AR", { minimumFractionDigits: dec, maximumFractionDigits: dec }).format(n);
const pct = (h: number) => `${fmt(h, 1)} %`;
const simbolo = (m: Moneda) => (m === "USD" ? "USD" : "$");

interface Props {
  comp: Comparacion;
  mercaderia: Mercaderia;
  condiciones: Condicion[];
  /** Orden original de los operadores, para asignar colores estables. */
  ordenIds: string[];
  mon: Moneda;
  humedad: number | undefined;
  rango: [number, number];
  cambiarHumedad: (h: string) => void;
}

interface Punto {
  h: number;
  valores: Record<string, number>;
  lider: string | null;
}

export function Tablero({ comp, mercaderia, condiciones, ordenIds, mon, humedad, rango, cambiarHumedad }: Props) {
  const [desde, hasta] = rango;
  const color = (id: string) => COLORES[Math.max(0, ordenIds.indexOf(id)) % COLORES.length]!;
  const nombre = (id: string) => condiciones.find((c) => c.id === id)?.nombre ?? id;

  // Simulación: el mismo cálculo para cada décima de humedad del rango.
  const puntos = useMemo<Punto[]>(() => {
    const out: Punto[] = [];
    const pasos = Math.round((hasta - desde) * 10);
    for (let i = 0; i <= pasos; i++) {
      const h = Math.round((desde + i / 10) * 10) / 10;
      const c = comparar({ ...mercaderia, humedadDestino: h }, condiciones, mon);
      const valores: Record<string, number> = {};
      c.resultados.forEach((r) => (valores[r.condicionId] = r[mon].netoActualizadoPorTon));
      out.push({ h, valores, lider: c.resultados[0]?.condicionId ?? null });
    }
    return out;
  }, [mercaderia, condiciones, mon, desde, hasta]);

  // Tramos de humedad donde cambia el que más deja.
  const tramos = useMemo(() => {
    const t: { desde: number; hasta: number; lider: string }[] = [];
    for (const p of puntos) {
      if (!p.lider) continue;
      const ult = t[t.length - 1];
      if (ult && ult.lider === p.lider) ult.hasta = p.h;
      else t.push({ desde: p.h, hasta: p.h, lider: p.lider });
    }
    return t;
  }, [puntos]);

  const primero = comp.resultados[0];
  const segundo = comp.resultados[1];
  const margenTon = primero && segundo ? primero[mon].netoActualizadoPorTon - segundo[mon].netoActualizadoPorTon : 0;
  const margenTotal = primero && segundo ? primero[mon].netoActualizado - segundo[mon].netoActualizado : 0;
  const incompletos = comp.resultados.filter((r) => !r.completo);

  return (
    <div className="tablero">
      {primero && (
        <div className={`decision ${comp.mejorId ? "ok" : "pend"}`}>
          <span className="rotulo">{comp.mejorId ? "Conviene" : "Por ahora va primero"}</span>
          <strong className="ganador" style={{ borderColor: color(primero.condicionId) }}>{primero.nombre}</strong>
          {segundo ? (
            <span className="margen">
              {simbolo(mon)} {fmt(margenTon)} más por tonelada que {segundo.nombre} · {simbolo(mon)} {fmt(margenTotal, 0)} en total
            </span>
          ) : (
            <span className="margen">Cargá otro operador para comparar.</span>
          )}
          {!comp.mejorId && incompletos.length > 0 && (
            <span className="nota">Falta confirmar conceptos en {incompletos.map((r) => r.nombre).join(", ")}: el orden puede cambiar.</span>
          )}
        </div>
      )}

      <div className="humedad">
        <label htmlFor="sim-humedad">Humedad</label>
        <input
          id="sim-humedad"
          type="range"
          min={desde}
          max={hasta}
          step={0.1}
          value={humedad ?? desde}
          onChange={(e) => cambiarHumedad(e.target.value.replace(".", ","))}
        />
        <output htmlFor="sim-humedad">{humedad !== undefined ? pct(humedad) : "—"}</output>
      </div>

      <Grafico puntos={puntos} ids={comp.resultados.map((r) => r.condicionId)} color={color} nombre={nombre} mon={mon}
        humedad={humedad} incompletos={new Set(incompletos.map((r) => r.condicionId))} />

      <p className="lectura">
        {tramos.length === 1
          ? `Entre ${pct(desde)} y ${pct(hasta)} de humedad siempre conviene ${nombre(tramos[0]!.lider)}.`
          : tramos.map((t, i) => `${i === 0 ? "Hasta" : `de ${pct(t.desde)} a`} ${pct(t.hasta)} conviene ${nombre(t.lider)}`).join("; ") + "."}
      </p>
    </div>
  );
}

function Grafico({ puntos, ids, color, nombre, mon, humedad, incompletos }: {
  puntos: Punto[];
  ids: string[];
  color: (id: string) => string;
  nombre: (id: string) => string;
  mon: Moneda;
  humedad: number | undefined;
  incompletos: Set<string>;
}) {
  const ref = useRef<SVGSVGElement>(null);
  const caja = useRef<HTMLDivElement>(null);
  const [hover, setHover] = useState<number | null>(null);
  const [ancho, setAncho] = useState(640);
  useEffect(() => {
    const el = caja.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => setAncho(Math.max(280, Math.round(el.clientWidth))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const W = ancho, H = ancho < 480 ? 200 : 230, m = { t: 12, r: 12, b: 28, l: 50 };
  const valores = puntos.flatMap((p) => ids.map((id) => p.valores[id]).filter((v): v is number => v !== undefined));
  if (puntos.length < 2 || valores.length === 0) return null;

  const min = Math.min(...valores), max = Math.max(...valores);
  const paso = escalon((max - min) / 4 || Math.abs(max) / 10 || 1);
  const y0 = Math.floor(min / paso) * paso, y1 = Math.ceil(max / paso) * paso || y0 + paso;
  const h0 = puntos[0]!.h, h1 = puntos[puntos.length - 1]!.h;
  const X = (h: number) => m.l + ((h - h0) / (h1 - h0)) * (W - m.l - m.r);
  const Y = (v: number) => H - m.b - ((v - y0) / (y1 - y0)) * (H - m.t - m.b);
  const ticksY: number[] = [];
  for (let v = y0; v <= y1 + paso / 2; v += paso) ticksY.push(v);
  const ticksX: number[] = [];
  const pasoX = W < 480 ? 2 : 1;
  for (let h = Math.ceil(h0); h <= h1; h += pasoX) ticksX.push(h);

  const mover = (e: React.MouseEvent<SVGSVGElement>) => {
    const r = ref.current?.getBoundingClientRect();
    if (!r) return;
    const x = ((e.clientX - r.left) / r.width) * W;
    const h = h0 + ((x - m.l) / (W - m.l - m.r)) * (h1 - h0);
    setHover(Math.max(0, Math.min(puntos.length - 1, Math.round((h - h0) * 10))));
  };
  const ph = hover !== null ? puntos[hover] : undefined;

  return (
    <figure className="grafico">
      <figcaption>Neto por tonelada entregada según la humedad ({mon === "USD" ? "USD" : "$"}/t)</figcaption>
      <div className="leyenda">
        {ids.map((id) => (
          <span key={id}>
            <i style={{ background: color(id) }} className={incompletos.has(id) ? "punteada" : ""} />
            {nombre(id)}{incompletos.has(id) ? " (incompleto)" : ""}
          </span>
        ))}
      </div>
      <div className="lienzo" ref={caja}>
        <svg ref={ref} viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Neto por tonelada según la humedad, por operador"
          onMouseMove={mover} onMouseLeave={() => setHover(null)}>
          {ticksY.map((v) => (
            <g key={v}>
              <line x1={m.l} x2={W - m.r} y1={Y(v)} y2={Y(v)} className="grilla" />
              <text x={m.l - 8} y={Y(v) + 4} textAnchor="end" className="eje">{fmt(v, paso < 1 ? 1 : 0)}</text>
            </g>
          ))}
          {ticksX.map((h) => (
            <text key={h} x={X(h)} y={H - 8} textAnchor="middle" className="eje">{h} %</text>
          ))}
          {humedad !== undefined && humedad >= h0 && humedad <= h1 && (
            <line x1={X(humedad)} x2={X(humedad)} y1={m.t} y2={H - m.b} className="actual" />
          )}
          {ids.map((id) => {
            const d = puntos
              .filter((p) => p.valores[id] !== undefined)
              .map((p, i) => `${i ? "L" : "M"}${X(p.h).toFixed(1)} ${Y(p.valores[id]!).toFixed(1)}`)
              .join("");
            return <path key={id} d={d} fill="none" stroke={color(id)} strokeWidth={2} strokeDasharray={incompletos.has(id) ? "5 4" : undefined} />;
          })}
          {ph && (
            <g>
              <line x1={X(ph.h)} x2={X(ph.h)} y1={m.t} y2={H - m.b} className="cruz" />
              {ids.map((id) => ph.valores[id] !== undefined && (
                <circle key={id} cx={X(ph.h)} cy={Y(ph.valores[id]!)} r={4} fill={color(id)} stroke="#fff" strokeWidth={2} />
              ))}
            </g>
          )}
        </svg>
        {ph && (
          <div className="tooltip" style={{ left: `${Math.min(82, Math.max(18, (X(ph.h) / W) * 100))}%` }}>
            <strong>Humedad {fmt(ph.h, 1)} %</strong>
            {[...ids].sort((a, b) => (ph.valores[b] ?? -Infinity) - (ph.valores[a] ?? -Infinity)).map((id) => (
              <span key={id}><i style={{ background: color(id) }} />{nombre(id)}: {fmt(ph.valores[id] ?? NaN)}</span>
            ))}
          </div>
        )}
      </div>
    </figure>
  );
}

/** Paso "redondo" para las marcas del eje: 1, 2 o 5 × 10^n. */
function escalon(bruto: number): number {
  const e = Math.pow(10, Math.floor(Math.log10(Math.abs(bruto) || 1)));
  const f = bruto / e;
  return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10) * e;
}
