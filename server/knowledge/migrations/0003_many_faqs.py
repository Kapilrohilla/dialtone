from django.db import migrations


def link_existing_faqs(apps, schema_editor):
    """Until now every agent quoted the workspace FAQ without linking it. Link it to every agent that is not archived
    so callers keep hearing it now that a FAQ, like any document, reaches only the agents linked to it."""
    KnowledgeDocument = apps.get_model("knowledge", "KnowledgeDocument")
    Agent = apps.get_model("voiceagents", "Agent")
    for faq in KnowledgeDocument.objects.filter(kind="faq", archived=False):
        agents = Agent.objects.filter(workspace_id=faq.workspace_id).exclude(status="archived")
        for agent in agents:
            agent.knowledge.add(faq)


class Migration(migrations.Migration):

    dependencies = [
        ("knowledge", "0002_faq"),
        ("voiceagents", "0004_agent_disposition_list"),
    ]

    operations = [
        migrations.RemoveConstraint(model_name="knowledgedocument", name="one_faq_per_workspace"),
        migrations.RunPython(link_existing_faqs, migrations.RunPython.noop),
    ]
