#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
CarX Street 1.25.0 - phone kit

Runs on Android with nothing but Python itself (Termux, Pydroid 3, or any
Python 3 on the phone).  No pip packages, no PC, no Frida, no game running.

It talks to the same cloud endpoints the game uses:

    POST {auth}/login | /register | /verify
    POST {sync}/sessions
    GET  {sync}/profiles , {sync}/profiles/cars
    POST {sync}/profiles/part-update

Put `carx_phone.py` and `kit_data.json` in the same folder and run:

    python carx_phone.py

Balance rule found by live probing: the *first* save on a fresh account may
only add about 60M soft / 15k hard; a first save above that is banned.  After
one accepted save the next save can jump to the client cap (2B / 999,999,999).
Option [6] does exactly that: seed, then write the target.
"""
from __future__ import annotations

import base64
import gzip
import hashlib
import io
import json
import os
import re
import ssl
import struct
import sys
import time
import urllib.error
import urllib.request
import uuid

HERE = os.path.dirname(os.path.abspath(__file__))
DATA_FILE = os.path.join(HERE, "kit_data.json")
BACKUP_DIR = os.path.join(HERE, "backups")

BASE_AUTH = "https://carx-id-prod.carx-online.com/api/auth"
BASE_SYNC = "https://street-prod.carx-online.com/str/v1/client"

SEND_HEADERS = {
    "Content-Type": "application/json; charset=UTF-8",
    "Content-Encoding": "gzip",
    "Accept-Encoding": "gzip, deflate",
}

# Live-probed limits.
SOFT_CAP = 60_000_000
HARD_CAP = 15_000
XP_CAP = 93_060
SOFT_MAX = 50_000_000
HARD_MAX = 10_000
SOFT_TARGET_CAP = 2_000_000_000
HARD_TARGET_CAP = 999_999_999
SOFT_STEP = 55_000_000
HARD_STEP = 12_000

CTX = ssl.create_default_context()


# ---------------------------------------------------------------------------
# http
# ---------------------------------------------------------------------------

def http(method, url, data=None, headers=None, timeout=120):
    h = {"User-Agent": "UnityPlayer/6000.0.64f1", "X-Project": "STREET"}
    if headers:
        h.update(headers)
    req = urllib.request.Request(url, data=data, headers=h, method=method)
    try:
        with urllib.request.urlopen(req, timeout=timeout, context=CTX) as r:
            return r.status, r.read()
    except urllib.error.HTTPError as e:
        return e.code, e.read()
    except Exception as e:
        return 0, str(e).encode()


def post_json(url, obj, headers=None, timeout=120):
    body = json.dumps(obj).encode("utf-8")
    h = {"Content-Type": "application/json; charset=UTF-8"}
    if headers:
        h.update(headers)
    return http("POST", url, body, h, timeout)


def gzip_bytes(raw):
    buf = io.BytesIO()
    with gzip.GzipFile(fileobj=buf, mode="wb", mtime=0) as gz:
        gz.write(raw)
    return buf.getvalue()


def wrap_compressed(json_bytes):
    # uint32_le = UNCOMPRESSED size.  The client allocates/validates with this
    # number; writing the gzip size instead makes it fail with E-1000 on
    # "Loading user profile" (the server stores either without complaint).
    gz = gzip_bytes(json_bytes)
    return base64.b64encode(struct.pack("<I", len(json_bytes)) + gz).decode("ascii")


def unwrap_compressed(s):
    raw = base64.b64decode(s)
    if raw[:2] != b"\x1f\x8b":
        if raw[4:6] == b"\x1f\x8b":
            raw = raw[4:]
        elif raw[1:3] == b"\x1f\x8b":
            raw = raw[1:]
        else:
            raise ValueError("not gzip")
    return gzip.decompress(raw)


def decompress_body(body):
    return gzip.decompress(body) if body[:2] == b"\x1f\x8b" else body


def find_compressed(node):
    if isinstance(node, dict):
        if "compressed_data" in node:
            return node
        for v in node.values():
            r = find_compressed(v)
            if r:
                return r
    elif isinstance(node, list):
        for v in node:
            r = find_compressed(v)
            if r:
                return r
    return None


def dumps(obj):
    return json.dumps(obj, separators=(",", ":"), ensure_ascii=False)


# ---------------------------------------------------------------------------
# save_revision
# ---------------------------------------------------------------------------

_REV_RE = re.compile(r"^([^.]+)\.(\d+)$")


def bump_revision(rev):
    m = _REV_RE.match(rev.strip()) if isinstance(rev, str) else None
    if not m:
        return "%s.1" % uuid.uuid4().hex
    return "%s.%d" % (m.group(1), int(m.group(2)) + 1)


# ---------------------------------------------------------------------------
# api
# ---------------------------------------------------------------------------

def api_login(email, pwd, dev):
    body = {"project": "STREET", "username": email, "password": pwd,
            "deviceId": dev, "deviceUniqueId": dev}
    status, raw = post_json(BASE_AUTH + "/login", body)
    if status != 200:
        print("  %s has no save yet - registering it" % email)
        post_json(BASE_AUTH + "/register", body)
        post_json(BASE_AUTH + "/verify", {"code": "g4a369", **body})
        status, raw = post_json(BASE_AUTH + "/login", body)
    if status != 200:
        print("  login failed: %s %s" % (status, raw[:300].decode("utf-8", "replace")))
        return None

    data = json.loads(raw)
    d = data.get("d") or data
    token = d.get("token") or d.get("accessToken") or data.get("token")
    if not token:
        print("  no token in login response")
        return None
    carx = d.get("carxId") or data.get("carxId") or ""

    headers = {
        "Authorization": "Bearer " + token,
        "X-CarX-Id": str(carx),
        "X-Device-Id": dev,
    }

    # Best effort: mark verified with the fixed dev code.
    try:
        post_json(BASE_AUTH + "/verify", {"code": "g4a369", **body}, headers)
    except Exception:
        pass

    # The sync server mints the session the sync calls need.
    session = None
    for attempt in ({}, {"os": "Android 14"}, {"platform": "Android"}):
        s, r = post_json(BASE_SYNC + "/sessions", attempt, headers)
        if s == 200:
            try:
                data2 = json.loads(r)
            except Exception:
                continue
            node = data2.get("d") if isinstance(data2, dict) else None
            if isinstance(node, dict):
                session = node.get("session") or node.get("sessionId")
            if not session and isinstance(data2, dict):
                session = data2.get("session")
            if session:
                break
    if session:
        headers["X-SESSION-ID"] = session
        print("  session ok")
    else:
        print("  ! could not create a session; the upload will probably fail")
    return headers


def api_get(headers, path):
    status, raw = http("GET", BASE_SYNC + path, None, headers)
    if status != 200:
        print("  GET %s -> %s %s" % (path, status,
                                     raw[:200].decode("utf-8", "replace")))
        return None
    try:
        return json.loads(decompress_body(raw))
    except Exception as e:
        print("  GET %s: bad body (%s)" % (path, e))
        return None


def normalize_cars_storage(node):
    if not node:
        return {"seed": 0, "cars": {}, "removed": []}
    if isinstance(node, dict) and isinstance(node.get("cars"), dict):
        return {"seed": int(node.get("seed") or 0),
                "cars": {str(k): v for k, v in node["cars"].items()},
                "removed": [str(x) for x in (node.get("removed") or [])]}
    out = {"seed": 0, "cars": {}, "removed": []}
    if not isinstance(node, dict):
        return out
    out["seed"] = int(node.get("seed") or 0)
    for up in node.get("profiles") or []:
        if not isinstance(up, dict):
            continue
        cid = up.get("carId") or up.get("id")
        cd = (up.get("carProfile") or {}).get("compressed_data") or up.get("compressed_data")
        if cid and cd:
            out["cars"][str(cid)] = unwrap_compressed(cd).decode("utf-8")
    for up in node.get("toUpsert") or []:
        cid = up.get("carId")
        cd = (up.get("carProfile") or {}).get("compressed_data")
        if cid and cd:
            out["cars"][str(cid)] = unwrap_compressed(cd).decode("utf-8")
    out["removed"] = [str(x) for x in (node.get("removed") or node.get("toDelete") or [])]
    return out


def fetch_account(headers):
    prof, rev = None, None
    env = api_get(headers, "/profiles")
    if env is not None:
        node = env
        if isinstance(node, dict):
            c = find_compressed(node)
            if c:
                node = json.loads(unwrap_compressed(c["compressed_data"]))
            elif isinstance(node.get("d"), dict):
                node = node["d"]
        if (isinstance(node, dict) and isinstance(node.get("data"), dict)
                and not any(k in node for k in
                            ("resources", "cars", "save_revision", "data_version"))):
            node = node["data"]
        if isinstance(node, dict) and any(
                k in node for k in ("resources", "cars", "save_revision", "data_version")):
            prof = node
            rev = prof.get("save_revision")

    cars = None
    env = api_get(headers, "/profiles/cars")
    if env is not None:
        node = env
        if isinstance(node, dict) and isinstance(node.get("d"), (dict, list)):
            node = node["d"]
        if isinstance(node, dict) and "compressed_data" in node and "profiles" not in node:
            node = json.loads(unwrap_compressed(node["compressed_data"]))
        cars = normalize_cars_storage(node)
    return prof, cars, rev


def build_part_update(profile, cars, revision=None):
    parts = []
    if profile is not None:
        p = dict(profile)
        if revision is not None:
            p["save_revision"] = revision
        parts.append('"PROFILE":{"toUpsert":[{"profile":{"compressed_data":"%s"}}],'
                     '"toDelete":[]}' % wrap_compressed(dumps(p).encode("utf-8")))
    if cars and (cars.get("cars") or cars.get("removed")):
        ups = ",".join('{"carId":"%s","carProfile":{"compressed_data":"%s"}}'
                       % (cid, wrap_compressed(body.encode("utf-8")))
                       for cid, body in cars["cars"].items())
        dels = ",".join('"%s"' % d for d in cars.get("removed") or [])
        parts.append('"CARS":{"toUpsert":[%s],"toDelete":[%s]}' % (ups, dels))
    if not parts:
        raise ValueError("nothing to upload")
    raw = ('{"parts":{%s}}' % ",".join(parts)).encode("utf-8")
    return gzip_bytes(raw), len(raw)


def push(headers, profile, cars, revision):
    new_rev = bump_revision(revision)
    body, raw_len = build_part_update(profile, cars, new_rev)
    h = {**headers, **SEND_HEADERS}
    for attempt in range(3):
        status, raw = http("POST", BASE_SYNC + "/profiles/part-update", body, h)
        if status in (200, 201, 204):
            print("  saved (%d B gzip)" % len(body))
            return new_rev
        print("  save attempt %d -> %s %s" % (attempt + 1, status,
                                              raw[:160].decode("utf-8", "replace")))
        time.sleep(2 + attempt)
    return None


# ---------------------------------------------------------------------------
# profile transforms
# ---------------------------------------------------------------------------

def load_data():
    with open(DATA_FILE, "r", encoding="utf-8") as f:
        return json.load(f)


def template(data):
    return json.loads(json.dumps(data["template"]))


def _stat(prof, name):
    st = prof.get("statistics")
    if not isinstance(st, dict):
        st = {}
        prof["statistics"] = st
    node = st.get(name)
    if not isinstance(node, dict):
        node = {}
        st[name] = node
    return node


def _kv_set(m, k, v):
    ks = m.setdefault("keys", [])
    vs = m.setdefault("values", [])
    while len(vs) < len(ks):
        vs.append(None)
    if k in ks:
        vs[ks.index(k)] = v
    else:
        ks.append(k)
        vs.append(v)


def set_money(prof, soft=None, hard=None, xp=None, cap=True):
    prof = json.loads(json.dumps(prof))
    res = prof.get("resources")
    if not isinstance(res, dict):
        res = {}
        prof["resources"] = res

    def put(name, value, limit):
        if value is None:
            return
        node = res.get(name)
        if not isinstance(node, dict):
            node = {}
            res[name] = node
        node["amount"] = int(min(max(0, value), limit))

    put("soft", soft, SOFT_CAP if cap else SOFT_TARGET_CAP)
    put("hard", hard, HARD_CAP if cap else HARD_TARGET_CAP)
    if xp is not None:
        node = res.get("experience")
        if not isinstance(node, dict):
            node = {}
            res["experience"] = node
        node["amount"] = int(min(max(0, xp), XP_CAP))
        node.setdefault("award_index", 49)
    return prof


def add_money(prof, soft=0, hard=0, xp=0, first_save=False):
    """Add to the current balance instead of replacing it."""
    prof = json.loads(json.dumps(prof))
    res = prof.get("resources")
    if not isinstance(res, dict):
        res = {}
        prof["resources"] = res

    def amount(name):
        node = res.get(name)
        return int((node or {}).get("amount") or 0) if isinstance(node, dict) else 0

    def put(name, value):
        node = res.get(name)
        if not isinstance(node, dict):
            node = {}
            res[name] = node
        node["amount"] = int(max(0, value))

    soft_cap = SOFT_CAP if first_save else SOFT_TARGET_CAP
    hard_cap = HARD_CAP if first_save else HARD_TARGET_CAP
    put("soft", min(amount("soft") + max(0, soft), soft_cap))
    put("hard", min(amount("hard") + max(0, hard), hard_cap))
    if xp:
        put("experience", min(amount("experience") + max(0, xp), XP_CAP))
        if isinstance(res.get("experience"), dict):
            res["experience"].setdefault("award_index", 49)
    return prof


def statistical_align(prof, n_cars, align):
    prof = json.loads(json.dumps(prof))
    if n_cars >= 20:
        for name, floor in align.items():
            node = _stat(prof, name)
            if (node.get("amount") or 0) < floor:
                node["amount"] = floor
    else:
        soft = ((prof.get("resources") or {}).get("soft") or {}).get("amount") or 0
        if soft:
            node = _stat(prof, "statistic_total_soft")
            node["amount"] = max(node.get("amount") or 0,
                                 min(soft, align["statistic_total_soft"]))
    return prof


def own_apartments(prof):
    prof = json.loads(json.dumps(prof))
    estates = prof.get("real_estates")
    if not isinstance(estates, dict):
        estates = {}
        prof["real_estates"] = estates
    slots = prof.get("real_estate_slots") or {}
    apts = {k.rsplit("_slot_", 1)[0] for k in slots if "_slot_" in k}
    for name in apts:
        node = estates.get(name)
        if not isinstance(node, dict):
            node = {}
            estates[name] = node
        node["is_bought"] = True
    return prof


def _prune_car_links(prof):
    items = (prof.get("cars") or {}).get("items") or {}
    ids = {str(k) for k in items}
    link = prof.get("car_to_real_estate_slot")
    if isinstance(link, dict) and isinstance(link.get("keys"), list):
        ks, vs = [], []
        for k, v in zip(link.get("keys") or [], link.get("values") or []):
            if str(k) in ids:
                ks.append(k)
                vs.append(v)
        link["keys"], link["values"] = ks, vs
    slots = prof.get("real_estate_slots")
    if isinstance(slots, dict):
        for node in slots.values():
            if isinstance(node, dict) and node.get("car_id") is not None:
                if str(node["car_id"]) not in ids:
                    node.pop("car_id", None)
    return prof


def copy_cars_in(prof, cars, entries):
    """Copy full car bodies into the profile under fresh ids."""
    prof = json.loads(json.dumps(prof))
    st = normalize_cars_storage(cars)
    items = dict(((prof.get("cars") or {}).get("items")) or {})
    nums = [int(x) for x in list(items) + list(st["cars"]) if str(x).isdigit()]
    nxt = max(nums + [999]) + 1

    cm = prof.get("car_models")
    if not isinstance(cm, dict):
        cm = {"keys": [], "values": []}
        prof["car_models"] = cm
    keys = list(cm.get("keys") or [])
    values = list(cm.get("values") or [])
    while len(values) < len(keys):
        values.append(0)

    added = []
    for model, body in entries:
        cid = str(nxt)
        nxt += 1
        st["cars"][cid] = dumps(body)
        items[cid] = {"__desc_id": model}
        if model in keys:
            i = keys.index(model)
            values[i] = (values[i] or 0) + 1
        else:
            keys.append(model)
            values.append(1)
        added.append((cid, model))

    prof["cars"] = {"seed": int(st.get("seed") or 0), "external": True,
                    "items": items}
    cm["keys"] = keys
    cm["values"] = values
    return prof, st, added


def copy_choice(source_items, source_bodies):
    rows = []
    for cid in sorted(source_items, key=lambda x: int(x) if str(x).isdigit() else 0):
        model = (source_items[cid] or {}).get("__desc_id")
        if not model:
            continue
        body = source_bodies.get(str(cid))
        if body is None and any(k != "__desc_id" for k in source_items[cid]):
            body = source_items[cid]
        rows.append((cid, model, body))
    if not rows:
        print("  source has no usable cars")
        return []
    for i, (cid, model, _) in enumerate(rows, 1):
        print("  %3d  %-24s %s" % (i, model, cid))
    try:
        raw = input("Copy which? (numbers, names, a=all): ").strip()
    except EOFError:
        return []
    if not raw:
        return []
    if raw.lower() in ("a", "all", "*"):
        picked = rows
    else:
        chosen = set()
        for part in raw.replace(" ", "").split(","):
            if not part:
                continue
            if "-" in part:
                lo, hi = part.split("-", 1)
                if lo.isdigit() and hi.isdigit():
                    for i in range(int(lo), int(hi) + 1):
                        if 1 <= i <= len(rows):
                            chosen.add(i)
                continue
            if part.isdigit():
                i = int(part)
                if 1 <= i <= len(rows):
                    chosen.add(i)
            else:
                for i, (_, model, _) in enumerate(rows, 1):
                    if part.lower() in model.lower():
                        chosen.add(i)
        picked = [rows[i - 1] for i in sorted(chosen)]
    out = [(m, b) for _, m, b in picked if b is not None]
    return out


def park_cars(prof):
    prof = json.loads(json.dumps(prof))
    cars = (prof.get("cars") or {}).get("items") or {}
    if not cars:
        return prof
    slots = prof.get("real_estate_slots")
    if not isinstance(slots, dict):
        slots = {}
        prof["real_estate_slots"] = slots
    estates = prof.get("real_estates") or {}
    owned = {n for n, v in estates.items() if isinstance(v, dict) and v.get("is_bought")}

    link = prof.get("car_to_real_estate_slot")
    if not isinstance(link, dict) or "keys" not in link:
        link = {"keys": [], "values": []}
        prof["car_to_real_estate_slot"] = link
    placed = {str(k) for k in link.get("keys") or []}
    for name, s in slots.items():
        if isinstance(s, dict) and s.get("car_id"):
            cid = str(s["car_id"])
            placed.add(cid)
            _kv_set(link, cid, name)

    free = []
    for name, s in slots.items():
        if "_slot_" not in name:
            continue
        if name.rsplit("_slot_", 1)[0] not in owned:
            continue
        if isinstance(s, dict) and not s.get("car_id"):
            free.append(name)
    free.sort()

    for cid in cars:
        if str(cid) in placed:
            continue
        if not free:
            break
        slot = free.pop(0)
        slots[slot]["car_id"] = str(cid)
        slots[slot]["unlocked"] = True
        _kv_set(link, str(cid), slot)
    return prof


def _stamp_car(body, index):
    body = json.loads(json.dumps(body))
    cr = body.get("consumed_resources")
    if not isinstance(cr, dict):
        cr = {}
        body["consumed_resources"] = cr
    cr["statistic_drive_time"] = {"amount": 7283.0 + (index % 7) * 113.0}
    cr["statistic_total_distance"] = {"amount": 98332.0 + (index % 5) * 401.0}
    return body


def normalize_timestamps(prof):
    prof = json.loads(json.dumps(prof))
    now = int(time.time())
    prof["date_time"] = time.strftime("%Y-%m-%d %H:%M:%S", time.gmtime(now))
    for car in ((prof.get("cars") or {}).get("items") or {}).values():
        if not isinstance(car, dict):
            continue
        cr = car.get("consumed_resources")
        if not isinstance(cr, dict):
            continue
        for name, default in (("gasoline", 40), ("nitro", 20)):
            node = cr.get(name)
            if isinstance(node, dict):
                node["ts"] = now
                node["amount"] = node.get("max_amount", default)
    return prof


def apply_entitlements(prof, entitlements, vinyl_categories,
                       valid_cosmetics=None):
    prof = json.loads(json.dumps(prof))
    bp = prof.get("battle_pass_event_rewards")
    if not isinstance(bp, dict):
        bp = {"keys": []}
        prof["battle_pass_event_rewards"] = bp
    bp["keys"] = sorted(set(bp.get("keys") or []) | set(entitlements))

    cos = prof.get("profile_customization_set")
    if not isinstance(cos, dict):
        cos = {}
        prof["profile_customization_set"] = cos
    cats = prof.get("owned_styling_vinyls_categories")
    if not isinstance(cats, dict):
        cats = {}
        prof["owned_styling_vinyls_categories"] = cats

    emoji = prof.get("emoji")
    if not isinstance(emoji, dict):
        emoji = {"keys": [], "values": []}
        prof["emoji"] = emoji
    valid = set(valid_cosmetics) if valid_cosmetics else None
    for key in entitlements:
        k = key[7:] if key.startswith("unlock_") else key
        if k.startswith(("avatar_", "banner_", "frame_")):
            if valid is not None and k not in valid:
                continue
            cos.setdefault(k, {})

    for cat in vinyl_categories:
        cats.setdefault(cat, {})
    # Only the four standard emoji: unknown emoji ids break the environment
    # initializer on load.
    emoji["keys"] = ["0", "1", "2", "3"]
    emoji["values"] = ["emoji_1", "emoji_2", "emoji_3", "emoji_4"]
    prof["data_version"] = max(int(prof.get("data_version") or 0), 77)
    return prof


def owned_models(prof):
    items = (prof.get("cars") or {}).get("items") or {}
    return {v.get("__desc_id") for v in items.values()
            if isinstance(v, dict) and v.get("__desc_id")}


def parse_pick(text, models):
    """'1,3,5-9,supra' -> set of models.  Numbers refer to the listing order."""
    chosen = set()
    for part in text.replace(" ", "").split(","):
        if not part:
            continue
        if "-" in part:
            a, b = part.split("-", 1)
            if a.isdigit() and b.isdigit():
                lo, hi = int(a), int(b)
                if lo > hi:
                    lo, hi = hi, lo
                for i in range(lo, hi + 1):
                    if 1 <= i <= len(models):
                        chosen.add(models[i - 1])
                continue
        if part.isdigit():
            i = int(part)
            if 1 <= i <= len(models):
                chosen.add(models[i - 1])
        else:
            needle = part.lower()
            for m in models:
                if needle in m.lower():
                    chosen.add(m)
    return chosen


def pick_models(missing, library, cols=1):
    if not missing:
        print("  you already own every model")
        return {}
    for i in range(0, len(missing), cols):
        row = ""
        for j in range(cols):
            k = i + j
            if k < len(missing):
                row += ("%3d %-24s" % (k + 1, missing[k]))
        print("  " + row.rstrip())
    print("  [a] all   [enter] cancel")
    try:
        raw = input("Pick numbers or names (3,7,12-20,supra): ").strip()
    except EOFError:
        return {}
    if not raw:
        return {}
    if raw.lower() in ("a", "all", "*"):
        chosen = set(missing)
    else:
        chosen = parse_pick(raw, missing)
    if not chosen:
        print("  nothing matched")
        return {}
    picked = {m: library[m] for m in sorted(chosen)}
    print("  selected %d: %s%s" % (len(picked), ", ".join(sorted(picked)[:6]),
                                   " ..." if len(picked) > 6 else ""))
    return picked


def add_cars(prof, storage, bodies):
    prof = json.loads(json.dumps(prof))
    st = normalize_cars_storage(storage)
    items = {}
    node = prof.get("cars")
    if isinstance(node, dict):
        items = dict(node.get("items") or {})

    owned = {v.get("__desc_id") for v in items.values() if isinstance(v, dict)}
    nums = [int(x) for x in list(items) + list(st["cars"]) if str(x).isdigit()]
    nxt = max(nums + [999]) + 1

    added = []
    for model in sorted(bodies):
        if model in owned:
            continue
        cid = str(nxt)
        nxt += 1
        body = _stamp_car(bodies[model], len(added))
        st["cars"][cid] = dumps(body)
        items[cid] = {"__desc_id": model}
        owned.add(model)
        added.append((cid, model))

    prof["cars"] = {"seed": int(st.get("seed") or 0), "external": True, "items": items}

    cm = prof.get("car_models")
    if not isinstance(cm, dict):
        cm = {"keys": [], "values": []}
        prof["car_models"] = cm
    keys = list(cm.get("keys") or [])
    values = list(cm.get("values") or [])
    while len(values) < len(keys):
        values.append(0)
    for _, model in added:
        if model in keys:
            i = keys.index(model)
            values[i] = (values[i] or 0) + 1
        else:
            keys.append(model)
            values.append(1)
    cm["keys"] = keys
    cm["values"] = values
    return prof, st, added


# ---------------------------------------------------------------------------
# push (chunked so one request stays small)
# ---------------------------------------------------------------------------

def push_account(headers, prof, cars, rev, added, chunk=8, max_bytes=30000):
    added = list(added or [])
    if not added:
        new_rev = push(headers, prof, cars, rev)
        return (prof, cars, new_rev) if new_rev else None

    st = normalize_cars_storage(cars)
    final_items = dict((prof.get("cars") or {}).get("items") or {})
    added_set = {cid for cid, _ in added}
    base_ids = [cid for cid in final_items if cid not in added_set]
    seed = int(st.get("seed") or 0)

    sizes = {cid: len(gzip_bytes(st["cars"][cid].encode("utf-8"))) for cid, _ in added}
    chunks, cur, cur_size = [], [], 0
    for cid, _ in added:
        if cur and (len(cur) >= chunk or cur_size + sizes[cid] > max_bytes):
            chunks.append(cur)
            cur, cur_size = [], 0
        cur.append(cid)
        cur_size += sizes[cid]
    if cur:
        chunks.append(cur)

    sent = []
    last_rev = rev
    for part_ids in chunks:
        sent += part_ids
        part = json.loads(json.dumps(prof))
        part["cars"] = {"seed": seed, "external": True,
                        "items": {cid: final_items[cid] for cid in base_ids + sent}}
        _prune_car_links(part)
        part_cars = {"seed": seed,
                     "cars": {cid: st["cars"][cid] for cid in part_ids},
                     "removed": []}
        new_rev = push(headers, part, part_cars, last_rev)
        if not new_rev:
            print("  stopped at %d/%d cars" % (len(sent) - len(part_ids), len(added)))
            return None
        last_rev = new_rev
        print("  cars %d/%d" % (len(sent), len(added)))
        time.sleep(0.4)

    print("  reading back ...")
    prof2, cars2, rev2 = fetch_account(headers)
    if prof2 is None:
        return prof, cars, last_rev
    return prof2, cars2, rev2


def sanitize_profile(prof, valid_cosmetics=None):
    """Drop cosmetic/emoji ids the client cannot resolve (load errors)."""
    prof = json.loads(json.dumps(prof))
    if valid_cosmetics is not None:
        valid = set(valid_cosmetics)
        cos = prof.get("profile_customization_set")
        if isinstance(cos, dict):
            prof["profile_customization_set"] = {
                k: v for k, v in cos.items() if k in valid}
    emoji = prof.get("emoji")
    if not isinstance(emoji, dict):
        emoji = {}
    emoji["keys"] = ["0", "1", "2", "3"]
    emoji["values"] = ["emoji_1", "emoji_2", "emoji_3", "emoji_4"]
    prof["emoji"] = emoji
    return prof


def repair_account(headers, prof, cars, rev, library=None,
                   valid_cosmetics=None):
    """Re-upload an account with the fixed container and compatible bodies.

    Fixes the E-1000 prefix bug, replaces car bodies taken from older saves
    (unknown part ids) with the catalogue-built library version, and drops
    unknown cosmetic / emoji ids.
    """
    prof = sanitize_profile(prof, valid_cosmetics)
    st = normalize_cars_storage(cars)
    node = prof.get("cars") or {}
    items = node.get("items") or {}
    if library:
        for cid, item in items.items():
            model = (item or {}).get("__desc_id")
            if model in library and str(cid) in st["cars"]:
                st["cars"][str(cid)] = dumps(library[model])
    if node.get("external") and st["cars"]:
        added = [(str(cid), None) for cid in st["cars"] if str(cid) in items]
        if added:
            return push_account(headers, prof, st, rev, added)
    new_rev = push(headers, prof, None, rev)
    if not new_rev:
        return None
    return fetch_account(headers)


def show(prof, cars):
    res = prof.get("resources") or {}
    items = (prof.get("cars") or {}).get("items") or {}
    st = normalize_cars_storage(cars)
    parked = len((prof.get("car_to_real_estate_slot") or {}).get("keys") or [])
    print("  soft %s  hard %s  xp %s" % (
        (res.get("soft") or {}).get("amount"),
        (res.get("hard") or {}).get("amount"),
        (res.get("experience") or {}).get("amount")))
    print("  cars %d (parked %d, bodies %d)  entitlements %d" % (
        len(items), parked, len(st["cars"]),
        len((prof.get("battle_pass_event_rewards") or {}).get("keys") or [])))


# ---------------------------------------------------------------------------
# money climbing
# ---------------------------------------------------------------------------

def climb_money(headers, prof, rev, soft, hard, delay=25.0):
    soft = min(max(0, soft), SOFT_TARGET_CAP)
    hard = min(max(0, hard), HARD_TARGET_CAP)
    if soft > SOFT_CAP or hard > HARD_CAP:
        print("  note: balances above 60M soft / 15k hard are outside the "
              "tested-safe range - keep a backup")
    res = prof.get("resources") or {}
    cur_soft = int((res.get("soft") or {}).get("amount") or 0)
    cur_hard = int((res.get("hard") or {}).get("amount") or 0)
    if cur_soft >= soft and cur_hard >= hard:
        print("  already at or above target")
        return prof, rev

    # First save: keep it under the observed cap.
    if cur_soft < SOFT_MAX or cur_hard < HARD_MAX:
        if soft > SOFT_CAP or hard > HARD_CAP:
            seed_p = set_money(prof, min(soft, SOFT_MAX), min(hard, HARD_MAX), None)
            new_rev = push(headers, seed_p, None, rev)
            if not new_rev:
                print("  seed save failed")
                return None, None
            prof, rev = seed_p, new_rev
            print("  seed save ok")
            time.sleep(delay)
            cur_soft = int(((prof.get("resources") or {}).get("soft") or {}).get("amount") or 0)
            cur_hard = int(((prof.get("resources") or {}).get("hard") or {}).get("amount") or 0)

    steps = 0
    while cur_soft < soft or cur_hard < hard:
        steps += 1
        nxt_soft = soft if (soft - cur_soft) > SOFT_STEP else min(soft, cur_soft + SOFT_STEP)
        nxt_hard = hard if (hard - cur_hard) > HARD_STEP else min(hard, cur_hard + HARD_STEP)
        if steps > 1:
            nxt_soft = min(soft, cur_soft + SOFT_STEP)
            nxt_hard = min(hard, cur_hard + HARD_STEP)
        p = set_money(prof, nxt_soft, nxt_hard, None, cap=False)
        new_rev = push(headers, p, None, rev)
        if not new_rev:
            print("  stopped at %d/%s soft" % (cur_soft, soft))
            return None, None
        prof, rev = p, new_rev
        cur_soft, cur_hard = nxt_soft, nxt_hard
        print("  balance -> %d soft / %d hard" % (cur_soft, cur_hard))
        if cur_soft < soft or cur_hard < hard:
            time.sleep(delay)
    return prof, rev


# ---------------------------------------------------------------------------
# menu
# ---------------------------------------------------------------------------

def ask(label, default):
    try:
        raw = input("%s [%s]: " % (label, default)).replace(",", "").strip()
    except EOFError:
        return default
    if not raw:
        return default
    try:
        return int(float(raw))
    except ValueError:
        return default


def main():
    print("=" * 54)
    print("  CarX Street 1.25.0 - phone kit")
    print("=" * 54)

    if not os.path.exists(DATA_FILE):
        print("kit_data.json is missing - put it next to this script.")
        return
    data = load_data()
    bodies = data["bodies"]
    align = data["align"]
    ents = data["entitlements"]
    cats = data["vinyl_categories"]
    print("  %d car models, %d entitlements" % (len(bodies), len(ents)))

    email = input("Email: ").strip()
    pwd = input("Password: ").strip()
    dev = hashlib.md5(("carxdev:" + email.lower()).encode("utf-8")).hexdigest()
    print("  device id: %s" % dev)

    print("\n  connecting ...")
    headers = api_login(email, pwd, dev)
    if not headers:
        return
    prof, cars, rev = fetch_account(headers)
    if prof is None:
        print("  no profile yet - starting from a fresh template")
        prof = template(data)
        cars = {"seed": 0, "cars": {}, "removed": []}
        rev = None
    else:
        cars = cars or {"seed": 0, "cars": {}, "removed": []}

    print("\nAccount now:")
    show(prof, cars)

    os.makedirs(BACKUP_DIR, exist_ok=True)
    stamp = time.strftime("%Y%m%d_%H%M%S")
    name = os.path.join(BACKUP_DIR, "%s_%s.json" % (
        email.replace("@", "_at_"), stamp))
    try:
        with open(name, "w", encoding="utf-8") as f:
            json.dump({"profile": prof, "cars": cars}, f, ensure_ascii=False)
        print("  backup: %s" % os.path.basename(name))
    except Exception as e:
        print("  backup skipped (%s)" % e)

    while True:
        print("""
[1] Money / XP
[2] Cars - pick models (or all)
[3] Styling + cosmetics
[4] Everything (1+2+3)
[5] Show current values
[6] Max money (2B soft / 999,999,999 hard)
[7] Repair save (fix load error / E-1000)
[8] Copy cars from another account
[9] Add car(s) from premium database
[0] Exit""")
        try:
            choice = input("Select: ").strip()
        except EOFError:
            break
        if choice == "0":
            break
        if choice == "5":
            show(prof, cars)
            continue
        if choice == "7":
            print("  re-uploading with corrected container ...")
            got = repair_account(headers, prof, cars, rev, bodies,
                                 data.get("cosmetic_valid"))
            if got and got[0] is not None:
                prof, cars, rev = got
                show(prof, cars)
                print("  repaired - restart the game")
            else:
                print("  repair failed - account unchanged")
            continue
        if choice == "9":
            picked = pick_models(sorted(bodies), bodies, cols=1)
            if not picked:
                continue
            p, c, added = copy_cars_in(prof, cars, list(picked.items()))
            p = own_apartments(p)
            p = park_cars(p)
            p = normalize_timestamps(p)
            print("  adding %d car(s) from premium db ..." % len(added))
            got = push_account(headers, p, c, rev, added)
            if got and got[0] is not None:
                prof, cars, rev = got
                show(prof, cars)
            else:
                print("  add failed - account unchanged")
            continue
        if choice == "8":
            src = input("Source email: ").strip()
            spwd = input("Source password: ").strip()
            if not src or not spwd:
                continue
            sdev = hashlib.md5(("carxdev:" + src.lower()).encode()).hexdigest()
            print("  reading %s ..." % src)
            sh = api_login(src, spwd, sdev)
            if not sh:
                continue
            sp, sc, _ = fetch_account(sh)
            if sp is None:
                print("  source has no profile")
                continue
            s_bodies = {}
            for cid, body in normalize_cars_storage(sc)["cars"].items():
                try:
                    s_bodies[str(cid)] = json.loads(body)
                except Exception:
                    pass
            s_items = (sp.get("cars") or {}).get("items") or {}
            entries = copy_choice(s_items, s_bodies)
            if not entries:
                continue
            p, c, added = copy_cars_in(prof, cars, entries)
            p = own_apartments(p)
            p = park_cars(p)
            p = normalize_timestamps(p)
            print("  copying %d car(s) ..." % len(added))
            got = push_account(headers, p, c, rev, added)
            if got and got[0] is not None:
                prof, cars, rev = got
                show(prof, cars)
            else:
                print("  copy failed - account unchanged")
            continue
        if choice == "6":
            soft = ask("Target soft", SOFT_CAP)
            hard = ask("Target hard", HARD_CAP)
            got = climb_money(headers, prof, rev, soft, hard)
            if got[0] is not None:
                prof, rev = got
                show(prof, cars)
            continue
        if choice not in ("1", "2", "3", "4"):
            print("  unknown option")
            continue

        p = json.loads(json.dumps(prof))
        c = json.loads(json.dumps(cars))
        added = []

        if choice in ("1", "4"):
            p = add_money(p, ask("Soft to add", SOFT_MAX),
                          ask("Hard to add", HARD_MAX),
                          ask("XP to add", XP_CAP),
                          first_save=(rev is None))

        if choice in ("2", "4"):
            if choice == "2":
                missing = [m for m in sorted(bodies)
                           if m not in owned_models(p)]
                selected = pick_models(missing, bodies, cols=1)
                if not selected:
                    print("  no cars selected")
                    continue
            else:
                selected = bodies
            p, c, added = add_cars(p, c, selected)
            p = own_apartments(p)
            p = park_cars(p)
            print("  adding %d car(s)" % len(added))

        if choice in ("3", "4"):
            p = apply_entitlements(p, ents, cats, data.get("cosmetic_valid"))

        p = statistical_align(
            p, len(((p.get("cars") or {}).get("items")) or {}), align)
        p = normalize_timestamps(p)

        print("\n  uploading ...")
        got = push_account(headers, p, c, rev, added)
        if got is None:
            print("  upload failed - the account was not changed")
            continue
        prof, cars, rev = got
        show(prof, cars)

    print("done")


if __name__ == "__main__":
    main()
