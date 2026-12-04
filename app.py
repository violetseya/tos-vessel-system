"""Local TOS vessel and stowage-structure application (Python standard library)."""

from __future__ import annotations

import json
import base64
import hmac
import os
import re
import sqlite3
import sys
import uuid
from datetime import datetime, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, unquote, urlparse


ROOT = Path(__file__).resolve().parent
STATIC_ROOT = ROOT / "static"
DB_PATH = Path(os.environ.get("TOS_DB_PATH", ROOT / "data" / "tos.sqlite")).resolve()
HOST = os.environ.get("TOS_HOST", "127.0.0.1")
PORT = int(os.environ.get("PORT", os.environ.get("TOS_PORT", "18765")))
AUTH_REQUIRED = os.environ.get("TOS_REQUIRE_AUTH", "0").strip().lower() in {
    "1", "true", "yes", "on"
}
AUTH_USERNAME = os.environ.get("TOS_ADMIN_USER", "")
AUTH_PASSWORD = os.environ.get("TOS_ADMIN_PASSWORD", "")

TABLE_LABELS = {
    "_field_dictionary": "字段字典",
    "c_area": "作业区域",
    "c_berth": "泊位",
    "c_country_iso": "国家与地区",
    "c_line_operator": "船公司",
    "c_port": "港口",
    "c_service_type": "服务类型",
    "c_size_type_iso_code": "箱型尺寸代码",
    "c_vessel_owner": "船东",
    "vessel": "船舶资料",
    "vessel_bay": "船舶贝位",
    "vessel_hatch_cover": "船舶舱盖板",
    "vessel_slot": "船舶箱位",
}
FIELD_LABELS = {
    "vessel_id": "船舶系统ID", "vessel_code": "船舶代码",
    "vessel_name_zh": "船舶中文名称", "vessel_name_en": "船舶英文名称",
    "imo_no": "IMO编号", "call_sign": "船舶呼号", "flag_code": "船旗国",
    "vessel_type": "船舶类型", "line_operator_code": "船公司代码",
    "owner_code": "船东代码", "vessel_length": "总长（米）",
    "vessel_width": "型宽（米）", "moulded_depth": "型深（米）",
    "max_draft": "最大吃水（米）", "gross_tonnage": "总吨位",
    "net_tonnage": "净吨位", "deadweight_tonnage": "载重吨",
    "max_capacity_teu": "最大载箱量（TEU）", "reefer_capacity": "冷藏插座数",
    "source_type": "来源类型", "source_reference": "来源标识", "remark": "备注",
    "created_at": "创建时间", "created_by": "创建人",
    "updated_at": "修改时间", "updated_by": "修改人",
    "vessel_bay_id": "船舶贝位ID", "bay_no": "贝位号", "bay_dh": "贝位区域",
    "bay_type": "组贝类型", "max_tier": "最大层号", "min_tier": "最小层号",
    "is_contain_00": "包含00列", "max_row": "最大列号",
    "hatch_cover_id": "舱盖板ID", "bay_id": "船舶贝位ID",
    "hatch_cover_no": "舱盖板编号", "row_no_set": "覆盖列号集合",
    "slot_id": "船舶箱位ID", "slot_code": "箱位业务编码",
    "row_no": "列号", "tier_no": "层号", "is_reefer": "冷藏箱位",
    "reefer_socket_remark": "插座备注", "reefer_voltage": "插座电压（V）",
    "reefer_frequency": "电源频率（Hz）", "reefer_max_power": "最大供电功率（kW）",
    "is_hazardous_allowed": "允许危险品箱", "is_oversize_allowed": "允许超限箱",
    "is_open_top_allowed": "允许开顶箱", "is_flat_rack_allowed": "允许框架箱",
    "is_oog_restricted": "存在超限限制",
    "area_code": "区域代码", "area_name": "区域名称", "is_default": "默认区域",
    "berth_code": "泊位代码", "berth_name": "泊位名称", "start_pos": "起始位置",
    "end_pos": "结束位置", "code_alpha2": "ISO二位代码", "code_alpha3": "ISO三位代码",
    "code_numeric3": "ISO数字代码", "country_name_zh": "中文国名",
    "country_name_en": "英文国名", "operator_code": "船公司代码",
    "operator_name_zh": "船公司中文名", "operator_name_en": "船公司英文名",
    "imo_company_no": "IMO公司编号", "port_code": "港口代码",
    "port_name_zh": "港口中文名", "port_name_en": "港口英文名",
    "country": "国家代码", "longitude": "经度", "latitude": "纬度",
    "code": "代码", "name": "名称", "size_type_code": "箱型尺寸代码",
    "ctn_type": "箱型", "ctn_size": "箱尺寸", "description_zh": "中文描述",
    "description_en": "英文描述",
}
MASTER_TABLES = {
    "c_area", "c_berth", "c_country_iso", "c_line_operator", "c_port",
    "c_service_type", "c_size_type_iso_code", "c_vessel_owner",
}
READABLE_TABLES = MASTER_TABLES | {
    "_field_dictionary", "vessel", "vessel_bay", "vessel_hatch_cover", "vessel_slot"
}
BOOL_FIELDS = {
    "is_default", "is_contain_00", "is_reefer", "is_hazardous_allowed",
    "is_oversize_allowed", "is_open_top_allowed", "is_flat_rack_allowed",
    "is_oog_restricted", "is_high_ctn",
}
AUDIT_FIELDS = {"created_at", "created_by", "updated_at", "updated_by"}
SLOT_EDITABLE_FIELDS = (
    "is_reefer", "reefer_socket_remark", "reefer_voltage", "reefer_frequency",
    "reefer_max_power", "is_hazardous_allowed", "is_oversize_allowed",
    "is_open_top_allowed", "is_flat_rack_allowed", "is_oog_restricted",
)
SYSTEM_FIELDS = {
    "vessel_id", "source_type", "source_reference", "vessel_bay_id",
    "hatch_cover_id", "slot_id", "slot_code", "max_tier", "min_tier",
    "is_contain_00", "max_row",
}


def now_text() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M:%S")


def connect() -> sqlite3.Connection:
    connection = sqlite3.connect(DB_PATH, timeout=8)
    connection.row_factory = sqlite3.Row
    connection.execute("PRAGMA foreign_keys = ON")
    connection.execute("PRAGMA busy_timeout = 8000")
    return connection


def rows_as_dicts(rows) -> list[dict]:
    return [dict(row) for row in rows]


def quoted(name: str) -> str:
    return '"' + name.replace('"', '""') + '"'


def table_exists(connection: sqlite3.Connection, table: str) -> bool:
    return connection.execute(
        "SELECT 1 FROM sqlite_master WHERE type='table' AND name=?", (table,)
    ).fetchone() is not None


def table_info(connection: sqlite3.Connection, table: str) -> list[dict]:
    rows = connection.execute(
        'PRAGMA table_info("' + table.replace('"', '""') + '")'
    ).fetchall()
    return [
        {
            "name": row[1], "type": row[2] or "TEXT", "notnull": bool(row[3]),
            "default": row[4], "pk": int(row[5]),
            "label": FIELD_LABELS.get(row[1], row[1]),
        }
        for row in rows
    ]


def get_schema(connection: sqlite3.Connection) -> dict:
    fields_by_table: dict[str, dict[str, dict]] = {}
    if table_exists(connection, "_field_dictionary"):
        for row in connection.execute(
            "SELECT table_name,column_name,original_type,sqlite_type,required,"
            "original_default,description FROM _field_dictionary"
        ):
            fields_by_table.setdefault(row[0], {})[row[1]] = {
                "original_type": row[2], "sqlite_type": row[3],
                "required": bool(row[4]), "original_default": row[5],
                "description": row[6],
            }
    tables = []
    for table in sorted(READABLE_TABLES):
        if not table_exists(connection, table):
            continue
        columns = table_info(connection, table)
        for column in columns:
            column.update(fields_by_table.get(table, {}).get(column["name"], {}))
        fks = [
            {"from": row[3], "to_table": row[2], "to": row[4],
             "on_update": row[5], "on_delete": row[6]}
            for row in connection.execute("PRAGMA foreign_key_list(" + quoted(table) + ")")
        ]
        uniques = []
        for index in connection.execute("PRAGMA index_list(" + quoted(table) + ")"):
            if index[2]:
                index_columns = [
                    item[2] for item in connection.execute(
                        "PRAGMA index_info(" + quoted(index[1]) + ")"
                    )
                ]
                uniques.append(index_columns)
        count = connection.execute("SELECT COUNT(*) FROM " + quoted(table)).fetchone()[0]
        tables.append({
            "name": table, "label": TABLE_LABELS.get(table, table),
            "columns": columns, "primary_key": [c["name"] for c in columns if c["pk"]],
            "foreign_keys": fks, "unique_constraints": uniques, "row_count": count,
        })
    return {"tables": tables}


def vessel_rows(connection: sqlite3.Connection, search: str = "") -> list[dict]:
    sql = """SELECT v.*, co.country_name_zh, lo.operator_name_zh, ow.owner_name_zh,
                    (SELECT COUNT(*) FROM vessel_bay b WHERE b.vessel_id=v.vessel_id) AS bay_count,
                    (SELECT COUNT(*) FROM vessel_slot s JOIN vessel_bay b ON b.vessel_bay_id=s.bay_id
                       WHERE b.vessel_id=v.vessel_id) AS slot_count
             FROM vessel v
             LEFT JOIN c_country_iso co ON co.code_alpha2=v.flag_code
             LEFT JOIN c_line_operator lo ON lo.operator_code=v.line_operator_code
             LEFT JOIN c_vessel_owner ow ON ow.owner_code=v.owner_code"""
    params: list = []
    if search:
        sql += " WHERE " + " OR ".join(
            f"CAST(v.{quoted(field)} AS TEXT) LIKE ?"
            for field in ("vessel_code", "vessel_name_zh", "vessel_name_en", "imo_no")
        )
        params.extend([f"%{search}%"] * 4)
    sql += " ORDER BY v.vessel_code COLLATE NOCASE"
    return rows_as_dicts(connection.execute(sql, params).fetchall())


def select_options(connection: sqlite3.Connection) -> dict:
    return {
        "countries": rows_as_dicts(connection.execute(
            "SELECT code_alpha2 AS code,country_name_zh AS name,country_name_en AS name_en "
            "FROM c_country_iso ORDER BY country_name_zh"
        ).fetchall()),
        "operators": rows_as_dicts(connection.execute(
            "SELECT operator_code AS code,operator_name_zh AS name FROM c_line_operator "
            "ORDER BY operator_code"
        ).fetchall()),
        "owners": rows_as_dicts(connection.execute(
            "SELECT owner_code AS code,owner_name_zh AS name FROM c_vessel_owner ORDER BY owner_code"
        ).fetchall()),
        "vessels": rows_as_dicts(connection.execute(
            "SELECT vessel_id AS id,vessel_code AS code,vessel_name_zh AS name,vessel_type AS type "
            "FROM vessel ORDER BY vessel_code"
        ).fetchall()),
    }


def bay_rows(connection: sqlite3.Connection, vessel_id: str | None = None) -> list[dict]:
    where = " WHERE b.vessel_id=?" if vessel_id else ""
    params = (vessel_id,) if vessel_id else ()
    sql = """SELECT b.*, v.vessel_code, v.vessel_name_zh,
                    (SELECT COUNT(*) FROM vessel_slot s WHERE s.bay_id=b.vessel_bay_id) AS slot_count,
                    (SELECT COUNT(*) FROM vessel_hatch_cover h WHERE h.bay_id=b.vessel_bay_id) AS cover_count
             FROM vessel_bay b JOIN vessel v ON v.vessel_id=b.vessel_id""" + where + """
             ORDER BY v.vessel_code, b.bay_no, b.bay_dh"""
    return rows_as_dicts(connection.execute(sql, params).fetchall())


def bay_detail(connection: sqlite3.Connection, bay_id: str) -> dict | None:
    bay = connection.execute(
        """SELECT b.*,v.vessel_code,v.vessel_name_zh,v.vessel_type
           FROM vessel_bay b JOIN vessel v ON v.vessel_id=b.vessel_id
           WHERE b.vessel_bay_id=?""", (bay_id,)
    ).fetchone()
    if not bay:
        return None
    slots = connection.execute(
        """SELECT * FROM vessel_slot WHERE bay_id=?
           ORDER BY CAST(tier_no AS INTEGER),CAST(row_no AS INTEGER)""", (bay_id,)
    ).fetchall()
    covers = connection.execute(
        "SELECT * FROM vessel_hatch_cover WHERE bay_id=? ORDER BY hatch_cover_no", (bay_id,)
    ).fetchall()
    return {"bay": dict(bay), "slots": rows_as_dicts(slots), "covers": rows_as_dicts(covers)}


def hatch_cover_rows(connection: sqlite3.Connection, vessel_id: str | None = None) -> list[dict]:
    query = """SELECT h.*,b.bay_no,b.bay_dh,v.vessel_code,v.vessel_name_zh
               FROM vessel_hatch_cover h
               JOIN vessel_bay b ON b.vessel_bay_id=h.bay_id
               JOIN vessel v ON v.vessel_id=b.vessel_id"""
    params = []
    if vessel_id:
        query += " WHERE v.vessel_id=?"
        params.append(vessel_id)
    query += " ORDER BY v.vessel_code,b.bay_no,b.bay_dh,h.hatch_cover_no"
    return rows_as_dicts(connection.execute(query, params))


def field_by_name(connection: sqlite3.Connection, table: str) -> dict[str, dict]:
    fields = {column["name"]: column for column in table_info(connection, table)}
    if table_exists(connection, "_field_dictionary"):
        for row in connection.execute(
            "SELECT column_name,original_type,required,original_default,description "
            "FROM _field_dictionary WHERE table_name=?", (table,)
        ):
            if row[0] in fields:
                fields[row[0]].update({
                    "original_type": row[1], "required": bool(row[2]),
                    "original_default": row[3], "description": row[4],
                })
    return fields


def normalize_boolean(value, field: str):
    if value in (True, 1, "1", "true", "True", "on"):
        return 1
    if value in (False, 0, "0", "false", "False", "off", None, ""):
        return 0
    raise ValueError(f"{FIELD_LABELS.get(field, field)} must be true or false")


def coerce_value(field_info: dict, field: str, value):
    if value is None or value == "":
        if field_info.get("notnull") and field_info.get("default") is None:
            raise ValueError(f"{FIELD_LABELS.get(field, field)} is required")
        return None
    original = str(field_info.get("original_type", "")).lower()
    db_type = str(field_info.get("type", "")).upper()
    if field in BOOL_FIELDS or original == "boolean":
        return normalize_boolean(value, field)
    if db_type == "INTEGER" or "integer" in original:
        try:
            return int(value)
        except (TypeError, ValueError):
            raise ValueError(f"{FIELD_LABELS.get(field, field)} must be an integer")
    return str(value).strip()


def clean_record(connection: sqlite3.Connection, table: str, values: dict, *, allow_system=False) -> dict:
    if not isinstance(values, dict):
        raise ValueError("Record data must be an object")
    fields = field_by_name(connection, table)
    unknown = set(values) - set(fields)
    if unknown:
        raise ValueError("Unknown fields: " + ", ".join(sorted(unknown)))
    result = {}
    for field, value in values.items():
        if field in AUDIT_FIELDS:
            continue
        if not allow_system and field in SYSTEM_FIELDS:
            continue
        result[field] = coerce_value(fields[field], field, value)
    return result


def operator_name(handler: BaseHTTPRequestHandler) -> str:
    value = handler.headers.get("X-TOS-Operator", "system").strip()
    return value[:64] or "system"


def insert_vessel(connection: sqlite3.Connection, data: dict, actor: str) -> str:
    values = clean_record(connection, "vessel", data)
    values["vessel_id"] = uuid.uuid4().hex
    values["source_type"] = "MANUAL"
    values["source_reference"] = None
    stamp = now_text()
    values.update({"created_at": stamp, "created_by": actor, "updated_at": stamp, "updated_by": actor})
    required = [
        "vessel_code", "vessel_name_zh", "vessel_name_en", "imo_no", "call_sign",
        "flag_code", "vessel_type", "line_operator_code", "owner_code", "vessel_length",
        "vessel_width", "moulded_depth", "max_draft", "gross_tonnage", "net_tonnage",
        "deadweight_tonnage", "max_capacity_teu", "reefer_capacity",
    ]
    missing = [name for name in required if values.get(name) in (None, "")]
    if missing:
        raise ValueError("Required: " + ", ".join(FIELD_LABELS.get(x, x) for x in missing))
    if values.get("vessel_type") not in ("FCS", "BAR"):
        raise ValueError("船舶类型只能是 FCS 或 BAR")
    values["vessel_code"] = values["vessel_code"].upper()
    values["vessel_name_en"] = values["vessel_name_en"].upper()
    values["call_sign"] = values["call_sign"].upper()
    cols = list(values)
    connection.execute(
        "INSERT INTO vessel (" + ",".join(quoted(x) for x in cols) + ") VALUES (" +
        ",".join("?" for _ in cols) + ")", [values[x] for x in cols]
    )
    return values["vessel_id"]


def update_vessel(connection: sqlite3.Connection, vessel_id: str, data: dict, actor: str) -> None:
    values = clean_record(connection, "vessel", data)
    for managed in ("vessel_id", "source_type", "source_reference"):
        values.pop(managed, None)
    if not values:
        raise ValueError("No editable fields were supplied")
    if "vessel_type" in values and values["vessel_type"] not in ("FCS", "BAR"):
        raise ValueError("船舶类型只能是 FCS 或 BAR")
    for field in ("vessel_code", "vessel_name_en", "call_sign"):
        if field in values:
            values[field] = values[field].upper()
    values.update({"updated_at": now_text(), "updated_by": actor})
    cols = list(values)
    cursor = connection.execute(
        "UPDATE vessel SET " + ",".join(quoted(x) + "=?" for x in cols) +
        " WHERE vessel_id=?", [values[x] for x in cols] + [vessel_id]
    )
    if cursor.rowcount == 0:
        raise ValueError("船舶记录不存在")


def format_two(value, field: str) -> str:
    try:
        number = int(value)
    except (TypeError, ValueError):
        raise ValueError(f"{FIELD_LABELS.get(field, field)} must be a number")
    if not 0 <= number <= 99:
        raise ValueError(f"{FIELD_LABELS.get(field, field)} must be between 00 and 99")
    return f"{number:02d}"


def recompute_bay(connection: sqlite3.Connection, bay_id: str) -> None:
    rows = [row[0] for row in connection.execute(
        "SELECT row_no FROM vessel_slot WHERE bay_id=?", (bay_id,)
    )]
    tiers = [int(row[0]) for row in connection.execute(
        "SELECT tier_no FROM vessel_slot WHERE bay_id=?", (bay_id,)
    )]
    if not tiers:
        raise ValueError("贝位至少要保留一个箱位，才能计算层号范围")
    even_rows = [int(row) for row in rows if row != "00" and int(row) % 2 == 0]
    if not even_rows:
        raise ValueError("贝位至少要有一个偶数列，才能计算最大列号")
    connection.execute(
        "UPDATE vessel_bay SET max_tier=?,min_tier=?,is_contain_00=?,max_row=? "
        "WHERE vessel_bay_id=?",
        (f"{max(tiers):02d}", f"{min(tiers):02d}", int("00" in rows), f"{max(even_rows):02d}", bay_id),
    )


def insert_bay(connection: sqlite3.Connection, data: dict) -> tuple[str, int]:
    vessel_id = str(data.get("vessel_id", "")).strip()
    try:
        bay_no = int(data.get("bay_no"))
        max_row = int(data.get("max_row"))
        min_tier = int(data.get("min_tier"))
        max_tier = int(data.get("max_tier"))
        tier_step = int(data.get("tier_step", 2))
    except (TypeError, ValueError):
        raise ValueError("贝位号、最大列号、层号范围和步长都必须是整数")
    bay_dh = str(data.get("bay_dh", "")).upper()
    bay_type = str(data.get("bay_type", "single"))
    include_center = normalize_boolean(data.get("is_contain_00", False), "is_contain_00")
    if bay_no <= 0 or bay_no > 999 or bay_no % 2 != 1:
        raise ValueError("贝位号必须是 1–999 范围内的奇数")
    if bay_dh not in ("D", "H"):
        raise ValueError("贝位区域只能是 D（甲板）或 H（舱内）")
    if bay_type not in ("single", "front", "back"):
        raise ValueError("组贝类型只能是 single、front 或 back")
    if max_row <= 0 or max_row > 98 or max_row % 2 != 0:
        raise ValueError("最大列号必须是 02–98 范围内的正偶数")
    if min_tier < 0 or max_tier > 99 or min_tier > max_tier:
        raise ValueError("层号范围无效，需满足 00 ≤ 最小层号 ≤ 最大层号 ≤ 99")
    if tier_step not in (1, 2):
        raise ValueError("层号步长只能为 1 或 2")
    if connection.execute("SELECT 1 FROM vessel WHERE vessel_id=?", (vessel_id,)).fetchone() is None:
        raise ValueError("请选择有效的船舶")
    if connection.execute(
        "SELECT 1 FROM vessel_bay WHERE vessel_id=? AND bay_no=? AND bay_dh=?",
        (vessel_id, bay_no, bay_dh),
    ).fetchone():
        raise ValueError("该船舶的此贝位号和区域已存在")
    tiers = list(range(min_tier, max_tier + 1, tier_step))
    if not tiers or tiers[-1] != max_tier:
        raise ValueError("层号范围必须能按所选步长整除")
    rows = [f"{number:02d}" for number in range(2, max_row + 1, 2)]
    rows += [f"{number:02d}" for number in range(1, max_row, 2)]
    if include_center:
        rows.append("00")
    bay_id = str(uuid.uuid4())
    connection.execute(
        "INSERT INTO vessel_bay (vessel_bay_id,vessel_id,bay_no,bay_dh,bay_type,max_tier,"
        "min_tier,is_contain_00,max_row) VALUES (?,?,?,?,?,?,?,?,?)",
        (bay_id, vessel_id, bay_no, bay_dh, bay_type, f"{max_tier:02d}", f"{min_tier:02d}",
         include_center, f"{max_row:02d}"),
    )
    slot_rows = []
    for row_no in rows:
        for tier in tiers:
            slot_rows.append((
                str(uuid.uuid4()), bay_id, f"{bay_no:03d}{bay_dh}{row_no}{tier:02d}",
                row_no, f"{tier:02d}", 0, None, None, None, None, 1, 0, 0, 0, 0,
            ))
    connection.executemany(
        "INSERT INTO vessel_slot (slot_id,bay_id,slot_code,row_no,tier_no,is_reefer,"
        "reefer_socket_remark,reefer_voltage,reefer_frequency,reefer_max_power,"
        "is_hazardous_allowed,is_oversize_allowed,is_open_top_allowed,is_flat_rack_allowed,"
        "is_oog_restricted) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)", slot_rows,
    )
    return bay_id, len(slot_rows)


def insert_cover(connection: sqlite3.Connection, data: dict) -> str:
    bay_id = str(data.get("bay_id", "")).strip()
    try:
        cover_no = int(data.get("hatch_cover_no"))
    except (TypeError, ValueError):
        raise ValueError("舱盖板编号必须是正整数")
    if cover_no < 1:
        raise ValueError("舱盖板编号必须是正整数")
    raw = str(data.get("row_no_set", "")).strip()
    values = [item.strip() for item in raw.split(",") if item.strip()]
    if not values or len(raw) > 32:
        raise ValueError("覆盖列号集合必填，且不超过 32 个字符")
    if any(not re.fullmatch(r"\d{2}", item) for item in values):
        raise ValueError("覆盖列号请用两位数字，以英文逗号分隔")
    if len(set(values)) != len(values):
        raise ValueError("覆盖列号不能重复")
    normalized = ",".join(values)
    if connection.execute(
        "SELECT 1 FROM vessel_bay WHERE vessel_bay_id=?", (bay_id,)
    ).fetchone() is None:
        raise ValueError("请选择有效的贝位")
    validate_cover_rows(connection, bay_id, values)
    cover_id = str(uuid.uuid4())
    connection.execute(
        "INSERT INTO vessel_hatch_cover(hatch_cover_id,bay_id,hatch_cover_no,row_no_set) "
        "VALUES (?,?,?,?)", (cover_id, bay_id, cover_no, normalized),
    )
    return cover_id


def validate_cover_rows(connection: sqlite3.Connection, bay_id: str, values: list[str]) -> None:
    available = {row[0] for row in connection.execute(
        "SELECT DISTINCT row_no FROM vessel_slot WHERE bay_id=?", (bay_id,)
    )}
    missing = [value for value in values if value not in available]
    if missing:
        raise ValueError("覆盖列号不属于该贝位：" + ", ".join(missing))
    ordered_rows = (
        sorted((row for row in available if row != "00" and int(row) % 2 == 0),
               key=int, reverse=True)
        + (["00"] if "00" in available else [])
        + sorted((row for row in available if int(row) % 2 == 1), key=int)
    )
    indexes = sorted(ordered_rows.index(value) for value in values)
    if indexes and indexes != list(range(indexes[0], indexes[-1] + 1)):
        raise ValueError("同一块舱盖板覆盖的列号必须连续")


def slot_values(connection: sqlite3.Connection, bay_id: str, data: dict, existing=None) -> dict:
    bay = connection.execute(
        "SELECT * FROM vessel_bay WHERE vessel_bay_id=?", (bay_id,)
    ).fetchone()
    if not bay:
        raise ValueError("贝位不存在")
    values = dict(existing or {})
    for field in (
        "is_reefer", "reefer_socket_remark", "reefer_voltage", "reefer_frequency",
        "reefer_max_power", "is_hazardous_allowed", "is_oversize_allowed",
        "is_open_top_allowed", "is_flat_rack_allowed", "is_oog_restricted",
    ):
        if field in data:
            values[field] = data[field]
    if existing is None:
        row_no = format_two(data.get("row_no"), "row_no")
        tier_no = format_two(data.get("tier_no"), "tier_no")
        number_row = int(row_no)
        if row_no == "00":
            if not bay["is_contain_00"]:
                raise ValueError("该贝位不包含 00 中心列")
        elif number_row > int(bay["max_row"]):
            raise ValueError("列号超出贝位最大列号")
        if not int(bay["min_tier"]) <= int(tier_no) <= int(bay["max_tier"]):
            raise ValueError("层号超出该贝位范围")
        if connection.execute(
            "SELECT 1 FROM vessel_slot WHERE bay_id=? AND row_no=? AND tier_no=?",
            (bay_id, row_no, tier_no),
        ).fetchone():
            raise ValueError("该贝位的列号和层号组合已存在")
        values.update({"bay_id": bay_id, "row_no": row_no, "tier_no": tier_no})
        values["slot_id"] = str(uuid.uuid4())
        values["slot_code"] = f"{int(bay['bay_no']):03d}{bay['bay_dh']}{row_no}{tier_no}"
    fields = field_by_name(connection, "vessel_slot")
    for field in (
        "is_reefer", "reefer_voltage", "reefer_frequency", "reefer_max_power",
        "is_hazardous_allowed", "is_oversize_allowed", "is_open_top_allowed",
        "is_flat_rack_allowed", "is_oog_restricted",
    ):
        if field in values:
            values[field] = coerce_value(fields[field], field, values[field])
    if values.get("is_reefer", 0) == 0:
        values.update({
            "reefer_socket_remark": None, "reefer_voltage": None,
            "reefer_frequency": None, "reefer_max_power": None,
        })
    if values.get("reefer_socket_remark") is not None:
        values["reefer_socket_remark"] = str(values["reefer_socket_remark"]).strip() or None
        if len(values["reefer_socket_remark"] or "") > 32:
            raise ValueError("插座备注不能超过 32 个字符")
    return values


def add_slot(connection: sqlite3.Connection, bay_id: str, data: dict) -> str:
    values = slot_values(connection, bay_id, data)
    cols = list(values)
    connection.execute(
        "INSERT INTO vessel_slot(" + ",".join(quoted(x) for x in cols) + ") VALUES (" +
        ",".join("?" for _ in cols) + ")", [values[x] for x in cols]
    )
    recompute_bay(connection, bay_id)
    return values["slot_id"]


def update_slot(connection: sqlite3.Connection, slot_id: str, data: dict) -> None:
    current = connection.execute(
        "SELECT * FROM vessel_slot WHERE slot_id=?", (slot_id,)
    ).fetchone()
    if not current:
        raise ValueError("箱位记录不存在")
    bay_id = current["bay_id"]
    values = slot_values(connection, bay_id, data, dict(current))
    editable = {
        name: values[name]
        for name in (
            "is_reefer", "reefer_socket_remark", "reefer_voltage", "reefer_frequency",
            "reefer_max_power", "is_hazardous_allowed", "is_oversize_allowed",
            "is_open_top_allowed", "is_flat_rack_allowed", "is_oog_restricted",
        )
    }
    cols = list(editable)
    connection.execute(
        "UPDATE vessel_slot SET " + ",".join(quoted(x) + "=?" for x in cols) +
        " WHERE slot_id=?", [editable[x] for x in cols] + [slot_id]
    )
    recompute_bay(connection, bay_id)


def update_slots_bulk(connection: sqlite3.Connection, data: dict) -> int:
    bay_id = str(data.get("bay_id", "")).strip()
    slot_ids = data.get("slot_ids")
    properties = data.get("properties")
    if not bay_id or not isinstance(slot_ids, list) or not slot_ids:
        raise ValueError("请选择要设置的箱位")
    if len(slot_ids) > 10000:
        raise ValueError("单次最多设置 10000 个箱位")
    if any(not isinstance(slot_id, str) or not slot_id.strip() for slot_id in slot_ids):
        raise ValueError("箱位选择无效，请刷新后重试")
    slot_ids = [slot_id.strip() for slot_id in slot_ids]
    if len(set(slot_ids)) != len(slot_ids):
        raise ValueError("箱位选择重复，请刷新后重试")
    if not isinstance(properties, dict) or not properties:
        raise ValueError("请至少选择一项要设置的属性")
    unknown = set(properties) - set(SLOT_EDITABLE_FIELDS)
    if unknown:
        raise ValueError("包含不可批量修改的箱位属性")

    found = {}
    for offset in range(0, len(slot_ids), 500):
        batch = slot_ids[offset:offset + 500]
        marks = ",".join("?" for _ in batch)
        rows = connection.execute(
            "SELECT * FROM vessel_slot WHERE bay_id=? AND slot_id IN (" + marks + ")",
            [bay_id, *batch],
        )
        found.update({row["slot_id"]: row for row in rows})
    if len(found) != len(slot_ids):
        raise ValueError("部分箱位已变化，请重新选择后设置")

    assignments = ",".join(quoted(field) + "=?" for field in SLOT_EDITABLE_FIELDS)
    updates = []
    for slot_id in slot_ids:
        values = slot_values(connection, bay_id, properties, dict(found[slot_id]))
        updates.append(tuple(values.get(field) for field in SLOT_EDITABLE_FIELDS) + (slot_id,))
    connection.executemany(
        "UPDATE vessel_slot SET " + assignments + " WHERE slot_id=?", updates
    )
    return len(updates)


class Handler(BaseHTTPRequestHandler):
    server_version = "TOS/1.0"

    def log_message(self, fmt, *args):
        print("[TOS] " + (fmt % args), file=sys.stderr)

    def respond(self, status: int, payload, content_type="application/json; charset=utf-8"):
        if content_type.startswith("application/json"):
            raw = json.dumps(payload, ensure_ascii=False, default=str).encode("utf-8")
        else:
            raw = payload if isinstance(payload, bytes) else str(payload).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(raw)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.end_headers()
        self.wfile.write(raw)

    def require_auth(self) -> bool:
        if not AUTH_REQUIRED:
            return True
        header = self.headers.get("Authorization", "")
        provided = b""
        if header.startswith("Basic "):
            try:
                provided = base64.b64decode(header[6:], validate=True)
            except (ValueError, base64.binascii.Error):
                pass
        expected = f"{AUTH_USERNAME}:{AUTH_PASSWORD}".encode("utf-8")
        if AUTH_USERNAME and AUTH_PASSWORD and hmac.compare_digest(provided, expected):
            return True
        raw = b'{"error":"Authentication required"}'
        self.send_response(401)
        self.send_header("WWW-Authenticate", 'Basic realm="TOS", charset="UTF-8"')
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(raw)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(raw)
        return False

    def body(self) -> dict:
        length = int(self.headers.get("Content-Length", "0"))
        if length > 2_000_000:
            raise ValueError("Request body exceeds 2 MB")
        raw = self.rfile.read(length) if length else b"{}"
        value = json.loads(raw.decode("utf-8"))
        if not isinstance(value, dict):
            raise ValueError("Request body must be a JSON object")
        return value

    def api_error(self, exc: Exception):
        if isinstance(exc, (ValueError, json.JSONDecodeError)):
            self.respond(400, {"error": str(exc)})
        elif isinstance(exc, sqlite3.IntegrityError):
            message = str(exc)
            if "UNIQUE" in message:
                message = "唯一字段或唯一组合重复，请检查代码、编号或箱位坐标。"
            elif "FOREIGN KEY" in message:
                message = "关联数据不存在或仍被其他记录引用。"
            elif "CHECK" in message:
                message = "数据不符合数据库已声明的检查约束。"
            self.respond(409, {"error": message})
        elif isinstance(exc, FileNotFoundError):
            self.respond(404, {"error": "Record not found"})
        else:
            print("[TOS error]", repr(exc), file=sys.stderr)
            self.respond(500, {"error": "操作失败，请检查数据库状态或输入内容。"})

    def do_GET(self):
        parsed = urlparse(self.path)
        if parsed.path == "/healthz":
            self.respond(200, {"ok": True})
            return
        if not self.require_auth():
            return
        if parsed.path.startswith("/api/"):
            try:
                self.api_get(parsed.path, parse_qs(parsed.query))
            except Exception as exc:
                self.api_error(exc)
            return
        self.serve_static(parsed.path)

    def api_get(self, path: str, query: dict):
        with connect() as connection:
            if path == "/api/summary":
                counts = {}
                for table in ("vessel", "vessel_bay", "vessel_hatch_cover", "vessel_slot"):
                    counts[table] = connection.execute("SELECT COUNT(*) FROM " + quoted(table)).fetchone()[0]
                counts["reefer_slots"] = connection.execute(
                    "SELECT COUNT(*) FROM vessel_slot WHERE is_reefer=1"
                ).fetchone()[0]
                counts["oog_restricted_slots"] = connection.execute(
                    "SELECT COUNT(*) FROM vessel_slot WHERE is_oog_restricted=1"
                ).fetchone()[0]
                self.respond(200, counts)
                return
            if path == "/api/schema":
                self.respond(200, get_schema(connection))
                return
            if path == "/api/options":
                self.respond(200, select_options(connection))
                return
            if path == "/api/vessels":
                search = query.get("q", [""])[0].strip()
                self.respond(200, vessel_rows(connection, search))
                return
            if path == "/api/bays":
                self.respond(200, bay_rows(connection, query.get("vessel_id", [None])[0]))
                return
            if path == "/api/bay":
                detail = bay_detail(connection, query.get("id", [""])[0])
                if detail is None:
                    raise FileNotFoundError()
                self.respond(200, detail)
                return
            if path == "/api/covers":
                self.respond(200, hatch_cover_rows(connection, query.get("vessel_id", [None])[0]))
                return
            if path == "/api/records":
                self.get_records(connection, query)
                return
            self.respond(404, {"error": "Unknown endpoint"})

    def get_records(self, connection: sqlite3.Connection, query: dict):
        table = query.get("table", [""])[0]
        if table not in READABLE_TABLES:
            raise ValueError("Unknown table")
        search = query.get("q", [""])[0].strip()
        try:
            page = max(1, int(query.get("page", ["1"])[0]))
            page_size = min(200, max(10, int(query.get("page_size", ["50"])[0])))
        except ValueError:
            raise ValueError("Invalid page parameters")
        columns = table_info(connection, table)
        names = [c["name"] for c in columns]
        where = ""
        params: list = []
        if search:
            clauses = ["CAST(" + quoted(name) + " AS TEXT) LIKE ?" for name in names]
            where = " WHERE " + " OR ".join(clauses)
            params = [f"%{search}%"] * len(clauses)
        total = connection.execute(
            "SELECT COUNT(*) FROM " + quoted(table) + where, params
        ).fetchone()[0]
        pk = [c["name"] for c in columns if c["pk"]]
        order = ",".join(quoted(name) for name in pk) if pk else quoted(names[0])
        records = connection.execute(
            "SELECT * FROM " + quoted(table) + where + " ORDER BY " + order +
            " LIMIT ? OFFSET ?", params + [page_size, (page - 1) * page_size]
        ).fetchall()
        self.respond(200, {
            "table": table, "label": TABLE_LABELS.get(table, table),
            "columns": columns, "primary_key": pk, "rows": rows_as_dicts(records),
            "total": total, "page": page, "page_size": page_size,
        })

    def serve_static(self, request_path: str):
        relative = unquote(request_path.lstrip("/")) or "index.html"
        target = (STATIC_ROOT / relative).resolve()
        try:
            target.relative_to(STATIC_ROOT.resolve())
        except ValueError:
            self.respond(403, "Forbidden", "text/plain; charset=utf-8")
            return
        if not target.is_file():
            self.respond(404, "Not found", "text/plain; charset=utf-8")
            return
        mime = {
            ".html": "text/html; charset=utf-8", ".css": "text/css; charset=utf-8",
            ".js": "text/javascript; charset=utf-8", ".svg": "image/svg+xml",
        }.get(target.suffix.lower(), "application/octet-stream")
        self.respond(200, target.read_bytes(), mime)

    def do_POST(self):
        if not self.require_auth():
            return
        try:
            data = self.body()
            path = urlparse(self.path).path
            actor = operator_name(self)
            with connect() as connection:
                if path == "/api/vessels":
                    record_id = insert_vessel(connection, data, actor)
                elif path == "/api/bays":
                    record_id, created_slots = insert_bay(connection, data)
                    connection.commit()
                    self.respond(201, {"id": record_id, "created_slots": created_slots})
                    return
                elif path == "/api/slots/bulk":
                    updated = update_slots_bulk(connection, data)
                    connection.commit()
                    self.respond(200, {"updated": updated})
                    return
                elif path == "/api/covers":
                    record_id = insert_cover(connection, data)
                elif path == "/api/slots":
                    record_id = add_slot(connection, str(data.get("bay_id", "")), data)
                elif path == "/api/master":
                    record_id = self.master_insert(connection, data, actor)
                else:
                    self.respond(404, {"error": "Unknown endpoint"})
                    return
                connection.commit()
            self.respond(201, {"id": record_id})
        except Exception as exc:
            self.api_error(exc)

    def do_PUT(self):
        if not self.require_auth():
            return
        try:
            data = self.body()
            parsed = urlparse(self.path)
            query = parse_qs(parsed.query)
            actor = operator_name(self)
            with connect() as connection:
                if parsed.path == "/api/vessels":
                    update_vessel(connection, query.get("id", [""])[0], data, actor)
                elif parsed.path == "/api/bays":
                    record_id = query.get("id", [""])[0]
                    bay_type = str(data.get("bay_type", ""))
                    if bay_type not in ("single", "front", "back"):
                        raise ValueError("组贝类型只能是 single、front 或 back")
                    cursor = connection.execute(
                        "UPDATE vessel_bay SET bay_type=? WHERE vessel_bay_id=?",
                        (bay_type, record_id),
                    )
                    if cursor.rowcount == 0:
                        raise FileNotFoundError()
                elif parsed.path == "/api/covers":
                    record_id = query.get("id", [""])[0]
                    cover_no = int(data.get("hatch_cover_no"))
                    if cover_no < 1:
                        raise ValueError("舱盖板编号必须是正整数")
                    existing = connection.execute(
                        "SELECT hatch_cover_id,bay_id FROM vessel_hatch_cover WHERE hatch_cover_id=?",
                        (record_id,),
                    ).fetchone()
                    if not existing:
                        raise FileNotFoundError()
                    values = [item.strip() for item in str(data.get("row_no_set", "")).split(",") if item.strip()]
                    if not values or any(not re.fullmatch(r"\d{2}", item) for item in values):
                        raise ValueError("覆盖列号请用两位数字，以英文逗号分隔")
                    if len(set(values)) != len(values):
                        raise ValueError("覆盖列号不能重复")
                    row_set = ",".join(values)
                    if len(row_set) > 32:
                        raise ValueError("覆盖列号集合不能超过 32 个字符")
                    validate_cover_rows(connection, existing["bay_id"], values)
                    connection.execute(
                        "UPDATE vessel_hatch_cover SET hatch_cover_no=?,row_no_set=? WHERE hatch_cover_id=?",
                        (cover_no, row_set, record_id),
                    )
                elif parsed.path == "/api/slots":
                    update_slot(connection, query.get("id", [""])[0], data)
                elif parsed.path == "/api/master":
                    self.master_update(connection, data, actor)
                else:
                    self.respond(404, {"error": "Unknown endpoint"})
                    return
                connection.commit()
            self.respond(200, {"ok": True})
        except Exception as exc:
            self.api_error(exc)

    def do_DELETE(self):
        if not self.require_auth():
            return
        try:
            parsed = urlparse(self.path)
            query = parse_qs(parsed.query)
            with connect() as connection:
                if parsed.path == "/api/vessels":
                    cursor = connection.execute(
                        "DELETE FROM vessel WHERE vessel_id=?", (query.get("id", [""])[0],)
                    )
                elif parsed.path == "/api/covers":
                    cursor = connection.execute(
                        "DELETE FROM vessel_hatch_cover WHERE hatch_cover_id=?",
                        (query.get("id", [""])[0],),
                    )
                elif parsed.path == "/api/slots":
                    record_id = query.get("id", [""])[0]
                    current = connection.execute(
                        "SELECT bay_id FROM vessel_slot WHERE slot_id=?", (record_id,)
                    ).fetchone()
                    if not current:
                        raise FileNotFoundError()
                    bay_id = current["bay_id"]
                    siblings = connection.execute(
                        "SELECT COUNT(*) FROM vessel_slot WHERE bay_id=?", (bay_id,)
                    ).fetchone()[0]
                    if siblings <= 1:
                        raise ValueError("不能删除贝位最后一个箱位")
                    connection.execute("DELETE FROM vessel_slot WHERE slot_id=?", (record_id,))
                    recompute_bay(connection, bay_id)
                    cursor = None
                elif parsed.path == "/api/master":
                    cursor = self.master_delete(connection, self.body())
                else:
                    self.respond(404, {"error": "Unknown endpoint"})
                    return
                if cursor is not None and cursor.rowcount == 0:
                    raise FileNotFoundError()
                connection.commit()
            self.respond(200, {"ok": True})
        except Exception as exc:
            self.api_error(exc)

    def master_insert(self, connection: sqlite3.Connection, data: dict, actor: str):
        table = data.get("table")
        if table not in MASTER_TABLES:
            raise ValueError("Only reference tables can be edited here")
        values = clean_record(connection, table, data.get("values", {}))
        stamp = now_text()
        fields = field_by_name(connection, table)
        for audit in AUDIT_FIELDS:
            if audit in fields:
                values[audit] = stamp if audit.endswith("_at") else actor
        missing = [
            name for name, info in fields.items()
            if info.get("notnull") and info.get("default") is None
            and name not in AUDIT_FIELDS and values.get(name) in (None, "")
        ]
        if missing:
            raise ValueError("Required: " + ", ".join(FIELD_LABELS.get(x, x) for x in missing))
        cols = list(values)
        connection.execute(
            "INSERT INTO " + quoted(table) + " (" + ",".join(quoted(x) for x in cols) +
            ") VALUES (" + ",".join("?" for _ in cols) + ")", [values[x] for x in cols]
        )
        return "created"

    def master_update(self, connection: sqlite3.Connection, data: dict, actor: str):
        table = data.get("table")
        if table not in MASTER_TABLES:
            raise ValueError("Only reference tables can be edited here")
        fields = field_by_name(connection, table)
        pk = [name for name, info in fields.items() if info["pk"]]
        if len(pk) != 1:
            raise ValueError("Composite-key tables are read-only in this screen")
        pk_name = pk[0]
        pk_value = data.get("pk_value")
        if pk_value in (None, ""):
            raise ValueError("Primary key is required")
        values = clean_record(connection, table, data.get("values", {}))
        values.pop(pk_name, None)
        values.update({
            audit: now_text() if audit.endswith("_at") else actor
            for audit in AUDIT_FIELDS if audit in fields
        })
        if not values:
            raise ValueError("No editable fields were supplied")
        cols = list(values)
        cursor = connection.execute(
            "UPDATE " + quoted(table) + " SET " + ",".join(quoted(x) + "=?" for x in cols) +
            " WHERE " + quoted(pk_name) + "=?", [values[x] for x in cols] + [pk_value]
        )
        if cursor.rowcount == 0:
            raise FileNotFoundError()

    def master_delete(self, connection: sqlite3.Connection, data: dict):
        table = data.get("table")
        if table not in MASTER_TABLES:
            raise ValueError("Only reference tables can be edited here")
        fields = table_info(connection, table)
        pk = [field["name"] for field in fields if field["pk"]]
        if len(pk) != 1:
            raise ValueError("Composite-key tables are read-only in this screen")
        return connection.execute(
            "DELETE FROM " + quoted(table) + " WHERE " + quoted(pk[0]) + "=?",
            (data.get("pk_value"),),
        )


def main() -> None:
    global PORT
    if AUTH_REQUIRED and (not AUTH_USERNAME or not AUTH_PASSWORD):
        raise SystemExit(
            "TOS_REQUIRE_AUTH is enabled; set both TOS_ADMIN_USER and TOS_ADMIN_PASSWORD."
        )
    if not DB_PATH.exists():
        raise SystemExit(f"Database not found: {DB_PATH}\nRun migrate.py and check the data/tos.sqlite path.")
    if len(sys.argv) > 1:
        try:
            PORT = int(sys.argv[1])
        except ValueError:
            raise SystemExit("Usage: python app.py [port]")
    server = ThreadingHTTPServer((HOST, PORT), Handler)
    print(f"TOS is ready at http://{HOST}:{PORT}")
    print(f"Database: {DB_PATH}")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nTOS stopped")
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
