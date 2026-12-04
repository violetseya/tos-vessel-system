"""Apply the two omissions documented by the supplied vessel structure deck.

The migration is intentionally additive and idempotent. It does not rebuild or
rewrite any existing table, and it never changes the source database unless the
caller points it there explicitly.
"""

from __future__ import annotations

import argparse
import sqlite3
from pathlib import Path


ROOT = Path(__file__).resolve().parent
DEFAULT_DATABASE = ROOT / "data" / "tos.sqlite"

FIELD_ROWS = [
    (
        "vessel_hatch_cover",
        1,
        "hatch_cover_id",
        "character varying(50)",
        "TEXT",
        1,
        "(gen_random_uuid())::text",
        "舱盖板ID（hatch_cover_id）\n定义：舱盖板记录的唯一标识，是本表主键，用于标识特定贝位上的一块舱盖板，并关联其舱盖编号及覆盖的列号集合。\n填写规则：必填，长度不超过 50 个字符，由系统生成带连字符的 36 位 UUID，全库唯一；用户不可填写、不可修改。\n举例：01d5e82d-e510-4c71-a24a-50bc5085c722。",
    ),
    (
        "vessel_hatch_cover",
        2,
        "bay_id",
        "character varying(50)",
        "TEXT",
        1,
        None,
        "船舶贝位ID（bay_id）\n定义：舱盖板所属贝位的唯一标识，用于将舱盖板归属到具体船舶贝位，并关联贝位号、甲板／舱内区域和组贝类型等信息。\n填写规则：必填，长度不超过 50 个字符；必须从船舶贝位表 vessel_bay 中选择并保存对应的 vessel_bay_id；数据库通过外键强制校验。\n举例：175968cb-ccc7-48f9-85d8-5802650e51b2。",
    ),
    (
        "vessel_hatch_cover",
        3,
        "hatch_cover_no",
        "integer",
        "INTEGER",
        1,
        None,
        "舱盖板编号（hatch_cover_no）\n定义：舱盖板在同一贝位内的顺序编号，用于区分同一贝位上的不同舱盖板，并与 bay_id 共同确定一块具体舱盖板。\n填写规则：必填，正整数，同一贝位内从 1 开始顺序编号；bay_id 与 hatch_cover_no 的组合必须唯一。\n举例：1（该贝位的第 1 块舱盖板）。",
    ),
    (
        "vessel_hatch_cover",
        4,
        "row_no_set",
        "character varying(32)",
        "TEXT",
        1,
        None,
        "覆盖列号集合（row_no_set）\n定义：该舱盖板横向覆盖的箱位列号集合，用于表示舱盖板在贝位上的覆盖范围及舱盖板与箱位列的对应关系。\n填写规则：必填，长度不超过 32 个字符；多个列号使用英文逗号分隔，每个列号为 2 位数字，不足两位时前面补零；左舷使用偶数列号，右舷使用奇数列号，排列顺序与船图一致；同一块舱盖板覆盖的列号应连续，保存前由前后端共同校验。\n举例：02,04,06,08（覆盖 02、04、06、08 共 4 列）。",
    ),
    (
        "vessel_slot",
        15,
        "is_oog_restricted",
        "boolean",
        "INTEGER",
        1,
        "false",
        "是否存在超限限制（is_oog_restricted）\n定义：标识该箱位在装载超限箱（OOG）时是否存在额外限制，用于配载时结合箱位空间、相邻箱位和船舶结构进行超限箱装载校验。\n填写规则：必填，布尔型，默认 false；true 表示存在超限限制，false 表示不存在超限限制；应与 is_oversize_allowed 及实际超限箱配载规则配合使用。\n举例：false（该箱位不存在额外超限限制）。",
    ),
]


def table_columns(connection: sqlite3.Connection, table: str) -> set[str]:
    return {
        row[1]
        for row in connection.execute(
            'PRAGMA table_info("' + table.replace('"', '""') + '")'
        )
    }


def migrate(database: Path) -> None:
    if not database.exists():
        raise SystemExit(f"Database not found: {database}")

    connection = sqlite3.connect(database)
    connection.execute("PRAGMA foreign_keys = ON")
    try:
        connection.execute("BEGIN IMMEDIATE")
        names = {
            row[0]
            for row in connection.execute(
                "SELECT name FROM sqlite_master WHERE type='table'"
            )
        }
        if "vessel_bay" not in names or "vessel_slot" not in names:
            raise RuntimeError("Expected vessel_bay and vessel_slot tables were not found")

        if "is_oog_restricted" not in table_columns(connection, "vessel_slot"):
            connection.execute(
                'ALTER TABLE "vessel_slot" '
                'ADD COLUMN "is_oog_restricted" INTEGER NOT NULL DEFAULT 0 '
                'CHECK ("is_oog_restricted" IN (0, 1))'
            )

        if "vessel_hatch_cover" not in names:
            connection.execute(
                '''CREATE TABLE "vessel_hatch_cover" (
                    "hatch_cover_id" TEXT NOT NULL,
                    "bay_id" TEXT NOT NULL,
                    "hatch_cover_no" INTEGER NOT NULL,
                    "row_no_set" TEXT NOT NULL,
                    CONSTRAINT "vessel_hatch_cover_pkey"
                        PRIMARY KEY (hatch_cover_id),
                    CONSTRAINT "vessel_hatch_cover_unique"
                        UNIQUE (bay_id, hatch_cover_no),
                    CONSTRAINT "vessel_hatch_cover_bay_id_fkey"
                        FOREIGN KEY (bay_id)
                        REFERENCES vessel_bay(vessel_bay_id)
                        ON UPDATE CASCADE ON DELETE CASCADE
                )'''
            )

        if "_field_dictionary" in names:
            connection.executemany(
                '''INSERT OR IGNORE INTO "_field_dictionary"
                   (table_name, ordinal, column_name, original_type,
                    sqlite_type, required, original_default, description)
                   VALUES (?, ?, ?, ?, ?, ?, ?, ?)''',
                FIELD_ROWS,
            )

        connection.commit()
    except Exception:
        connection.rollback()
        raise
    finally:
        connection.close()


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--database",
        type=Path,
        default=DEFAULT_DATABASE,
        help="SQLite file to migrate (default: data/tos.sqlite)",
    )
    args = parser.parse_args()
    migrate(args.database.resolve())
    print(f"Completed additive vessel-structure migration: {args.database.resolve()}")


if __name__ == "__main__":
    main()
