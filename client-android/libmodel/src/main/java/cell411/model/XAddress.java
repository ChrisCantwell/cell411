package cell411.model;

import android.location.Location;

import java.util.Arrays;
import java.util.List;

import cell411.utils.Util;

public class XAddress
  extends XCity
{
  public final String mAddress;

  public XAddress()
  {
    this(null, null, null, null, null);
  }

  public XAddress(String country, String state, String city, String address,
                  Location location)
  {
    super(country, state, city, location);
    mAddress = address;
  }

  public String toString()
  {
    String res = super.cityPlus();
    if (Util.isNoE(res)) {
      return mAddress;
    } else if (Util.isNoE(mAddress)) {
      return res;
    } else {
      List<String> list = Arrays.asList(res, mAddress);
      String joined = Util.join(", ", list);
      return joined;
    }
  }
}
