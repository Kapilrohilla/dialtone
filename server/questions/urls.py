from django.urls import path

from . import api

urlpatterns = [
    path("questions", api.QuestionListView.as_view()),
    path("questions/summary", api.QuestionSummaryView.as_view()),
    path("questions/agents", api.AgentChoicesView.as_view()),
    path("questions/<int:pk>", api.QuestionDetailView.as_view()),
    path("questions/<int:pk>/asks", api.QuestionAsksView.as_view()),
    path("questions/<int:pk>/resolve", api.ResolveView.as_view()),
    path("questions/<int:pk>/reject", api.RejectView.as_view()),
    path("questions/<int:pk>/reopen", api.ReopenView.as_view()),
    path("questions/<int:pk>/merge", api.MergeView.as_view()),
    path("questions/<int:pk>/draft-answer", api.DraftAnswerView.as_view()),
    path("workspace/question-settings", api.QuestionSettingsView.as_view()),
    path("workspace/question-settings/preview", api.QuestionSettingsPreviewView.as_view()),
]
