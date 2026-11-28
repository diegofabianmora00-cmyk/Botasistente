# Avisos de tareas del aula por Telegram (Moodle)

Sistema gratuito para avisar por Telegram cuando vencen tareas del aula virtual (Moodle) y cuando hay tareas nuevas/cambios de fecha. Pensado para usarse en **tu propio repo privado** de GitHub, sin servidores ni costo.

## Qué hace
- Lee tu calendario `.ics` de Moodle.
- Envía avisos por Telegram: ventanas antes del vencimiento (default `24h,3h`), vence **hoy** o **mañana** (12 h AM/PM), y avisos discretos de tarea nueva/cambio de fecha.
- Evita duplicados con `sent.json`.
- Interfaz web (`docs/`) para configurar nombres de materias y ajustes sin tocar código.

## Guía rápida (para ti o para un amigo, sin programar)

### 1) Crear tu copia
- En GitHub, abre este repo y usa **Use this template** > **Create a new repository**.
- Ponlo **Private**.

### 2) Crear bot y obtener datos (no compartirlos)
- **ICS_URL (Moodle):** Moodle > Calendario > Exportar/Administrar suscripción > URL calendario (todos los eventos). Guárdalo como secreto.
- **TELEGRAM_TOKEN:** en Telegram habla con `@BotFather` > `/newbot` > guarda el token.
- **CHAT_ID:** envía un mensaje a tu bot, abre `https://api.telegram.org/botTU_TOKEN/getUpdates` y copia `chat.id`.

### 3) Guardar secretos en GitHub
- Repo > **Settings** > **Secrets and variables** > **Actions** > **New repository secret**.
- Crea: `ICS_URL`, `TELEGRAM_TOKEN`, `CHAT_ID`.

### 4) Activar automatización
- Repo > **Actions** > habilita workflows si GitHub lo pide.
- Entra a “Revisar vencimientos del aula” > **Run workflow** (rama `main`).

### 5) Activar interfaz web
- **Opción A (GitHub Pages, requiere repo público en GitHub Free):** Repo > **Settings** > **General** > cambia visibilidad a **Public** si estás en plan Free. Luego **Settings** > **Pages** > Source: **Deploy from a branch**, Branch `main`, carpeta `/docs` > Save. Abre la URL que muestre (ej. `https://TU_USUARIO.github.io/TU_REPO/`).
  - Los secretos (`ICS_URL`, `TELEGRAM_TOKEN`, `CHAT_ID`) siguen seguros en GitHub Secrets aunque el repo sea público. No se suben al código.
- **Opción B (repo privado, sin Pages):** descarga el repo (Code > Download ZIP) o usa tus archivos locales y abre `docs/index.html` en tu navegador. Usa “Importar config.json” para cargar tu config actual, edita y descarga el nuevo `config.json`; luego súbelo a `docs/config.json` en GitHub.

### 6) Configurar materias y ajustes
- En la web, edita el mapeo de materias (ej. `ING-003 -> ingles7-9`) y ajustes.
- Clic en **Descargar config.json**.
- En GitHub, ve a la carpeta `docs/` del repo > **Add file** > **Upload files** y sube el `config.json` descargado (reemplazando el existente). El workflow lo leerá en la próxima ejecución.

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
