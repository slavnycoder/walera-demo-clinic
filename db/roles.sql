-- Runs once, when the database is created.
CREATE ROLE app LOGIN CREATEDB PASSWORD 'app';           -- CREATEDB: pytest makes its own database
ALTER DATABASE clinic OWNER TO app;
CREATE ROLE walera LOGIN REPLICATION PASSWORD 'walera';  -- reads the log, not the tables
