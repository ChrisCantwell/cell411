package cell411.model;

import com.parse.Parse;

public class XCurrentUser
{
  private static XCurrentUser smInstance;
  XUser mUser;

  public static XCurrentUser get()
  {
    if (smInstance == null) {
      smInstance = new XCurrentUser();
    }
    return smInstance;
  }

  public static void clear()
  {
    smInstance = null;
  }

  public XUser getUser()
  {
    if (mUser == null) {
      mUser = (XUser) Parse.getCurrentUser();
    }
    return mUser;
  }
}
