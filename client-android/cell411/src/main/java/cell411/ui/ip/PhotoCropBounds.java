package cell411.ui.ip;

import android.graphics.Rect;

/** Skip the interactive crop without changing chat framing; avatars remain square. */
final class PhotoCropBounds
{
  static Rect wholeOrCenteredSquare(Rect whole, boolean avatar)
  {
    if (whole == null || whole.width() <= 0 || whole.height() <= 0)
      throw new IllegalArgumentException("No image loaded");
    if (!avatar) return new Rect(whole);
    int size = Math.min(whole.width(), whole.height());
    int left = whole.left + (whole.width() - size) / 2;
    int top = whole.top + (whole.height() - size) / 2;
    return new Rect(left, top, left + size, top + size);
  }
}
