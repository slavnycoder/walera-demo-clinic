import secrets

# Signs the tokens. New at every start: a key in a public repository would let anyone forge them.
SECRET_KEY = secrets.token_urlsafe(32)
ALLOWED_HOSTS = ["localhost", "127.0.0.1", "backend"]  # the browser, and Walera

INSTALLED_APPS = ["dmr", "clinic"]
MIDDLEWARE = []  # no cookies anywhere, so no sessions and no CSRF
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
