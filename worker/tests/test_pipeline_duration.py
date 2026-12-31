import unittest

from frameforge.pipeline import _validate_spoken_duration


class SpokenDurationValidationTests(unittest.TestCase):
    def test_small_minimum_underrun_is_deferred_to_final_mp4_validation(self):
        # Four scene clips add up to one second of visual tail; the final MP4
        # validator decides whether the assembled runtime meets the minimum.
        _validate_spoken_duration(59.3, (60, 90), "60–90 seconds")

    def test_narration_within_requested_range_is_accepted(self):
        _validate_spoken_duration(75.0, (60, 90), "60–90 seconds")

    def test_overlong_narration_is_still_rejected(self):
        with self.assertRaisesRegex(RuntimeError, "above the requested"):
            _validate_spoken_duration(90.1, (60, 90), "60–90 seconds")

    def test_unbounded_duration_does_not_reject(self):
        _validate_spoken_duration(59.3, None, None)


if __name__ == "__main__":
    unittest.main()
