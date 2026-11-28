# Avisos de tareas del aula por Telegram (Moodle)

Descarga un calendario `.ics` (Moodle) y envía avisos por Telegram mediante GitHub Actions:
- **Vencimientos por ventana:** configurable (por defecto `24h,3h`) antes de la entrega.
- **Vencimientos por día:** recordatorio si vence **hoy** o **mañana** (hora en formato 12 h AM/PM).
- **Cambios discretos:** avisa cuando se detecta una **tarea nueva** o un **cambio de fecha de entrega** (tras baseline inicial).
- **Dedupe + estado:** guarda recordatorios y tareas conocidas en `sent.json` para no repetir avisos.
- **Robustez:** reintentos con backoff para ICS/Telegram, purga automática del estado, horario silencioso, filtros y logs.

## Requisitos
- Repositorio **privado** en GitHub.
- Secretos en `Settings > Secrets and variables > Actions`:
  - `ICS_URL`: URL del calendario iCal de Moodle (no compartir en chat/código).
  - `TELEGRAM_TOKEN`: token del bot de Telegram.
  - `CHAT_ID`: ID del chat donde enviar avisos.

## Configuración (opcional, env vars / secrets)
- `TIMEZONE` (default `America/Santo_Domingo`): zona para “hoy/mañana” y horario silencioso.
- `REMINDER_WINDOWS` (default `24h,3h`): ventanas, ej. `24h,12h,3h,1h,30m`.
- `QUIET_HOURS` (ej. `23:00-07:00`): no envía mensajes en ese rango local.
- `NOTIFY_NEW_TASKS` (`true`/`false`, default `true`).
- `NOTIFY_DUE_CHANGES` (`true`/`false`, default `true`).
- `IGNORE_COURSES` (coma-separado, contiene) y `IGNORE_KEYWORDS` (coma-separado, en título).
- `COURSE_MAPPINGS` (JSON, ej. `{"ING-003":"ingles7-9"}`).
- `STATE_KEEP_DAYS` (default `45`): purga de estado antiguo.
- `LOG_LEVEL` (`INFO`/`DEBUG`).

## Archivos
- `check_deadlines.py`: lógica principal.
- `requirements.txt`: dependencias (`icalendar`, `requests`).
- `sent.json`: estado (reminders + eventos conocidos).
- `.github/workflows/check_deadlines.yml`: ejecución programada/manual.
- `.github/workflows/keepalive.yml`: evita pausa por inactividad.

## Ejecución
- Automática: cron `*/5 * * * *` (UTC). **Nota:** GitHub Actions no garantiza puntualidad exacta; puede retrasar/omitir ejecuciones.
- Manual: **Actions** > workflow > **Run workflow**.
- `repository_dispatch` tipo `refresh` soportado.

## Notas
- Los secretos se leen solo de variables de entorno; no se escriben en el código.
- El workflow hace commit de `sent.json` cuando hay cambios.
- “Entregado/completado” solo se omite si el `.ics` lo indica; si Moodle no lo expone, no es detectable automáticamente.
- La primera ejecución crea baseline y no envía avisos masivos de “tarea nueva”.
- Para avisos casi en tiempo real confiables, se necesita un proceso siempre activo (no cron de GitHub Actions).
