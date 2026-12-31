"""Model-specific credit pricing for FrameForge usage metering.

Prices are supplied by trusted server configuration, not by client requests.
All arithmetic uses Decimal and rounds the final credit charge up.
"""
from __future__ import annotations

import json
from dataclasses import dataclass
from decimal import Decimal, InvalidOperation, ROUND_CEILING
from typing import Any


@dataclass(frozen=True)
class ModelPrice:
    provider: str
    model: str
    input_usd_per_million: Decimal
    output_usd_per_million: Decimal

    @classmethod
    def from_dict(cls, value: dict[str, Any]) -> "ModelPrice":
        if not isinstance(value, dict):
            raise ValueError("Each model price must be an object.")
        provider, model = value.get("provider"), value.get("model")
        if not all(isinstance(x, str) and x.strip() for x in (provider, model)):
            raise ValueError("Each model price requires provider and model names.")
        try:
            input_rate = Decimal(str(value["input_usd_per_million"]))
            output_rate = Decimal(str(value["output_usd_per_million"]))
        except (KeyError, InvalidOperation, TypeError) as exc:
            raise ValueError("Model token prices must be valid decimal numbers.") from exc
        if not input_rate.is_finite() or not output_rate.is_finite() or input_rate < 0 or output_rate < 0:
            raise ValueError("Model token prices must be finite, non-negative numbers.")
        return cls(provider.strip(), model.strip(), input_rate, output_rate)


class CreditPricing:
    """Converts trusted provider token usage into FrameForge credits."""

    def __init__(self, models: list[ModelPrice], credits_per_usd: int = 1000):
        if not isinstance(credits_per_usd, int) or isinstance(credits_per_usd, bool) or credits_per_usd <= 0:
            raise ValueError("credits_per_usd must be a positive integer.")
        self.credits_per_usd = credits_per_usd
        self.models: dict[tuple[str, str], ModelPrice] = {}
        for price in models:
            key = (price.provider.casefold(), price.model.casefold())
            if key in self.models:
                raise ValueError(f"Duplicate model pricing entry: {price.provider}/{price.model}.")
            self.models[key] = price

    @classmethod
    def from_json(cls, raw: str) -> "CreditPricing":
        try:
            config = json.loads(raw)
        except json.JSONDecodeError as exc:
            raise ValueError("Model pricing configuration must be valid JSON.") from exc
        if not isinstance(config, dict) or not isinstance(config.get("models"), list):
            raise ValueError("Model pricing configuration requires a models array.")
        credits_per_usd = config.get("credits_per_usd", 1000)
        return cls([ModelPrice.from_dict(item) for item in config["models"]], credits_per_usd)

    def quote_chat(self, provider: str, model: str, input_tokens: int, output_tokens: int) -> dict[str, Any]:
        if not all(isinstance(value, str) and value.strip() for value in (provider, model)):
            raise ValueError("provider and model must be non-empty strings.")
        for name, value in (("input_tokens", input_tokens), ("output_tokens", output_tokens)):
            if not isinstance(value, int) or isinstance(value, bool) or value < 0:
                raise ValueError(f"{name} must be a non-negative integer.")
        price = self.models.get((provider.casefold(), model.casefold()))
        if price is None:
            raise ValueError(f"No trusted pricing configured for {provider}/{model}.")
        million = Decimal(1_000_000)
        input_cost = price.input_usd_per_million * Decimal(input_tokens) / million
        output_cost = price.output_usd_per_million * Decimal(output_tokens) / million
        total = input_cost + output_cost
        credits = int((total * self.credits_per_usd).to_integral_value(rounding=ROUND_CEILING))
        return {
            "provider": price.provider,
            "model": price.model,
            "input_tokens": input_tokens,
            "output_tokens": output_tokens,
            "input_cost_usd": str(input_cost),
            "output_cost_usd": str(output_cost),
            "total_cost_usd": str(total),
            "credits_per_usd": self.credits_per_usd,
            "credits": credits,
        }
