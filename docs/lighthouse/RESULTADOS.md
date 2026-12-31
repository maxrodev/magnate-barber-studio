# Resultados de Lighthouse (30/12/2026)

Medidos con Lighthouse 13.9.1 y Chrome sin ventana, contra el build local (servidor Node + PostgreSQL local).
Los informes completos están en los archivos `.json` de esta carpeta.

| Página | Dispositivo | Rendimiento | Accesibilidad | Buenas prácticas | SEO |
| --- | --- | ---: | ---: | ---: | ---: |
| Inicio | Móvil | 100 | 100 | 100 | 69* |
| Inicio | Escritorio | 100 | 100 | 100 | 69* |
| Reservar | Móvil | 100 | 100 | 100 | 69* |
| Reservar | Escritorio | 100 | 100 | 100 | 69* |
| Inicio (modo producción) | Móvil | 100 | 100 | 100 | 100 |
| Panel: Hoy | Escritorio | — | 100 | 100 | — |
| Panel: Reservas | Escritorio | — | 100 | 100 | — |
| Panel: Promociones | Escritorio | — | 100 | 100 | — |

\* En modo demo la web lleva `noindex` a propósito, para que Google no indexe datos de prueba. Es la única auditoría de SEO que falla; en modo producción el SEO da 100.

Limitación: en el entorno de pruebas no se pudo cargar el mapa de Google (red bloqueada), así que el rendimiento real del Inicio puede bajar algo por ese iframe, que carga en diferido. Hay que repetir la medición sobre la demo publicada en Cloudflare.
