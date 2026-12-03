package cell411.ui.base;

/**
 * Implemented by page fragments inside an XSelectFragment whose data goes
 * stale while their container is hidden under a pushed screen. The container
 * receives onHiddenChanged; the selected page child never does, so the
 * container forwards the reveal here.
 */
public interface Reloadable
{
  /** Refresh this page's data; called when the container is revealed again. */
  void reload();
}
