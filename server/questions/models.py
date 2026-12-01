"""Caller questions (KAP-48): what callers asked that the agent couldn't answer, grouped across calls.

A finished call gets one ``QuestionScan``; each question Gemini finds becomes a ``QuestionAsk``, matched to a
``QuestionGroup`` of the same question asked in other words. A group waits in "collecting" until enough different
callers asked it (``questions.prefs``), then needs review; a person answers it into the FAQ, a document, the script or
a workflow, or rejects it.
"""
from django.conf import settings
from django.db import models


class QuestionScan(models.Model):
    QUEUED, RUNNING, DONE, SKIPPED, ERROR = "queued", "running", "done", "skipped", "error"
    STATUSES = [(s, s.capitalize()) for s in (QUEUED, RUNNING, DONE, SKIPPED, ERROR)]
    ACTIVE = (QUEUED, RUNNING)

    call = models.OneToOneField("calls.Call", on_delete=models.CASCADE, related_name="question_scan")
    workspace = models.ForeignKey("workspaces.Workspace", on_delete=models.CASCADE, related_name="question_scans")
    agent_version = models.ForeignKey(
        "voiceagents.AgentVersion", null=True, blank=True, on_delete=models.SET_NULL, related_name="+"
    )
    status = models.CharField(max_length=10, choices=STATUSES, default=QUEUED, db_index=True)
    skipped_reason = models.CharField(max_length=40, blank=True, default="")
    error = models.TextField(blank=True, default="")  # user-safe; details go to the logs
    found = models.PositiveSmallIntegerField(default=0)  # questions Gemini returned, answered ones included
    model = models.CharField(max_length=80, blank=True, default="")
    tokens_in = models.PositiveIntegerField(default=0)
    tokens_out = models.PositiveIntegerField(default=0)
    attempts = models.PositiveSmallIntegerField(default=0)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-created_at", "-id"]

    def __str__(self):
        return f"question scan of {self.call.room} ({self.status})"


class QuestionGroup(models.Model):
    COLLECTING, NEEDS_REVIEW, ANSWERED, REJECTED, MERGED = "collecting", "needs_review", "answered", "rejected", "merged"
    STATUSES = [(COLLECTING, "Collecting"), (NEEDS_REVIEW, "Needs review"), (ANSWERED, "Answered"),
                (REJECTED, "Rejected"), (MERGED, "Merged")]
    OPEN = (COLLECTING, NEEDS_REVIEW)

    FAQ, DOCUMENT, SCRIPT, WORKFLOW = "faq", "document", "script", "workflow"
    DESTINATIONS = [(FAQ, "FAQ"), (DOCUMENT, "Knowledge document"), (SCRIPT, "Agent script"),
                    (WORKFLOW, "Workflow step")]

    workspace = models.ForeignKey("workspaces.Workspace", on_delete=models.CASCADE, related_name="question_groups")
    title = models.CharField(max_length=300)  # the question in plain English
    category = models.CharField(max_length=80, blank=True, default="")
    status = models.CharField(max_length=12, choices=STATUSES, default=COLLECTING, db_index=True)
    # Unit vector of the group (running mean of its asks' embeddings); [] when no embedding could be made.
    embedding = models.JSONField(default=list, blank=True)
    embed_n = models.PositiveIntegerField(default=0)
    # Counted in the workspace's window with its gap types and minimum call length (questions.grouping.recount).
    callers = models.PositiveIntegerField(default=0)
    asks = models.PositiveIntegerField(default=0)
    gap = models.CharField(max_length=12, blank=True, default="")  # the most common counted gap
    first_asked_at = models.DateTimeField(null=True, blank=True)
    last_asked_at = models.DateTimeField(null=True, blank=True, db_index=True)
    reopened = models.BooleanField(default=False)  # answered, then asked again on the new version
    draft_answer = models.TextField(blank=True, default="")
    draft_destination = models.CharField(max_length=10, blank=True, default="")
    draft_note = models.TextField(blank=True, default="")  # Gemini's one line on why the agent couldn't answer
    # Answered
    destination = models.CharField(max_length=10, choices=DESTINATIONS, blank=True, default="")
    answer = models.TextField(blank=True, default="")
    target = models.JSONField(default=dict, blank=True)  # {"document_id"} | {"agent_id"} | {"workflow_id", "step_id"}
    notify_again = models.BooleanField(default=True)  # reopen when callers keep asking on the new version
    resolved_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+"
    )
    resolved_at = models.DateTimeField(null=True, blank=True)
    # The first agent version published with the answer; set on publish (voiceagents.publish).
    resolved_in_version = models.ForeignKey(
        "voiceagents.AgentVersion", null=True, blank=True, on_delete=models.SET_NULL, related_name="+"
    )
    # Rejected
    reject_reason = models.TextField(blank=True, default="")
    rejected_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+"
    )
    rejected_at = models.DateTimeField(null=True, blank=True)
    merged_into = models.ForeignKey("self", null=True, blank=True, on_delete=models.SET_NULL, related_name="+")
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-callers", "-last_asked_at", "-id"]

    def __str__(self):
        return self.title


class QuestionAsk(models.Model):
    """One question one caller asked in one call, and how the agent replied."""

    ANSWERED, NOT_COVERED, GUESSED, PARTIAL = "answered", "not_covered", "guessed", "partial"
    GAPS = [(NOT_COVERED, "Couldn't answer"), (GUESSED, "Guessed"), (PARTIAL, "Partly covered")]
    VERDICTS = (ANSWERED, NOT_COVERED, GUESSED, PARTIAL)

    scan = models.ForeignKey(QuestionScan, on_delete=models.CASCADE, related_name="asks")
    group = models.ForeignKey(QuestionGroup, null=True, blank=True, on_delete=models.SET_NULL, related_name="ask_set")
    call = models.ForeignKey("calls.Call", on_delete=models.CASCADE, related_name="question_asks")
    workspace = models.ForeignKey("workspaces.Workspace", on_delete=models.CASCADE, related_name="question_asks")
    agent = models.ForeignKey("voiceagents.Agent", null=True, blank=True, on_delete=models.SET_NULL, related_name="+")
    agent_version = models.ForeignKey(
        "voiceagents.AgentVersion", null=True, blank=True, on_delete=models.SET_NULL, related_name="+"
    )
    caller_hash = models.CharField(max_length=64, db_index=True)  # sha256 of the caller number; never the number
    text = models.TextField()  # as the caller asked it
    text_en = models.CharField(max_length=300)  # the same question in plain English, used for grouping
    category = models.CharField(max_length=80, blank=True, default="")
    agent_reply = models.TextField(blank=True, default="")
    at_s = models.FloatField(null=True, blank=True)  # seconds into the call (and the recording)
    line = models.IntegerField(null=True, blank=True)  # transcript line of the question
    gap = models.CharField(max_length=12, choices=GAPS)
    call_duration_s = models.PositiveIntegerField(null=True, blank=True)
    asked_at = models.DateTimeField(db_index=True)
    embedding = models.JSONField(default=list, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-asked_at", "-id"]

    def __str__(self):
        return self.text_en
