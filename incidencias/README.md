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
    provisional: { <headsign>: ["nombre de parada provisional", …] }
  }
}
```

Los `headsign` y los id de parada son los de `public/data/network.json`.
`node scripts/incidencias.mjs` lista los avisos vigentes y las paradas de cada línea afectada;
`node scripts/incidencias.mjs --check` valida el fichero (obligatorio antes de hacer push).

## Licencia
Esta interpretación (no el código del repositorio, que es MIT) se publica bajo
[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/deed.es): reutilízala citando «Desplázate Zaragoza (kourtin)».
Los avisos y planos originales son de Avanza Zaragoza.
