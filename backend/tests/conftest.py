from typing import Any

import pytest
from django.test import Client

from clinic import seed, tokens


@pytest.fixture
def clinic(transactional_db: None) -> None:
    """Real transactions: the snapshot sets its isolation level, the trigger looks at xmin."""
    seed.reset()


def post(url: str, body: Any, token: str | None = None) -> tuple[int, Any]:
    headers = {"Authorization": f"Bearer {token}"} if token is not None else {}
    response = Client().post(url, body, content_type="application/json", headers=headers)
    return response.status_code, response.json()


def ask(username: str, channel: str, snapshot: bool = True, token: str | None = None) -> tuple[int, Any]:
    """What Walera asks on behalf of this person."""
    return post("/auth/sessions", {"channel": channel, "snapshot": snapshot}, token or tokens.issue(username, 60))
