import unittest

from frameforge.cors import DEFAULT_ALLOWED_ORIGINS, resolve_allowed_origins


class CorsOriginTests(unittest.TestCase):
    def test_custom_origins_do_not_remove_required_dashboard_origins(self):
        origins = resolve_allowed_origins("https://custom.example")
        for required in DEFAULT_ALLOWED_ORIGINS:
            self.assertIn(required, origins)
        self.assertIn("https://custom.example", origins)

    def test_origins_are_trimmed_normalized_and_deduplicated(self):
        origins = resolve_allowed_origins(
            " https://custom.example/ ,https://custom.example, , https://another.example/ "
        )
        self.assertEqual(origins.count("https://custom.example"), 1)
        self.assertIn("https://another.example", origins)
        self.assertNotIn("", origins)
