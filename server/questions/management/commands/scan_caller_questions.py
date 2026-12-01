"""Backfill caller questions (KAP-48): scan finished calls that have a report but no scan yet, one at a time.

    python manage.py scan_caller_questions --days 30
    python manage.py scan_caller_questions --workspace northwind --limit 200 --dry-run
"""
from datetime import timedelta

from django.conf import settings
from django.core.management.base import BaseCommand, CommandError
from django.utils import timezone

from calls.models import Call
from questions import run
from questions.models import QuestionScan


class Command(BaseCommand):
    help = "Scan finished calls without a caller-question scan (newest first)."

    def add_arguments(self, parser):
        parser.add_argument("--days", type=int, default=30, help="Only calls that started in the last N days.")
        parser.add_argument("--workspace", default="", help="Only this workspace (slug).")
        parser.add_argument("--limit", type=int, default=500, help="At most this many calls.")
        parser.add_argument("--retry-errors", action="store_true", help="Scan calls whose scan failed again.")
        parser.add_argument("--dry-run", action="store_true", help="Only count the calls.")

    def handle(self, *args, **opts):
        if not settings.GOOGLE_API_KEY and not opts["dry_run"]:
            raise CommandError("GOOGLE_API_KEY is not set.")
        qs = Call.objects.filter(workspace__isnull=False, report__isnull=False,
                                 started_at__gte=timezone.now() - timedelta(days=opts["days"]))
        if opts["workspace"]:
            qs = qs.filter(workspace__slug=opts["workspace"])
        if opts["retry_errors"]:
            QuestionScan.objects.filter(call__in=qs, status=QuestionScan.ERROR).delete()
        qs = qs.filter(question_scan__isnull=True).order_by("-started_at")[: opts["limit"]]
        calls = list(qs)
        self.stdout.write(f"{len(calls)} call(s) to scan")
        if opts["dry_run"]:
            return
        done = 0
        for call in calls:
            scan = run.create(call)
            if scan is None:
                continue
            run.run(scan.pk)
            scan.refresh_from_db()
            done += 1
            self.stdout.write(f"  {call.room}: {scan.status} ({scan.asks.count()} unanswered)")
        self.stdout.write(self.style.SUCCESS(f"scanned {done} call(s)"))
