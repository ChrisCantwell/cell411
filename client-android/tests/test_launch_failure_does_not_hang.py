"""A failed home-screen launch must not leave the app up with no window."""
from pathlib import Path
import unittest

ROOT = Path(__file__).resolve().parents[1]


class LaunchFailureTest(unittest.TestCase):
    def test_windowless_failure_is_not_swallowed(self):
        source = (ROOT / "cell411/src/main/java/cell411/android/UncaughtHandler.java").read_text()
        loop = source.split("while (!BaseApp.req().isDone())", 1)[1].split("finally", 1)[0]
        self.assertIn("canShowFailure()", loop)
        self.assertIn("mSystemUncaughtHandler.uncaughtException(thread, e)", loop)
        self.assertIn('Log.e("Cell411", "Running main loop", e)', loop)
        self.assertLess(loop.index("canShowFailure()"), loop.index('handleException("Running main loop", e)'))

    def test_home_screen_is_created_before_it_can_redirect(self):
        source = (ROOT / "cell411/src/main/java/com/safearx/cell411/Cell411Activity.java").read_text()
        start = source.index("protected void onCreate")
        body = source[start:source.index("mActionBar", start)]
        self.assertLess(body.index("super.onCreate"), body.index("Parse.getCurrentUser()"))
        self.assertIn("return;", body.split("finish();", 1)[1])


if __name__ == "__main__":
    unittest.main()
