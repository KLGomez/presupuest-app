"""Vercel Python Serverless Function para el asistente de IA (LangChain + Gemini)."""

from __future__ import annotations

import json
import os
import sys
from http.server import BaseHTTPRequestHandler

_API_DIR = os.path.dirname(os.path.abspath(__file__))
if _API_DIR not in sys.path:
    sys.path.insert(0, _API_DIR)

from _ai_core import MAX_BODY_BYTES, handle_ai_request  # noqa: E402


class handler(BaseHTTPRequestHandler):
    def _send(self, status: int, headers: dict[str, str], payload: dict) -> None:
        encoded = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        for key, value in headers.items():
            self.send_header(key, value)
        self.send_header("Content-Length", str(len(encoded)))
        self.end_headers()
        self.wfile.write(encoded)

    def do_POST(self) -> None:
        try:
            length = int(self.headers.get("Content-Length") or "0")
        except ValueError:
            length = 0
        if length > MAX_BODY_BYTES:
            self._send(
                413,
                {"Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store"},
                {"error": "La solicitud supera el tamaño máximo permitido."},
            )
            return
        raw_body = self.rfile.read(max(0, length))
        status, headers, payload = handle_ai_request("POST", dict(self.headers.items()), raw_body)
        self._send(status, headers, payload)

    def do_GET(self) -> None:
        status, headers, payload = handle_ai_request("GET", dict(self.headers.items()), b"")
        self._send(status, headers, payload)

    def do_PUT(self) -> None:
        status, headers, payload = handle_ai_request("PUT", dict(self.headers.items()), b"")
        self._send(status, headers, payload)

    def do_DELETE(self) -> None:
        status, headers, payload = handle_ai_request("DELETE", dict(self.headers.items()), b"")
        self._send(status, headers, payload)

    def log_message(self, format: str, *args) -> None:  # noqa: A002
        return
