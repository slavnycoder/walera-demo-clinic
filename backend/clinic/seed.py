"""The state the demo starts with. Reset returns to it."""

from django.db import transaction

from clinic.models import CareTeam, Consent, Invoice, Note, Outage, Patient, Person, Prescription, Vitals

PATIENTS = {
    1: {"name": "Anna Weber", "room": "204", "diagnosis": "Suspected lymphoma", "insurance_no": "INS-4471-0923"},
    2: {"name": "Jonas Keller", "room": "117", "diagnosis": "Atrial fibrillation", "insurance_no": "INS-8802-5510"},
}
NOTES = {
    1: {"author": "Dr. Maria Lindt", "text": "Biopsy on Friday. Tell Anna in person, not by phone."},
    2: {"author": "Dr. Erik Sommer", "text": "Asks to keep his employer out of this."},
}
PEOPLE = [
    {"username": "doctor", "name": "Dr. Maria Lindt", "role": "doctor"},
    {"username": "receptionist", "name": "Paul Brandt", "role": "receptionist"},
    {"username": "patient", "name": "Anna Weber", "role": "patient", "patient_id": 1},
    {"username": "outsider", "name": "Dr. Erik Sommer", "role": "doctor"},
]


def reset() -> None:
    for patient_id, fields in PATIENTS.items():
        with transaction.atomic():  # one each: two patients in one transaction would close both streams
            Patient.objects.update_or_create(pk=patient_id, defaults=fields)
            for child in (Vitals, Prescription, Note, Invoice):
                child.objects.filter(patient=patient_id).delete()
            Vitals.objects.create(patient_id=patient_id, pulse=72, spo2=98, systolic=120, diastolic=80)
            Prescription.objects.create(patient_id=patient_id, drug="Paracetamol", dose="500 mg, twice a day", given=True)
            Prescription.objects.create(patient_id=patient_id, drug="Saline 0.9 %", dose="500 ml, in the evening")
            Note.objects.create(patient_id=patient_id, **NOTES[patient_id])
            Invoice.objects.create(patient_id=patient_id, title="Ward, 3 days", amount="840.00", paid=True)
            Invoice.objects.create(patient_id=patient_id, title="Blood tests", amount="126.50")
    with transaction.atomic():
        for table in (CareTeam, Consent, Outage):
            table.objects.all().delete()
        for person in PEOPLE:
            Person.objects.update_or_create(username=person["username"], defaults=person)
        CareTeam.objects.create(doctor_id="doctor", patient_id=1)
        CareTeam.objects.create(doctor_id="outsider", patient_id=2)
