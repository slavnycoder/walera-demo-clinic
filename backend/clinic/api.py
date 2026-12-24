"""Every request to Django, on django-modern-rest."""

import math
import threading
from datetime import timedelta
from http import HTTPStatus
from typing import Annotated, Literal

import msgspec
from django.conf import settings
from django.utils import timezone
from django.utils.crypto import constant_time_compare
from dmr import APIError, Body, Controller, ResponseSpec, modify
from dmr.errors import ErrorType
from dmr.plugins.msgspec import MsgspecSerializer

from clinic import access, seed, tokens
from clinic.models import CareTeam, Consent, Outage, Person
from clinic.snapshot import Rows, open_record

TTL_SECONDS = 4  # how soon an open stream learns that its rights have changed
OUTAGE_SECONDS = 30
# Two resets at once would collide in the database. A thread lock is enough: Django runs as one process.
switching = threading.Lock()


# --- Walera ---


class WaleraRequest(msgspec.Struct):
    channel: str
    user_id: str | None = None  # set for a stream that is open already


class WaleraGrant(msgspec.Struct, omit_defaults=True):
    user_id: str
    tables: access.Columns
    ttl_seconds: int  # no default: it would be omitted
    initial_data: Rows | None = None
    expires_at: int | None = None


def error(status: HTTPStatus) -> ResponseSpec:
    return ResponseSpec(Controller.error_model, status_code=status)


class WaleraController(Controller[MsgspecSerializer]):
    """Walera asks here who may open a stream, and for the state of the record."""

    @modify(
        status_code=HTTPStatus.OK,  # a POST answers 201 by default, which Walera refuses
        extra_responses=[
            error(HTTPStatus.UNAUTHORIZED), error(HTTPStatus.FORBIDDEN), error(HTTPStatus.SERVICE_UNAVAILABLE),
        ],
    )
    def post(self, parsed_body: Body[WaleraRequest]) -> WaleraGrant:
        if not constant_time_compare(self.request.headers.get("X-Walera-Secret", ""), settings.WALERA_AUTH_SECRET):
            raise self.refusal(HTTPStatus.SERVICE_UNAVAILABLE, "this is not Walera, or its secret is wrong")
        if Outage.objects.filter(until__gt=timezone.now()).exists():
            raise self.refusal(HTTPStatus.SERVICE_UNAVAILABLE, "the permission check is down")
        opening = parsed_body.user_id is None
        expires_at = None
        if opening:
            person, expires = tokens.person_of(self.request)
            expires_at = math.ceil(expires)  # the stream ends with the token it was opened with
        else:
            person = Person.objects.filter(pk=parsed_body.user_id).first()
        if person is None:
            raise self.refusal(HTTPStatus.UNAUTHORIZED, "invalid or expired token")
        record = open_record(person, parsed_body.channel, with_rows=opening)
        if record is None:
            raise self.refusal(HTTPStatus.FORBIDDEN, "not allowed")
        tables, rows = record
        return WaleraGrant(
            user_id=person.pk, tables=tables, ttl_seconds=TTL_SECONDS, initial_data=rows, expires_at=expires_at,
        )

    def refusal(self, status: HTTPStatus, text: str) -> APIError:
        return APIError(self.format_error(text, error_type=ErrorType.security), status_code=status)


# --- What only a demo has. Anyone may call these. ---


class TokenRequest(msgspec.Struct):
    user: Literal["doctor", "receptionist", "patient", "outsider"]
    seconds: Annotated[int, msgspec.Meta(ge=1, le=600)] = 600


class Token(msgspec.Struct):
    token: str


class TokenController(Controller[MsgspecSerializer]):
    @modify(status_code=HTTPStatus.OK)
    def post(self, parsed_body: Body[TokenRequest]) -> Token:
        """A token without a password. Your login goes here."""
        return Token(token=tokens.issue(parsed_body.user, parsed_body.seconds))


class Switch(msgspec.Struct):
    care: bool | None = None
    consent: bool | None = None
    outage: bool = False
    reset: bool = False


class DemoState(msgspec.Struct):
    care: bool
    consent: bool
    outage: int  # seconds left


class DemoController(Controller[MsgspecSerializer]):
    def get(self) -> DemoState:
        now = timezone.now()
        outage = Outage.objects.filter(until__gt=now).first()
        return DemoState(
            care=CareTeam.objects.filter(doctor="doctor", patient=1).exists(),
            consent=Consent.objects.filter(patient=1).exists(),
            outage=math.ceil((outage.until - now).total_seconds()) if outage else 0,
        )

    @modify(status_code=HTTPStatus.OK)
    def post(self, parsed_body: Body[Switch]) -> DemoState:
        with switching:
            if parsed_body.reset:
                seed.reset()
            if parsed_body.care is True:
                CareTeam.objects.get_or_create(doctor_id="doctor", patient_id=1)
            elif parsed_body.care is False:
                CareTeam.objects.filter(doctor="doctor", patient=1).delete()
            if parsed_body.consent is True:
                Consent.objects.get_or_create(patient_id=1)
            elif parsed_body.consent is False:
                Consent.objects.filter(patient=1).delete()
            if parsed_body.outage:
                until = timezone.now() + timedelta(seconds=OUTAGE_SECONDS)
                Outage.objects.update_or_create(pk=1, defaults={"until": until})
            return self.get()
