"""Every request to Django, on django-modern-rest."""

import math
import threading
from datetime import timedelta
from http import HTTPStatus
from typing import Annotated, Literal

import msgspec
from django.utils import timezone
from dmr import APIError, Body, Controller, Path, ResponseSpec, modify
from dmr.errors import ErrorType
from dmr.plugins.msgspec import MsgspecSerializer

from clinic import access, seed, tokens
from clinic.models import CareTeam, Consent, Note, Outage, Patient, Person
from clinic.snapshot import Rows, open_chart

TTL_SECONDS = 4  # how soon an open stream learns that its rights have changed
OUTAGE_SECONDS = 30
# Two resets at once would collide in the database. A thread lock is enough: Django runs as one process.
switching = threading.Lock()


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


# --- The browser ---


class PatientPath(msgspec.Struct):
    patient_id: int


class Change(msgspec.Struct):
    column: Literal["patients.diagnosis", "patients.room", "notes.text"]
    # Not blank, and no NUL: PostgreSQL does not store it.
    value: Annotated[str, msgspec.Meta(max_length=200, pattern=r"^[^\x00]*[^\s\x00][^\x00]*$")]


class Saved(msgspec.Struct):
    saved: bool


class PatientController(ClinicController):
    @modify(
        status_code=HTTPStatus.OK,
        extra_responses=[error(HTTPStatus.UNAUTHORIZED), error(HTTPStatus.FORBIDDEN)],
    )
    def post(self, parsed_path: Path[PatientPath], parsed_body: Body[Change]) -> Saved:
        person, patient_id = self.person(), parsed_path.patient_id
        if not access.may_write(person, patient_id, parsed_body.column):
            raise self.refusal(HTTPStatus.FORBIDDEN, "not allowed")
        table, _, column = parsed_body.column.partition(".")
        value = parsed_body.value.strip()
        if table == "notes":
            Note.objects.create(patient_id=patient_id, author=person.name, text=value)
        else:
            Patient.objects.filter(pk=patient_id).update(**{column: value}, updated_at=timezone.now())
        return Saved(saved=True)


# --- What only a demo has. Anyone may call these. ---


class TokenRequest(msgspec.Struct):
    user: Literal["doctor", "receptionist", "patient", "outsider"]
    seconds: Annotated[int, msgspec.Meta(ge=1, le=600)] = 600


class Token(msgspec.Struct):
    token: str


class TokenController(ClinicController):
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


class DemoController(ClinicController):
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
