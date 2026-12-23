from django.urls import path

from clinic import api

urlpatterns = [
    path("api/token", api.TokenController.as_view()),
    path("api/patients/<int:patient_id>", api.PatientController.as_view()),
    path("api/demo", api.DemoController.as_view()),
    path("auth/sessions", api.WaleraController.as_view()),  # for Walera; Caddy does not expose it
]
