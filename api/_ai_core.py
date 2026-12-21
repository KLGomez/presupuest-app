"""Lógica principal de la capa de IA (LangChain + Pydantic + Google Gemini)."""

from __future__ import annotations

import json
import os
import re
from datetime import date as dt_date
from typing import Any, Callable, Literal

import httpx
from langchain_core.messages import HumanMessage, SystemMessage
from langchain_core.prompts import ChatPromptTemplate
from pydantic import BaseModel, Field

DEFAULT_SUPABASE_URL = "https://oqqfxpgazlqicbnitpwh.supabase.co"
DEFAULT_GEMINI_MODEL = "gemini-2.5-flash"
MAX_BODY_BYTES = 3_500_000
MAX_IMAGE_BASE64_LEN = 2_600_000
ALLOWED_ACTIONS = {"diagnose", "parse-expense", "scan-receipt"}
ALLOWED_IMAGE_MIMES = {"image/jpeg", "image/png", "image/webp"}
ALLOWED_PAYMENT_METHODS = {"", "cash", "transfer", "qr", "debit", "credit", "auto_debit", "other"}
ALLOWED_TYPES = {"need", "want", "savings", "debt"}
ALLOWED_MODES = {"once", "monthly", "installments"}
ISO_DATE_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")


class DiagnosisAction(BaseModel):
    title: str = Field(..., max_length=90, description="Acción breve y concreta")
    detail: str = Field(..., max_length=260, description="Explicación práctica basada en los datos")
    impact: Literal["alto", "medio", "bajo"] = Field(..., description="Impacto estimado en el presupuesto")


class DiagnosisOutput(BaseModel):
    summary: str = Field(..., max_length=420, description="Resumen ejecutivo en español rioplatense")
    highlights: list[str] = Field(default_factory=list, max_length=4, description="Logros o puntos positivos")
    risks: list[str] = Field(default_factory=list, max_length=4, description="Riesgos o desvíos detectados")
    actions: list[DiagnosisAction] = Field(default_factory=list, max_length=4, description="Recomendaciones accionables")


class ParsedExpenseOutput(BaseModel):
    description: str = Field(..., max_length=120, description="Concepto o comercio breve")
    amount: float | None = Field(default=None, description="Monto total positivo en ARS")
    date: str | None = Field(default=None, description="Fecha en formato YYYY-MM-DD si se conoce")
    categoryId: str = Field(default="other", description="ID exacto de la categoría disponible")
    type: Literal["need", "want", "savings", "debt"] = Field(default="need")
    paymentMethod: Literal["", "cash", "transfer", "qr", "debit", "credit", "auto_debit", "other"] = Field(default="")
    card: str = Field(default="", description="Alias exacto de la tarjeta si aplica")
    mode: Literal["once", "monthly", "installments"] = Field(default="once")
    installments: int | None = Field(default=None, description="Cantidad de cuotas (2 a 60) si aplica")
    confidence: Literal["alta", "media", "baja"] = Field(default="media")
    notes: str = Field(default="", max_length=220, description="Aclaración breve si algún dato es ambiguo")


def get_server_config() -> dict[str, Any]:
    return {
        "supabase_url": (os.getenv("SUPABASE_URL") or os.getenv("VITE_SUPABASE_URL") or DEFAULT_SUPABASE_URL).strip().rstrip("/"),
        "service_role_key": (os.getenv("SUPABASE_SERVICE_ROLE_KEY") or "").strip(),
        "gemini_api_key": (os.getenv("GEMINI_API_KEY") or "").strip(),
        "gemini_model": (os.getenv("GEMINI_MODEL") or DEFAULT_GEMINI_MODEL).strip() or DEFAULT_GEMINI_MODEL,
        "daily_limit": max(1, min(200, int(os.getenv("AI_DAILY_LIMIT") or "20"))),
    }


def build_llm(api_key: str, model: str | None = None):
    from langchain_google_genai import ChatGoogleGenerativeAI

    return ChatGoogleGenerativeAI(
        model=model or DEFAULT_GEMINI_MODEL,
        google_api_key=api_key,
        temperature=0.2,
        timeout=25,
        max_retries=1,
    )


def _header(headers: dict[str, Any], name: str) -> str:
    target = name.lower()
    for key, value in (headers or {}).items():
        if str(key).lower() == target:
            return str(value or "")
    return ""


def _valid_iso_date(raw: Any) -> str | None:
    if not isinstance(raw, str):
        return None
    text = raw.strip()
    if not ISO_DATE_RE.match(text):
        return None
    try:
        dt_date.fromisoformat(text)
    except ValueError:
        return None
    return text


def sanitize_diagnosis(result: DiagnosisOutput | dict[str, Any]) -> dict[str, Any]:
    model = result if isinstance(result, DiagnosisOutput) else DiagnosisOutput.model_validate(result)
    return {
        "summary": model.summary.strip()[:420],
        "highlights": [str(item).strip()[:200] for item in model.highlights if str(item).strip()][:4],
        "risks": [str(item).strip()[:200] for item in model.risks if str(item).strip()][:4],
        "actions": [
            {
                "title": act.title.strip()[:90],
                "detail": act.detail.strip()[:260],
                "impact": act.impact if act.impact in {"alto", "medio", "bajo"} else "medio",
            }
            for act in model.actions[:4]
        ],
    }


def sanitize_parsed_expense(
    result: ParsedExpenseOutput | dict[str, Any],
    *,
    categories: list[dict[str, Any]] | None = None,
    cards: list[str] | None = None,
) -> dict[str, Any]:
    model = result if isinstance(result, ParsedExpenseOutput) else ParsedExpenseOutput.model_validate(result)

    valid_cat_ids = [str(c.get("id")) for c in (categories or []) if isinstance(c, dict) and c.get("id")]
    cat_id = model.categoryId.strip() if isinstance(model.categoryId, str) else ""
    if valid_cat_ids and cat_id not in valid_cat_ids:
        cat_id = "other" if "other" in valid_cat_ids else valid_cat_ids[0]
    elif not cat_id:
        cat_id = "other"

    valid_cards = [str(c).strip() for c in (cards or []) if str(c).strip()]
    card_lower_map = {c.lower(): c for c in valid_cards}
    card_raw = (model.card or "").strip()
    card = card_lower_map.get(card_raw.lower(), "") if valid_cards else ""

    payment_method = model.paymentMethod if model.paymentMethod in ALLOWED_PAYMENT_METHODS else ""
    if card and payment_method != "credit":
        payment_method = "credit"
    if payment_method != "credit":
        card = ""

    expense_type = model.type if model.type in ALLOWED_TYPES else "need"
    mode = model.mode if model.mode in ALLOWED_MODES else "once"
    installments: int | None = None
    if mode == "installments":
        if not card:
            mode = "once"
        elif model.installments is not None and 2 <= int(model.installments) <= 60:
            installments = int(model.installments)
        else:
            installments = 2
    elif mode == "monthly":
        if model.installments is not None and 2 <= int(model.installments) <= 60:
            installments = int(model.installments)
        else:
            installments = 2

    amount: float | None = None
    if model.amount is not None:
        try:
            numeric = float(model.amount)
            if numeric > 0 and numeric < 1_000_000_000:
                amount = round(numeric, 2)
        except (TypeError, ValueError):
            amount = None

    return {
        "description": (model.description or "").strip()[:120],
        "amount": amount,
        "date": _valid_iso_date(model.date),
        "categoryId": cat_id,
        "type": expense_type,
        "paymentMethod": payment_method,
        "card": card,
        "mode": mode,
        "installments": installments,
        "confidence": model.confidence if model.confidence in {"alta", "media", "baja"} else "media",
        "notes": (model.notes or "").strip()[:220],
    }


def run_diagnose(llm, payload: dict[str, Any]) -> dict[str, Any]:
    snapshot = payload.get("snapshot")
    if not isinstance(snapshot, dict):
        raise ValueError("Falta el resumen BI para analizar.")
    snapshot_json = json.dumps(snapshot, ensure_ascii=False)[:12000]
    prompt = ChatPromptTemplate.from_messages([
        (
            "system",
            "Sos un asesor financiero personal experto para usuarios de Argentina. "
            "Respondé en español rioplatense (voseo), claro, empático y directo. "
            "Usá EXCLUSIVAMENTE los números provistos en el snapshot BI (en ARS). "
            "No inventes datos, categorías ni montos. No des asesoramiento de inversión regulado.",
        ),
        (
            "human",
            "Analizá este resumen BI mensual y devolvé un diagnóstico ejecutivo accionable "
            "(summary breve, hasta 4 highlights, hasta 4 risks y hasta 4 actions concretas):\n{snapshot_json}",
        ),
    ])
    chain = prompt | llm.with_structured_output(DiagnosisOutput)
    result = chain.invoke({"snapshot_json": snapshot_json})
    return sanitize_diagnosis(result)


def _format_catalogs(categories: list[dict[str, Any]], cards: list[str]) -> tuple[str, str]:
    cats = ", ".join(
        f"{c.get('id')}: {c.get('name')}"
        for c in categories
        if isinstance(c, dict) and c.get("id") and c.get("name")
    ) or "other: Otros"
    card_list = ", ".join(str(c).strip() for c in cards if str(c).strip()) or "(ninguna)"
    return cats, card_list


def run_parse_expense(llm, payload: dict[str, Any]) -> dict[str, Any]:
    text = str(payload.get("text") or "").strip()
    if not text or len(text) > 500:
        raise ValueError("Ingresá una descripción válida de entre 1 y 500 caracteres.")
    categories = payload.get("categories") if isinstance(payload.get("categories"), list) else []
    cards = payload.get("cards") if isinstance(payload.get("cards"), list) else []
    today = _valid_iso_date(payload.get("today")) or dt_date.today().isoformat()
    selected_month = str(payload.get("selectedMonth") or today[:7])[:7]
    cats_text, cards_text = _format_catalogs(categories, cards)

    prompt = ChatPromptTemplate.from_messages([
        (
            "system",
            "Sos un asistente que convierte descripciones de gastos en español argentino a JSON estructurado. "
            "Hoy es {today} y el mes activo es {selected_month}. "
            "Usá solo IDs de categoría de esta lista: [{cats_text}]. "
            "Tarjetas disponibles: [{cards_text}]. "
            "Si el texto menciona cuotas (ej. 'en 6 cuotas') y hay una tarjeta coincidente, usá mode='installments' "
            "y el monto TOTAL de la compra. Si no hay tarjeta coincidente, usá mode='once' y aclaralo en notes. "
            "En Argentina '42.500' suele significar 42500 pesos (punto como separador de miles) y '1.250,50' es 1250.5.",
        ),
        ("human", "{text}"),
    ])
    chain = prompt | llm.with_structured_output(ParsedExpenseOutput)
    result = chain.invoke({
        "today": today,
        "selected_month": selected_month,
        "cats_text": cats_text,
        "cards_text": cards_text,
        "text": text,
    })
    return sanitize_parsed_expense(result, categories=categories, cards=cards)


def run_scan_receipt(llm, payload: dict[str, Any]) -> dict[str, Any]:
    mime_type = str(payload.get("mimeType") or "").strip().lower()
    image_b64 = str(payload.get("imageBase64") or "").strip()
    if mime_type not in ALLOWED_IMAGE_MIMES:
        raise ValueError("Formato de imagen no soportado. Usá JPEG, PNG o WebP.")
    if not image_b64:
        raise ValueError("Falta la imagen del ticket.")
    if len(image_b64) > MAX_IMAGE_BASE64_LEN:
        raise OverflowError("La imagen supera el tamaño máximo permitido.")
    categories = payload.get("categories") if isinstance(payload.get("categories"), list) else []
    cards = payload.get("cards") if isinstance(payload.get("cards"), list) else []
    today = _valid_iso_date(payload.get("today")) or dt_date.today().isoformat()
    cats_text, cards_text = _format_catalogs(categories, cards)

    messages = [
        SystemMessage(
            content=(
                "Sos un lector experto de tickets y facturas en Argentina. "
                f"Hoy es {today}. Extraé el comercio/concepto breve, el importe TOTAL pagado en ARS, "
                "la fecha (YYYY-MM-DD si es legible), el medio de pago si figura y la categoría más apropiada "
                f"de esta lista: [{cats_text}]. Tarjetas disponibles: [{cards_text}]. "
                "Si la imagen no es legible o no es un comprobante, usá confidence='baja' y explicá en notes."
            )
        ),
        HumanMessage(
            content=[
                {"type": "text", "text": "Extraé los datos de este ticket o factura para pre-cargar el gasto."},
                {"type": "image_url", "image_url": {"url": f"data:{mime_type};base64,{image_b64}"}},
            ]
        ),
    ]
    structured = llm.with_structured_output(ParsedExpenseOutput)
    result = structured.invoke(messages)
    return sanitize_parsed_expense(result, categories=categories, cards=cards)


def verify_supabase_user(
    supabase_url: str,
    service_role_key: str,
    token: str,
    http_client: httpx.Client | None = None,
) -> dict[str, Any] | None:
    if not token:
        return None
    headers = {
        "apikey": service_role_key,
        "Authorization": f"Bearer {token}",
    }
    url = f"{supabase_url}/auth/v1/user"
    if http_client is not None:
        resp = http_client.get(url, headers=headers, timeout=10.0)
    else:
        with httpx.Client() as client:
            resp = client.get(url, headers=headers, timeout=10.0)
    if resp.status_code != 200:
        return None
    data = resp.json()
    if not isinstance(data, dict) or not data.get("id"):
        return None
    return data


def claim_daily_quota(
    supabase_url: str,
    service_role_key: str,
    user_id: str,
    daily_limit: int,
    http_client: httpx.Client | None = None,
) -> dict[str, Any]:
    headers = {
        "apikey": service_role_key,
        "Authorization": f"Bearer {service_role_key}",
        "Content-Type": "application/json",
    }
    url = f"{supabase_url}/rest/v1/rpc/claim_ai_quota"
    body = {"target_user_id": user_id, "daily_limit": daily_limit}
    if http_client is not None:
        resp = http_client.post(url, headers=headers, json=body, timeout=10.0)
    else:
        with httpx.Client() as client:
            resp = client.post(url, headers=headers, json=body, timeout=10.0)
    if resp.status_code == 404:
        return {"allowed": True, "used": 0, "limit": daily_limit, "remaining": daily_limit}
    if resp.status_code >= 400:
        raise RuntimeError(f"claim_ai_quota respondió {resp.status_code}")
    data = resp.json()
    if isinstance(data, dict) and "allowed" in data:
        return data
    return {"allowed": True, "used": 0, "limit": daily_limit, "remaining": daily_limit}


def handle_ai_request(
    method: str,
    headers: dict[str, Any],
    raw_body: bytes,
    *,
    config: dict[str, Any] | None = None,
    llm_factory: Callable[[str, str], Any] | None = None,
    http_client: httpx.Client | None = None,
) -> tuple[int, dict[str, str], dict[str, Any]]:
    base_headers = {
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
    }

    if str(method).upper() != "POST":
        return 405, {**base_headers, "Allow": "POST"}, {"error": "Método no permitido."}

    if len(raw_body or b"") > MAX_BODY_BYTES:
        return 413, base_headers, {"error": "La solicitud supera el tamaño máximo permitido."}

    try:
        payload = json.loads((raw_body or b"{}").decode("utf-8"))
    except (UnicodeDecodeError, json.JSONDecodeError):
        return 400, base_headers, {"error": "Cuerpo de solicitud inválido."}

    if not isinstance(payload, dict):
        return 400, base_headers, {"error": "Cuerpo de solicitud inválido."}

    action = str(payload.get("action") or "").strip()
    if action not in ALLOWED_ACTIONS:
        return 400, base_headers, {"error": "Acción de IA no válida."}

    cfg = config if config is not None else get_server_config()
    if not cfg.get("gemini_api_key") or not cfg.get("service_role_key"):
        return 503, base_headers, {"error": "El asistente de IA aún no está configurado en el servidor."}

    auth_header = _header(headers, "authorization")
    token = auth_header[7:].strip() if auth_header.startswith("Bearer ") else ""
    if not token:
        return 401, base_headers, {"error": "Iniciá sesión para usar el asistente de IA."}

    try:
        user = verify_supabase_user(
            cfg["supabase_url"],
            cfg["service_role_key"],
            token,
            http_client=http_client,
        )
        if not user:
            return 401, base_headers, {"error": "Sesión inválida o vencida."}

        quota = claim_daily_quota(
            cfg["supabase_url"],
            cfg["service_role_key"],
            str(user["id"]),
            int(cfg.get("daily_limit", 20)),
            http_client=http_client,
        )
        if not quota.get("allowed", False):
            return 429, base_headers, {
                "error": f"Alcanzaste el límite diario de {quota.get('limit', 20)} consultas de IA. Volvé a intentar mañana.",
                "quota": quota,
            }

        factory = llm_factory or build_llm
        llm = factory(cfg["gemini_api_key"], cfg.get("gemini_model") or DEFAULT_GEMINI_MODEL)

        if action == "diagnose":
            data = run_diagnose(llm, payload)
        elif action == "parse-expense":
            data = run_parse_expense(llm, payload)
        else:
            data = run_scan_receipt(llm, payload)

        return 200, base_headers, {"ok": True, "action": action, "data": data, "quota": quota}
    except OverflowError as exc:
        return 413, base_headers, {"error": str(exc)}
    except ValueError as exc:
        return 400, base_headers, {"error": str(exc)}
    except Exception as exc:
        print(f"ai_assistant error ({action}): {exc}")
        return 500, base_headers, {"error": "No se pudo completar el análisis con IA. Intentá de nuevo en unos momentos."}
