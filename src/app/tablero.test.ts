/** Pruebas de la lógica del tablero: resultado provisorio y coherencia de la cascada con el motor. */
import { describe, expect, it } from "vitest";
import { comparar } from "../engine";
import type { Condicion } from "../engine";
import { aCondicion, aMercaderia, ejemplo, reglaMermaComun } from "./modelo";
import { motivosProvisorio } from "./Tablero";

const merc = { cultivo: "soja", kgEntregados: 30000, tipoCambio: { arsPorUsd: 1000, fecha: "2026-12-10" } };
const cond = (id: string, valor: number, extra: Partial<Condicion> = {}): Condicion => ({
  id, nombre: id, precio: { valor, moneda: "USD", unidad: "t" }, reglas: [], ...extra,
});

describe("resultado provisorio", () => {
  it("todo completo y sin operadores excluidos: definitivo", () => {
    const c = comparar(merc, [cond("A", 200), cond("B", 199)]);
    expect(c.mejorId).toBe("A");
    expect(motivosProvisorio(c, [])).toEqual([]);
  });

  it("un operador sin evaluar vuelve provisorio el resultado aunque el resto esté completo", () => {
    const c = comparar(merc, [cond("A", 200), cond("B", 199)]);
    expect(motivosProvisorio(c, ["C"])).toEqual(["Sin evaluar: C"]);
  });

  it("un concepto pendiente lo vuelve provisorio e informa el motivo", () => {
    const b = cond("B", 205, { reglas: [{ id: "p", concepto: "Paritaria", estado: "pendiente", motivoPendiente: "Falta el importe", tipo: "monto", efecto: "cargo", valor: 0, moneda: "USD", unidad: "por_t" }] });
    const c = comparar(merc, [cond("A", 200), b]);
    expect(c.mejorId).toBeNull();
    expect(motivosProvisorio(c, [])).toEqual(["B: paritaria (falta el importe)"]);
  });

  it("colchón de ventaja = diferencia por tonelada con el segundo: 200 vs 198,22 → 1,78", () => {
    const c = comparar(merc, [cond("A", 200), cond("B", 198.22)]);
    const [p, s] = c.resultados;
    expect(Math.round((p!.USD.netoActualizadoPorTon - s!.USD.netoActualizadoPorTon) * 100) / 100).toBe(1.78);
  });
});

describe("cascada: misma lógica que el motor", () => {
  it("pizarra − (precio + mermas + gastos + plazo) = neto actualizado por t, en cada operador del ejemplo", () => {
    const e = ejemplo();
    const m = aMercaderia(e.mercaderia);
    if ("faltan" in m) throw new Error("ejemplo incompleto");
    const comun = reglaMermaComun(e.mercaderia);
    const conds = e.operadores.map((o) => aCondicion(o, comun)).filter((c): c is Condicion => !("falta" in c));
    for (const mon of ["USD", "ARS"] as const) {
      for (const r of comparar(m.mercaderia, conds, mon).resultados) {
        const b = r.referencia![mon];
        expect(Math.abs(b.referenciaPorTon - b.total - r[mon].netoActualizadoPorTon)).toBeLessThanOrEqual(0.011);
        expect(Math.abs(b.precio + b.mermas + b.gastos + b.plazo - b.total)).toBeLessThanOrEqual(0.03);
      }
    }
  });
});
