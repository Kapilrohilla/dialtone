from django.urls import path

from . import api

# Included before calls.urls, so "api/calls/outbound" is never read as a room name.
urlpatterns = [
    path("outbound-trunks", api.TrunkListView.as_view()),
    path("outbound-trunks/<int:pk>", api.TrunkDetailView.as_view()),
    path("outbound-trunks/<int:pk>/test-call", api.TrunkTestCallView.as_view()),
    path("calls/outbound", api.OutboundCallView.as_view()),
    path("calls/outbound/<int:pk>", api.OutboundCallDetailView.as_view()),
    path("calls/outbound/<int:pk>/hang-up", api.OutboundHangUpView.as_view()),
]
