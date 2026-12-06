# Interpretación de las alteraciones de Avanza

Avanza publica sus desvíos como entradas de blog largas, con varias líneas mezcladas y planos dibujados a mano.
`interpretacion.json` es la lectura curada de esos avisos, línea a línea y sentido a sentido, que la app muestra
en lugar del texto bruto. Se revisa cada mañana (7:00) y el servidor la lee de GitHub cada 15 min: basta con
hacer push a `main`, no hace falta redesplegar.

```
items[<url del aviso>] = {
  until: "AAAA-MM-DD" | null,      // opcional. null = hasta nuevo aviso; ausente = la fecha que deduce el servidor
  hide: true,                      // opcional: no mostrar el aviso (p. ej. ya no aplica)
  lines[<línea>] = {
    from: "AAAA-MM-DD",            // opcional: desde cuándo aplica a ESTA línea (antes se anuncia como «a partir de»)
    until: "AAAA-MM-DD",           // opcional: fin para esta línea
    summary: "una frase",          // qué cambia, en lenguaje llano
    dirs:        { <headsign>: "recorrido del desvío en ese sentido" },
    suppressed:  { <headsign>: ["id de parada GTFS", …] },   // se tachan en el recorrido mientras aplique
    provisional: { <headsign>: [ "nombre" | { name, p: [lon, lat] } | { name, stop: "id" } ] },
                                     // paradas provisionales; situadas, se pintan en amarillo en el mapa mientras
                                     // aplique. `stop` si coincide con una parada que ya existe de otra línea
                                     // (Constitución 33 → 17305); si no, `p` en la acera del sentido, sobre el desvío
    detour: { <headsign>: {          // dibujo en el mapa mientras aplique (o una lista [{…}, {…}] si el sentido se desvía en dos sitios)
      from: "id" | null,             // última parada que SÍ hace antes del desvío (null = desde la cabecera)
      to:   "id" | null,             // primera parada que vuelve a hacer (null = ya no llega al final: cabecera recortada)
      via: [ "id de parada" | [lon, lat] | { line, dir, from, to } ],   // por dónde va; el objeto copia un tramo
                                     // del recorrido oficial de otra línea por la misma calle (lo más fiable)
      profile: "car" | "line",       // opcional: perfil de trazado (por defecto a pie); "line" = tramos rectos
      path: [[lon, lat], …]          // lo genera `node scripts/incidencias.mjs --route`; no se escribe a mano
    } }
  }
}
```

Los `headsign` y los id de parada son los de `public/data/network.json`.
`node scripts/incidencias.mjs` lista los avisos vigentes y las paradas de cada línea afectada;
`node scripts/incidencias.mjs --route` traza los desvíos y lista las calles por las que pasa cada uno: compáralas
con el aviso y, si se cuela por una calle paralela o da vueltas, añade `via` (mejor tramos de otras líneas);
`node scripts/incidencias.mjs --check` valida el fichero (obligatorio antes de hacer push).

En el mapa, el tramo entre `from` y `to` se apaga en gris y el `path` se pinta en un tono hermano del color de la línea.

## Licencia
Esta interpretación (no el código del repositorio, que es MIT) se publica bajo
[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/deed.es): reutilízala citando «Desplázate Zaragoza (kourtin)».
Los avisos y planos originales son de Avanza Zaragoza.
