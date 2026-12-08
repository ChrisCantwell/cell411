package cell411.model;

import com.parse.ParseClassName;
import com.parse.ParseQuery;

import javax.annotation.Nullable;

@ParseClassName("DriverProfile")
public class XDriverProfile
  extends XObject
{
  // iOS DEFAULT_RIDE_CURRENCY.
  public static final String DEFAULT_CURRENCY = "$";

  public static ParseQuery<XDriverProfile> q()
  {
    return ParseQuery.getQuery(XDriverProfile.class);
  }

  public static ParseQuery<XDriverProfile> qForUser(XUser user)
  {
    return q().whereEqualTo("user", user);
  }

  public XUser getUser()
  {
    return (XUser) getParseUser("user");
  }

  public void setUser(XUser user)
  {
    put("user", user);
  }

  public double getPickUpCost()
  {
    return cost("pickUpCost");
  }

  public void setPickUpCost(double value)
  {
    put("pickUpCost", value);
  }

  public double getPerMinuteCost()
  {
    return cost("perMinuteCost");
  }

  public void setPerMinuteCost(double value)
  {
    put("perMinuteCost", value);
  }

  /** Always stored per mile; the UI converts at the edges. */
  public double getPerMileCost()
  {
    return cost("perMileCost");
  }

  public void setPerMileCost(double value)
  {
    put("perMileCost", value);
  }

  private double cost(String key)
  {
    Number value = getNumber(key);
    return value == null ? 0.0 : value.doubleValue();
  }

  public boolean isCashAccepted()
  {
    return getBoolean("isCashAccepted");
  }

  public void setCashAccepted(boolean value)
  {
    put("isCashAccepted", value);
  }

  public boolean isSilverAccepted()
  {
    return getBoolean("isSilverAccepted");
  }

  public void setSilverAccepted(boolean value)
  {
    put("isSilverAccepted", value);
  }

  public boolean isCryptoAccepted()
  {
    return getBoolean("isCryptoAccepted");
  }

  public void setCryptoAccepted(boolean value)
  {
    put("isCryptoAccepted", value);
  }

  public boolean isBarteringAccepted()
  {
    return getBoolean("isBarteringAccepted");
  }

  public void setBarteringAccepted(boolean value)
  {
    put("isBarteringAccepted", value);
  }

  public boolean isCreditCardAccepted()
  {
    return getBoolean("isCreditCardAccepted");
  }

  public void setCreditCardAccepted(boolean value)
  {
    put("isCreditCardAccepted", value);
  }

  /** Currency symbol, e.g. "$"; matches the iOS ride settings. */
  public String getCurrency()
  {
    String currency = getString("currency");
    return currency == null || currency.isEmpty() ? DEFAULT_CURRENCY : currency;
  }

  public void setCurrency(@Nullable String currency)
  {
    put("currency", currency == null || currency.isEmpty() ? DEFAULT_CURRENCY : currency);
  }
}
