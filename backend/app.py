from flask import Flask, jsonify, request
from flask_cors import CORS
import sqlite3
import os
from werkzeug.security import generate_password_hash, check_password_hash
import uuid
import json


app = Flask(__name__)
CORS(app)

BASE_DIR = os.path.dirname(__file__)
DB_PATH = os.path.join(BASE_DIR, "database.db")

def get_db():
    conn = sqlite3.connect(DB_PATH)
    conn.execute("""
        CREATE TABLE IF NOT EXISTS data (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            content TEXT NOT NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )
    """)
    conn.commit()
    init_auth_tables(conn)

    return conn

@app.route("/api/data", methods=["GET"])
def get_data():
    conn = get_db()
    rows = conn.execute("SELECT id, content FROM data").fetchall()
    conn.close()
    return jsonify(rows)

@app.route("/api/data", methods=["POST"])
def add_data():
    content = (request.json or {}).get("content")
    if not content:
        return jsonify(success=False, error="Empty content"), 400
    conn = get_db()
    conn.execute("INSERT INTO data (content) VALUES (?)", (content,))
    conn.commit()
    conn.close()
    return jsonify(success=True)



TOKENS = {}

def _read_auth_payload():
    data = request.get_json(silent=True) or {}
    if not data:
        # fallback for form-encoded submissions
        data = request.form.to_dict() if request.form else {}
    email = (data.get("email") or data.get("username") or "").strip().lower()
    password = (data.get("password") or "").strip()
    full_name = (data.get("full_name") or data.get("fullName") or data.get("name") or "").strip()
    phone = (data.get("phone") or "").strip()
    return email, password, full_name, phone

def _extract_auth_token():
    auth_header = (request.headers.get("Authorization") or "").strip()
    if auth_header.lower().startswith("bearer "):
        return auth_header.split(" ", 1)[1].strip()
    return (request.headers.get("X-Auth-Token") or "").strip()

def _auth_user_payload(row):
    # row order: id, email, full_name, phone, role
    return {
        "id": row[0],
        "email": row[1],
        "full_name": row[2] or "",
        "phone": row[3] or "",
        "role": row[4] or "customer"
    }

def _ensure_user_columns(conn):
    cols = {r[1] for r in conn.execute("PRAGMA table_info(users)").fetchall()}
    migrations = [
        ("full_name", "TEXT DEFAULT ''"),
        ("phone", "TEXT DEFAULT ''"),
        ("role", "TEXT DEFAULT 'customer'"),
        ("updated_at", "TIMESTAMP")
    ]
    for col_name, col_def in migrations:
        if col_name not in cols:
            conn.execute(f"ALTER TABLE users ADD COLUMN {col_name} {col_def}")
    conn.commit()

def init_auth_tables(conn):
    conn.execute("""
        CREATE TABLE IF NOT EXISTS users (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            email TEXT UNIQUE NOT NULL,
            password_hash TEXT NOT NULL,
            full_name TEXT DEFAULT '',
            phone TEXT DEFAULT '',
            role TEXT DEFAULT 'customer',
            updated_at TIMESTAMP,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )
    """)
    _ensure_user_columns(conn)

@app.route("/api/auth/signup", methods=["POST"])
def auth_signup():
    email, password, full_name, phone = _read_auth_payload()
    if not email or not password:
        return jsonify(success=False, error="Email and password required"), 400
    conn = get_db()
    try:
        conn.execute(
            "INSERT INTO users (email, password_hash, full_name, phone, role) VALUES (?, ?, ?, ?, ?)",
            (email, generate_password_hash(password), full_name, phone, "customer")
        )
        conn.commit()
    except Exception:
        conn.close()
        return jsonify(success=False, error="User already exists"), 409
    row = conn.execute(
        "SELECT id, email, full_name, phone, role FROM users WHERE email = ?",
        (email,)
    ).fetchone()
    conn.close()
    token = str(uuid.uuid4())
    TOKENS[token] = row[0]
    return jsonify(success=True, token=token, user=_auth_user_payload(row))

@app.route("/api/auth/login", methods=["POST"])
def auth_login():
    email, password, _, _ = _read_auth_payload()
    if not email or not password:
        return jsonify(success=False, error="Email and password required"), 400
    conn = get_db()
    row = conn.execute(
        "SELECT id, email, password_hash, full_name, phone, role FROM users WHERE email = ?",
        (email,)
    ).fetchone()
    conn.close()
    if not row or not check_password_hash(row[2], password):
        return jsonify(success=False, error="Invalid credentials"), 401
    token = str(uuid.uuid4())
    TOKENS[token] = row[0]
    user = (row[0], row[1], row[3], row[4], row[5])
    return jsonify(success=True, token=token, user=_auth_user_payload(user))

@app.route("/api/auth/me", methods=["GET"])
def auth_me():
    token = _extract_auth_token()
    uid = TOKENS.get(token)
    if not uid:
        return jsonify(success=False, error="Unauthorized"), 401
    conn = get_db()
    row = conn.execute(
        "SELECT id, email, full_name, phone, role FROM users WHERE id = ?",
        (uid,)
    ).fetchone()
    conn.close()
    if not row:
        TOKENS.pop(token, None)
        return jsonify(success=False, error="Unauthorized"), 401
    return jsonify(success=True, user=_auth_user_payload(row))

@app.route("/api/auth/profile", methods=["PUT"])
def auth_update_profile():
    token = _extract_auth_token()
    uid = TOKENS.get(token)
    if not uid:
        return jsonify(success=False, error="Unauthorized"), 401
    data = request.get_json(silent=True) or {}
    full_name = (data.get("full_name") or data.get("fullName") or data.get("name") or "").strip()
    phone = (data.get("phone") or "").strip()
    conn = get_db()
    conn.execute(
        "UPDATE users SET full_name = ?, phone = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?",
        (full_name, phone, uid)
    )
    conn.commit()
    row = conn.execute(
        "SELECT id, email, full_name, phone, role FROM users WHERE id = ?",
        (uid,)
    ).fetchone()
    conn.close()
    return jsonify(success=True, user=_auth_user_payload(row))

@app.route("/api/auth/logout", methods=["POST"])
def auth_logout():
    token = _extract_auth_token()
    if token:
        TOKENS.pop(token, None)
    return jsonify(success=True)

@app.route("/api/orders", methods=["POST"])
def create_order():
    token = _extract_auth_token()
    uid = TOKENS.get(token)
    if not uid:
        return jsonify(success=False, error="Unauthorized"), 401
    data = request.get_json(silent=True) or {}
    items = data.get("items") or []
    if not items:
        return jsonify(success=False, error="Order items required"), 400
    total = float(data.get("total") or 0)
    if total <= 0:
        total = sum(float(i.get("price", 0)) * int(i.get("qty", 0)) for i in items)
    conn = get_db()
    conn.execute("""
        CREATE TABLE IF NOT EXISTS orders (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id INTEGER NOT NULL,
            items_json TEXT NOT NULL,
            total REAL NOT NULL,
            status TEXT DEFAULT 'placed',
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )
    """)
    conn.execute(
        "INSERT INTO orders (user_id, items_json, total, status) VALUES (?, ?, ?, ?)",
        (uid, json.dumps(items), total, "placed")
    )
    order_id = conn.execute("SELECT last_insert_rowid()").fetchone()[0]
    conn.commit()
    conn.close()
    return jsonify(success=True, order_id=order_id)

@app.route("/api/orders/mine", methods=["GET"])
def list_my_orders():
    token = _extract_auth_token()
    uid = TOKENS.get(token)
    if not uid:
        return jsonify(success=False, error="Unauthorized"), 401
    conn = get_db()
    conn.execute("""
        CREATE TABLE IF NOT EXISTS orders (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id INTEGER NOT NULL,
            items_json TEXT NOT NULL,
            total REAL NOT NULL,
            status TEXT DEFAULT 'placed',
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )
    """)
    rows = conn.execute(
        "SELECT id, items_json, total, status, created_at FROM orders WHERE user_id = ? ORDER BY id DESC",
        (uid,)
    ).fetchall()
    conn.close()
    return jsonify(success=True, orders=[
        {
            "order_id": r[0],
            "items": json.loads(r[1] or "[]"),
            "total_amount": float(r[2]),
            "status": r[3] or "placed",
            "order_date": r[4]
        }
        for r in rows
    ])




@app.route("/api/health")
def health():
    return jsonify(status="ok")

if __name__ == "__main__":
    app.run(port=5001, debug=True)