import logging
import os
import secrets
import traceback

# Signs the tokens. New at every start: a key in a public repository would let anyone forge them.
SECRET_KEY = secrets.token_urlsafe(32)
WALERA_AUTH_SECRET = os.environ["WALERA_AUTH_SECRET"]
ALLOWED_HOSTS = ["localhost", "127.0.0.1", "backend"]  # the browser, and Walera

INSTALLED_APPS = ["clinic"]
# It checks the host: without it ALLOWED_HOSTS does nothing. No cookies anywhere, so no sessions and no CSRF.
MIDDLEWARE = ["django.middleware.common.CommonMiddleware"]
ROOT_URLCONF = "config.urls"
DATABASES = {
    "default": {
        "ENGINE": "django.db.backends.postgresql",
        "HOST": "postgres",
        "NAME": "clinic",
        "USER": "app",
        "PASSWORD": "app",
        "CONN_MAX_AGE": None,
        "CONN_HEALTH_CHECKS": True,  # or every thread fails once after a restart of Postgres
    },
}


class WithoutValues(logging.Formatter):
    """Where it went wrong and the type of the error, not its text: PostgreSQL quotes the whole row there."""

    def formatException(self, ei):
        return "".join(traceback.format_tb(ei[2])) + ei[0].__name__


# Without this a mistake in our code shows only as a 503 of Walera.
LOGGING = {
    "version": 1,
    "disable_existing_loggers": False,
    "formatters": {"without_values": {"()": WithoutValues}},
    "handlers": {"console": {"class": "logging.StreamHandler", "formatter": "without_values"}},
    "loggers": {"django.request": {"handlers": ["console"], "level": "ERROR"}},
}
