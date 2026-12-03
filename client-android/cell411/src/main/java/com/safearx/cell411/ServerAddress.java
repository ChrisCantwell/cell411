package com.safearx.cell411;

import java.net.URI;
import java.net.URISyntaxException;
import java.util.Locale;

/** Complete Parse endpoint; a bare hostname uses HTTPS and the standard /parse/ mount. */
public final class ServerAddress {
  public static final String DEFAULT = "https://app.cell411.org/parse/";
  private ServerAddress() {}

  public static String normalize(String input) {
    if (input == null || input.trim().isEmpty())
      throw new IllegalArgumentException("Enter a hostname or HTTPS Parse URL.");
    String value = input.trim();
    if (!value.contains("://")) value = "https://" + value;
    try {
      URI uri = new URI(value);
      String host = uri.getHost();
      if (!"https".equalsIgnoreCase(uri.getScheme()) || host == null
          || host.isEmpty() || uri.getRawUserInfo() != null
          || uri.getRawQuery() != null || uri.getRawFragment() != null
          || uri.getPort() == 0 || uri.getPort() > 65535)
        throw new IllegalArgumentException("Use HTTPS with a valid hostname, no credentials, query, or fragment.");
      String path = uri.getRawPath();
      if (path == null || path.isEmpty() || path.equals("/")) path = "/parse/";
      if (!path.endsWith("/")) path += "/";
      if (!uri.normalize().getRawPath().equals(uri.getRawPath()) || path.contains("%") || path.contains("//"))
        throw new IllegalArgumentException("Use a simple absolute Parse path without encoded or relative segments.");
      return new URI("https", null, host.toLowerCase(Locale.ROOT), uri.getPort(), path, null, null).toASCIIString();
    } catch (URISyntaxException ex) {
      throw new IllegalArgumentException("Enter a valid hostname or HTTPS Parse URL.", ex);
    }
  }
}
