import json
import os
import unittest
from unittest.mock import patch

from frameforge.provider_manager import Provider, ProviderManager


class FakeResponse:
    def __init__(self, payload):
        self.payload = json.dumps(payload).encode()

    def __enter__(self):
        return self

    def __exit__(self, *_):
        return False

    def read(self):
        return self.payload


class ProviderManagerTests(unittest.TestCase):
    def test_selects_highest_priority_and_returns_content(self):
        manager = ProviderManager(providers=[
            Provider("second", "https://second.example/v1", "model-b", priority=20),
            Provider("first", "https://first.example/v1", "model-a", priority=1),
        ])
        with patch("frameforge.provider_manager.urllib.request.urlopen",
                   return_value=FakeResponse({"choices": [{"message": {"content": "Hello"}}]})) as call:
            result = manager.chat([{"role": "user", "content": "Hi"}])
        self.assertEqual(result["provider"], "first")
        self.assertEqual(result["content"], "Hello")
        self.assertIn("first.example", call.call_args.args[0].full_url)

    def test_fails_over_and_cools_down_failed_provider(self):
        manager = ProviderManager(providers=[
            Provider("bad", "https://bad.example/v1", "bad", priority=1),
            Provider("good", "https://good.example/v1", "good", priority=2),
        ])
        def response(request, timeout):
            if "bad.example" in request.full_url:
                raise OSError("offline")
            return FakeResponse({"choices": [{"message": {"content": "works"}}]})
        with patch("frameforge.provider_manager.urllib.request.urlopen", side_effect=response):
            result = manager.chat([{"role": "user", "content": "Hi"}])
        self.assertEqual(result["provider"], "good")
        self.assertGreater(manager.providers[0].cooldown_until, 0)

    def test_paid_provider_is_excluded_by_default(self):
        manager = ProviderManager(providers=[Provider("paid", "https://paid.example/v1", "m", free_tier=False)])
        with self.assertRaisesRegex(RuntimeError, "No eligible provider"):
            manager.chat([{"role": "user", "content": "Hi"}])

    def test_api_key_is_read_from_environment_and_not_status(self):
        provider = Provider("cloud", "https://cloud.example/v1", "m", api_key_env="FF_TEST_KEY")
        manager = ProviderManager(providers=[provider])
        with patch.dict(os.environ, {"FF_TEST_KEY": "secret"}):
            with patch("frameforge.provider_manager.urllib.request.urlopen",
                       return_value=FakeResponse({"choices": [{"message": {"content": "ok"}}]})) as call:
                manager.chat([{"role": "user", "content": "Hi"}])
            self.assertNotIn("secret", json.dumps(manager.status()))
            self.assertEqual(call.call_args.args[0].get_header("Authorization"), "Bearer secret")

    def test_invalid_message_rejected(self):
        manager = ProviderManager(providers=[Provider("local", "http://127.0.0.1:11434/v1", "m")])
        with self.assertRaises(ValueError):
            manager.chat([{"role": "user"}])


if __name__ == "__main__":
    unittest.main()
