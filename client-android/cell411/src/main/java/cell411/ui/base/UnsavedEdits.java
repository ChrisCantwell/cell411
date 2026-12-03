package cell411.ui.base;

/**
 * Screens holding user edits that are not yet saved. FragmentFrame (back
 * press) and MainFragment (tab taps) consult this before navigating away and
 * show the exit-without-saving prompt when it returns true.
 */
public interface UnsavedEdits
{
  boolean hasUnsavedChanges();

  /**
   * Reverts in-memory edits when the user chooses to discard them, so the
   * discarded text cannot reappear if the screen's view is reused later.
   */
  default void discardChanges()
  {
  }
}
