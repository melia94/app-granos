/**
 * Última pizarra de la Cámara Arbitral de Cereales de Rosario cargada en la app, en $ por tonelada.
 * Fuente: https://www.bcr.com.ar/es/mercados/mercado-de-granos/cotizaciones/cotizaciones-locales-0
 * Consultada el 10/12/2026. Se actualiza al publicar una nueva versión de la app.
 */
export const PIZARRA_ROSARIO = {
  fecha: "2026-12-09",
  fuente: "Cámara Arbitral de Cereales de Rosario",
  precios: { soja: 575000, "maíz": 290880, trigo: 326430 } as Record<string, number>,
} as const;
