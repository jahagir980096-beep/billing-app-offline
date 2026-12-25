#!/usr/bin/env python3
"""
MY ERP SHOP — Safe Microsoft Access (.mdb / .accdb) ODBC Extractor (Python + pyodbc)

Usage:
  python3 scripts/mdb_extract.py --check
  python3 scripts/mdb_extract.py --extract <path-to-mdb>

Security guarantees:
- Read-only ODBC connection (ReadOnly=1). Never modifies or deletes source .mdb data.
- Optional database password is read ONLY from environment variable MY_ERP_MDB_PASSWORD
  (never passed on command-line arguments where process lists could expose it).
- Outputs clean JSON to stdout with full table list, column schemas, data types,
  primary keys, relationships (MSysRelationships / foreignKeys), row counts, and all rows.
"""

import datetime
import decimal
import json
import os
import sys


def detect_access_odbc_driver():
    try:
        import pyodbc  # type: ignore
    except Exception as exc:
        return None, None, f"pyodbc_missing: {exc}"

    try:
        drivers = list(pyodbc.drivers())
    except Exception as exc:
        return pyodbc, None, f"odbc_driver_list_error: {exc}"

    preferred = [
        "Microsoft Access Driver (*.mdb, *.accdb)",
        "Microsoft Access Driver (*.mdb)",
        "MDBTools",
    ]
    for candidate in preferred:
        for installed in drivers:
            if installed.lower() == candidate.lower():
                return pyodbc, installed, None

    for installed in drivers:
        low = installed.lower()
        if "access" in low or "mdb" in low:
            return pyodbc, installed, None

    return pyodbc, None, f"access_odbc_driver_missing (installed={drivers})"


def serialize_value(val):
    if val is None:
        return ""
    if isinstance(val, bool):
        return val
    if isinstance(val, (int, float)):
        return val
    if isinstance(val, decimal.Decimal):
        return float(val)
    if isinstance(val, (datetime.datetime, datetime.date)):
        return val.isoformat().split("T")[0]
    if isinstance(val, (bytes, bytearray, memoryview)):
        return f"[Binary {len(val)} bytes]"
    return str(val).replace("\x00", "").strip()


def run_check():
    pyodbc_mod, driver, err = detect_access_odbc_driver()
    result = {
        "ok": bool(pyodbc_mod and driver),
        "pythonVersion": sys.version.split()[0],
        "pyodbcInstalled": bool(pyodbc_mod),
        "accessOdbcDriver": driver or "",
        "error": err or "",
    }
    sys.stdout.write(json.dumps(result))


def run_extract(mdb_path):
    pyodbc_mod, driver, err = detect_access_odbc_driver()
    if not pyodbc_mod or not driver:
        sys.stdout.write(
            json.dumps(
                {
                    "ok": False,
                    "code": "ODBC_UNAVAILABLE",
                    "error": err or "Microsoft Access ODBC driver or pyodbc not available.",
                }
            )
        )
        return

    abs_path = os.path.abspath(mdb_path)
    if not os.path.isfile(abs_path):
        sys.stdout.write(
            json.dumps(
                {
                    "ok": False,
                    "code": "FILE_NOT_FOUND",
                    "error": f"Database file not found: {abs_path}",
                }
            )
        )
        return

    password = os.environ.get("MY_ERP_MDB_PASSWORD", "").strip()
    conn_parts = [f"DRIVER={{{driver}}}", f"DBQ={abs_path}", "ReadOnly=1"]
    if password:
        conn_parts.append(f"PWD={password}")
    conn_str = ";".join(conn_parts) + ";"

    try:
        conn = pyodbc_mod.connect(conn_str, readonly=True)
    except Exception as exc:
        msg = str(exc)
        code = "AUTH_FAILED" if any(k in msg.lower() for k in ("password", "encrypt", "decrypt")) else "OPEN_FAILED"
        sys.stdout.write(json.dumps({"ok": False, "code": code, "error": msg}))
        return

    try:
        cur = conn.cursor()
        table_names = []
        for row in cur.tables(tableType="TABLE"):
            tname = str(row.table_name or "").strip()
            if not tname or tname.startswith("MSys") or tname.startswith("USys") or tname.startswith("~"):
                continue
            table_names.append(tname)

        tables = {}
        table_errors = {}
        relationships = []
        total_rows_all = 0

        # Attempt to read MSysRelationships if permitted
        try:
            rel_cur = conn.cursor()
            rel_cur.execute(
                "SELECT szRelationship, szObject, szColumn, szReferencedObject, szReferencedColumn FROM MSysRelationships"
            )
            for rel_row in rel_cur.fetchall():
                relationships.append(
                    {
                        "name": str(rel_row[0] or ""),
                        "fromTable": str(rel_row[1] or ""),
                        "fromColumn": str(rel_row[2] or ""),
                        "toTable": str(rel_row[3] or ""),
                        "toColumn": str(rel_row[4] or ""),
                    }
                )
        except Exception:
            pass

        for tname in table_names:
            try:
                safe_tname = tname.replace("]", "]]")
                col_defs = []
                primary_keys = []
                try:
                    for pk in cur.primaryKeys(table=tname):
                        if pk.column_name:
                            primary_keys.append(str(pk.column_name))
                except Exception:
                    pass

                try:
                    for col in cur.columns(table=tname):
                        col_defs.append(
                            {
                                "name": str(col.column_name),
                                "type": str(col.type_name or "unknown"),
                                "size": int(col.column_size or 0),
                                "nullable": bool(col.nullable),
                                "isPrimaryKey": str(col.column_name) in primary_keys,
                            }
                        )
                except Exception:
                    pass

                data_cur = conn.cursor()
                data_cur.execute(f"SELECT * FROM [{safe_tname}]")
                col_names = [desc[0] for desc in (data_cur.description or [])]
                if not col_defs and col_names:
                    col_defs = [
                        {
                            "name": cname,
                            "type": "unknown",
                            "size": 0,
                            "nullable": True,
                            "isPrimaryKey": cname in primary_keys,
                        }
                        for cname in col_names
                    ]

                rows = []
                while True:
                    batch = data_cur.fetchmany(2000)
                    if not batch:
                        break
                    for rec in batch:
                        obj = {}
                        for idx, cname in enumerate(col_names):
                            obj[cname] = serialize_value(rec[idx])
                        rows.append(obj)

                tables[tname] = {
                    "name": tname,
                    "columns": col_names,
                    "columnDefs": col_defs,
                    "primaryKeys": primary_keys,
                    "rows": rows,
                    "totalRows": len(rows),
                    "truncated": False,
                }
                total_rows_all += len(rows)
            except Exception as tbl_exc:
                table_errors[tname] = str(tbl_exc)

        sys.stdout.write(
            json.dumps(
                {
                    "ok": True,
                    "engine": f"python-pyodbc ({driver})",
                    "tableNames": list(tables.keys()),
                    "tables": tables,
                    "tableErrors": table_errors,
                    "relationships": relationships,
                    "totalRowsAllTables": total_rows_all,
                },
                ensure_ascii=False,
            )
        )
    finally:
        try:
            conn.close()
        except Exception:
            pass


if __name__ == "__main__":
    if len(sys.argv) >= 2 and sys.argv[1] == "--check":
        run_check()
    elif len(sys.argv) >= 3 and sys.argv[1] == "--extract":
        run_extract(sys.argv[2])
    else:
        sys.stdout.write(json.dumps({"ok": False, "code": "INVALID_ARGS", "error": "Expected --check or --extract <file>"}))
        sys.exit(1)
