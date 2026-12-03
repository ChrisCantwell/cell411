package cell411.model;

import com.parse.ParseClassName;
import com.parse.ParseQuery;
import com.parse.model.ParseGeoPoint;

import android.graphics.Bitmap;

import java.net.URL;
import java.util.Objects;

import javax.annotation.Nonnull;

import cell411.json.JSONArray;
import cell411.json.JSONObject;

import java.util.ArrayList;
import java.util.Collection;
import java.util.List;

import cell411.enums.CellCategory;
import cell411.enums.EntityType;
import cell411.utils.UrlUtils;
import cell411.utils.Util;
import cell411.utils.collect.ObservableValueRW;
import cell411.utils.collect.ValueObserver;
import cell411.utils.reflect.XTAG;

@ParseClassName("PublicCell")
public class XPublicCell
  extends XBaseCell
  implements IPicObject
{
  public static final XTAG TAG = new XTAG();

  /** Cached photo bitmap; invalidated whenever the stored URL changes. */
  private final ObservableValueRW<Bitmap> mAvatarPic =
    new ObservableValueRW<Bitmap>()
    {
      @Override
      public boolean set(final Bitmap newValue)
      {
        return super.set(newValue);
      }
    };
  private String mAvatarPicUrl;

  public XPublicCell()
  {
    //    XLog.i(TAG, "constructor");
  }

  /** The cell's own profile photo ("image"), absent-safe like XUser's. */
  @Override
  public URL getAvatarUrl()
  {
    String image = getString("image");
    if (Util.isNoE(image)) return null;
    try {
      return UrlUtils.toURL(image);
    } catch (RuntimeException e) {
      return null;
    }
  }

  @Override
  public boolean hasProfileImage()
  {
    return getAvatarUrl() != null;
  }

  @Override
  public void addAvatarObserver(final ValueObserver<Bitmap> bitmapValueObserver)
  {
    mAvatarPic.addObserver(true, bitmapValueObserver);
  }

  @Override
  public void removeAvatarObserver(
    final ValueObserver<? super Bitmap> bitmapValueObserver)
  {
    mAvatarPic.removeObserver(bitmapValueObserver);
  }

  @Override
  public Bitmap getAvatarPic()
  {
    if (!Objects.equals(mAvatarPicUrl, String.valueOf(getAvatarUrl())))
      return null;
    return mAvatarPic.get();
  }

  @Override
  public void setAvatarPic(@Nonnull final Bitmap bitmap)
  {
    mAvatarPicUrl = String.valueOf(getAvatarUrl());
    mAvatarPic.set(bitmap);
  }

  @Override
  public boolean isPublic()
  {
    return true;
  }



  public static ParseQuery<XPublicCell> q()
  {
    return ParseQuery.getQuery(XPublicCell.class);
  }

  public String getDescription()
  {
    return getString("description");
  }

  public void setDescription(String description)
  {
    put("description", description);
  }

  public ParseGeoPoint getLocation()
  {
    // Parse throws on absent keys ("no data for 'location'") instead of returning
    // null; cells created without a location (e.g. brand-new drafts) must read as null.
    if (!has("location")) {
      return null;
    }
    return getParseGeoPoint("location");
  }

  public void setLocation(ParseGeoPoint parseGeoPoint)
  {
    if (parseGeoPoint == null) {
      remove("location");
    } else {
      put("location", parseGeoPoint);
    }
  }

  // ---------------------------------------------------------------- coverage

  /** {@code CoverageLogic.CIRCLE}, {@link CoverageLogic#AREA}, or null for legacy cells. */
  public String getCoverage()
  {
    if (!has("coverage")) {
      return null;
    }
    return getString("coverage");
  }

  public void setCoverage(String coverage)
  {
    if (coverage == null) {
      remove("coverage");
    } else {
      put("coverage", coverage);
    }
  }

  /** Explicit coverage radius in meters, or null when the cell has none. */
  public Double getRadiusMeters()
  {
    if (!has("radiusMeters")) {
      return null;
    }
    return getDouble("radiusMeters");
  }

  public void setRadiusMeters(Double radiusMeters)
  {
    if (radiusMeters == null) {
      remove("radiusMeters");
    } else {
      put("radiusMeters", radiusMeters);
    }
  }

  /** Human-readable coverage name ("Anne Arundel County, MD"), or null. */
  public String getAreaName()
  {
    if (!has("areaName")) {
      return null;
    }
    return getString("areaName");
  }

  public void setAreaName(String areaName)
  {
    if (areaName == null) {
      remove("areaName");
    } else {
      put("areaName", areaName);
    }
  }

  /** Boundary ring for area-mode cells; null when absent or unreadable. */
  public List<ParseGeoPoint> getBounds()
  {
    if (!has("bounds")) {
      return null;
    }
    JSONArray arr;
    try {
      arr = getJSONArray("bounds");
    } catch (Exception ex) {
      return null;
    }
    if (arr == null) {
      return null;
    }
    List<ParseGeoPoint> ring = new ArrayList<>();
    for (int i = 0; i < arr.length(); i++) {
      Object element = arr.opt(i);
      if (element instanceof ParseGeoPoint) {
        ring.add((ParseGeoPoint) element);
      } else if (element instanceof JSONObject) {
        JSONObject json = (JSONObject) element;
        try {
          ring.add(new ParseGeoPoint(json.getDouble("latitude"), json.getDouble("longitude")));
        } catch (Exception ignore) {
          // skip malformed ring entry
        }
      }
    }
    return ring.isEmpty() ? null : ring;
  }

  public void setBounds(List<ParseGeoPoint> ring)
  {
    if (ring == null || ring.isEmpty()) {
      remove("bounds");
      return;
    }
    JSONArray arr = new JSONArray();
    for (ParseGeoPoint point : ring) {
      JSONObject json = new JSONObject();
      try {
        json.put("__type", "GeoPoint");
        json.put("latitude", point.getLatitude());
        json.put("longitude", point.getLongitude());
        arr.put(json);
      } catch (Exception ignore) {
        // skip malformed entry
      }
    }
    put("bounds", arr);
  }

  /** Does {@code me} fall inside this cell's coverage? See {@link CoverageLogic}. */
  public boolean coversLocation(ParseGeoPoint me)
  {
    return CoverageLogic.covers(getCoverage(), getLocation(), getRadiusMeters(), getBounds(), me);
  }

  public CellCategory getCategory()
  {
    String category = getString("category");
    if (Util.isNoE(category)) {
      setCategory(CellCategory.None);
      return getCategory();
    } else {
      try {
        return CellCategory.forString(category);
      } catch (IllegalArgumentException iae) {
        return CellCategory.None;
      }
    }
  }

  /** @noinspection unused*/
  Collection<String> getMembers() {
    return mApp.getMemberIds(this);
  }

  public void setCategory(CellCategory category)
  {
    put("category", category.toString());
  }

  public boolean isVerified()
  {
    return getVerificationStatus() > 0;
  }

  final public int getVerificationStatus()
  {
    return getInt("verificationStatus");
  }

  final public void setVerificationStatus(int status)
  {
    put("verificationStatus", status);
  }

  @Override
  public EntityType getType()
  {
    return EntityType.PUBLIC_CELL;
  }

  @Override
  public String getEntityName()
  {
    return "PublicCell: " + getName();
  }
}

