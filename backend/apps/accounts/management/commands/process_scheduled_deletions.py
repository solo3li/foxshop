from django.core.management.base import BaseCommand
from apps.accounts.account_lifecycle import process_due_scheduled_deletions


class Command(BaseCommand):
    help = "Process and permanently anonymize user accounts past their 30-day scheduled deletion window."

    def handle(self, *args, **options):
        summary = process_due_scheduled_deletions()
        self.stdout.write(
            self.style.SUCCESS(
                f"Processed scheduled deletions: processed={summary['processed']}, skipped={summary['skipped']}"
            )
        )
