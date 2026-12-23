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
CHILDREN = ("vitals", "notes", "invoices")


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


def test_a_write_touches_its_patient_and_no_other() -> None:
    with reaches_only(1):
        Patient.objects.filter(pk=1).update(diagnosis="Benign cyst")
    with reaches_only(1):
        Note.objects.create(patient_id=1, author="Dr. Maria Lindt", text="Good news")
    with reaches_only(1):
        Vitals.objects.filter(patient=1).update(pulse=99)
    with reaches_only(2):
        Invoice.objects.filter(patient=2, paid=False).update(paid=True)
    with reaches_only(1):
        Note.objects.filter(patient=1).delete()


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
    Patient.objects.filter(pk=1).update(diagnosis="Benign cyst")
    Note.objects.create(patient_id=1, author="Dr. Maria Lindt", text="Good news")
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
