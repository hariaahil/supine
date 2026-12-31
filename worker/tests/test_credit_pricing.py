import unittest
from decimal import Decimal

from frameforge.credit_pricing import CreditPricing, ModelPrice


class CreditPricingTests(unittest.TestCase):
    def setUp(self):
        self.pricing = CreditPricing([
            ModelPrice("provider-a", "model-small", Decimal("0.50"), Decimal("1.00")),
            ModelPrice("provider-a", "model-large", Decimal("5.00"), Decimal("10.00")),
        ], credits_per_usd=1000)

    def test_charges_different_rates_for_selected_models(self):
        small = self.pricing.quote_chat("provider-a", "model-small", 1_000_000, 1_000_000)
        large = self.pricing.quote_chat("provider-a", "model-large", 1_000_000, 1_000_000)
        self.assertEqual(small["credits"], 1500)
        self.assertEqual(large["credits"], 15000)

    def test_rounds_fractional_credit_up(self):
        quote = self.pricing.quote_chat("provider-a", "model-small", 1, 0)
        self.assertEqual(quote["credits"], 1)

    def test_zero_usage_costs_zero(self):
        quote = self.pricing.quote_chat("provider-a", "model-small", 0, 0)
        self.assertEqual(quote["credits"], 0)

    def test_unknown_model_fails_closed(self):
        with self.assertRaisesRegex(ValueError, "No trusted pricing"):
            self.pricing.quote_chat("provider-a", "unpriced", 100, 100)

    def test_rejects_invalid_provider_or_model_names(self):
        with self.assertRaisesRegex(ValueError, "provider and model"):
            self.pricing.quote_chat("", "model-small", 1, 1)

    def test_rejects_non_object_model_entry(self):
        with self.assertRaisesRegex(ValueError, "must be an object"):
            CreditPricing.from_json('{"models":["invalid"]}')

    def test_rejects_negative_token_counts(self):
        with self.assertRaises(ValueError):
            self.pricing.quote_chat("provider-a", "model-small", -1, 0)

    def test_loads_server_pricing_json(self):
        pricing = CreditPricing.from_json(
            '{"credits_per_usd":500,"models":[{"provider":"p","model":"m",'
            '"input_usd_per_million":"2","output_usd_per_million":"4"}]}'
        )
        quote = pricing.quote_chat("p", "m", 1_000_000, 1_000_000)
        self.assertEqual(quote["credits"], 3000)

    def test_rejects_duplicate_model_entries(self):
        with self.assertRaisesRegex(ValueError, "Duplicate"):
            CreditPricing([
                self.pricing.models[("provider-a", "model-small")],
                ModelPrice("PROVIDER-A", "MODEL-SMALL", Decimal("1"), Decimal("1")),
            ])


if __name__ == "__main__":
    unittest.main()
