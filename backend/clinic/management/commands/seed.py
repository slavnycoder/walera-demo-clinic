from django.core.management.base import BaseCommand

from clinic import seed
from clinic.models import Person


class Command(BaseCommand):
    help = "Fills an empty database. Leaves one with data alone."

    def handle(self, *args: object, **options: object) -> None:
        if not Person.objects.exists():  # the last thing that reset() writes
            seed.reset()
