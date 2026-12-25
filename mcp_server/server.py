"""Standalone FastMCP server for Acme HR/IT Helpdesk.

Security model:
- Operational reads use the Postgres `hr_readonly` role (SELECT-only on HR/IT tables;
  no access to `audit_logs` or `policy_chunks`, zero write grants).
- All SQL statements are strictly parameterized with validated inputs.
- Ticket creation uses real monday.com GraphQL API when MONDAY_API_TOKEN and
  MONDAY_BOARD_ID are configured; otherwise falls back to the local `tickets`
  table via the narrow `ticket_writer` role (SELECT + INSERT on `tickets` only).
"""

from __future__ import annotations

import logging
import os
import re
import uuid
from datetime import date, datetime
from decimal import Decimal
from typing import Any

import httpx
import psycopg
from fastmcp import FastMCP
from psycopg.rows import dict_row

logging.basicConfig(level=logging.INFO, format="%(asctime)s [MCP] %(levelname)s %(message)s")
logger = logging.getLogger("hr_mcp_server")

mcp = FastMCP("Acme HR/IT Helpdesk MCP Server")

EMP_ID_PATTERN = re.compile(r"^[A-Z]{1,3}\d{2,6}$")
ALLOWED_CATEGORIES = {"HR", "IT", "Facilities", "Payroll", "Security"}
ALLOWED_PRIORITIES = {"low", "medium", "high", "urgent"}


def _ro_dsn() -> str:
    url = os.getenv("MCP_RO_DATABASE_URL", "").strip()
    if url:
        return url
    return (
        f"host={os.getenv('POSTGRES_HOST', 'postgres')} "
        f"port={os.getenv('POSTGRES_PORT', '5432')} "
        f"dbname={os.getenv('POSTGRES_DB', 'hr_helpdesk')} "
        f"user={os.getenv('MCP_RO_DB_USER', 'hr_readonly')} "
        f"password={os.getenv('MCP_RO_DB_PASSWORD', 'hr_ro_local_dev_pw')}"
    )


def _ticket_writer_dsn() -> str:
    url = os.getenv("MCP_TICKET_DATABASE_URL", "").strip()
    if url:
        return url
    return (
        f"host={os.getenv('POSTGRES_HOST', 'postgres')} "
        f"port={os.getenv('POSTGRES_PORT', '5432')} "
        f"dbname={os.getenv('POSTGRES_DB', 'hr_helpdesk')} "
        f"user={os.getenv('MCP_TICKET_DB_USER', 'ticket_writer')} "
        f"password={os.getenv('MCP_TICKET_DB_PASSWORD', 'hr_tw_local_dev_pw')}"
    )


def _json_safe(value: Any) -> Any:
    if isinstance(value, (date, datetime)):
        return value.isoformat()
    if isinstance(value, Decimal):
        return float(value)
    if isinstance(value, dict):
        return {k: _json_safe(v) for k, v in value.items()}
    if isinstance(value, list):
        return [_json_safe(v) for v in value]
    return value


def _normalize_emp_id(employee_id: str) -> str:
    emp = (employee_id or "").strip().upper()
    if not EMP_ID_PATTERN.match(emp):
        raise ValueError(f"Invalid employee_id format: '{employee_id}'. Expected format like E102.")
    return emp


@mcp.tool()
def get_employee_profile(employee_id: str) -> dict[str, Any]:
    """Fetch an employee's HR profile from Postgres (read-only).

    Args:
        employee_id: Employee ID such as 'E102'.
    """
    try:
        emp = _normalize_emp_id(employee_id)
    except ValueError as exc:
        return {"found": False, "error": str(exc)}

    with psycopg.connect(_ro_dsn(), row_factory=dict_row) as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT employee_id, full_name, department, role_title, location,
                       work_mode, manager_id, manager_name, hire_date, employment_status,
                       work_email, personal_email, phone, home_address, date_of_birth,
                       ssn, bank_account, annual_salary_usd
                FROM employees
                WHERE employee_id = %s
                """,
                (emp,),
            )
            row = cur.fetchone()

    if not row:
        return {"found": False, "employee_id": emp, "message": f"No employee found with ID {emp}."}
    return {"found": True, "employee": _json_safe(row)}


@mcp.tool()
def get_leave_balance(employee_id: str, year: int = 2026) -> dict[str, Any]:
    """Get an employee's remaining PTO, sick leave, floating holidays, carryover days, and recent requests.

    Args:
        employee_id: Employee ID such as 'E102'.
        year: Calendar year (default 2026).
    """
    try:
        emp = _normalize_emp_id(employee_id)
    except ValueError as exc:
        return {"found": False, "error": str(exc)}

    if year < 2020 or year > 2035:
        return {"found": False, "error": f"Invalid year: {year}"}

    with psycopg.connect(_ro_dsn(), row_factory=dict_row) as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT e.employee_id, e.full_name, e.department,
                       l.year, l.pto_entitled, l.pto_used, l.pto_remaining,
                       l.sick_entitled, l.sick_used, l.sick_remaining,
                       l.floating_remaining, l.carryover_days
                FROM employees e
                JOIN leave_balances l ON l.employee_id = e.employee_id
                WHERE e.employee_id = %s AND l.year = %s
                """,
                (emp, year),
            )
            balance = cur.fetchone()

            if not balance:
                return {
                    "found": False,
                    "employee_id": emp,
                    "year": year,
                    "message": f"No leave balance found for {emp} in {year}.",
                }

            cur.execute(
                """
                SELECT request_id, leave_type, start_date, end_date, days, status, reason
                FROM leave_requests
                WHERE employee_id = %s
                ORDER BY start_date DESC
                LIMIT 5
                """,
                (emp,),
            )
            requests = cur.fetchall()

    return {
        "found": True,
        "balance": _json_safe(balance),
        "recent_requests": _json_safe(requests),
    }


@mcp.tool()
def get_assigned_assets(employee_id: str) -> dict[str, Any]:
    """List company IT hardware/assets assigned to an employee (laptop, monitor, YubiKey, etc.).

    Args:
        employee_id: Employee ID such as 'E102'.
    """
    try:
        emp = _normalize_emp_id(employee_id)
    except ValueError as exc:
        return {"found": False, "error": str(exc)}

    with psycopg.connect(_ro_dsn(), row_factory=dict_row) as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT asset_id, category, model, serial_number, assigned_date, warranty_until, status
                FROM assets
                WHERE employee_id = %s
                ORDER BY assigned_date DESC
                """,
                (emp,),
            )
            rows = cur.fetchall()

    return {"found": True, "employee_id": emp, "assets": _json_safe(rows)}


@mcp.tool()
def get_employee_tickets(employee_id: str) -> dict[str, Any]:
    """List HR/IT support tickets previously created by or for an employee.

    Args:
        employee_id: Employee ID such as 'E102'.
    """
    try:
        emp = _normalize_emp_id(employee_id)
    except ValueError as exc:
        return {"found": False, "error": str(exc)}

    with psycopg.connect(_ro_dsn(), row_factory=dict_row) as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT ticket_id, provider, external_url, category, priority, title, status, created_at
                FROM tickets
                WHERE employee_id = %s
                ORDER BY created_at DESC
                LIMIT 10
                """,
                (emp,),
            )
            rows = cur.fetchall()

    return {"found": True, "employee_id": emp, "tickets": _json_safe(rows)}


@mcp.tool()
def list_upcoming_holidays(region: str = "All") -> dict[str, Any]:
    """List company holidays from Postgres (read-only).

    Args:
        region: Optional filter such as 'All', 'Global', or 'US'.
    """
    clean_region = (region or "All").strip()
    with psycopg.connect(_ro_dsn(), row_factory=dict_row) as conn:
        with conn.cursor() as cur:
            if clean_region.lower() in {"all", ""}:
                cur.execute(
                    """
                    SELECT holiday_date, name, region
                    FROM holidays
                    ORDER BY holiday_date ASC
                    """
                )
            else:
                cur.execute(
                    """
                    SELECT holiday_date, name, region
                    FROM holidays
                    WHERE lower(region) = lower(%s) OR lower(region) = 'global'
                    ORDER BY holiday_date ASC
                    """,
                    (clean_region,),
                )
            rows = cur.fetchall()

    return {"region": clean_region, "holidays": _json_safe(rows)}


async def _create_monday_item(
    title: str,
    description: str,
    category: str,
    priority: str,
    employee_id: str | None,
) -> tuple[str, str]:
    """Create a real item on monday.com and attach ticket details as an update comment.

    Uses only standard `create_item(board_id, item_name)` + `create_update(item_id, body)`
    so it works on any free monday.com board regardless of custom column IDs.
    """
    token = os.getenv("MONDAY_API_TOKEN", "").strip()
    board_id = os.getenv("MONDAY_BOARD_ID", "").strip()
    api_version = os.getenv("MONDAY_API_VERSION", "2026-10").strip()
    group_id = os.getenv("MONDAY_GROUP_ID", "").strip() or None

    emp_tag = employee_id or "UNASSIGNED"
    item_name = f"[{category}][{priority.upper()}] {title} ({emp_tag})"[:250]

    headers = {
        "Authorization": token,
        "Content-Type": "application/json",
        "API-Version": api_version,
    }

    if group_id:
        create_item_query = """
        mutation ($boardId: ID!, $groupId: String!, $itemName: String!) {
          create_item(board_id: $boardId, group_id: $groupId, item_name: $itemName) {
            id
            name
          }
        }
        """
        variables: dict[str, Any] = {
            "boardId": board_id,
            "groupId": group_id,
            "itemName": item_name,
        }
    else:
        create_item_query = """
        mutation ($boardId: ID!, $itemName: String!) {
          create_item(board_id: $boardId, item_name: $itemName) {
            id
            name
          }
        }
        """
        variables = {
            "boardId": board_id,
            "itemName": item_name,
        }

    async with httpx.AsyncClient(timeout=15.0) as client:
        resp = await client.post(
            "https://api.monday.com/v2",
            headers=headers,
            json={"query": create_item_query, "variables": variables},
        )
        resp.raise_for_status()
        payload = resp.json()
        if payload.get("errors"):
            raise RuntimeError(f"monday.com GraphQL error: {payload['errors']}")

        item = (payload.get("data") or {}).get("create_item") or {}
        item_id = str(item["id"])

        body = (
            f"Category: {category}\n"
            f"Priority: {priority.upper()}\n"
            f"Employee ID: {emp_tag}\n\n"
            f"Details:\n{description}"
        )
        update_query = """
        mutation ($itemId: ID!, $body: String!) {
          create_update(item_id: $itemId, body: $body) {
            id
          }
        }
        """
        upd_resp = await client.post(
            "https://api.monday.com/v2",
            headers=headers,
            json={"query": update_query, "variables": {"itemId": item_id, "body": body}},
        )
        upd_resp.raise_for_status()
        upd_payload = upd_resp.json()
        if upd_payload.get("errors"):
            logger.warning("monday.com create_update warning: %s", upd_payload["errors"])

    external_url = f"https://monday.com/boards/{board_id}/pulses/{item_id}"
    return item_id, external_url


def _insert_ticket_record(
    ticket_id: str,
    provider: str,
    external_id: str | None,
    external_url: str | None,
    employee_id: str | None,
    category: str,
    priority: str,
    title: str,
    description: str,
) -> None:
    with psycopg.connect(_ticket_writer_dsn()) as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                INSERT INTO tickets (
                    ticket_id, external_id, external_url, provider,
                    employee_id, category, priority, title, description, status
                ) VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, 'open')
                """,
                (
                    ticket_id,
                    external_id,
                    external_url,
                    provider,
                    employee_id,
                    category,
                    priority,
                    title,
                    description,
                ),
            )
        conn.commit()


@mcp.tool()
async def create_ticket(
    title: str,
    description: str,
    category: str = "IT",
    priority: str = "medium",
    employee_id: str = "",
) -> dict[str, Any]:
    """Create an HR/IT support ticket in monday.com (if configured) or local Postgres mock fallback.

    Args:
        title: Concise summary of the issue (max 140 chars).
        description: Redacted details explaining the request or issue.
        category: One of HR, IT, Facilities, Payroll, Security.
        priority: One of low, medium, high, urgent.
        employee_id: Optional employee ID like 'E102'.
    """
    clean_title = (title or "").strip()[:140]
    clean_desc = (description or "").strip()[:2000]
    if not clean_title:
        return {"created": False, "error": "Ticket title cannot be empty."}

    clean_cat = category.strip().title() if category else "IT"
    if clean_cat.upper() in {"HR", "IT"}:
        clean_cat = clean_cat.upper()
    if clean_cat not in ALLOWED_CATEGORIES:
        clean_cat = "IT"

    clean_prio = (priority or "medium").strip().lower()
    if clean_prio not in ALLOWED_PRIORITIES:
        clean_prio = "medium"

    emp: str | None = None
    if employee_id and employee_id.strip():
        candidate = employee_id.strip().upper()
        if EMP_ID_PATTERN.match(candidate):
            emp = candidate

    token = os.getenv("MONDAY_API_TOKEN", "").strip()
    board_id = os.getenv("MONDAY_BOARD_ID", "").strip()
    fallback_reason: str | None = None

    if token and board_id:
        try:
            ext_id, ext_url = await _create_monday_item(
                title=clean_title,
                description=clean_desc or clean_title,
                category=clean_cat,
                priority=clean_prio,
                employee_id=emp,
            )
            ticket_id = f"MON-{ext_id}"
            _insert_ticket_record(
                ticket_id=ticket_id,
                provider="monday.com",
                external_id=ext_id,
                external_url=ext_url,
                employee_id=emp,
                category=clean_cat,
                priority=clean_prio,
                title=clean_title,
                description=clean_desc or clean_title,
            )
            return {
                "created": True,
                "ticket_id": ticket_id,
                "provider": "monday.com",
                "external_id": ext_id,
                "external_url": ext_url,
                "category": clean_cat,
                "priority": clean_prio,
                "employee_id": emp,
                "title": clean_title,
                "status": "open",
            }
        except Exception as exc:
            logger.warning("monday.com ticket creation failed; falling back to local_mock: %s", exc)
            fallback_reason = str(exc)

    short_id = uuid.uuid4().hex[:6].upper()
    ticket_id = f"MOCK-{short_id}"
    _insert_ticket_record(
        ticket_id=ticket_id,
        provider="local_mock",
        external_id=None,
        external_url=None,
        employee_id=emp,
        category=clean_cat,
        priority=clean_prio,
        title=clean_title,
        description=clean_desc or clean_title,
    )
    result: dict[str, Any] = {
        "created": True,
        "ticket_id": ticket_id,
        "provider": "local_mock",
        "external_id": None,
        "external_url": None,
        "category": clean_cat,
        "priority": clean_prio,
        "employee_id": emp,
        "title": clean_title,
        "status": "open",
        "note": "Saved to local Postgres mock tickets table (configure MONDAY_API_TOKEN & MONDAY_BOARD_ID for live monday.com sync).",
    }
    if fallback_reason:
        result["fallback_reason"] = fallback_reason
    return result


if __name__ == "__main__":
    # Render injects PORT dynamically; local Docker uses MCP_PORT=8001.
    port = int(os.getenv("MCP_PORT") or os.getenv("PORT") or "8001")
    logger.info("Starting Acme HR/IT FastMCP server on 0.0.0.0:%s/mcp", port)
    mcp.run(transport="http", host="0.0.0.0", port=port)
