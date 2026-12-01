from django.urls import path

from . import api

urlpatterns = [
    path("ai-models", api.AiModelsView.as_view()),
]
