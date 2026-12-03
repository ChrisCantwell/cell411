"""Chat photos expire and profile photos are uploaded without the old shell command."""
from pathlib import Path
import unittest

ROOT = Path(__file__).resolve().parents[1]


class ImageSendingTest(unittest.TestCase):
    def test_phone_shrinks_before_upload_and_skips_send_upload(self):
        chat = (ROOT / "cell411/src/main/java/cell411/ui/chat/ChatFragment.java").read_text()
        self.assertIn("mSendImage.setVisibility(View.VISIBLE)", chat)
        self.assertIn("ImageUtils.limitEdge(prefs.mBitmap, 1280)", chat)
        self.assertNotIn("mSendImage.setVisibility(View.GONE)", chat)
        profile = (ROOT / "cell411/src/main/java/cell411/ui/profile/ProfileViewFragment.java").read_text()
        self.assertIn('ParseCloud.run("saveProfileImage", params)', profile)
        self.assertIn("ImageUtils.limitEdge", profile)
        self.assertNotIn("queueUpload", profile)
        images = (ROOT / "liblogic/src/main/java/cell411/utils/ImageUtils.java").read_text()
        self.assertIn("limitEdge", images)

    def test_server_keeps_avatars_and_expires_chat_photos(self):
        source = (ROOT.parent / "js/cell411-server/cloud/lib/images.cjs").read_text()
        self.assertIn("IMAGE_RETENTION_MS = 7", source)
        self.assertIn('saveProfileImage', source)
        self.assertNotIn("child_process.exec(", source)
        chat = (ROOT.parent / "js/cell411-server/cloud/lib/chat.cjs").read_text()
        self.assertIn("attachChatImage", chat)
        self.assertIn("locations are not available in chat", chat)
        self.assertNotIn("pictures and locations are not available", chat)


if __name__ == "__main__":
    unittest.main()
