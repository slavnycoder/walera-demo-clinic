from collections.abc import Iterator
from concurrent.futures import ThreadPoolExecutor
from contextlib import contextmanager
from typing import Any

import pytest
from django.db import connection
from django.test import Client

from clinic import seed, tokens
from clinic.models import Invoice, Note, Patient, Vitals
from tests.conftest import ask, post

pytestmark = pytest.mark.usefixtures("clinic")
CHILDREN = ("vitals", "prescriptions", "notes", "invoices")


def write(username: str, column: str, value: Any, patient_id: int = 1) -> int:
    body = {"column": column, "value": value}
    return post(f"/api/patients/{patient_id}", body, tokens.issue(username, 60))[0]


def demo(**switch: bool) -> dict[str, Any]:
    status, state = post("/api/demo", switch)
    assert status == 200
    return state


def writers(table: str, column: str = "patient_id") -> set[tuple[int, str]]:
    """Which transactions wrote the rows of which patient."""
    with connection.cursor() as cursor:
        cursor.execute(f"SELECT DISTINCT {column}, xmin::text FROM {table}")
        return set(cursor.fetchall())


@contextmanager
def reaches_only(*patients: int) -> Iterator[None]:
    """Each patient is touched by a transaction of its own, together with its child rows."""
    children = lambda: set().union(*map(writers, CHILDREN))
    roots_before, children_before = writers("patients", "id"), children()
    yield
    roots = writers("patients", "id") - roots_before
    assert sorted(patient for patient, _ in roots) == sorted(patients)
    assert len({transaction for _, transaction in roots}) == len(patients)
    assert children() - children_before <= roots


@pytest.mark.parametrize(
    ("column", "allowed"),
    [("patients.diagnosis", "doctor"), ("notes.text", "doctor"), ("patients.room", "receptionist")],
)
def test_who_may_write(column: str, allowed: str) -> None:
    for username in ("doctor", "receptionist", "patient", "outsider"):
        assert write(username, column, "new") == (200 if username == allowed else 403), username
    assert post("/api/patients/1", {"column": column, "value": "new"})[0] == 401
    demo(care=False)
    assert write("doctor", column, "new") == 403


def test_writes_arrive_and_touch_one_patient() -> None:
    with reaches_only(1):
        assert write("doctor", "patients.diagnosis", "  Benign cyst ") == 200
    with reaches_only(1):
        assert write("doctor", "notes.text", "Good news") == 200
    with reaches_only(2):
        assert write("receptionist", "patients.room", "118", patient_id=2) == 200
    assert Patient.objects.get(pk=1).diagnosis == "Benign cyst"
    assert Patient.objects.get(pk=2).room == "118"
    note = Note.objects.latest("pk")
    assert (note.patient_id, note.author, note.text) == (1, "Dr. Maria Lindt", "Good news")


def test_writes_past_the_api_touch_the_patient_too() -> None:
    with reaches_only(1):
        Vitals.objects.filter(patient=1).update(pulse=99)
    with reaches_only(2):
        Invoice.objects.filter(patient=2, paid=False).update(paid=True)
    with reaches_only(1):
        Note.objects.filter(patient=1).delete()


@pytest.mark.parametrize("value", ["", "  \n", "x" * 201, "a\0b", None, 5, ["x"]])
def test_text_that_cannot_be_saved(value: Any) -> None:
    before = list(Patient.objects.values())
    assert write("doctor", "patients.diagnosis", value) == 400
    assert list(Patient.objects.values()) == before


def test_a_column_that_nobody_may_write() -> None:
    assert write("doctor", "patients.name", "Eve") == 400
    assert Patient.objects.get(pk=1).name == "Anna Weber"


def test_a_patient_that_does_not_exist() -> None:
    assert write("receptionist", "patients.room", "1", patient_id=99999999999999999999) == 403


def test_tokens_are_issued_to_the_four() -> None:
    status, answer = post("/api/token", {"user": "receptionist"})
    assert status == 200
    assert ask("", "patients:1", token=answer["token"])[1]["user_id"] == "receptionist"
    for body in ({"user": "root"}, {"user": "doctor", "seconds": 601}, {"user": "doctor", "seconds": 0}, {}):
        assert post("/api/token", body)[0] == 400, body


@pytest.mark.parametrize(
    ("host", "status"),
    [("localhost:9000", 200), ("127.0.0.1:8082", 200), ("backend:8000", 200), ("evil.example", 400), ("evil.example:8082", 400)],
)
def test_a_foreign_host_gets_nothing(host: str, status: int) -> None:
    """Otherwise a website could point its own name at 127.0.0.1 and read the answers."""
    client = Client(headers={"Host": host, "Authorization": f"Bearer {tokens.issue('doctor', 60)}"})
    for url, body in (("/api/token", {"user": "doctor"}), ("/auth/sessions", {"channel": "patients:1", "snapshot": True})):
        assert client.post(url, body, content_type="application/json").status_code == status, url


def test_switches() -> None:
    assert Client().get("/api/demo").json() == {"care": True, "consent": False, "outage": 0}
    assert demo(care=False)["care"] is False
    assert demo(care=False)["care"] is False  # twice is fine
    assert demo(care=True, consent=True) == {"care": True, "consent": True, "outage": 0}
    assert "diagnosis" in ask("patient", "patients:1")[1]["tables"]["patients"]
    assert demo(outage=True)["outage"] == 30
    assert ask("doctor", "patients:1")[0] == 503


def test_reset() -> None:
    write("doctor", "patients.diagnosis", "Benign cyst")
    write("doctor", "notes.text", "Good news")
    demo(care=False, consent=True, outage=True)
    with reaches_only(1, 2):
        assert demo(reset=True) == {"care": True, "consent": False, "outage": 0}
    assert Patient.objects.get(pk=1).diagnosis == seed.PATIENTS[1]["diagnosis"]
    assert Note.objects.count() == 2


def test_resets_at_the_same_moment() -> None:
    def reset(_: int) -> int:
        try:
            return post("/api/demo", {"reset": True})[0]
        finally:
            connection.close()

    with ThreadPoolExecutor(8) as pool:
        assert list(pool.map(reset, range(16))) == [200] * 16
