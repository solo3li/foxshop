import inngest
from core.inngest_client import inngest_client
from apps.accounts.account_lifecycle import process_due_scheduled_deletions


@inngest_client.create_function(
    fn_id="daily-scheduled-account-deletions",
    trigger=inngest.TriggerCron(cron="0 2 * * *"),  # Daily at 02:00 UTC
)
def fn_daily_scheduled_account_deletions(ctx: inngest.ContextSync) -> dict:
    return ctx.step.run("process-due-account-deletions", process_due_scheduled_deletions)


account_inngest_functions = [
    fn_daily_scheduled_account_deletions,
]
