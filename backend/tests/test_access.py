import time
from datetime import timedelta

import pytest
from django.db import connection
from django.utils import timezone

from clinic import tokens
from clinic.models import CareTeam, Consent, Outage
from tests.conftest import ask, ask_again, post

pytestmark = pytest.mark.usefixtures("clinic")

# Written out: this is what leaves the server.
VITALS = ["id", "patient_id", "pulse"]
NOTES = ["id", "patient_id", "author", "text"]
INVOICES = ["id", "patient_id", "title", "amount", "paid"]
DOCTOR = {"patients": ["id", "name", "room", "diagnosis"], "vitals": VITALS, "notes": NOTES}
RECEPTIONIST = {"patients": ["id", "name", "room", "insurance_no"], "invoices": INVOICES}
PATIENT = {"patients": ["id", "name", "room", "insurance_no"], "vitals": VITALS, "invoices": INVOICES}
PATIENT_TOLD = PATIENT | {"patients": ["id", "name", "room", "insurance_no", "diagnosis"]}
ROWS = {"patients": 1, "vitals": 1, "notes": 1, "invoices": 2}


def expect_record(username: str, patient_id: int, tables: dict[str, list[str]]) -> None:
    status, answer = ask(username, f"patients:{patient_id}")
    assert status == 200
    assert (answer["user_id"], answer["ttl_seconds"]) == (username, 4)
    assert {table: sorted(columns) for table, columns in answer["tables"].items()} == {
        table: sorted(columns) for table, columns in tables.items()
    }
    rows = answer["initial_data"]
    assert {table: len(found) for table, found in rows.items()} == {table: ROWS[table] for table in tables}
    for table, found in rows.items():
        for row in found:
            assert sorted(row) == sorted(tables[table])
            assert row["id" if table == "patients" else "patient_id"] == patient_id


@pytest.mark.parametrize(
    ("username", "patient_id", "tables"),
    [("doctor", 1, DOCTOR), ("receptionist", 1, RECEPTIONIST), ("receptionist", 2, RECEPTIONIST),
     ("patient", 1, PATIENT), ("outsider", 2, DOCTOR)],
)
def test_grant_and_snapshot(username: str, patient_id: int, tables: dict[str, list[str]]) -> None:
    expect_record(username, patient_id, tables)


@pytest.mark.parametrize(("username", "patient_id"), [("doctor", 2), ("patient", 2), ("outsider", 1)])
def test_a_record_of_somebody_else(username: str, patient_id: int) -> None:
    status, answer = ask(username, f"patients:{patient_id}")
    assert status == 403
    assert "initial_data" not in answer


@pytest.mark.parametrize("username", ["doctor", "receptionist", "patient", "outsider"])
@pytest.mark.parametrize(
    "channel",
    ["patients:all", "notes:1", "notes:all", "people:doctor", "patients:01", "patients:+1", "patients:١",
     "patients:", "patients", "", "patients:0", "patients:3", "patients:99999999999999999999"],
)
def test_only_single_records_can_be_opened(username: str, channel: str) -> None:
    assert ask(username, channel)[0] == 403


def test_consent_opens_the_diagnosis_to_the_patient() -> None:
    Consent.objects.create(patient_id=1)
    expect_record("patient", 1, PATIENT_TOLD)
    expect_record("receptionist", 1, RECEPTIONIST)


def test_a_doctor_taken_off_the_case() -> None:
    CareTeam.objects.filter(doctor="doctor").delete()
    assert ask_again("doctor", "patients:1")[0] == 403


def test_no_rows_on_refresh() -> None:
    status, answer = ask_again("doctor", "patients:1")
    assert status == 200
    assert "initial_data" not in answer
    assert "expires_at" not in answer
    assert answer["tables"] == ask("doctor", "patients:1")[1]["tables"]


def test_a_stream_ends_with_its_token() -> None:
    before = time.time()
    expires_at = ask("doctor", "patients:1")[1]["expires_at"]
    assert before + 60 <= expires_at <= time.time() + 61


@pytest.mark.parametrize("secret", ["", "x", "demo"])
def test_only_walera_gets_an_answer(secret: str) -> None:
    good = tokens.issue("doctor", 60)
    for body, token in (({"channel": "patients:1"}, good), ({"channel": "patients:1", "user_id": "doctor"}, None)):
        status, answer = post("/auth/permissions", body, token, secret)
        assert status == 503
        assert "tables" not in answer


def test_a_person_who_is_gone() -> None:
    assert ask_again("nobody", "patients:1")[0] == 401


def test_tokens() -> None:
    good = tokens.issue("doctor", 60)
    payload, _, signature = good.partition(":")
    of_patient = tokens.issue("patient", 60).partition(":")[2]
    for bad in ("", "x", good[:-1], f"{payload}:{of_patient}", f"{payload}x:{signature}",
                tokens.issue("doctor", -1), tokens.issue("nobody", 60)):
        assert post("/auth/permissions", {"channel": "patients:1"}, bad)[0] == 401, bad
    assert post("/auth/permissions", {"channel": "patients:1"})[0] == 401


def test_during_an_outage_nobody_gets_an_answer() -> None:
    Outage.objects.create(until=timezone.now() + timedelta(seconds=30))
    assert ask("doctor", "patients:1")[0] == 503
    Outage.objects.update(until=timezone.now())
    assert ask("doctor", "patients:1")[0] == 200


def test_amounts_are_text_as_walera_sends_them() -> None:
    assert ask("patient", "patients:1")[1]["initial_data"]["invoices"][0]["amount"] == "840.00"


def test_walera_gets_the_record_tables_only() -> None:
    with connection.cursor() as cursor:
        cursor.execute("SELECT tablename FROM pg_publication_tables WHERE pubname = 'walera_pub'")
        tables = {table for table, in cursor.fetchall()}
    assert tables == {"patients", "vitals", "notes", "invoices"}
