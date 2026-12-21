"""Pruebas unitarias para api/_ai_core.py (LangChain + Pydantic)."""

from __future__ import annotations

import json
import os
import sys

ROOT = os.path.dirname(os.path.abspath(__file__))
API_DIR = os.path.join(ROOT, "api")
if API_DIR not in sys.path:
    sys.path.insert(0, API_DIR)

from _ai_core import (  # noqa: E402
    DiagnosisAction,
    DiagnosisOutput,
    ParsedExpenseOutput,
    handle_ai_request,
    sanitize_parsed_expense,
)

TEST_CONFIG = {
    "supabase_url": "https://test.supabase.co",
    "service_role_key": "service-role-test",
    "gemini_api_key": "gemini-key-test",
    "gemini_model": "gemini-3.5-flash-lite",
    "daily_limit": 20,
}


class FakeResponse:
    def __init__(self, status_code: int, payload: dict):
        self.status_code = status_code
        self._payload = payload

    def json(self):
        return self._payload


class FakeHttpClient:
    def __init__(self, *, user_ok: bool = True, quota_allowed: bool = True, used: int = 1):
        self.user_ok = user_ok
        self.quota_allowed = quota_allowed
        self.used = used

    def get(self, url, headers=None, timeout=10.0):
        assert url.endswith("/auth/v1/user")
        if self.user_ok and headers and headers.get("Authorization") == "Bearer valid-jwt":
            return FakeResponse(200, {"id": "user-123", "email": "ana@example.com"})
        return FakeResponse(401, {"error": "invalid"})

    def post(self, url, headers=None, json=None, timeout=10.0):
        assert url.endswith("/rest/v1/rpc/claim_ai_quota")
        return FakeResponse(
            200,
            {
                "allowed": self.quota_allowed,
                "used": self.used,
                "limit": 20,
                "remaining": max(0, 20 - self.used) if self.quota_allowed else 0,
            },
        )


class FakeRunnable:
    def __init__(self, output):
        self._output = output
        self.last_input = None

    def __call__(self, inp):
        return self.invoke(inp)

    def invoke(self, inp):
        self.last_input = inp
        return self._output


class FakeLlm:
    def __init__(self, output):
        self._runnable = FakeRunnable(output)
        self.schema = None

    def with_structured_output(self, schema):
        self.schema = schema
        return self._runnable


def test_method_not_allowed():
    status, headers, body = handle_ai_request("GET", {}, b"", config=TEST_CONFIG)
    assert status == 405
    assert headers["Allow"] == "POST"
    assert "error" in body


def test_invalid_json_and_action():
    status, _, _ = handle_ai_request("POST", {}, b"{broken", config=TEST_CONFIG)
    assert status == 400

    status, _, _ = handle_ai_request(
        "POST",
        {},
        json.dumps({"action": "unknown"}).encode("utf-8"),
        config=TEST_CONFIG,
    )
    assert status == 400


def test_missing_api_key_returns_503():
    status, _, body = handle_ai_request(
        "POST",
        {"Authorization": "Bearer valid-jwt"},
        json.dumps({"action": "diagnose", "snapshot": {}}).encode("utf-8"),
        config={**TEST_CONFIG, "gemini_api_key": ""},
    )
    assert status == 503
    assert "configurado" in body["error"]


def test_auth_required_and_quota_enforced():
    raw = json.dumps({"action": "diagnose", "snapshot": {"current": {}}}).encode("utf-8")

    status, _, _ = handle_ai_request(
        "POST", {}, raw, config=TEST_CONFIG, http_client=FakeHttpClient()
    )
    assert status == 401

    status, _, _ = handle_ai_request(
        "POST",
        {"Authorization": "Bearer bad-jwt"},
        raw,
        config=TEST_CONFIG,
        http_client=FakeHttpClient(user_ok=False),
    )
    assert status == 401

    status, _, body = handle_ai_request(
        "POST",
        {"Authorization": "Bearer valid-jwt"},
        raw,
        config=TEST_CONFIG,
        http_client=FakeHttpClient(quota_allowed=False, used=20),
    )
    assert status == 429
    assert body["quota"]["remaining"] == 0


def test_diagnose_returns_structured_output():
    fake_out = DiagnosisOutput(
        summary="Vas bien con el ahorro este mes.",
        highlights=["Ahorro del 20%"],
        risks=["Entretenimiento superó el límite"],
        actions=[DiagnosisAction(title="Topar salidas", detail="Reservá $40.000", impact="alto")],
    )
    fake_llm = FakeLlm(fake_out)
    raw = json.dumps({"action": "diagnose", "snapshot": {"score": 82}}).encode("utf-8")

    status, _, body = handle_ai_request(
        "POST",
        {"Authorization": "Bearer valid-jwt"},
        raw,
        config=TEST_CONFIG,
        llm_factory=lambda *_: fake_llm,
        http_client=FakeHttpClient(used=3),
    )
    assert status == 200
    assert body["ok"] is True
    assert body["action"] == "diagnose"
    assert body["data"]["summary"] == "Vas bien con el ahorro este mes."
    assert body["data"]["actions"][0]["impact"] == "alto"
    assert body["quota"]["remaining"] == 17


def test_parse_expense_sanitizes_against_catalogs():
    cleaned = sanitize_parsed_expense(
        ParsedExpenseOutput(
            description="Auriculares",
            amount=180000,
            date="2026-12-31",
            categoryId="inexistente",
            type="want",
            paymentMethod="debit",
            card="visa principal",
            mode="installments",
            installments=6,
            confidence="alta",
            notes="",
        ),
        categories=[{"id": "food", "name": "Comida"}, {"id": "other", "name": "Otros"}],
        cards=["Visa Principal"],
    )
    assert cleaned["categoryId"] == "other"
    assert cleaned["card"] == "Visa Principal"
    assert cleaned["paymentMethod"] == "credit"
    assert cleaned["mode"] == "installments"
    assert cleaned["installments"] == 6

    no_card = sanitize_parsed_expense(
        ParsedExpenseOutput(
            description="Silla",
            amount=90000,
            categoryId="home",
            type="want",
            paymentMethod="credit",
            card="Otra",
            mode="installments",
            installments=3,
        ),
        categories=[{"id": "home", "name": "Hogar"}],
        cards=["Visa Principal"],
    )
    assert no_card["card"] == ""
    assert no_card["mode"] == "once"
    assert no_card["installments"] is None

    from_savings = sanitize_parsed_expense(
        ParsedExpenseOutput(
            description="Alquiler",
            amount=150000,
            categoryId="housing",
            type="need",
            paymentMethod="savings",
            fromSavings=True,
        ),
        categories=[{"id": "housing", "name": "Vivienda"}, {"id": "other", "name": "Otros"}],
        cards=[],
    )
    assert from_savings["categoryId"] == "housing"
    assert from_savings["fromSavings"] is True
    assert from_savings["paymentMethod"] == "savings"


def test_parse_expense_endpoint_success():
    fake_out = ParsedExpenseOutput(
        description="Farmacity",
        amount=42500,
        date="2026-12-20",
        categoryId="health",
        type="need",
        paymentMethod="debit",
        card="",
        mode="once",
        confidence="alta",
    )
    fake_llm = FakeLlm(fake_out)
    raw = json.dumps({
        "action": "parse-expense",
        "text": "Pagué 42.500 en Farmacity con débito ayer",
        "today": "2026-12-21",
        "selectedMonth": "2026-12",
        "categories": [{"id": "health", "name": "Salud"}, {"id": "other", "name": "Otros"}],
        "cards": [],
    }).encode("utf-8")

    status, _, body = handle_ai_request(
        "POST",
        {"Authorization": "Bearer valid-jwt"},
        raw,
        config=TEST_CONFIG,
        llm_factory=lambda *_: fake_llm,
        http_client=FakeHttpClient(),
    )
    assert status == 200
    assert body["data"]["description"] == "Farmacity"
    assert body["data"]["amount"] == 42500.0
    assert body["data"]["categoryId"] == "health"


def test_scan_receipt_disabled_and_high_demand_returns_503():
    disabled_req = json.dumps({
        "action": "scan-receipt",
        "mimeType": "image/jpeg",
        "imageBase64": "aGVsbG8=",
    }).encode("utf-8")
    status, _, _ = handle_ai_request(
        "POST",
        {"Authorization": "Bearer valid-jwt"},
        disabled_req,
        config=TEST_CONFIG,
        http_client=FakeHttpClient(),
    )
    assert status == 400

    class BusyRunnable:
        def __call__(self, inp):
            raise RuntimeError("503 UNAVAILABLE: This model is currently experiencing high demand.")

        def invoke(self, inp):
            raise RuntimeError("503 UNAVAILABLE: This model is currently experiencing high demand.")

    class BusyLlm:
        def with_structured_output(self, schema):
            return BusyRunnable()

    busy_req = json.dumps({"action": "diagnose", "snapshot": {"score": 80}}).encode("utf-8")
    status, _, body = handle_ai_request(
        "POST",
        {"Authorization": "Bearer valid-jwt"},
        busy_req,
        config=TEST_CONFIG,
        llm_factory=lambda *_: BusyLlm(),
        http_client=FakeHttpClient(),
    )
    assert status == 503
    assert "alta demanda" in body["error"]
