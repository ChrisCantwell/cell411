package cell411.compat;

import android.app.Activity;
import android.content.pm.PackageManager;
import android.os.Build;
import android.widget.Toast;
import java.net.URI;
import java.util.Locale;

/** Request Android 17 LAN access only for an explicitly selected private endpoint. */
public final class LocalNetworkAccess {
  private LocalNetworkAccess() {}
  public static boolean isPrivateEndpoint(String endpoint) {
    try {
      String host = URI.create(endpoint).getHost();
      if (host == null) return false;
      host = host.toLowerCase(Locale.ROOT).replace("[", "").replace("]", "");
      if (host.endsWith(".local") || host.startsWith("fe80:") || host.startsWith("fc") && host.contains(":")
          || host.startsWith("fd") && host.contains(":")) return true;
      String[] parts = host.split("\\.");
      if (parts.length != 4) return false;
      int[] octets = new int[4];
      for (int i = 0; i < 4; i++) {
        octets[i] = Integer.parseInt(parts[i]);
        if (octets[i] < 0 || octets[i] > 255) return false;
      }
      return octets[0] == 10 || octets[0] == 192 && octets[1] == 168
          || octets[0] == 172 && octets[1] >= 16 && octets[1] <= 31
          || octets[0] == 169 && octets[1] == 254
          || octets[0] == 100 && octets[1] >= 64 && octets[1] <= 127;
    } catch (IllegalArgumentException invalid) { return false; }
  }

  public static boolean ensure(Activity activity, String endpoint) {
    if (Build.VERSION.SDK_INT < 37 || !isPrivateEndpoint(endpoint)
        || activity.checkSelfPermission(android.Manifest.permission.ACCESS_LOCAL_NETWORK)
            == PackageManager.PERMISSION_GRANTED) return true;
    activity.requestPermissions(new String[]{android.Manifest.permission.ACCESS_LOCAL_NETWORK}, 7037);
    Toast.makeText(activity, com.safearx.cell411.R.string.local_network_retry,
        Toast.LENGTH_LONG).show();
    return false; // Require a deliberate retry; never auto-save/connect after a permission response.
  }
}
