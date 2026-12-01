from django.contrib import admin

from .models import QuestionAsk, QuestionGroup, QuestionScan

admin.site.register(QuestionScan)
admin.site.register(QuestionGroup)
admin.site.register(QuestionAsk)
