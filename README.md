# App de comercialización de granos

Aplicación web para comparar condiciones comerciales de acopios, cooperativas, corredores y exportadores sobre una base común, identificar costos poco visibles y controlar liquidaciones.

Proyecto ligado a la tesis «Costos ocultos en la comercialización de granos» (Maestría en Agronegocios, UCEMA).

## Estado

- [x] Motor de cálculo con pruebas (`src/engine`)
- [x] Comparador de prueba (calculadora, sin base de datos): `src/app`
- [ ] Guardar condiciones y operadores (Supabase)
- [ ] Control de liquidaciones

## Comandos

```
npm install
npm test          # pruebas del motor
npm run typecheck # chequeo de tipos
npm run dev       # comparador en modo desarrollo
npm run build:single # comparador en un solo archivo HTML
```
