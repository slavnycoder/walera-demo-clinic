"""Every request to Django, on django-modern-rest."""

from http import HTTPStatus

import msgspec
from django.utils import timezone
from dmr import APIError, Body, Controller, ResponseSpec, modify
from dmr.errors import ErrorType
from dmr.plugins.msgspec import MsgspecSerializer

from clinic import access, tokens
from clinic.models import Outage, Person
from clinic.snapshot import Rows, open_chart

TTL_SECONDS = 4  # how soon an open stream learns that its rights have changed


def error(status: HTTPStatus) -> ResponseSpec:
    return ResponseSpec(Controller.error_model, status_code=status)


class ClinicController(Controller[MsgspecSerializer]):
    def refusal(self, status: HTTPStatus, text: str) -> APIError:
        return APIError(self.format_error(text, error_type=ErrorType.security), status_code=status)

    def person(self) -> Person:
        person = tokens.person_of(self.request)
        if person is None:
            raise self.refusal(HTTPStatus.UNAUTHORIZED, "invalid or expired token")
        return person


# --- Walera ---


class WaleraRequest(msgspec.Struct):
    channel: str
    snapshot: bool


class WaleraGrant(msgspec.Struct, omit_defaults=True):
    user_id: str
    tables: access.Columns
    ttl_seconds: int  # no default: it would be omitted
    initial_data: Rows | None = None


class WaleraController(ClinicController):
    """Walera asks here who may open a stream, and for the state of the chart."""

    @modify(
        status_code=HTTPStatus.OK,  # a POST answers 201 by default, which Walera refuses
        extra_responses=[
            error(HTTPStatus.UNAUTHORIZED), error(HTTPStatus.FORBIDDEN), error(HTTPStatus.SERVICE_UNAVAILABLE),
        ],
    )
    def post(self, parsed_body: Body[WaleraRequest]) -> WaleraGrant:
        if Outage.objects.filter(until__gt=timezone.now()).exists():
            raise self.refusal(HTTPStatus.SERVICE_UNAVAILABLE, "the permission check is down")
        person = self.person()
        chart = open_chart(person, parsed_body.channel, with_rows=parsed_body.snapshot)
        if chart is None:
            raise self.refusal(HTTPStatus.FORBIDDEN, "not allowed")
        tables, rows = chart
        return WaleraGrant(user_id=person.pk, tables=tables, ttl_seconds=TTL_SECONDS, initial_data=rows)
