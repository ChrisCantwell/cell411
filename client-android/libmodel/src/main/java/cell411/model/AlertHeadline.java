package cell411.model;

/** Shared headline contract; String.length counts UTF-16 code units. */
public final class AlertHeadline {
  private AlertHeadline() { }
  public static String require(String value) {
    String headline = value == null ? "" : value.trim();
    if (headline.isEmpty() || headline.length() > 80)
      throw new IllegalArgumentException("Enter a headline of 1–80 characters.");
    for (int i = 0; i < headline.length(); i++) {
      char c = headline.charAt(i);
      if (Character.isISOControl(c) || c == '\u2028' || c == '\u2029')
        throw new IllegalArgumentException("Headline must be one line without control characters.");
    }
    return headline;
  }
}
