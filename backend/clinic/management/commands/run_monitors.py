import math
import random
import time

from django.core.management.base import BaseCommand
from django.db import transaction

from clinic.models import Patient, Vitals


class Command(BaseCommand):
    help = "The bedside monitors. If the database goes away this exits, and Docker starts it again."

    def handle(self, *args: object, **options: object) -> None:
        while True:
            for patient_id, pulse in ((1, 74), (2, 91)):
                wave = math.sin(time.time() / 9 + patient_id)
                # A transaction for each patient: both in one would close both streams.
                with transaction.atomic():
                    # The patient first, as in seed.reset(): the other order can deadlock with it.
                    Patient.objects.select_for_update().get(pk=patient_id)
                    Vitals.objects.filter(patient=patient_id).update(
                        pulse=round(pulse + 5 * wave + random.uniform(-2, 2)),
                        spo2=random.choice((97, 98, 98, 99)),
                        systolic=round(122 + 6 * wave + random.uniform(-2, 2)),
                        diastolic=round(79 + 3 * wave + random.uniform(-1, 1)),
                    )
            time.sleep(1)
