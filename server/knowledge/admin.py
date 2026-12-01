from django.contrib import admin

from .models import FaqEntry, KnowledgeDocument, KnowledgeRevision

admin.site.register(KnowledgeDocument)
admin.site.register(KnowledgeRevision)
admin.site.register(FaqEntry)
