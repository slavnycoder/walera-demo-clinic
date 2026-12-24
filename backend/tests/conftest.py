from typing import Any

import pytest
from django.conf import settings
from django.test import Client

from clinic import seed, tokens


@pytest.fixture
def clinic(transactional_db: None) -> None:
    """Real transactions: the snapshot sets its isolation level, the trigger looks at xmin."""
    seed.reset()


def post(url: str, body: Any, token: str | None = None, secret: str | None = None) -> tuple[int, Any]:
    headers = {"X-Walera-Secret": settings.WALERA_AUTH_SECRET if secret is None else secret}
    if token is not None:
        headers["Authorization"] = f"Bearer {token}"
    response = Client().post(url, body, content_type="application/json", headers=headers)
    return response.status_code, response.json()


def ask(username: str, channel: str) -> tuple[int, Any]:
    """What Walera asks when this person opens a stream."""
    return post("/auth/permissions", {"channel": channel}, tokens.issue(username, 60))


def ask_again(username: str, channel: str) -> tuple[int, Any]:
    """What Walera asks while the stream is open: it has no token any more."""
    return post("/auth/permissions", {"channel": channel, "user_id": username})
