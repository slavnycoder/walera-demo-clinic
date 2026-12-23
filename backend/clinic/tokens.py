"""Bearer tokens: a name and an expiry time, signed. Walera passes them on unread."""

import time

from django.core import signing
from django.http import HttpRequest

from clinic.models import Person

SALT = "clinic.token"


def issue(username: str, seconds: float) -> str:
    return signing.dumps({"user": username, "exp": time.time() + seconds}, salt=SALT)


def person_of(request: HttpRequest) -> Person | None:
    scheme, _, token = request.headers.get("Authorization", "").partition(" ")
    if scheme != "Bearer":
        return None
    try:
        claims = signing.loads(token, salt=SALT)
    except signing.BadSignature:
        return None
    if claims["exp"] <= time.time():
        return None
    return Person.objects.filter(pk=claims["user"]).first()
