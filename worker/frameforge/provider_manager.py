"""Configurable OpenAI-compatible cloud/local model provider manager.

Providers are opt-in through FRAMEFORGE_PROVIDERS_JSON. Credentials are read
only from environment variables named by each provider's api_key_env field.
"""
from __future__ import annotations

import json
import os
import time
import urllib.error
import urllib.request
from dataclasses import dataclass, field
from typing import Any


@dataclass
class Provider:
    name: str
    base_url: str
    model: str
    capabilities: tuple[str, ...] = ("chat",)
    api_key_env: str | None = None
    free_tier: bool = True
    enabled: bool = True
    priority: int = 100
    timeout_seconds: int = 45
    cooldown_until: float = 0.0
    last_error: str | None = None
    last_success: float | None = None

    def public_status(self) -> dict[str, Any]:
        return {
            "name": self.name,
            "model": self.model,
            "capabilities": list(self.capabilities),
            "free_tier": self.free_tier,
            "enabled": self.enabled,
            "configured": not self.api_key_env or bool(os.environ.get(self.api_key_env)),
            "available": self.enabled and self.cooldown_until <= time.time(),
            "last_error": self.last_error,
            "last_success": self.last_success,
        }


@dataclass
class ProviderManager:
    providers: list[Provider] = field(default_factory=list)
    allow_paid: bool = False
    retry_cooldown_seconds: int = 60

    @classmethod
    def from_environment(cls) -> "ProviderManager":
        raw = os.environ.get("FRAMEFORGE_PROVIDERS_JSON", "[]")
        try:
            configs = json.loads(raw)
        except json.JSONDecodeError as exc:
            raise ValueError("FRAMEFORGE_PROVIDERS_JSON must contain valid JSON.") from exc
        if not isinstance(configs, list):
            raise ValueError("FRAMEFORGE_PROVIDERS_JSON must be a JSON array.")
        providers: list[Provider] = []
        for item in configs:
            if not isinstance(item, dict):
                raise ValueError("Each provider configuration must be an object.")
            name, base_url, model = item.get("name"), item.get("base_url"), item.get("model")
            if not all(isinstance(v, str) and v.strip() for v in (name, base_url, model)):
                raise ValueError("Each provider requires non-empty name, base_url and model.")
            capabilities = item.get("capabilities", ["chat"])
            if not isinstance(capabilities, list) or not capabilities or not all(isinstance(x, str) for x in capabilities):
                raise ValueError(f"Provider {name!r} has invalid capabilities.")
            providers.append(Provider(
                name=name.strip(), base_url=base_url.rstrip("/"), model=model.strip(),
                capabilities=tuple(capabilities), api_key_env=item.get("api_key_env"),
                free_tier=bool(item.get("free_tier", True)), enabled=bool(item.get("enabled", True)),
                priority=int(item.get("priority", 100)),
                timeout_seconds=max(5, min(int(item.get("timeout_seconds", 45)), 180)),
            ))
        return cls(providers=providers, allow_paid=os.environ.get("FRAMEFORGE_ALLOW_PAID", "").lower() == "true")

    def status(self) -> list[dict[str, Any]]:
        return [p.public_status() for p in sorted(self.providers, key=lambda x: (x.priority, x.name))]

    def _candidates(self, capability: str) -> list[Provider]:
        now = time.time()
        return sorted(
            (p for p in self.providers if p.enabled and capability in p.capabilities
             and p.cooldown_until <= now and (p.free_tier or self.allow_paid)
             and (not p.api_key_env or bool(os.environ.get(p.api_key_env)))),
            key=lambda p: (p.priority, p.name),
        )

    @staticmethod
    def _call(provider: Provider, messages: list[dict[str, str]], temperature: float, max_tokens: int) -> str:
        payload = json.dumps({
            "model": provider.model, "messages": messages,
            "temperature": temperature, "max_tokens": max_tokens,
        }).encode("utf-8")
        headers = {"Content-Type": "application/json"}
        if provider.api_key_env:
            headers["Authorization"] = "Bearer " + os.environ[provider.api_key_env]
        request = urllib.request.Request(
            provider.base_url + "/chat/completions", data=payload, headers=headers, method="POST"
        )
        with urllib.request.urlopen(request, timeout=provider.timeout_seconds) as response:
            data = json.loads(response.read().decode("utf-8"))
        content = data["choices"][0]["message"]["content"]
        if not isinstance(content, str) or not content.strip():
            raise RuntimeError("Provider returned an empty assistant response.")
        return content.strip()

    def chat(
        self, messages: list[dict[str, str]], capability: str = "chat",
        temperature: float = 0.4, max_tokens: int = 1200,
    ) -> dict[str, str]:
        if not messages or any(not isinstance(m, dict) or not isinstance(m.get("content"), str)
                               or m.get("role") not in {"system", "user", "assistant"} for m in messages):
            raise ValueError("messages must contain role/content chat message objects.")
        candidates = self._candidates(capability)
        if not candidates:
            raise RuntimeError(f"No eligible provider is configured for capability {capability!r}.")
        errors: list[str] = []
        for provider in candidates:
            try:
                result = self._call(provider, messages, temperature, max_tokens)
                provider.last_success = time.time()
                provider.last_error = None
                provider.cooldown_until = 0
                return {"provider": provider.name, "model": provider.model, "content": result}
            except (urllib.error.URLError, TimeoutError, OSError, RuntimeError, KeyError, ValueError) as exc:
                provider.last_error = str(exc)[:300]
                provider.cooldown_until = time.time() + self.retry_cooldown_seconds
                errors.append(f"{provider.name}: {provider.last_error}")
        raise RuntimeError("All eligible model providers failed. " + " | ".join(errors))
