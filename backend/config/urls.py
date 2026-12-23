from django.urls import path

from clinic import api

urlpatterns = [
    path("auth/sessions", api.WaleraController.as_view()),  # for Walera; Caddy does not expose it
]
