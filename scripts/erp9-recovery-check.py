"""Offline, in-memory SQLite recovery verification (no network or disk DB)."""
import csv
import io
import json
import sqlite3
import sys
from decimal import Decimal, InvalidOperation

FINANCE = ("bills", "invoices", "payments", "payment_invoice_allocations", "billing_writeoff_log", "payment_receipts", "due_bill_payments", "project_management_ledger", "expenses", "transactions", "billing_discount_log")
FIELDS = {"amount", "net_amount", "discount", "allocated_amount"}

def quote_identifier(value):
    return '"' + value.replace('"', '""') + '"'

def analyze(sql, export=False):
    db = sqlite3.connect(":memory:")
    db.enable_load_extension(False)
    def authorize(action, arg1, arg2, *_):
        if action in (sqlite3.SQLITE_ATTACH, sqlite3.SQLITE_DETACH):
            return sqlite3.SQLITE_DENY
        if action == sqlite3.SQLITE_FUNCTION and (arg2 or "").lower() == "load_extension":
            return sqlite3.SQLITE_DENY
        if action == sqlite3.SQLITE_PRAGMA and (arg1 or "").lower() not in (
            "foreign_keys", "defer_foreign_keys", "integrity_check", "foreign_key_check", "table_info", "table_xinfo", "user_version", "application_id"
        ):
            return sqlite3.SQLITE_DENY
        return sqlite3.SQLITE_OK
    db.set_authorizer(authorize)
    try:
        db.executescript(sql.decode("utf-8"))
        checks = db.execute("PRAGMA integrity_check").fetchall()
        if checks != [("ok",)]:
            raise ValueError("SQLite integrity failed")
        fk = len(db.execute("PRAGMA foreign_key_check").fetchall())
        tables = [x[0] for x in db.execute("SELECT name FROM sqlite_schema WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name")]
        if not tables:
            raise ValueError("Empty database")
        counts, totals, exports = {}, {}, {}
        for table in tables:
            q = quote_identifier(table)
            counts[table] = db.execute("SELECT COUNT(*) FROM " + q).fetchone()[0]
            if table not in FINANCE:
                continue
            cursor = db.execute("SELECT * FROM " + q)
            columns = [d[0] for d in cursor.description]
            amounts = {c: Decimal(0) for c in columns if c in FIELDS}
            invalid = {c: 0 for c in amounts}
            out = io.StringIO()
            writer = csv.writer(out, lineterminator="\r\n")
            if export:
                writer.writerow(columns)
            for row in cursor:
                for col, val in zip(columns, row):
                    if col in amounts and val is not None:
                        try:
                            d = Decimal(str(val))
                            if not d.is_finite():
                                raise InvalidOperation()
                            amounts[col] += d
                        except InvalidOperation:
                            invalid[col] += 1
                if export:
                    def safe(v):
                        s = "" if v is None else str(v)
                        return "'" + s if s.lstrip().startswith(("=", "+", "-", "@")) or s.startswith(("\t", "\r", "\n")) else s
                    writer.writerow([safe(v) for v in row])
            totals[table] = {"sum": {c: str(v) for c, v in amounts.items()}, "invalid": invalid}
            if export:
                exports[table] = "\ufeff" + out.getvalue()
        return {"tables": counts, "financial": totals, "foreignKeyViolations": fk, "csv": exports}
    finally:
        db.close()

if __name__ == "__main__":
    try:
        print(json.dumps(analyze(sys.stdin.buffer.read(), "--csv" in sys.argv), ensure_ascii=True))
    except Exception:
        # Do not return SQL, rows, paths, or data-bearing error strings.
        print("Offline recovery check failed.", file=sys.stderr)
        sys.exit(1)
