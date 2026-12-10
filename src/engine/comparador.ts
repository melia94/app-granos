import { calcular } from "./motor";
import type { Condicion, Mercaderia, Moneda, OpcionesCalculo, Resultado } from "./tipos";

export interface ResultadoComparado extends Resultado {
  /** Posición según ingreso neto actualizado por tonelada entregada (1 = mayor). */
  posicion: number;
  /** Diferencia por tonelada entregada contra la mejor alternativa (0 o negativa). */
  diferenciaPorTonVsMejor: number;
  /** Diferencia total contra la mejor alternativa (0 o negativa). */
  diferenciaTotalVsMejor: number;
}

export interface Comparacion {
  moneda: Moneda;
  resultados: ResultadoComparado[];
  /** null cuando no se puede elegir con seguridad (pendientes o empate). */
  mejorId: string | null;
  motivoSinMejor?: string;
}

/**
 * Aplica cada condición sobre la misma mercadería y las ordena por ingreso neto
 * actualizado por tonelada originalmente entregada (igual al nominal si no hay plazo o tasa). No elige una mejor alternativa si alguna
 * tiene conceptos pendientes: un importe desconocido puede invertir el orden.
 */
export function comparar(
  mercaderia: Mercaderia,
  condiciones: Condicion[],
  moneda: Moneda = "USD",
  opciones: OpcionesCalculo = {},
): Comparacion {
  const calculados = condiciones.map((c) => calcular(mercaderia, c, opciones));
  const ordenados = [...calculados].sort((a, b) => b[moneda].netoActualizadoPorTon - a[moneda].netoActualizadoPorTon);
  const mejor = ordenados[0];

  const redondear = (n: number) => Math.round(n * 100) / 100;
  const resultados: ResultadoComparado[] = ordenados.map((r, i) => ({
    ...r,
    posicion: i + 1,
    diferenciaPorTonVsMejor: mejor ? redondear(r[moneda].netoActualizadoPorTon - mejor[moneda].netoActualizadoPorTon) : 0,
    diferenciaTotalVsMejor: mejor ? redondear(r[moneda].netoActualizado - mejor[moneda].netoActualizado) : 0,
  }));

  if (!mejor) return { moneda, resultados, mejorId: null, motivoSinMejor: "No hay alternativas para comparar." };

  const conPendientes = resultados.filter((r) => !r.completo);
  if (conPendientes.length > 0) {
    return {
      moneda,
      resultados,
      mejorId: null,
      motivoSinMejor: `Hay conceptos pendientes en: ${conPendientes.map((r) => r.nombre).join(", ")}. Confirmalos antes de elegir.`,
    };
  }

  const segundo = resultados[1];
  if (segundo && segundo[moneda].netoActualizadoPorTon === mejor[moneda].netoActualizadoPorTon) {
    return { moneda, resultados, mejorId: null, motivoSinMejor: "Las mejores alternativas empatan en ingreso neto." };
  }

  return { moneda, resultados, mejorId: mejor.condicionId };
}
