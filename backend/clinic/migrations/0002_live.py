from django.db import migrations

CHILDREN = ("vitals", "prescriptions", "notes", "invoices")

TOUCH = """
CREATE FUNCTION touch_patient() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    UPDATE patients SET updated_at = now()
    WHERE id IN (OLD.patient_id, NEW.patient_id)
      AND xmin <> pg_current_xact_id()::xid; -- once per transaction is enough
    RETURN NULL;
END $$;
"""

# Walera sends a change of a child row only with a change of its patient, whoever writes.
TRIGGER = """
CREATE TRIGGER touch_patient AFTER INSERT OR UPDATE OR DELETE ON {table}
    FOR EACH ROW EXECUTE FUNCTION touch_patient();
"""

PUBLICATION = """
CREATE PUBLICATION walera_pub FOR TABLE patients, vitals, prescriptions, notes, invoices
    WITH (publish = 'insert, update, delete');
"""


class Migration(migrations.Migration):
    dependencies = [("clinic", "0001_initial")]
    operations = [
        migrations.RunSQL(
            TOUCH + "".join(TRIGGER.format(table=table) for table in CHILDREN),
            "".join(f"DROP TRIGGER touch_patient ON {table};" for table in CHILDREN) + "DROP FUNCTION touch_patient();",
        ),
        migrations.RunSQL(PUBLICATION, "DROP PUBLICATION walera_pub;"),
    ]
