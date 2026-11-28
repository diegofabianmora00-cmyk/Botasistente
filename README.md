# Avisos de tareas del aula por Telegram (Moodle)

Sistema gratuito para avisar por Telegram cuando vencen tareas del aula virtual (Moodle) y cuando hay tareas nuevas/cambios de fecha. Pensado para usarse en **tu propio repo privado** de GitHub, sin servidores ni costo.

## Qué hace
- Lee tu calendario `.ics` de Moodle.
- Envía avisos por Telegram: ventanas antes del vencimiento (default `24h,3h`), vence **hoy** o **mañana** (12 h AM/PM), y avisos discretos de tarea nueva/cambio de fecha.
- Evita duplicados con `sent.json`.
- Interfaz web (`docs/`) para configurar nombres de materias y ajustes sin tocar código.

## Guía rápida (para ti o para un amigo, sin programar)

### 1) Crear tu copia
- En GitHub, abre este repo y pulsa **Use this template** > **Create a new repository**.
- Ponlo **Private** (recomendado) o **Public** (necesario para GitHub Pages gratis).

### 2) Activar la página web
- En tu nuevo repo: **Settings** > **Pages**.
- En **Build and deployment** > Source: **Deploy from a branch**.
- Branch: `main` y carpeta `/docs` > **Save**.
- Espera 1-2 min y abre la URL que te da Pages (ej. `https://TU_USUARIO.github.io/TU_REPO/`).

### 3) Configurar todo desde la web (automático)
- Abre tu página web y sigue el asistente:
  1. **Conecta GitHub**: pulsa “Crear llave automáticamente”, genera el token en GitHub, pégalo y conéctalo (se guarda solo en tu navegador).
  2. **Pega tu enlace de calendario Moodle** (el asistente te muestra dónde conseguirlo).
  3. **Pon tu token de Telegram y Chat ID** (con instrucciones).
  4. Pulsa **“Guardar y activar sistema”**. La web guarda los secretos en GitHub y activa el workflow por ti.
- Ve a la pestaña **Materias y avisos**, ajusta nombres (ej. `ING-003 -> ingles7-9`) y pulsa **Guardar cambios**. Se guarda automático en el repo, sin copiar/pegar JSON.
- Pulsa **“Probar ahora”** para ejecutar una prueba.

### Para compartir con un amigo
Solo envíale el link del repo y dile: “Usa este template, activa Pages y sigue la página web”. Cada quien usa su propio repo/calendario/Telegram.

## Configuración (`config.json`)
Se puede editar desde la web o a mano. Env vars tienen prioridad sobre `config.json`.

```json
{
  "timezone": "America/Santo_Domingo",
  "reminder_windows": "24h,3h",
  "quiet_hours": "23:00-07:00",
  "notify_new_tasks": true,
  "notify_due_changes": true,
  "ignore_courses": [],
  "ignore_keywords": [],
  "course_mappings": { "ING-003": "ingles7-9" },
  "state_keep_days": 45
}
```

- `reminder_windows`: `24h,12h,6h,3h,1h,30m` o combinación por coma.
- `quiet_hours`: formato `HH:MM-HH:MM` (vacío para desactivar).
- `ignore_courses` / `ignore_keywords`: filtra por texto contenido.
- `COURSE_MAPPINGS` también puede venir como env var JSON (compatibilidad).

## Variables/secretos
- **Secretos (GitHub Secrets):** `ICS_URL`, `TELEGRAM_TOKEN`, `CHAT_ID`.
- **Opcional (env/config):** `TIMEZONE`, `REMINDER_WINDOWS`, `QUIET_HOURS`, `NOTIFY_NEW_TASKS`, `NOTIFY_DUE_CHANGES`, `IGNORE_COURSES`, `IGNORE_KEYWORDS`, `COURSE_MAPPINGS`, `STATE_KEEP_DAYS`, `LOG_LEVEL`, `STATE_FILE`, `CONFIG_FILE`.

## Ejecución y límites
- Cron: `*/5 * * * *` (UTC). GitHub Actions puede **retrasar u omitir** ejecuciones; no es tiempo real.
- Manual: Actions > Run workflow. También soporta `repository_dispatch` tipo `refresh`.
- “Entregado/completado” solo se omite si el `.ics` lo expone.
- Primera ejecución: crea baseline y no envía avisos masivos de tareas nuevas.

## Archivos
- `check_deadlines.py` - lógica principal.
- `config.json` - configuración no sensible (editable por web).
- `sent.json` - estado/dedupe.
- `docs/` - interfaz web para GitHub Pages.
- `.github/workflows/check_deadlines.yml` - ejecución programada/manual.
- `.github/workflows/keepalive.yml` - evita pausa por inactividad.
- `tests/test_check_deadlines.py` - pruebas básicas.

## Desarrollo local (opcional)
```powershell
pip install -r requirements.txt
$env:ICS_URL="..."; $env:TELEGRAM_TOKEN="..."; $env:CHAT_ID="..."
python check_deadlines.py
python -m unittest discover -s tests -p "test_*.py"
```
