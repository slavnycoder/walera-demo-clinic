"""Bearer tokens: a name and an expiry time, signed. Walera passes them on unread."""

import time

from django.core import signing
from django.http import HttpRequest

from clinic.models import Person

SALT = "clinic.token"


def issue(username: str, seconds: float) -> str:
    return signing.dumps({"user": username, "exp": time.time() + seconds}, salt=SALT)


def person_of(request: HttpRequest) -> tuple[Person | None, float]:
    """Whose token it is, and when it expires."""
    scheme, _, token = request.headers.get("Authorization", "").partition(" ")
    if scheme != "Bearer":
        return None, 0
    try:
        claims = signing.loads(token, salt=SALT)
    except signing.BadSignature:
        return None, 0
    if claims["exp"] <= time.time():
        return None, 0
    return Person.objects.filter(pk=claims["user"]).first(), claims["exp"]
