from django.urls import path

from clinic import api

urlpatterns = [
    path("api/token", api.TokenController.as_view()),
    path("api/demo", api.DemoController.as_view()),
    path("auth/permissions", api.WaleraController.as_view()),  # for Walera; Caddy does not expose it
]
