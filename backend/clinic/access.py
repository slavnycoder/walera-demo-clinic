"""Who may see what in a patient's record.

Every right of this demo is decided here. The rest only carries the answers out:
Walera cuts the changes down to these columns, and the snapshot is read by them.
"""

from clinic.models import CareTeam, Consent, Patient, Person

Columns = dict[str, list[str]]  # table -> columns

VITALS = ["id", "patient_id", "pulse"]
NOTES = ["id", "patient_id", "author", "text"]
INVOICES = ["id", "patient_id", "title", "amount", "paid"]


def record_of(channel: str) -> int | None:
    """The patient of "patients:42". There is no other channel: no whole tables, no child tables."""
    table, _, pk = channel.partition(":")
    if table != "patients" or not (pk.isascii() and pk.isdecimal()):
        return None
    return int(pk) if str(int(pk)) == pk else None  # "042" would never receive a change


def may_read(person: Person, patient_id: int) -> Columns | None:
    """None means no. What is not listed is never sent."""
    match person.role:
        case "doctor" if treats(person, patient_id):
            return {
                "patients": ["id", "name", "room", "diagnosis"],
                "vitals": VITALS,
                "notes": NOTES,
            }
        case "receptionist" if Patient.objects.filter(pk=patient_id).exists():
            return {
                "patients": ["id", "name", "room", "insurance_no"],
                "invoices": INVOICES,
            }
        case "patient" if person.patient_id == patient_id:
            told = Consent.objects.filter(patient=patient_id).exists()
            return {
                "patients": ["id", "name", "room", "insurance_no"] + (["diagnosis"] if told else []),
                "vitals": VITALS,
                "invoices": INVOICES,
            }
    return None


def treats(doctor: Person, patient_id: int) -> bool:
    return CareTeam.objects.filter(doctor=doctor, patient=patient_id).exists()
