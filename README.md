# Walera demo: one chart, four people

A doctor, a receptionist, the patient and a doctor from another ward open the same
patient's chart. Each asks [Walera](https://github.com/slavnycoder/walera) for a live stream
with a token of their own. Three get one, cut down to what this person may see; the doctor
from another ward is refused. What a person may not see is not hidden on the page: it is
never sent. Look for it yourself, or try to break in.

![A search finds the diagnosis only in the doctor's data. Then the doctor is taken off the case: the doctor's column empties, the others go on](docs/revoked.gif)

## Start

You need only Docker.

```bash
git clone https://github.com/slavnycoder/walera-demo-clinic.git
cd walera-demo-clinic
docker compose up
```

The first start downloads and builds the images. Then open <http://localhost:8082>.

- Stop: Ctrl+C, or `docker compose down`. The data stays.
- Start over: the button "Reset", or `docker compose down -v`, which deletes the database.
- Another port: `PORT=9000 docker compose up`.

The demo gives a token to anyone who asks, so it listens only on your own machine. Keep it
that way. The patients are made up.

## What to try

- **Look for a secret.** Press "Diagnosis" and see whose data has it. The search reads the
  received frames, not the text of the page: everything since the snapshot that opened the
  current connection. "not sent" in a chart means that the column or the table did not
  arrive.
- **Read a frame.** Click one in the list to see its JSON. The list stands still until you
  close it; the chart goes on.
- **Take the doctor off the case.** Untick "Doctor on the case". At the next check, within
  about 6 seconds, the open stream ends with `auth_revoked`, a new one is refused, and the
  doctor's chart is empty. The frames of the earlier connection stay in the list, dimmed, and
  the diagnosis is still in them: it was received while that was allowed. The search leaves
  them out.
- **Open the diagnosis to the patient.** Tick the box. The stream ends with `grants_changed`,
  and the client opens a new one, whose snapshot has the diagnosis.
- **Do not trust the page.** "Copy as curl" gives you the same request for a terminal, with a
  token that is valid for 10 minutes.
- **Write past the page.** The charts follow whoever writes. After this command the
  receptionist and the patient see both invoices paid; the doctor's chart still says "not
  sent":

  ```bash
  docker compose exec postgres psql -U app -d clinic -c \
    "UPDATE invoices SET paid = true WHERE patient_id = 1"
  ```

- **Break in.** Six attempts. The page sends real requests and shows the real answers:

  | Attempt | Answer |
  | --- | --- |
  | The patient's token, another patient's chart | `403` |
  | The doctor's token, the stream of all patients | `403` |
  | The receptionist's token, a doctor's note directly by its table | `403` |
  | The patient's token with the name changed to the doctor's | `401` |
  | A stolen token of the doctor | It works until it expires. At the next check the stream ends with `auth_revoked`, and a new one gets `401`. |
  | The permission check is down for 30 seconds | New streams get `503`. Open ones end with `auth_unavailable` within 20 seconds. |

## How it works

```
browser ─── POST /api/… ───► Django ─────────────────────► PostgreSQL ◄─── monitors
   ▲                           ▲                                │
   │                           │ POST /auth/sessions            │ WAL
   │                           │ "may this token see patient 1?"│
   └─────────── SSE ───────── Walera ◄──────────────────────────┘
```

Not drawn: Caddy, which serves the page and passes the browser's requests on.

Walera knows no roles. It passes the token to Django and gets back a list of tables and
columns, and the snapshot. It sends the snapshot as it is, and cuts every later change down
to the list; only the primary key is always sent. While a stream is open, it asks again
every 4 seconds. The demo sets this; the default is a minute.

| To see | Look at |
| --- | --- |
| **Who may read and change what in a chart** | [`backend/clinic/access.py`](backend/clinic/access.py) |
| The snapshot, read by the same columns | [`backend/clinic/snapshot.py`](backend/clinic/snapshot.py) |
| The answer to Walera | `WaleraController` in [`backend/clinic/api.py`](backend/clinic/api.py) |
| The trigger that makes a child row reach the chart, and the publication | [`backend/clinic/migrations/0002_live.py`](backend/clinic/migrations/0002_live.py) |
| The rights as a test | [`backend/tests/test_access.py`](backend/tests/test_access.py) |
| The same, by the bytes that arrive | [`e2e/access.spec.js`](e2e/access.spec.js) |
| The attacks | [`frontend/src/attacks.ts`](frontend/src/attacks.ts) |

The backend uses [django-modern-rest](https://github.com/wemake-services/django-modern-rest),
the page [`@walera/client`](https://www.npmjs.com/package/@walera/client).

## What Walera does not promise

- **Rights are per table and column, not per row.** "Only some of the notes" needs a table
  of its own.
- **Walera does not check whose child row it is.** A stream gets every row of the allowed
  tables that changed in the same transaction as its patient. Here the trigger also touches
  the patient of every child row, so a transaction that mixes two patients is not sent: it
  ends the streams of both with `multi_root`.
- **Revoking is not instant.** It takes up to the TTL (here 4 seconds), one and a half for a
  stream's first check. If the backend does not answer the check, up to about 21 seconds
  more.
- **The snapshot is yours.** Walera filters the changes, not `initial_data`: a column too
  many there reaches the browser. Here one list of columns makes both.
- **That something changed is visible.** The receptionist gets the `patients` row every
  second, because the pulse changed. Not the pulse, but the fact.
- **What was received stays received.** Revoking ends the stream; it does not empty anyone's
  memory.

## What only a demo does

Tokens without a password, four of them on one page; switches that anyone may use; plain
HTTP; database passwords in the repository. In your application the token comes from your
login, and Walera asks your backend over HTTPS.

## Development

| Command | What it does |
| --- | --- |
| `make up`, `make down` | build and start in the background; stop |
| `make reset` | stop and delete the data |
| `make logs`, `make psql` | follow the logs; open `psql` |
| `make test` | all tests: `test-backend` (pytest in Docker), `test-frontend`, `test-e2e` (Playwright, against the running demo; it resets the data) |
| `make record` | make the picture of this page again; needs `ffmpeg` |

Node.js 22.6+ is needed only for the frontend and browser tests and for `make record`.

## License

MIT, see [LICENSE](LICENSE).
