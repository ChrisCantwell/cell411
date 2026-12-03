package cell411.ui.cell;

import static cell411.enums.CellCategory.Activism;
import static cell411.enums.CellCategory.None;

import android.location.Location;
import android.os.Bundle;
import android.view.LayoutInflater;
import android.view.Menu;
import android.view.View;
import android.view.View.OnClickListener;
import android.view.ViewGroup;
import android.widget.AdapterView;
import android.widget.ArrayAdapter;
import android.widget.Button;
import android.widget.EditText;
import android.widget.ImageView;
import android.widget.RadioGroup;
import android.widget.Spinner;
import android.widget.TextView;

import androidx.appcompat.app.AlertDialog;

import cell411.ui.base.BaseApp;

import android.graphics.Bitmap;
import android.util.Base64;
import android.util.Log;

import androidx.activity.result.ActivityResultLauncher;

import com.parse.ParseCloud;

import cell411.imgstore.ImageStore;
import cell411.ui.ip.ImagePickerContract;
import cell411.ui.ip.PicPrefs;
import cell411.utils.ImageUtils;

import java.util.HashMap;

import com.parse.Parse;
import com.parse.ParseException;
import com.parse.model.ParseGeoPoint;
import com.safearx.cell411.R;

import java.io.IOException;
import java.util.List;
import java.util.Objects;

import javax.annotation.Nonnull;
import javax.annotation.Nullable;

import cell411.enums.CellCategory;
import cell411.geocode.AreaGeocoder;
import cell411.methods.Dialogs;
import cell411.model.CoverageLogic;
import cell411.model.XPublicCell;
import cell411.model.XUser;
import cell411.ui.base.BaseFragment;
import cell411.ui.base.DialogShower;
import cell411.utils.LocationUtil;
import cell411.utils.OnCompletionListener;
import cell411.utils.Util;
import cell411.utils.collect.Collect;
import cell411.utils.collect.ObservableValueRW;
import cell411.utils.concurrent.ThreadUtil;
import cell411.utils.reflect.Reflect;

/**
 * Created by Sachin on 19-04-2016.
 */
public class PublicCellCreateOrEditFragment
  extends BaseFragment
{
  private final ObservableValueRW<ParseGeoPoint> mLocation;
  private final OnClickListener mClickListener = new ControlButtonListener();
  /** Preset radii in meters; index 0 is the "Select radius…" sentinel. */
  private static final double[] RADIUS_METERS =
    {0, 1609.34, 3218.68, 8046.70, 16093.44, 40233.60, 80467.20, 160934.40};
  private EditText etCellName;
  private EditText etCellDescription;
  private Spinner spCellCategory;
  private XPublicCell mPublicCell;
  private TextView txtCity;
  private ImageView mBtnGPS;
  private CellCategoryListAdapter mAdapterCategory;
  private Menu mMenu;
  private DialogShower mShower;
  private Button mDoneButton;
  private Button mSaveButton;
  private ImageView mImgCellPhoto;
  private View mPhotoRow;
  /** Picked photo bytes awaiting upload after the cell itself is saved. */
  private byte[] mPendingPhotoBytes;
  private final ActivityResultLauncher<PicPrefs> mPhotoPicker =
    registerForActivityResult(new ImagePickerContract(), this::photoPicked);
  // coverage UI
  private RadioGroup mCoverageModeGroup;
  private View mCirclePanel;
  private View mAreaPanel;
  private Spinner mRadiusSpinner;
  private EditText mAreaQuery;
  private Button mBtnAreaSearch;
  private TextView mAreaStatus;
  // coverage UI state
  private String mCoverageModeValue = CoverageLogic.CIRCLE;
  private double mRadiusMeters = 0;
  private String mAreaName;
  private List<ParseGeoPoint> mAreaRing;
  private double mAreaFallbackRadius = 0;
  // Baseline captured in loadData3: the UI as loaded == no user changes.
  private String mBaselineMode;
  private Double mBaselineRadius;
  private String mBaselineAreaName;
  private List<ParseGeoPoint> mBaselineRing;

  {
    mLocation = new ObservableValueRW<>(ParseGeoPoint.class, null);
  }

  public PublicCellCreateOrEditFragment()
  {
    super(R.layout.fragment_create_public_cell);
  }

  @Nullable
  @Override
  public View onCreateView(@Nonnull final LayoutInflater inflater,
                           @Nullable final ViewGroup container,
                           @Nullable final Bundle savedInstanceState)
  {
    Reflect.announce();
    return super.onCreateView(inflater, container, savedInstanceState);

  }

  @Override
  public void onViewCreated(@Nonnull final View view,
                            @Nullable final Bundle savedInstanceState)
  {
    super.onViewCreated(view, savedInstanceState);
    mDoneButton = findViewById(R.id.done);
    mSaveButton = findViewById(R.id.save);
    mDoneButton.setOnClickListener(mClickListener);
    mSaveButton.setOnClickListener(mClickListener);
    mImgCellPhoto = findViewById(R.id.img_cell_photo);
    mPhotoRow = findViewById(R.id.ll_photo_row);
    mPhotoRow.setOnClickListener(v -> {
      try {
        mPhotoPicker.launch(new PicPrefs("cell", "image/*"));
      } catch (Exception e) {
        showAlertDialog("Photo",
          "Could not open the photo picker. Please try again.");
      }
    });
    refreshPhotoPreview();
    txtCity = findViewById(R.id.txt_city);
    etCellName = findViewById(R.id.et_cell_name);
    etCellDescription = findViewById(R.id.et_cell_description);
    spCellCategory = findViewById(R.id.sp_cell_category);
    mAdapterCategory = new CellCategoryListAdapter(BaseApp.req().getCurrentActivity(),
      R.layout.cell_public_cell_category);
    mAdapterCategory.setDropDownViewResource(
      android.R.layout.simple_spinner_dropdown_item);
    spCellCategory.setAdapter(mAdapterCategory);
    spCellCategory.setSelection(0);
    mBtnGPS = findViewById(R.id.btn_gps);
    initCoverageViews();

    mBtnGPS.setOnClickListener(this::selectLocation);
    txtCity.setOnClickListener(this::selectLocation);
    mLocation.addObserver(this::onLocationChanged);
    String wanted = null;
    Bundle arguments = getArguments();
    if (arguments != null) {
      wanted = arguments.getString("objectId");
    }
    if (mPublicCell == null ||
      (wanted != null && !wanted.equals(mPublicCell.getObjectId()))) {
      mPublicCell = null;
      loadData2();
    } else if (etCellName.getText().length() == 0) {
      loadData3();
    }
  }

  @Override
  public boolean onBackPressed()
  {
    return pop();
  }

  private void selectLocation(View view)
  {
    if (view == mBtnGPS || view == txtCity) {
      ParseGeoPoint current = com.safearx.cell411.Cell411.req().getCurrentLocation();
      if (current == null) {
        showAlertDialog("Location unavailable",
          "Current GPS location is not ready. Turn location on and tap the pin again.");
        return;
      }
      mLocation.set(current);
      txtCity.setText(String.format(java.util.Locale.US,
        "Current location (%.5f, %.5f)", current.getLatitude(), current.getLongitude()));
    }
  }

  /** Wires the coverage mode switch, radius presets, and jurisdiction search. */
  private void initCoverageViews()
  {
    mCoverageModeGroup = findViewById(R.id.rg_coverage);
    mCirclePanel = findViewById(R.id.ll_coverage_circle);
    mAreaPanel = findViewById(R.id.ll_coverage_area);
    mRadiusSpinner = findViewById(R.id.sp_radius);
    mAreaQuery = findViewById(R.id.et_area_name);
    mBtnAreaSearch = findViewById(R.id.btn_area_search);
    mAreaStatus = findViewById(R.id.txt_area_status);

    ArrayAdapter<CharSequence> radiusAdapter = ArrayAdapter.createFromResource(
      requireContext(), R.array.radius_presets, android.R.layout.simple_spinner_item);
    radiusAdapter.setDropDownViewResource(android.R.layout.simple_spinner_dropdown_item);
    mRadiusSpinner.setAdapter(radiusAdapter);

    mCoverageModeGroup.setOnCheckedChangeListener((group, checkedId) -> {
      boolean area = checkedId == R.id.rb_coverage_area;
      mCoverageModeValue = area ? CoverageLogic.AREA : CoverageLogic.CIRCLE;
      mCirclePanel.setVisibility(area ? View.GONE : View.VISIBLE);
      mAreaPanel.setVisibility(area ? View.VISIBLE : View.GONE);
      if (!area) {
        mRadiusSpinner.setSelection(presetIndexFor(mRadiusMeters));
      }
    });
    mRadiusSpinner.setOnItemSelectedListener(new AdapterView.OnItemSelectedListener()
    {
      @Override
      public void onItemSelected(AdapterView<?> parent, View view, int position, long id)
      {
        mRadiusMeters = RADIUS_METERS[position];
      }

      @Override
      public void onNothingSelected(AdapterView<?> parent)
      {
      }
    });
    mBtnAreaSearch.setOnClickListener(this::searchArea);
  }

  private static int presetIndexFor(double radiusMeters)
  {
    if (radiusMeters <= 0) {
      return 0;
    }
    for (int i = 1; i < RADIUS_METERS.length; i++) {
      if (Math.abs(RADIUS_METERS[i] - radiusMeters) < 1.0) {
        return i;
      }
    }
    return 0;
  }

  /** Blocking geocoder lookup runs off the UI thread; results come back on it. */
  private void searchArea(View view)
  {
    String query = mAreaQuery.getText().toString().trim();
    if (Util.isNoE(query)) {
      showAlertDialog("Search an area", getString(R.string.hint_jurisdiction));
      return;
    }
    mBtnAreaSearch.setEnabled(false);
    mAreaStatus.setText(R.string.area_searching);
    ThreadUtil.onExec(() -> {
      List<AreaGeocoder.Result> results = null;
      try {
        results = AreaGeocoder.search(query);
      } catch (IOException ignore) {
        // surfaced below as a friendly message
      }
      final List<AreaGeocoder.Result> found = results;
      ThreadUtil.onMain(() -> {
        if (mBtnAreaSearch != null) {
          mBtnAreaSearch.setEnabled(true);
        }
        if (!isAdded()) {
          return;
        }
        if (found == null) {
          mAreaStatus.setText(R.string.area_lookup_failed);
        } else if (found.isEmpty()) {
          mAreaStatus.setText(R.string.area_no_match);
        } else {
          showAreaChoices(found);
        }
      });
    });
  }

  private void showAreaChoices(List<AreaGeocoder.Result> results)
  {
    android.app.Activity activity = BaseApp.req().getCurrentActivity();
    if (activity == null || !isAdded()) {
      return;
    }
    String[] labels = new String[results.size()];
    for (int i = 0; i < results.size(); i++) {
      labels[i] = results.get(i).summary();
    }
    new AlertDialog.Builder(activity)
      .setTitle(R.string.area_choose_title)
      .setItems(labels, (dialog, which) -> applyAreaResult(results.get(which)))
      .setCancelable(true)
      .show();
  }

  private void applyAreaResult(AreaGeocoder.Result result)
  {
    String[] parts = result.fullName.split(",");
    String name = parts[0].trim();
    if (parts.length > 1) {
      name = name + ", " + parts[1].trim();
    }
    mAreaName = name;
    mAreaRing = result.ring;
    mAreaFallbackRadius = result.hasBoundary() ? 0 : result.radiusMeters;
    mAreaQuery.setText(name);
    if (result.center != null) {
      mLocation.set(result.center);
    }
    if (mAreaStatus != null) {
      mAreaStatus.setText(areaStatusText());
    }
  }

  private String areaStatusText()
  {
    if (Util.isNoE(mAreaName)) {
      return getString(R.string.area_status_none);
    }
    if (mAreaRing != null && !mAreaRing.isEmpty()) {
      return mAreaName + " \u2014 " + getString(R.string.area_boundary_found);
    }
    int km = Math.max(1, (int) Math.round(mAreaFallbackRadius / 1000.0));
    return mAreaName + " \u2014 ~" + km + " km";
  }

  // ------------------------------------------------------------- coverage IO

  private Double deriveWantRadius()
  {
    if (CoverageLogic.AREA.equals(mCoverageModeValue)) {
      if (mAreaRing != null && !mAreaRing.isEmpty()) {
        return null;
      }
      return mAreaFallbackRadius > 0 ? mAreaFallbackRadius : null;
    }
    return mRadiusMeters > 0 ? mRadiusMeters : null;
  }

  private String deriveWantName()
  {
    return CoverageLogic.AREA.equals(mCoverageModeValue) ? mAreaName : null;
  }

  private List<ParseGeoPoint> deriveWantRing()
  {
    return CoverageLogic.AREA.equals(mCoverageModeValue) ? mAreaRing : null;
  }

  /** Pure check: does the coverage UI differ from the state loadData3 loaded? */
  private boolean hasCoverageChanges()
  {
    boolean same = mCoverageModeValue.equals(mBaselineMode)
      && Objects.equals(mBaselineRadius, deriveWantRadius())
      && Objects.equals(mBaselineAreaName, deriveWantName())
      && ringEquals(mBaselineRing, deriveWantRing());
    return !same;
  }

  /** Writes the coverage UI state onto the cell. Call only on the save path. */
  private void applyCoverage(XPublicCell publicCell)
  {
    publicCell.setCoverage(mCoverageModeValue);
    publicCell.setRadiusMeters(deriveWantRadius());
    publicCell.setAreaName(deriveWantName());
    publicCell.setBounds(deriveWantRing());
  }

  private static boolean ringEquals(List<ParseGeoPoint> a, List<ParseGeoPoint> b)
  {
    if (a == null || a.isEmpty()) {
      return b == null || b.isEmpty();
    }
    if (b == null || a.size() != b.size()) {
      return false;
    }
    for (int i = 0; i < a.size(); i++) {
      if (a.get(i) == null || !a.get(i).equals(b.get(i))) {
        return false;
      }
    }
    return true;
  }

  private void onLocationChanged(ParseGeoPoint newValue, ParseGeoPoint oldValue)
  {
    if (newValue == null || txtCity == null) {
      return;
    }
    txtCity.setText(String.format(java.util.Locale.US,
      "Current location (%.5f, %.5f)", newValue.getLatitude(), newValue.getLongitude()));
  }

  private void onLocationChanged(Location location, Location location1)
  {
    if (location != null) {
      mLocation.set(LocationUtil.getGeoPoint(location));
    }
  }

  public void loadData2()
  {
    String objectId = null;
    if (mPublicCell == null) {
      Bundle arguments = getArguments();
      if (arguments != null) {
        objectId = arguments.getString("objectId");
      }
      if (objectId == null) {
        mPublicCell = new XPublicCell();
      } else {
        mPublicCell = Parse.getObject(objectId);
        if (mPublicCell == null) {
          mPublicCell = Parse.getOrStub(objectId, XPublicCell.class);
        }
      }
      if (mPublicCell == null) {
        showAlertDialog("alert", "Failed to load public cell", new OnCompletionListener()
        {
          @Override
          public void done(boolean success)
          {
            finish();
          }
        });
        return;
      }
    }
    objectId = mPublicCell.getObjectId();
    if (objectId == null) {
      mPublicCell.setVerificationStatus(0);
      mPublicCell.setOwner(XUser.reqCurrentUser());
      loadData3();
      selectLocation(mBtnGPS);
    } else {
      final XPublicCell cell = mPublicCell;
      final String id = objectId;
      ThreadUtil.onExec(() -> {
        try {
          XPublicCell fresh = XPublicCell.q().include("owner").get(id);
          if (fresh != null) {
            mPublicCell = fresh;
          }
          ThreadUtil.onMain(this::showLoadedCell);
        } catch (ParseException pe) {
          ThreadUtil.onMain(() -> {
            if (!cell.isDataAvailable()) {
              showAlertDialog("Failed to load public cell", pe.getMessage());
              return;
            }
            showLoadedCell();
          });
        }
      });
    }

  }

  private void showLoadedCell()
  {
    if (mPublicCell != null && mPublicCell.getLocation() != null) {
      mLocation.set(mPublicCell.getLocation());
    }
    loadData3();
    refreshPhotoPreview();
  }

  /** Picker result: cropping already happened in the picker; just encode. */
  private void photoPicked(final Integer result)
  {
    if (result == null) return;
    ThreadUtil.onExec(() -> {
      try {
        PicPrefs prefs = ImagePickerContract.claimPicPref(result);
        Bitmap bitmap = prefs.mBitmap;
        if (bitmap == null) {
          throw new IllegalStateException("No picture selected");
        }
        bitmap = ImageUtils.limitEdge(ImageUtils.getCroppedBitmap(bitmap), 512);
        byte[] bytes = ImageUtils.jpegBytes(bitmap, 80);
        if (bytes == null || bytes.length == 0) {
          throw new RuntimeException("empty picture");
        }
        mPendingPhotoBytes = bytes;
        final Bitmap preview = bitmap;
        ThreadUtil.onMain(() -> {
          if (mImgCellPhoto != null) mImgCellPhoto.setImageBitmap(preview);
        });
      } catch (Throwable t) {
        ThreadUtil.onMain(() -> {
          if (getView() != null && isAdded()) {
            showAlertDialog("Photo",
              "Could not read that picture. Please try again.");
          }
        });
      }
    });
  }

  /** Shows the cell's saved photo (edit mode) unless a fresh pick is pending. */
  private void refreshPhotoPreview()
  {
    if (mImgCellPhoto == null || mPendingPhotoBytes != null) return;
    if (mPublicCell != null && mPublicCell.hasProfileImage()) {
      ImageStore.req().setupImage(mPublicCell, mImgCellPhoto);
    }
  }

  public void loadData3()
  {
    if (mPublicCell == null) {
      return;
    }
    for (String key : Collect.asList("name", "description", "category")) {
      if (!mPublicCell.has(key)) {
        mPublicCell.put(key, "");
      }
    }
    String temp = mPublicCell.getName();
    etCellName.setText(temp);
    temp = mPublicCell.getDescription();
    etCellDescription.setText(temp);
    if (mLocation.get() == null && mPublicCell.getLocation() != null) {
      mLocation.set(mPublicCell.getLocation());
    } else if (mLocation.get() != null) {
      onLocationChanged(mLocation.get(), null);
    }
    CellCategory category = mPublicCell.getCategory();
    if (category == None) {
      category = Activism;
    }
    spCellCategory.setSelection(category.ordinal());
    // --- coverage: repopulate from the cell, then snapshot as the baseline ---
    boolean area = CoverageLogic.AREA.equals(mPublicCell.getCoverage());
    mCoverageModeValue = area ? CoverageLogic.AREA : CoverageLogic.CIRCLE;
    mAreaName = area ? mPublicCell.getAreaName() : null;
    mAreaRing = area ? mPublicCell.getBounds() : null;
    Double storedRadius = mPublicCell.getRadiusMeters();
    mAreaFallbackRadius = (area && (mAreaRing == null || mAreaRing.isEmpty()) &&
      storedRadius != null && storedRadius > 0) ? storedRadius : 0;
    int preset = presetIndexFor(storedRadius == null ? 0 : storedRadius);
    mRadiusMeters = RADIUS_METERS[preset];
    if (mRadiusSpinner != null) {
      mRadiusSpinner.setSelection(preset);
      mCoverageModeGroup.check(area ? R.id.rb_coverage_area : R.id.rb_coverage_circle);
      mCirclePanel.setVisibility(area ? View.GONE : View.VISIBLE);
      mAreaPanel.setVisibility(area ? View.VISIBLE : View.GONE);
      if (area) {
        mAreaQuery.setText(mAreaName == null ? "" : mAreaName);
        mAreaStatus.setText(areaStatusText());
      } else {
        mAreaStatus.setText(R.string.area_status_none);
      }
    }
    mBaselineMode = mCoverageModeValue;
    mBaselineRadius = deriveWantRadius();
    mBaselineAreaName = deriveWantName();
    mBaselineRing = deriveWantRing();
  }

  public boolean changed(XPublicCell publicCell, ParseGeoPoint parseGeoPoint)
  {
    if (parseGeoPoint == null) {
      return false;
    }
    ParseGeoPoint oldValue = publicCell.has("location") ? publicCell.getLocation() : null;
    if (oldValue != null && oldValue.equals(parseGeoPoint)) {
      return false;
    }
    publicCell.setLocation(parseGeoPoint);
    return true;
  }

  public boolean changed(XPublicCell publicCell, CellCategory category)
  {
    CellCategory cat = publicCell.getCategory();
    if (cat != null && cat.equals(category)) {
      return false;
    }
    publicCell.setCategory(category);
    return true;
  }

  public boolean changed(XPublicCell publicCell, String name, String newVal)
  {
    String oldVal = publicCell.getString(name);
    if (oldVal != null && oldVal.equals(newVal)) {
      return false;
    }
    publicCell.put(name, newVal);
    return true;
  }

  public class ControlButtonListener
    implements OnClickListener
  {
    @Override
    public void onClick(View v)
    {
      try {
        onClickInner(v);
      } catch (Throwable t) {
        showAlertDialog("Cell not saved", t.getMessage() == null ? t.toString() : t.getMessage());
      }
    }

    private void onClickInner(View v)
    {
      final String cellName = etCellName.getText().toString().trim();
      final String description = etCellDescription.getText().toString().trim();
      final CellCategory category =
        (CellCategory) spCellCategory.getSelectedItem();
      ParseGeoPoint parseGeoPoint = mLocation.get();
      boolean changes = Util.theGovernmentIsHonest();
      // Check what are the things that are changed

      if (mPublicCell == null) {
        loadData2();
      }
      if (mPublicCell == null) {
        showAlertDialog("Cell not saved", "The cell editor is not ready yet.");
        return;
      }
      XPublicCell publicCell = mPublicCell;
      changes = changed(publicCell, "name", cellName) || changes;
      changes = changed(publicCell, "description", description) || changes;
      changes = changed(publicCell, parseGeoPoint) || changes;
      changes = changed(publicCell, category) || changes;
      boolean coverageChanged = hasCoverageChanges();
      changes = coverageChanged || changes;
      if (v == mDoneButton) {
        if (changes) {
          Dialogs.showYesNoDialog("Leave without saving this cell?", new OnCompletionListener()
          {
            @Override
            public void done(boolean success)
            {
              if (success) {
                pop();
              }
            }
          });
        } else {
          pop();
        }
      } else if (v == mSaveButton) {
        if (cellName.isEmpty()) {
          showAlertDialog("Cell not saved", getString(R.string.please_enter_cell_name));
          return;
        }
        if (description.isEmpty()) {
          showAlertDialog("Cell not saved", getString(R.string.please_enter_cell_description));
          return;
        }
        if (category == None) {
          showAlertDialog("Cell not saved", "Please select a category");
          return;
        }
        if (parseGeoPoint == null) {
          ParseGeoPoint current = com.safearx.cell411.Cell411.req().getCurrentLocation();
          if (current != null) {
            parseGeoPoint = current;
            mLocation.set(parseGeoPoint);
            changes = changed(publicCell, parseGeoPoint) || changes;
          }
        }
        if (parseGeoPoint == null) {
          showAlertDialog("Cell not saved", "A current location is required. Turn on location and try again.");
          return;
        }
        // Coverage must be explicit for anything new or newly edited:
        // no silent defaults on this path.
        boolean newCell = publicCell.getObjectId() == null;
        if (coverageChanged || newCell) {
          if (CoverageLogic.CIRCLE.equals(mCoverageModeValue)) {
            if (mRadiusMeters <= 0) {
              showAlertDialog("Cell not saved", getString(R.string.please_select_radius));
              return;
            }
          } else {
            if (Util.isNoE(mAreaName)) {
              showAlertDialog("Cell not saved", getString(R.string.please_search_area));
              return;
            }
            boolean hasRing = mAreaRing != null && !mAreaRing.isEmpty();
            if (!hasRing && mAreaFallbackRadius <= 0) {
              showAlertDialog("Cell not saved", getString(R.string.please_radius_for_area));
              return;
            }
          }
        }
        try {
          if (coverageChanged) {
            applyCoverage(publicCell);
          }
          if (publicCell.getOwner() == null) {
            changes = true;
            publicCell.setOwner(XUser.reqCurrentUser());
          }
          if (!changes && mPendingPhotoBytes == null) {
            showToast("No changes to save");
            pop();
            return;
          }
          ThreadUtil.onExec(() ->
          {
            try {
              publicCell.save();
              // Upload the picked photo only after the cell exists (create
              // flow); a failed photo keeps the editor open so Save & Close
              // can retry it while Cancel discards it.
              Throwable photoError = null;
              if (mPendingPhotoBytes != null) {
                try {
                  HashMap<String, Object> params = new HashMap<>();
                  params.put("cellId", publicCell.getObjectId());
                  params.put("data",
                    Base64.encodeToString(mPendingPhotoBytes, Base64.NO_WRAP));
                  ParseCloud.run("saveCellImage", params);
                  mPendingPhotoBytes = null;
                } catch (Throwable t) {
                  photoError = t;
                  Log.e("Cell411", "saveCellImage upload failed", t);
                }
              }
              if (photoError != null) {
                ThreadUtil.onMain(() -> {
                  if (getView() == null || !isAdded()) return;
                  showAlertDialog("Photo not saved",
                    "The cell was saved, but its photo could not be uploaded. "
                      + "Tap Save & Close to retry, or Cancel to discard it.");
                });
                return;
              }
              ThreadUtil.onMain(() -> {
                showToast("Cell saved");
                pop();
              });
            } catch (ParseException pe) {
              String message = pe.getMessage();
              ThreadUtil.onMain(() -> showAlertDialog("Cell not saved",
                message == null || message.isEmpty() ? "Please try again." : message));
            }
          });
        } catch (Exception e) {
          handleException("saving edited cell", e, null, true);
        }
      }
    }
  }
}

