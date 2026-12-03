"""The owner of a public cell must be able to see and answer its join requests."""
from pathlib import Path
import unittest

ROOT = Path(__file__).resolve().parents[1]


class PublicCellJoinRequestTest(unittest.TestCase):
    def test_received_requests_query_the_recipient(self):
        source = (ROOT / "libmodel/src/main/java/cell411/model/XRequest.java").read_text()
        received = source.split("ParseQuery<XRequest> qReceived", 1)[1].split("public static", 1)[0]
        self.assertIn('whereEqualTo("sentTo", user)', received)
        self.assertNotIn('whereEqualTo("owner", user)', received)
        pending = source.split("qPendingJoins", 1)[1].split("public static", 1)[0]
        self.assertIn('whereEqualTo("cell", cell)', pending)
        self.assertIn('whereEqualTo("sentTo", owner)', pending)
        self.assertIn('whereContainedIn("status", smStatusSet)', pending)

    def test_cell_screen_offers_approve_and_decline(self):
        source = (ROOT / "cell411/src/main/java/cell411/ui/cell/PublicCellMembersFragment.java").read_text()
        self.assertIn("XRequest.qPendingJoins(cell, current)", source)
        self.assertIn("R.string.approve", source)
        self.assertIn("R.string.decline", source)
        self.assertIn("CellJoinApprove", source)
        self.assertIn("CellJoinReject", source)
        layout = (ROOT / "cell411/src/main/res/layout/fragment_public_cell_members.xml").read_text()
        self.assertIn("@+id/join_requests", layout)
        self.assertLess(layout.index("@+id/join_requests"), layout.index("@+id/txt_total_members"))


if __name__ == "__main__":
    unittest.main()
