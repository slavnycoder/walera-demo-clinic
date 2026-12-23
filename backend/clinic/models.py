from django.db import models


class Patient(models.Model):
    name = models.TextField()
    room = models.TextField()
    diagnosis = models.TextField()
    insurance_no = models.TextField()
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = "patients"


class Vitals(models.Model):
    patient = models.ForeignKey(Patient, models.CASCADE)
    pulse = models.SmallIntegerField()
    spo2 = models.SmallIntegerField()
    systolic = models.SmallIntegerField()
    diastolic = models.SmallIntegerField()

    class Meta:
        db_table = "vitals"


class Prescription(models.Model):
    patient = models.ForeignKey(Patient, models.CASCADE)
    drug = models.TextField()
    dose = models.TextField()
    given = models.BooleanField(default=False)

    class Meta:
        db_table = "prescriptions"


class Note(models.Model):
    patient = models.ForeignKey(Patient, models.CASCADE)
    author = models.TextField()
    text = models.TextField()

    class Meta:
        db_table = "notes"


class Invoice(models.Model):
    patient = models.ForeignKey(Patient, models.CASCADE)
    title = models.TextField()
    amount = models.DecimalField(max_digits=10, decimal_places=2)
    paid = models.BooleanField(default=False)

    class Meta:
        db_table = "invoices"


# The tables below are not in the publication: Walera does not know that they exist.


class Person(models.Model):
    username = models.TextField(primary_key=True)
    name = models.TextField()
    role = models.TextField()  # doctor, receptionist, patient
    patient = models.ForeignKey(Patient, models.CASCADE, null=True)  # whose own chart it is

    class Meta:
        db_table = "people"


class CareTeam(models.Model):
    doctor = models.ForeignKey(Person, models.CASCADE)
    patient = models.ForeignKey(Patient, models.CASCADE)

    class Meta:
        db_table = "care_team"
        constraints = [models.UniqueConstraint(fields=["doctor", "patient"], name="once_per_patient")]


class Consent(models.Model):
    """The patient has been told the diagnosis and may see it."""

    patient = models.OneToOneField(Patient, models.CASCADE, primary_key=True)

    class Meta:
        db_table = "consents"


class Outage(models.Model):
    """Until then the permission check answers 503."""

    until = models.DateTimeField()

    class Meta:
        db_table = "outages"
