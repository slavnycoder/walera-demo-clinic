"""The answer to Walera: the columns of access.py, and the rows read by the same columns."""

from typing import Any

from django.db import connection, transaction

from clinic import access
from clinic.models import Invoice, Note, Patient, Person, Vitals

MODELS = {model._meta.db_table: model for model in (Patient, Vitals, Note, Invoice)}

Rows = dict[str, list[dict[str, Any]]]


def open_record(person: Person, channel: str, with_rows: bool) -> tuple[access.Columns, Rows | None] | None:
    """The grant and its rows as of one moment, or None if this person may not open the record."""
    patient_id = access.record_of(channel)
    if patient_id is None:
        return None
    with transaction.atomic():
        with connection.cursor() as cursor:
            cursor.execute("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY")
        columns = access.may_read(person, patient_id)
        if columns is None:
            return None
        return columns, read_rows(patient_id, columns) if with_rows else None


def read_rows(patient_id: int, columns: access.Columns) -> Rows:
    return {
        table: list(
            MODELS[table].objects.filter(**{"pk" if table == "patients" else "patient": patient_id})
            .order_by("pk")
            .values(*names),
        )
        for table, names in columns.items()
    }
