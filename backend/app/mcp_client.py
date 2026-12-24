"""Async FastMCP Streamable HTTP client wrapper.

The agent NEVER queries employee tables directly in Postgres — every employee,
leave, asset, holiday, and ticket operation flows through the MCP server.
"""

from __future__ import annotations

import json
import logging
from typing import Any

from fastmcp import Client

from app.config import get_settings

logger = logging.getLogger("hr_agent.mcp_client")


def _unwrap_tool_result(result: Any) -> Any:
    if result is None:
        return {}
    data = getattr(result, "data", None)
    if data is not None:
        if isinstance(data, (dict, list)):
            return data
        if isinstance(data, str):
            try:
                return json.loads(data)
            except json.JSONDecodeError:
                return {"text": data}
        return data

    content = getattr(result, "content", None) or []
    for block in content:
        text = getattr(block, "text", None)
        if text:
            try:
                return json.loads(text)
            except json.JSONDecodeError:
                return {"text": text}
    return {}


async def call_mcp_tool(tool_name: str, arguments: dict[str, Any]) -> Any:
    """Invoke a named tool on the standalone FastMCP server via Streamable HTTP."""
    settings = get_settings()
    client = Client(settings.mcp_server_url)
    async with client:
        logger.info("Calling MCP tool '%s' with args=%s", tool_name, arguments)
        result = await client.call_tool(tool_name, arguments)
        return _unwrap_tool_result(result)


async def list_mcp_tools() -> list[str]:
    """List tool names exposed by the FastMCP server (used for /api/health)."""
    settings = get_settings()
    client = Client(settings.mcp_server_url)
    async with client:
        tools = await client.list_tools()
        return [t.name for t in tools]
