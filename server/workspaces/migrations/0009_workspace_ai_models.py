from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('workspaces', '0008_workspace_webhook'),
    ]

    operations = [
        migrations.AddField(
            model_name='workspace',
            name='ai_models',
            field=models.JSONField(blank=True, default=dict),
        ),
    ]
