# Walera demo: one record, four people

A doctor, the front desk, the patient and a doctor from another ward open the same patient
record. Each asks [Walera](https://github.com/slavnycoder/walera) for a live stream with a
token of their own. Three get a stream, cut down to what this person may see; the doctor from
another ward is refused. What a person may not see is not hidden on the page: it is not in
that person's stream. Look for it yourself, or try to break in.

![Four columns, one for each person; fields that were not sent are blocked out. The doctor is taken off the case and the doctor's column turns into "Refused". Then Anna is shown her diagnosis, and it appears in her column](docs/revoked.gif)

## Start

You need only Docker.

```bash
git clone https://github.com/slavnycoder/walera-demo-clinic.git
cd walera-demo-clinic
docker compose up
```

The first start downloads and builds the images. Then open <http://localhost:8082>.

- Stop: Ctrl+C, or `docker compose down`. The data stays.
- Start over: the button "Reset the demo", or `docker compose down -v`.
- Another port: write `PORT=9000` into a file `.env` in this directory, and start again.
- One window at a time: a window you can see holds three connections, and a browser opens only
  six to one address.

The demo gives a token to anyone who asks, so it listens only on your own machine. Keep it
that way. The patients are made up.

## What to try

- **Take the doctor off the case.** At the next check, within about 6 seconds, the open stream
  ends with `auth_revoked`. A moment later the page asks for a new one and is refused: up to
  about 8 seconds in all.
- **Show Anna the diagnosis.** Her stream ends with `grants_changed`, and the client opens a
  new one, whose snapshot has the diagnosis.
- **Do not trust the page.** Click a name under the table to read the data this person has
  received since the record was last sent whole, up to that moment. The browser's own search
  works in it: the front desk has the insurance number, and no diagnosis. "Copy as curl" gives
  you the same request for a terminal, with a token that is valid for 10 minutes.
- **Write past the page.** The table follows whoever writes. Run this in a second terminal, in
  the same directory. The doctor sees the note; nobody else gets it.

  ```bash
  docker compose exec postgres psql -U app -d clinic -c "INSERT INTO notes (patient_id, author, text) VALUES (1, 'Dr. Maria Lindt', 'Slept well')"
  ```

- **Break in.** Six attempts, under the table too. The page sends real requests and shows the
  real answers:

  | Attempt | Answer |
  | --- | --- |
  | The patient's token, another patient's record | `403` |
  | The doctor's token, the stream of all patients | `403` |
  | The front desk's token, a doctor's note directly by its table | `403` |
  | The patient's token with the name changed to the doctor's | `401` |
  | A stolen token of the doctor | It works until it expires. Then the stream ends with `auth_revoked`, and a new one gets `401`. |
  | The permission check is down for 30 seconds | New streams get `503`. Open ones end with `auth_unavailable` within 20 seconds. |

## How it works

```
browser ─── POST /api/… ───► Django ─────────────────────► PostgreSQL ◄─── monitors
   ▲                           ▲                                │
   │                           │ POST /auth/permissions         │ WAL
   │                           │ "may this token see patient 1?"│
   └─────────── SSE ───────── Walera ◄──────────────────────────┘
```

"monitors" is a small process that plays the bedside monitors: it writes a new pulse every
second. Not drawn: Caddy, which serves the page and passes the browser's requests on.

Walera knows no roles. It passes the token to Django and gets back a list of tables and
columns, and the snapshot. It sends the snapshot as it is, and cuts every later change down
to the list; only the primary key is always sent. While a stream is open, it asks again
every 4 seconds, by the name of the person: it uses the token only once. The demo sets the 4
seconds; the default is a minute. Django also says when the token expires, and the stream
ends then. A secret that both know tells Django that it is Walera who asks.

| To see | Look at |
| --- | --- |
| **Who may see what in a record** | [`backend/clinic/access.py`](backend/clinic/access.py) |
| The snapshot, read by the same columns | [`backend/clinic/snapshot.py`](backend/clinic/snapshot.py) |
| The answer to Walera | `WaleraController` in [`backend/clinic/api.py`](backend/clinic/api.py) |
| The trigger that makes a child row reach the record, and the publication | [`backend/clinic/migrations/0002_live.py`](backend/clinic/migrations/0002_live.py) |
| The rights as a test | [`backend/tests/test_access.py`](backend/tests/test_access.py) |
| The same, by the bytes that arrive | [`e2e/access.spec.js`](e2e/access.spec.js) |
| The attacks | [`frontend/src/attacks.ts`](frontend/src/attacks.ts) |

The backend uses [django-modern-rest](https://github.com/wemake-services/django-modern-rest),
the page [`@walera/client`](https://www.npmjs.com/package/@walera/client).

## What Walera does not promise

- **Walera itself sees everything in the published tables.** It cuts the columns after it
  has read them, and the tokens and snapshots pass through it. Protect it and its database
  password like the database, and publish only the tables you need.
- **Inside a record, rights are per table and column, not per row.** Who may open which record
  is your backend's decision. But "only some of the notes" needs a table of its own.
- **Walera does not check whose child row it is.** A stream gets every row of the allowed
  tables that changed in the same transaction as its patient. Here the trigger touches the
  patient of every child row, so a transaction that mixes two patients ends the streams of
  both with `multi_root`.
- **Revoking is not instant.** It takes up to 4 seconds here (the TTL), and up to 6 for the
  first check of a stream. If the backend does not answer the check, it takes up to about 21
  seconds more.
- **A live stream can be out of date.** If only Walera loses its connection to PostgreSQL, open
  streams stay open and silent: the page shows old values and does not say so. When the
  connection is back, the streams end with `replication_gap`, and the client takes a new
  snapshot.
- **The snapshot is yours.** Walera filters the changes, not `initial_data`: a column too
  many there reaches the browser. Here one list of columns makes both.
- **A person can see that something changed, but not what.** The front desk gets the
  `patients` row every second, because the pulse changed, but never the pulse.
- **What was received stays received.** Revoking ends the stream; it does not empty anyone's
  memory.

## What only a demo does

Tokens without a password, four of them on one page; switches that anyone may use; plain
HTTP; database passwords and Walera's secret in the repository. In your application the token comes from your
login, and Walera asks your backend over HTTPS.

## Development

| Command | What it does |
| --- | --- |
| `make test` | all tests: `test-backend` (pytest in Docker), `test-frontend`, `test-e2e` (Playwright, against the running demo; it resets the data) |
| `make record` | make the picture of this page again; needs `ffmpeg` |

`make up`, `down`, `reset`, `logs` and `psql` are short names for the compose commands.

Node.js 22.6+ is needed only for the frontend and browser tests and for `make record`.

## License

MIT, see [LICENSE](LICENSE).
