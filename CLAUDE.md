# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

Los textos de la interfaz, los comentarios y los commits de este proyecto van en español.

## Qué es

App de solo monitoreo del parqueadero gratuito del Centro de Control (ENEL, Edificio Técnico). Los cupos se usan por orden de llegada; no hay cobros ni reservas. El problema central es el turno que entra a las 14:00: necesita saber cuántos cupos libera la mañana (salidas de 13:30 y 14:00) y cuántos compañeros piensan llevar vehículo. La app también muestra la programación semanal de zonas a partir de un Excel que genera otra persona; la app no crea esa programación.

El README describe el repositorio como "BACKUP de la app de parqueaderos Centro de Control".

## Comandos

```bash
npm install                      # solo instala Tailwind 3
npm run build:css                # input.css -> tailwind.css (minificado)
npm run watch:css
python3 -m http.server 8000      # servir la app; no hay servidor de desarrollo propio
```

No hay tests, linter ni compilación de JavaScript.

- `tailwind.css` es un archivo generado que se versiona y es el que carga la página. Hay que regenerarlo y confirmarlo al usar una clase nueva en `index.html`; si no, la clase no tiene efecto. La versión actual está atrasada: le faltan clases ya usadas en el HTML (por ejemplo `bg-indigo-950`, `lg:grid-cols-4`, `z-20`), así que la primera regeneración también cambia la apariencia de partes que no se tocaron.
- No hay `.gitignore`: no confirmar `node_modules/`.

### Probar sin tocar los datos reales

Al abrir la página, incluso en local, se conecta a la base de producción (`DEFAULT_FIREBASE_URL`), y cualquier registro de prueba le aparece al equipo. "Desconectar" en la interfaz solo dura hasta recargar. Antes de que cargue la página hay que apuntar a una URL inexistente, por ejemplo con Playwright:

```js
await page.addInitScript(() =>
  localStorage.setItem('cc_parking_firebase_url_v1', 'http://localhost:9'));
```

Lucide y SheetJS (`XLSX`) se cargan desde CDN. Sin red, hay que sustituir al menos `window.lucide = { createIcons() {} }`, porque `renderAll()` lo llama sin comprobar que exista.

## Arquitectura

Toda la app está en `index.html`: estilos propios, HTML de las pestañas y un único `<script>` clásico (no es módulo). Las funciones son globales y el HTML las llama con `onclick`/`onchange` en línea, así que renombrar una o pasarla a un módulo rompe esos botones. El popover `#op-picker-popover` está después del `</script>`.

### Estado y dibujo

- El objeto global `state` es la fuente en memoria. El patrón es: modificar `state`, llamar a `renderAll()` y guardar.
- `renderAll()` no redibuja la tabla de programación. Esa va por `renderDailyScheduleFromExcel()`, que a su vez dibuja el mapa de consolas (`renderConsoleMapFromSchedule`).
- Los `render*` construyen HTML con plantillas de texto; los datos de usuarios o del Excel deben pasar por `escapeHtml()`.

### Sincronización (Firebase Realtime Database por REST, sin SDK)

| Ruta | Contenido |
|---|---|
| `cc_parking/{YYYY-MM-DD}` | Jornada: `amParked`, `pmIntents`, `motosAmParked`, `motosPmIntents`, `slotStates`, `ccExclusiveEnabled` |
| `cc_parking_directory` | Directorio de vehículos |
| `cc_parking_motos_directory` | Directorio de motos |
| `cc_parking_weekly_schedule` | Excel ya procesado |

- `pullFromFirebase()` reemplaza el estado local con el de la nube. Se ejecuta con cada evento del `EventSource` de la jornada y además cada 10 s, así que un cambio que solo quede en `state` se pierde en segundos.
- Para un solo carro, usar `saveSingleRecordToFirebase` / `deleteSingleRecordFromFirebase`. `pushToFirebase()` hace `PUT` de la jornada completa y puede borrar lo que otro dispositivo acabe de registrar.
- Los registros se guardan en Firebase como mapa por `recordId` y en memoria como lista (`normalizeRecords`). Las claves de Firebase no admiten `. # $ / [ ]`, por eso existen `sanitizeForRtdb` y `sanitizeFirebaseKey`; `CC #1` vuelve como `CC _1`.
- `localStorage` guarda una copia de cada cosa con claves `cc_parking_*_v1`.
- Los cambios manuales de operador (`cc_schedule_overrides_v1`, por fecha y `zona__TURNO`) viven solo en `localStorage` y no llegan a otros dispositivos. El código menciona `syncOverridesFromFirebase`, pero esa función no existe.

### Cupos

- `TOTAL_PARKING_SLOTS` (21) es la capacidad; aparte están los dos exclusivos `CC #1` y `CC #2`. Quedan restos de una capacidad anterior de 12 en `renderKPIs()` (otras áreas) y en el pie de página.
- El color de un cupo combina dos fuentes (`getEffectiveSlotStatus`): un registro en `amParked` siempre lo pone ocupado; si no hay, manda `slotStates` (`WAITING` / `AVAILABLE` / `OCCUPIED`, marcado a mano).
- Un registro solo se retira desde el dispositivo que lo creó (`createdByDeviceId`) o con la clave de administrador (`canRemoveRecord`).

### Programación semanal

`parseWeeklyScheduleExcel()` lee solo la primera hoja: fila 1 con los días, fila 2 con los turnos y las columnas `CONS`, columna A con la zona. Un `0` significa sin asignar y los fines de semana no tienen TARDE. Produce dos vistas de los mismos datos:

- `dailyRowsByDay[día]`: filas `{ zone, morning, afternoon, night }`, cada turno con `{ person, cons }`. La usan la tabla, los relevos y el mapa de consolas.
- `byDayShift[día][turno][persona]`: lista de zonas. La usa `getPersonZonesForToday()` para poner la zona en los registros del parqueadero.

Las claves de día son los textos del encabezado del Excel, no fechas. `resolveDayLabelInSchedule()` y la tabla los buscan primero por fecha (`26-DIC`) y luego por nombre del día. Por eso un Excel de otra semana se muestra como si fuera el vigente, sin aviso.

`CONSOLE_ZONES_MAP` ubica cada consola en porcentajes sobre `CONSOLAS_CC1.jpeg`. El botón "Calibrar pines" deja arrastrarlas y copia el objeto resultante, que hay que pegar a mano en el código.

### Fechas

La jornada se define por la hora de Bogotá: usar `getTodayDateKey()`, no `new Date()` con la hora del dispositivo. El turno de noche cruza la medianoche, y el relevo noche a mañana compara con el día anterior (`getPreviousScheduleDayLabel`).

## Fallas conocidas sin corregir

- `checkMidnightReset()` vacía el estado y llama a `pushToFirebase()` con la fecha nueva: un dispositivo abierto desde el día anterior puede borrar lo que otros ya registraron.
- El semáforo de la tarde (`renderKPIs`) cuenta solo los carros aún parqueados, así que empeora cuando la mañana libera cupos.
- La asignación `AUTO` (`resolveSlotAssignment`) ignora `slotStates` y puede dar un cupo marcado en rojo.
