import json
import logging
import os
import re
import sys
import time
from datetime import datetime, timedelta, timezone
from pathlib import Path
from zoneinfo import ZoneInfo

import requests
from icalendar import Calendar

BASE_DIR = Path(__file__).resolve().parent
DEFAULT_CONFIG_PATHS = ["docs/config.json", "config.json"]
SENT_FILE = Path(os.getenv("STATE_FILE", "sent.json"))
COURSES_FILE = BASE_DIR / "docs" / "courses.json"
LOG = logging.getLogger("aula-notifier")
DEFAULTS = {
    "timezone": "America/Santo_Domingo",
    "reminder_windows": "24h,3h",
    "quiet_hours": "",
    "notify_new_tasks": True,
    "notify_due_changes": True,
    "ignore_courses": [],
    "ignore_keywords": [],
    "course_mappings": {"ING-003": "ingles7-9"},
    "state_keep_days": 45,
}


def setup_logging():
    level = os.getenv("LOG_LEVEL", "INFO").upper()
    logging.basicConfig(
        level=getattr(logging, level, logging.INFO),
        format="%(asctime)s %(levelname)s %(message)s",
    )


def load_config():
    candidates = []
    env_path = os.getenv("CONFIG_FILE")
    if env_path:
        candidates.append(env_path)
    candidates.extend(DEFAULT_CONFIG_PATHS)
    for p in candidates:
        path = Path(p)
        if not path.is_absolute():
            path = BASE_DIR / path
        if path.exists():
            try:
                data = json.loads(path.read_text(encoding="utf-8"))
                if isinstance(data, dict):
                    LOG.info("Config cargada: %s", path)
                    return data
                LOG.warning("Config inválida (no es objeto): %s", path)
            except Exception as e:
                LOG.warning("No se pudo leer config %s: %s", path, e)
    LOG.info("Usando configuración por defecto")
    return {}


def cfg(config, key, env_name=None, default=None):
    if env_name:
        env_val = os.getenv(env_name)
        if env_val is not None and env_val != "":
            return env_val
    if key in config and config[key] is not None:
        return config[key]
    if default is not None:
        return default
    return DEFAULTS.get(key)


def parse_bool(val, default=False):
    if val is None:
        return default
    if isinstance(val, bool):
        return val
    return str(val).strip().lower() in {"1", "true", "yes", "y", "on", "si", "sí"}


def parse_list(val):
    if val is None:
        return []
    if isinstance(val, list):
        return [str(x).strip() for x in val if str(x).strip()]
    if isinstance(val, str):
        return [s.strip() for s in val.split(",") if s.strip()]
    return []


def get_tz(config):
    name = str(cfg(config, "timezone", "TIMEZONE", DEFAULTS["timezone"]))
    try:
        return ZoneInfo(name)
    except Exception:
        LOG.warning("Zona horaria inválida '%s', usando UTC", name)
        return timezone.utc


def get_course_mappings(config):
    mappings = dict(DEFAULTS["course_mappings"])
    cfg_map = config.get("course_mappings", {})
    if isinstance(cfg_map, dict):
        for k, v in cfg_map.items():
            if k and v:
                mappings[str(k).strip()] = str(v).strip()
    raw = os.getenv("COURSE_MAPPINGS")
    if raw:
        try:
            extra = json.loads(raw)
            if isinstance(extra, dict):
                for k, v in extra.items():
                    if k and v:
                        mappings[str(k).strip()] = str(v).strip()
        except Exception as e:
            LOG.warning("No se pudo parsear COURSE_MAPPINGS: %s", e)
    return mappings


def get_reminder_windows(config):
    raw = cfg(config, "reminder_windows", "REMINDER_WINDOWS", DEFAULTS["reminder_windows"])
    presets = {
        "24h": (23 * 60, 24 * 60 + 30),
        "12h": (11 * 60 + 30, 12 * 60 + 30),
        "6h": (5 * 60 + 30, 6 * 60 + 30),
        "3h": (2 * 60 + 30, 3 * 60 + 30),
        "1h": (45, 75),
        "30m": (20, 40),
    }
    if isinstance(raw, dict):
        windows = {}
        for k, v in raw.items():
            if isinstance(v, (list, tuple)) and len(v) == 2:
                try:
                    windows[str(k)] = (int(v[0]), int(v[1]))
                except Exception:
                    pass
        return windows or {"24h": presets["24h"], "3h": presets["3h"]}
    if isinstance(raw, list):
        raw = ",".join(str(x) for x in raw)
    s = str(raw)
    try:
        parsed = json.loads(s)
        if isinstance(parsed, dict):
            windows = {}
            for k, v in parsed.items():
                if isinstance(v, (list, tuple)) and len(v) == 2:
                    windows[str(k)] = (int(v[0]), int(v[1]))
            return windows or {"24h": presets["24h"], "3h": presets["3h"]}
    except Exception:
        pass
    windows = {}
    for part in s.split(","):
        p = part.strip().lower()
        if p in presets:
            windows[p] = presets[p]
    return windows or {"24h": presets["24h"], "3h": presets["3h"]}


def load_state():
    if not SENT_FILE.exists():
        return {"reminders": set(), "events": {}, "notify_new": False}
    try:
        data = json.loads(SENT_FILE.read_text(encoding="utf-8"))
        if isinstance(data, list):
            return {"reminders": set(str(x) for x in data), "events": {}, "notify_new": False}
        if isinstance(data, dict):
            reminders = data.get("reminders", [])
            if isinstance(reminders, dict):
                reminders = list(reminders.keys())
            if not isinstance(reminders, list):
                reminders = []
            events = data.get("events", {})
            if not isinstance(events, dict):
                events = {}
            notify_new = "events" in data
            return {
                "reminders": set(str(x) for x in reminders),
                "events": events,
                "notify_new": notify_new,
            }
    except Exception as e:
        LOG.warning("No se pudo leer estado %s: %s", SENT_FILE, e)
    return {"reminders": set(), "events": {}, "notify_new": False}


def save_state(reminders, events):
    state = {"reminders": sorted(reminders), "events": events}
    SENT_FILE.write_text(
        json.dumps(state, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )


def purge_state(reminders, events, now, keep_days):
    cutoff = now - timedelta(days=max(1, int(keep_days)))
    new_reminders = set()
    for key in reminders:
        parts = str(key).rsplit("|", 2)
        if len(parts) == 3:
            try:
                due = datetime.fromisoformat(parts[1])
                if due.tzinfo is None:
                    due = due.replace(tzinfo=timezone.utc)
                if due >= cutoff:
                    new_reminders.add(key)
                    continue
            except Exception:
                pass
        new_reminders.add(key)
    new_events = {}
    for uid, fp in events.items():
        if not isinstance(fp, dict):
            continue
        due_s = fp.get("due")
        try:
            due = datetime.fromisoformat(due_s)
            if due.tzinfo is None:
                due = due.replace(tzinfo=timezone.utc)
            if due >= cutoff:
                new_events[uid] = fp
        except Exception:
            new_events[uid] = fp
    return new_reminders, new_events


def to_datetime(value):
    if value is None:
        return None, None
    dt = value.dt if hasattr(value, "dt") else value
    if isinstance(dt, datetime):
        local = dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)
        return local.astimezone(timezone.utc), local
    if hasattr(dt, "year") and hasattr(dt, "month") and hasattr(dt, "day"):
        try:
            utc = datetime(dt.year, dt.month, dt.day, 23, 59, 59, tzinfo=timezone.utc)
            local = datetime(dt.year, dt.month, dt.day, tzinfo=timezone.utc)
            return utc, local
        except Exception:
            return None, None
    return None, None


def fmt_12h(dt):
    h = dt.hour % 12 or 12
    ampm = "AM" if dt.hour < 12 else "PM"
    return f"{h}:{dt.minute:02d} {ampm}"


def fmt_dt(local, kind):
    if kind == "date":
        return f"{local.day:02d}/{local.month:02d}/{local.year} (todo el día)"
    tzname = local.tzname() or ""
    suffix = f" {tzname}" if tzname else ""
    return f"{local.day:02d}/{local.month:02d}/{local.year} {fmt_12h(local)}{suffix}"


def get_start_info(component):
    val = component.get("DTSTART") or component.get("DTSTAMP")
    if not val:
        return None, None, "date"
    utc, local = to_datetime(val)
    if not utc or not local:
        return None, None, "date"
    raw = val.dt if hasattr(val, "dt") else val
    kind = "datetime" if isinstance(raw, datetime) else "date"
    return utc, local, kind


def get_end_info(component):
    for field in ("DUE", "DTEND", "DTSTART"):
        val = component.get(field)
        if not val:
            continue
        utc, local = to_datetime(val)
        if not utc or not local:
            continue
        raw = val.dt if hasattr(val, "dt") else val
        kind = "datetime" if isinstance(raw, datetime) else "date"
        return utc, local, kind, field
    return None, None, "date", None


def normalize_course(text, mappings):
    t = " ".join(str(text).split()).strip()
    if not t:
        return "N/A"
    for code, name in mappings.items():
        if re.search(rf"\b{re.escape(code)}\b", t, re.IGNORECASE):
            return name
    if "/" in t:
        parts = [p.strip() for p in t.split("/") if p.strip()]
        if parts:
            t = parts[-1]
    if " - " in t:
        parts = [p.strip() for p in t.split(" - ") if p.strip()]
        for p in reversed(parts):
            if re.search(r"[A-Za-zÁÉÍÓÚáéíóúñÑ]{3,}", p) and not re.fullmatch(r"[A-Z]{2,}-?\d[\w-]*", p):
                t = p
                break
        else:
            t = parts[-1]
    t = re.sub(r"\s*\([^)]*\)\s*$", "", t).strip() or t
    return t


def get_course(component, mappings):
    raw = None
    cats = component.get("CATEGORIES")
    if cats:
        items = cats.cats if hasattr(cats, "cats") else cats
        if isinstance(items, (list, tuple)):
            texts = [str(x).strip() for x in items if str(x).strip()]
            raw = ", ".join(texts) if texts else None
        else:
            text = str(items).strip()
            raw = text or None
    if not raw:
        desc = component.get("DESCRIPTION")
        if desc:
            d = str(desc)
            for line in d.replace("\\n", "\n").splitlines():
                low = line.lower()
                for prefix in ("course:", "curso:", "materia:", "asignatura:"):
                    if low.startswith(prefix):
                        raw = line.split(":", 1)[1].strip() or None
                        break
                if raw:
                    break
    if not raw:
        loc = component.get("LOCATION")
        if loc and str(loc).strip():
            raw = str(loc).strip()
    if not raw:
        return "N/A"
    return normalize_course(raw, mappings)


def get_url(component):
    url = component.get("URL")
    if url:
        u = str(url).strip()
        if u.startswith("http://") or u.startswith("https://"):
            return u
    desc = str(component.get("DESCRIPTION") or "")
    m = re.search(r"https?://[^\s\"'<>]+", desc)
    return m.group(0).rstrip(".,;)") if m else None


def is_completed(component):
    status = str(component.get("STATUS") or "").strip().upper()
    if status in {"CANCELLED", "COMPLETED"}:
        return True
    if component.get("COMPLETED"):
        return True
    pc = component.get("PERCENT-COMPLETE")
    if pc is not None:
        try:
            if int(str(pc)) >= 100:
                return True
        except Exception:
            pass
    summary = str(component.get("SUMMARY") or "")
    description = str(component.get("DESCRIPTION") or "")
    text = f"{summary} {description}".lower()
    if re.search(r"\b(deber[ií]a|should be)\b", text):
        return False
    patterns = [
        r"\by[ao] entregad[oa]\b", r"\bentregado\b", r"\bentregada\b",
        r"\bsubmitted\b", r"\bcompleted\b", r"\bcompletado\b",
        r"\bcompletada\b", r"\bfinalizado\b", r"\bfinalizada\b",
    ]
    return any(re.search(p, text) for p in patterns)


def post_with_retry(url, payload, timeout=30, attempts=3):
    last = None
    for i in range(attempts):
        try:
            resp = requests.post(url, json=payload, timeout=timeout)
            if resp.status_code == 429:
                retry_after = int(resp.headers.get("Retry-After", "5"))
                time.sleep(min(max(retry_after, 1), 30))
                continue
            resp.raise_for_status()
            return resp
        except Exception as e:
            last = e
            if i < attempts - 1:
                time.sleep(2 * (i + 1))
    raise last


def send_telegram(token, chat_id, text):
    url = f"https://api.telegram.org/bot{token}/sendMessage"
    resp = post_with_retry(
        url,
        {"chat_id": chat_id, "text": text, "disable_web_page_preview": True},
    )
    data = resp.json()
    if not data.get("ok"):
        raise RuntimeError(f"Telegram API error: {data}")


def fetch_ics(url):
    last = None
    for i in range(3):
        try:
            resp = requests.get(url, timeout=30, headers={"User-Agent": "aula-notifier/1.0"})
            resp.raise_for_status()
            return resp.content
        except Exception as e:
            last = e
            if i < 2:
                time.sleep(2 * (i + 1))
    raise last


def in_quiet_hours(local_now, quiet_hours):
    raw = str(quiet_hours or "").strip()
    if not raw or "-" not in raw:
        return False
    try:
        a, b = raw.split("-", 1)
        sh, sm = [int(x) for x in a.strip().split(":")]
        eh, em = [int(x) for x in b.strip().split(":")]
        start = sh * 60 + sm
        end = eh * 60 + em
        cur = local_now.hour * 60 + local_now.minute
        if start <= end:
            return start <= cur < end
        return cur >= start or cur < end
    except Exception:
        LOG.warning("QUIET_HOURS inválido: %s", raw)
        return False


def should_ignore_event(summary, course, ignore_courses, ignore_keywords):
    c = (course or "").lower()
    s = (summary or "").lower()
    if any(x.lower() in c for x in ignore_courses):
        return True
    if any(x.lower() in s for x in ignore_keywords):
        return True
    return False


def main():
    setup_logging()
    config = load_config()

    ics_url = os.getenv("ICS_URL")
    token = os.getenv("TELEGRAM_TOKEN")
    chat_id = os.getenv("CHAT_ID")
    if not ics_url or not token or not chat_id:
        missing = [k for k, v in {"ICS_URL": ics_url, "TELEGRAM_TOKEN": token, "CHAT_ID": chat_id}.items() if not v]
        LOG.error("Faltan variables de entorno: %s", ", ".join(missing))
        return 1

    tz = get_tz(config)
    mappings = get_course_mappings(config)
    windows = get_reminder_windows(config)
    notify_new = parse_bool(cfg(config, "notify_new_tasks", "NOTIFY_NEW_TASKS", True), True)
    notify_updates = parse_bool(cfg(config, "notify_due_changes", "NOTIFY_DUE_CHANGES", True), True)
    quiet_hours = str(cfg(config, "quiet_hours", "QUIET_HOURS", ""))
    ignore_courses = parse_list(cfg(config, "ignore_courses", "IGNORE_COURSES", []))
    ignore_keywords = parse_list(cfg(config, "ignore_keywords", "IGNORE_KEYWORDS", []))
    keep_days = int(cfg(config, "state_keep_days", "STATE_KEEP_DAYS", DEFAULTS["state_keep_days"]))

    content = fetch_ics(ics_url)
    cal = Calendar.from_ical(content)

    state = load_state()
    reminders = state["reminders"]
    known_events = state["events"]
    baseline_done = state["notify_new"]

    now = datetime.now(timezone.utc)
    local_now = now.astimezone(tz)
    quiet = in_quiet_hours(local_now, quiet_hours)
    if quiet:
        LOG.info("En horario silencioso (%s)", local_now.strftime("%H:%M %Z"))

    pruned_reminders, pruned_events = purge_state(reminders, known_events, now, keep_days)
    changed = len(pruned_reminders) != len(reminders) or len(pruned_events) != len(known_events)
    reminders, known_events = pruned_reminders, pruned_events

    events_seen = upcoming = sent_count = 0
    discovered_courses = set()

    for component in cal.walk():
        if component.name != "VEVENT":
            continue
        events_seen += 1

        end_utc, end_local, end_kind, _ = get_end_info(component)
        if not end_utc or end_utc <= now:
            continue

        upcoming += 1
        summary = str(component.get("SUMMARY") or "(Sin título)").strip()
        course = get_course(component, mappings)
        if course and course != "N/A":
            discovered_courses.add(course)
        uid = str(component.get("UID") or "").strip() or f"no-uid::{summary}::{end_utc.isoformat()}"
        event_url = get_url(component)

        if should_ignore_event(summary, course, ignore_courses, ignore_keywords):
            LOG.info("Omitido por filtro: %s", summary)
            continue

        start_utc, start_local, start_kind = get_start_info(component)
        if not start_local:
            start_local, start_kind = end_local, end_kind
        if not start_utc:
            start_utc = end_utc

        start_text = fmt_dt(start_local, start_kind)
        local_end = end_local.astimezone(tz) if end_local.tzinfo else end_local.replace(tzinfo=tz)
        end_text = fmt_dt(local_end, end_kind)
        completed = is_completed(component)

        prev = known_events.get(uid)
        current_fp = {"start": start_utc.isoformat(), "due": end_utc.isoformat(), "summary": summary}
        is_new = prev is None
        due_changed = prev is not None and prev.get("due") != current_fp["due"]

        if is_new and baseline_done and notify_new and not completed and not quiet:
            msg = f"ℹ️ Tarea nueva en {course}: {summary}\nTienes del {start_text} hasta el {end_text} para entregarla."
            if event_url:
                msg += f"\n{event_url}"
            try:
                send_telegram(token, chat_id, msg)
                LOG.info("Aviso nueva tarea: %s", summary)
                sent_count += 1
            except Exception as e:
                LOG.error("Error enviando aviso nueva tarea '%s': %s", summary, e)

        if due_changed and baseline_done and notify_updates and not completed and not quiet:
            msg = f"ℹ️ Fecha actualizada en {course}: {summary}\nAhora tienes del {start_text} hasta el {end_text} para entregarla."
            if event_url:
                msg += f"\n{event_url}"
            try:
                send_telegram(token, chat_id, msg)
                LOG.info("Aviso cambio de fecha: %s", summary)
                sent_count += 1
            except Exception as e:
                LOG.error("Error enviando aviso cambio '%s': %s", summary, e)

        if known_events.get(uid) != current_fp:
            known_events[uid] = current_fp
            changed = True

        if completed:
            LOG.info("Omitido (entregado/completado): %s", summary)
            continue

        minutes_left = (end_utc - now).total_seconds() / 60.0
        today = local_now.date()
        due_day = local_end.date()

        for label, (low, high) in windows.items():
            if not (low <= minutes_left <= high):
                continue
            key = f"{uid}|{end_utc.isoformat()}|win:{label}"
            if key in reminders:
                continue
            if quiet:
                LOG.info("Silencioso, omitiendo %s para %s", label, summary)
                continue
            human = {
                "24h": "24 horas", "12h": "12 horas", "6h": "6 horas",
                "3h": "3 horas", "1h": "1 hora", "30m": "30 minutos",
            }.get(label, label)
            msg = f"⏰ Vence en ~{human}\nTarea: {summary}\nMateria: {course}\nEntrega: {end_text}"
            if event_url:
                msg += f"\n{event_url}"
            try:
                send_telegram(token, chat_id, msg)
                LOG.info("Aviso %s: %s", label, summary)
                reminders.add(key)
                changed = True
                sent_count += 1
            except Exception as e:
                LOG.error("Error enviando aviso %s '%s': %s", label, summary, e)

        day_label = None
        if due_day == today:
            day_label = "hoy"
            hora = fmt_12h(local_end) if end_kind == "datetime" else "todo el día"
            day_msg = f"⏰ Recordatorio\nTarea: {summary}\nMateria: {course}\nEsta tarea vence hoy a las {hora}."
        elif due_day == today + timedelta(days=1):
            day_label = "manana"
            day_msg = f"⏰ Recordatorio\nTarea: {summary}\nMateria: {course}\nEsta tarea: {summary}, vence mañana ({end_text})."

        if day_label:
            key = f"{uid}|{end_utc.isoformat()}|{day_label}"
            if key not in reminders:
                if not quiet:
                    if event_url:
                        day_msg += f"\n{event_url}"
                    try:
                        send_telegram(token, chat_id, day_msg)
                        LOG.info("Aviso %s: %s", day_label, summary)
                        reminders.add(key)
                        changed = True
                        sent_count += 1
                    except Exception as e:
                        LOG.error("Error enviando aviso %s '%s': %s", day_label, summary, e)
            else:
                LOG.debug("Ya enviado (%s): %s", day_label, summary)
        else:
            days_left = (due_day - today).days
            LOG.info("Sin aviso de vencimiento: '%s' vence en %s día(s) (%s)", summary, days_left, end_text)

    if not baseline_done:
        # mark baseline done by saving events; prevent mass "new task" notifications
        # notify_new flag in state indicates baseline already saved
        pass

    # Persist baseline marker by always saving when state file missing or baseline not done
    if changed or not SENT_FILE.exists() or not baseline_done:
        save_state(reminders, known_events)

    try:
        COURSES_FILE.parent.mkdir(parents=True, exist_ok=True)
        old = []
        if COURSES_FILE.exists():
            old_data = json.loads(COURSES_FILE.read_text(encoding="utf-8"))
            if isinstance(old_data, list):
                old = [str(x).strip() for x in old_data if str(x).strip()]
        merged = sorted(set(old) | discovered_courses)
        if merged != old:
            COURSES_FILE.write_text(json.dumps(merged, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
            LOG.info("Cursos detectados actualizados: %s", len(merged))
    except Exception as e:
        LOG.warning("No se pudo actualizar courses.json: %s", e)

    LOG.info(
        "Resumen: eventos=%s, próximos=%s, avisos_enviados=%s, baseline=%s",
        events_seen, upcoming, sent_count, baseline_done,
    )
    return 0


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except KeyboardInterrupt:
        raise SystemExit(130)
    except Exception:
        logging.exception("Error fatal")
        raise SystemExit(1)
