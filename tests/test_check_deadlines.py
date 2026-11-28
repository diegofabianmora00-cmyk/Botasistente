import os
import sys
import unittest
from datetime import datetime, timezone
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import check_deadlines as cd


class TestCheckDeadlines(unittest.TestCase):
    def test_fmt_12h(self):
        tz = timezone.utc
        self.assertEqual(cd.fmt_12h(datetime(2026, 1, 1, 0, 5, tzinfo=tz)), "12:05 AM")
        self.assertEqual(cd.fmt_12h(datetime(2026, 1, 1, 12, 0, tzinfo=tz)), "12:00 PM")
        self.assertEqual(cd.fmt_12h(datetime(2026, 1, 1, 15, 30, tzinfo=tz)), "3:30 PM")

    def test_normalize_course_mapping(self):
        m = {"ING-003": "ingles7-9"}
        self.assertEqual(cd.normalize_course("Curso ING-003 / Algo", m), "ingles7-9")

    def test_purge_state(self):
        now = datetime(2026, 11, 28, tzinfo=timezone.utc)
        reminders = {
            "uid1|2026-12-10T00:00:00+00:00|hoy",
            "uid2|2026-10-01T00:00:00+00:00|hoy",
        }
        events = {
            "a": {"due": "2026-12-01T00:00:00+00:00"},
            "b": {"due": "2026-09-01T00:00:00+00:00"},
        }
        with mock.patch.dict(os.environ, {"STATE_KEEP_DAYS": "45"}, clear=False):
            r, e = cd.purge_state(reminders, events, now)
        self.assertIn("uid1|2026-12-10T00:00:00+00:00|hoy", r)
        self.assertNotIn("uid2|2026-10-01T00:00:00+00:00|hoy", r)
        self.assertIn("a", e)
        self.assertNotIn("b", e)

    def test_should_ignore(self):
        with mock.patch.dict(os.environ, {"IGNORE_COURSES": "ingles", "IGNORE_KEYWORDS": "foro"}, clear=False):
            self.assertTrue(cd.should_ignore_event("Algo", "ingles7-9"))
            self.assertTrue(cd.should_ignore_event("Foro de prueba", "Matemática"))
            self.assertFalse(cd.should_ignore_event("Tarea", "Matemática"))

    def test_in_quiet_hours(self):
        with mock.patch.dict(os.environ, {"QUIET_HOURS": "23:00-07:00"}, clear=False):
            self.assertTrue(cd.in_quiet_hours(datetime(2026,1,1,23,30,tzinfo=timezone.utc)))
            self.assertTrue(cd.in_quiet_hours(datetime(2026,1,1,6,59,tzinfo=timezone.utc)))
            self.assertFalse(cd.in_quiet_hours(datetime(2026,1,1,12,0,tzinfo=timezone.utc)))


if __name__ == "__main__":
    unittest.main()
