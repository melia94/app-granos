# Motor de cálculo

Calcula el resultado económico real de una condición comercial de granos aplicada a una mercadería.
Es independiente de la interfaz: recibe datos y devuelve resultados, sin leer base de datos ni pantalla.

## Uso

```ts
import { calcular, comparar } from "./engine";

const resultado = calcular(mercaderia, condicion);
const comparacion = comparar(mercaderia, [condicionA, condicionB], "USD");
```

## Cadena de cálculo

1. **Kilos**: entregado → recepción bruta → recepción neta → mermas de humedad (`post_humedad`) → otras mermas (`post_mermas` = `liquidable`).
2. **Valor bruto** = kilos liquidables × precio.
3. **Valor ajustado** = valor bruto + bonificaciones − rebajas (calidad).
4. **Resultado comercial** = valor ajustado − cargos + créditos.
5. **Resultado después de impuestos** = resultado comercial − impuestos definitivos.
6. **Importe a cobrar** = resultado después de impuestos − retenciones recuperables.
7. **Indicador principal**: resultado comercial ÷ toneladas originalmente entregadas, en pesos y en dólares.

## Reglas

| Tipo | Para qué | Ejemplo |
| --- | --- | --- |
| `merma_porcentaje` | Merma de kilos porcentual (volátil, manipuleo, limpieza) | 0,25 % sobre remanente |
| `merma_humedad_tabla` | Merma por humedad según tabla oficial o contractual | Tabla CAC cargada con fuente y vigencia |
| `merma_humedad_formula` | Merma por balance de materia seca + manipuleo | A 13,5 % + 0,25 % |
| `monto` | Cargo o crédito por t, qq, kg, camión, contrato, km, t·km, día, t·día, t·mes | Flete ARS 25.000/t |
| `porcentaje_valor` | Porcentaje sobre valor bruto o ajustado | Comisión 1 % |
| `secada` | Servicio de secada con puntos libres, modos y tramos | 2 puntos libres, USD 2/t·punto |

## Principios

- **Aritmética decimal** (decimal.js). Redondeo al cierre de cada concepto: importes a 2 decimales, kilos a 0 (configurables).
- **Kilos y plata separados.** Una merma descuenta kilos; su equivalente monetario se informa, pero no se resta dos veces.
- **Tres estados por concepto.** `confirmado` (se calcula; un cero escrito es cero), `pendiente` (dato desconocido, con `motivoPendiente`) y `no_aplica` (se muestra, no se calcula, no deja el resultado incompleto).
- **Plazo de cobro.** Sin tasa ni días: no se considera. Tasa sin días, o días mayores que cero sin tasa: pendiente. Nunca se completa con cero.
- **Pendiente no es cero.** Un concepto pendiente, o uno al que le falta un dato (humedad, camiones, distancia, días), deja el resultado como incompleto. El comparador no elige una mejor alternativa mientras haya pendientes.
- **Sin dependencias circulares.** Una merma no puede usar kilos que todavía no existen; una bonificación no puede calcularse sobre el valor ajustado. Se rechazan con `ErrorDeConfiguracion`.
- **Sin estándares inventados.** El motor no trae tablas de merma ni tarifas: se cargan desde fuentes verificadas.
- **Trazabilidad.** Cada línea del resultado incluye `detalle`: qué se calculó, sobre qué base y con qué números.

## Convenciones

- Secada `tramo_unico`: aplica la tarifa del tramo donde `desde < humedad ≤ hasta`.
- Secada `escalonado`: cada punto paga la tarifa del tramo en que cae.
- `por_km`: importe por kilómetro de la operación completa (no por camión).
- `por_t_mes` proporcional: días cobrables ÷ 30.
- Los kilos para cargos por peso usan la recepción neta salvo que se indique `sobreKg`.

## Pendiente para próximas etapas

Fijaciones parciales, costo financiero y valor actualizado, reglas de calidad combinadas (trigo), IVA, tarifas escalonadas por volumen.

## Pruebas

```
npm test
```

Cada caso de `motor.test.ts` tiene el cálculo manual en su comentario.
