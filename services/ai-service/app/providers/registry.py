"""One VendorSpec per LLM vendor, found by name.

A vendor is a family that must agree with itself: the service's LlmProvider, the smolagents
model id, the LangChain chat model and the embedder. A new vendor is a register() call in
app/providers/vendors/; no caller changes.

This module and the vendor files import nothing from app.config and nothing heavy, because
app.config reads the registry while it is being imported.
"""
from __future__ import annotations

import importlib
import os
import pkgutil
from collections.abc import Callable
from dataclasses import dataclass
from pathlib import Path
from typing import Any

from dotenv import dotenv_values

ENV_FILE = Path(__file__).parent.parent.parent / ".env"


@dataclass(frozen=True)
class VendorSpec:
    name: str
    litellm_prefix: str                       # "" when AI_MODEL already carries one
    api_key_env: str
    llm: Callable[["ModelContext"], Any]
    chat_model: Callable[["ModelContext"], Any]
    default_model: str = ""
    default_base_url: str = ""
    requires_base_url: bool = False
    foreign_model_prefixes: tuple[str, ...] = ()
    embedder: Callable[[str, str], Any] | None = None
    default_embedding_model: str = ""

    def litellm_model(self, model: str) -> str:
        return f"{self.litellm_prefix}/{model}" if self.litellm_prefix else model

    def vendor_key(self, settings) -> str:
        """This vendor's own variable: a Settings field, else the environment or .env."""
        field = self.api_key_env.lower()
        if hasattr(settings, field):
            return getattr(settings, field) or ""
        return os.environ.get(self.api_key_env) or dotenv_values(ENV_FILE).get(self.api_key_env) or ""

    def _override(self, settings, field: str) -> str:
        """AI_API_KEY and AI_BASE_URL belong to the active vendor only."""
        active = getattr(settings, "ai_provider", None) == self.name
        return (getattr(settings, field, "") or "") if active else ""

    def api_key(self, settings) -> str:
        return (self._override(settings, "ai_api_key") or self.vendor_key(settings)).strip()

    def require_api_key(self, settings) -> str:
        key = self.api_key(settings)
        if not key:
            raise ValueError(f"{self.api_key_env} is required for AI_PROVIDER={self.name}")
        return key

    def base_url(self, settings) -> str:
        return self._override(settings, "ai_base_url") or self.default_base_url

    def check_model(self, model: str) -> None:
        if not model.strip():
            raise ValueError("AI_MODEL is required")
        family = model.strip().removeprefix("models/").lower()
        if family.startswith(self.foreign_model_prefixes):
            raise ValueError("AI_MODEL does not match AI_PROVIDER")


@dataclass(frozen=True)
class ModelContext:
    vendor: VendorSpec
    model: str
    api_key: str
    base_url: str


_VENDORS: dict[str, VendorSpec] = {}
_loaded = False


def register(spec: VendorSpec) -> VendorSpec:
    if spec.name in _VENDORS:
        raise ValueError(f"Vendor '{spec.name}' is already registered")
    _VENDORS[spec.name] = spec
    return spec


def unregister(name: str) -> None:
    _VENDORS.pop(name, None)


def _load() -> None:
    global _loaded
    if _loaded:
        return
    package = importlib.import_module("app.providers.vendors")
    for info in pkgutil.iter_modules(package.__path__):
        importlib.import_module(f"{package.__name__}.{info.name}")
    _loaded = True


def get_vendor(name: str, *, setting: str = "AI_PROVIDER") -> VendorSpec:
    _load()
    if name not in _VENDORS:
        raise ValueError(f"Unsupported {setting}: '{name}'. Registered: {', '.join(sorted(_VENDORS))}")
    return _VENDORS[name]


def vendor_names() -> list[str]:
    _load()
    return sorted(_VENDORS)
