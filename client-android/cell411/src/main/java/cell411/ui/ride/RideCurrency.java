package cell411.ui.ride;

import com.parse.ParseQuery;

import java.util.HashMap;
import java.util.List;

import javax.annotation.Nonnull;

import cell411.model.XDriverProfile;
import cell411.model.XUser;

/**
 * Resolves each driver's display currency symbol (DriverProfile.currency)
 * with one query; falls back to the profile default when a driver has no
 * profile yet.
 */
public final class RideCurrency
{
  private RideCurrency()
  {
    assert false;
  }

  /** userId -> currency symbol for the given users. */
  public static HashMap<String, String> forUsers(@Nonnull List<XUser> users)
  {
    HashMap<String, String> map = new HashMap<>();
    if (users.isEmpty()) {
      return map;
    }
    try {
      ParseQuery<XDriverProfile> query = XDriverProfile.q();
      query.whereContainedIn("user", users);
      query.setLimit(users.size());
      for (XDriverProfile profile : query.find()) {
        XUser user = profile.getUser();
        if (user != null && user.getObjectId() != null) {
          map.put(user.getObjectId(), profile.getCurrency());
        }
      }
    } catch (Exception ignored) {
      // A missing profile just falls back to the default symbol below.
    }
    for (XUser user : users) {
      if (user != null && user.getObjectId() != null) {
        map.putIfAbsent(user.getObjectId(), XDriverProfile.DEFAULT_CURRENCY);
      }
    }
    return map;
  }

  public static String forUser(XUser user)
  {
    if (user == null) {
      return XDriverProfile.DEFAULT_CURRENCY;
    }
    HashMap<String, String> map = forUsers(java.util.Collections.singletonList(user));
    String id = user.getObjectId();
    return id == null ? XDriverProfile.DEFAULT_CURRENCY
                      : map.getOrDefault(id, XDriverProfile.DEFAULT_CURRENCY);
  }
}
