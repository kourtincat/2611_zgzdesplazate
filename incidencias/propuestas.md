# Propuestas de cambio de código (de la revisión diaria)

Ideas que la interpretación de avisos no puede resolver sola. Se revisan a mano antes de tocar código.

- **2026-12-05** · Tachar también en el mapa las paradas sin servicio (hoy sólo en la lista del recorrido) y no mostrar tiempo de llegada en ellas.
- **2026-12-05** · La detección de líneas en `server/alerts.mjs` confunde números de portal con líneas («Coso 54» → línea 54; también 23, 25, 33 en el aviso del Coso). Con aviso interpretado bastaría con usar sólo sus líneas, o permitir un campo `drop` para quitar falsos positivos.
- **2026-12-05** · El formato no recoge bien los cambios de cabecera (la 29 y la 50 terminan en Cristo Rey 77; la 28 en Echegaray 152). Un campo `terminal` por sentido permitiría avisarlo en «Dónde subes».
- ~~**2026-12-05** · Faltan por interpretar la 30 y las nocturnas N1, N2, N5 y N7 del aviso del Coso.~~ Hecho el 2026-12-06 (su trazado circular estaba roto en el mapa; ya admite varios desvíos por sentido).
