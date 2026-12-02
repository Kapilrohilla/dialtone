from django.urls import path

from . import api

urlpatterns = [
    path("webhooks/endpoints", api.EndpointListView.as_view()),
    path("webhooks/endpoints/<int:pk>", api.EndpointView.as_view()),
    path("webhooks/endpoints/<int:pk>/rotate-secret", api.RotateSecretView.as_view()),
    path("webhooks/endpoints/<int:pk>/test", api.TestEventView.as_view()),
    path("webhooks/deliveries", api.DeliveryListView.as_view()),
    path("webhooks/deliveries/<int:pk>", api.DeliveryView.as_view()),
    path("webhooks/deliveries/<int:pk>/resend", api.ResendView.as_view()),
]
