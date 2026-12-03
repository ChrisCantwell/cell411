package cell411.ui.ip;

import android.Manifest;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.Rect;
import android.graphics.BitmapFactory;
import com.canhub.cropper.CropImageView;
import android.content.pm.PackageManager;
import androidx.core.content.ContextCompat;
import android.net.Uri;
import android.os.Bundle;
import android.view.View;
import android.widget.Button;
import android.widget.TextView;
import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.contract.ActivityResultContracts;
import androidx.annotation.CallSuper;
import androidx.core.content.FileProvider;
import cell411.ui.base.BaseActivity;
import cell411.utils.ImageUtils;
import cell411.utils.concurrent.ThreadUtil;
import cell411.utils.io.XLog;
import cell411.utils.reflect.XTAG;
import com.safearx.cell411.R;

import javax.annotation.Nullable;
import java.io.File;

/**
 * Created by Sachin on 11/1/2015.
 */
public class ImagePickerActivity
  extends BaseActivity
{
  private static final XTAG TAG = new XTAG();

  static {
    XLog.i(TAG, "loading class");
  }

  ActivityResultContracts.TakePicture mTakePicture =
    new ActivityResultContracts.TakePicture();
  ActivityResultContracts.GetContent mGetContent =
    new ActivityResultContracts.GetContent();
  private TextView txtComments;
  private PicPrefs mPicPrefs;
  ActivityResultLauncher<Uri> mTPLauncher =
    registerForActivityResult(mTakePicture, this::tpCallback);
  ActivityResultLauncher<String> mGCLauncher =
    registerForActivityResult(mGetContent, this::gcCallback);
  private Button btnPickPic;
  private Button btnTakePic;
  private View mSourcePanel;
  private View mCropPanel;
  private CropImageView mCropView;
  private Button mUseCrop;
  private Button mSkipCrop;
  private Button mRotate;
  private Button mCancelCrop;
  private TextView mCropStatus;
  private Uri mSourceUri;
  private File mCropOutput;
  private boolean mFromCamera;
  private boolean mImageReady;
  private boolean mExporting;
  private int mRestoreRotation;
  private Rect mRestoreCrop;
  private boolean mRestoreEditor;
  private final ActivityResultLauncher<String> mCameraPermission =
    registerForActivityResult(new ActivityResultContracts.RequestPermission(), granted -> {
      if (granted) launchCamera();
      else showAlertDialog("Camera", "Camera permission is needed to take a photo. You can still pick a picture.");
    });

  public ImagePickerActivity()
  {
    super(R.layout.fragment_image_picker);
  }

  void tpCallback(final Boolean success)
  {
    if (!success) {
      clearCameraFile();
      return;
    }
    mFromCamera = true;
    showCrop(mPicPrefs.mUri);
  }

  private void clearCameraFile()
  {
    if (mPicPrefs.mFile != null) mPicPrefs.mFile.delete();
    mPicPrefs.mFile = null;
    mPicPrefs.mUri = null;
  }

  public void gotBitmap()
  {
    ThreadUtil.onExec(() -> {
      if (mFromCamera) {
        // The user took this photo with our app: keep a permanent local copy
        // they can find in Media before the temp files are cleaned up. Without
        // this the photo would vanish locally and exist only for its 7-day
        // server retention (see docs/local-media.md).
        try {
          File base = getExternalFilesDir(android.os.Environment.DIRECTORY_PICTURES);
          if (base == null) {
            base = new File(getFilesDir(), "Pictures");
          }
          File dest = cell411.streaming.LocalMediaStore.newCaptureFile(base, "photo", "jpg");
          boolean wrote = false;
          if (mPicPrefs.mBitmap != null) {
            try (java.io.FileOutputStream out = new java.io.FileOutputStream(dest)) {
              wrote = mPicPrefs.mBitmap.compress(Bitmap.CompressFormat.JPEG, 92, out);
            }
          } else if (mPicPrefs.mFile != null) {
            cell411.streaming.LocalMediaStore.persistCopy(mPicPrefs.mFile, dest);
            wrote = true;
          }
          if (wrote) {
            android.util.Log.i("Cell411Media", "capture persisted: " + dest.getName());
          } else {
            //noinspection ResultOfMethodCallIgnored
            dest.delete();
            android.util.Log.w("Cell411Media", "persist skipped: no image data");
          }
        } catch (Exception e) {
          // The local copy must never break the photo flow.
          android.util.Log.w("Cell411Media", "persist failed: " + e.getClass().getName());
        }
      }
      ThreadUtil.onMain(() -> {
        if (isFinishing() || isDestroyed()) return;
        Intent intent = new Intent();
        int index = ImagePickerContract.checkPicPrefs(mPicPrefs);
        intent.putExtra("index", index);
        setResult(RESULT_OK, intent);
        finish();
      });
    });
  }

  private void gcCallback(final Uri uri)
  {
    mFromCamera = false;
    if (uri != null) showCrop(uri);
  }

  @Override
  protected void onCreate(@Nullable Bundle savedInstanceState)
  {
    super.onCreate(savedInstanceState);
    getOnBackPressedDispatcher().addCallback(this, new androidx.activity.OnBackPressedCallback(true) {
      @Override public void handleOnBackPressed() {
        if (mSourceUri != null) cancelCrop();
        else finish();
      }
    });
    btnPickPic = findViewById(R.id.btn_pick_pic);
    btnPickPic.setOnClickListener(this::onButtonClick);
    btnTakePic = findViewById(R.id.btn_take_pic);
    btnTakePic.setOnClickListener(this::onButtonClick);
    txtComments = findViewById(R.id.txt_comments);
    txtComments.setText(R.string.choosing_method);
    mSourcePanel = findViewById(R.id.photo_source_panel);
    mCropPanel = findViewById(R.id.photo_crop_panel);
    mCropView = findViewById(R.id.photo_crop_view);
    mUseCrop = findViewById(R.id.photo_use_crop);
    mSkipCrop = findViewById(R.id.photo_skip_crop);
    mRotate = findViewById(R.id.photo_rotate);
    mCancelCrop = findViewById(R.id.photo_cancel_crop);
    mCropStatus = findViewById(R.id.photo_crop_status);
    mUseCrop.setOnClickListener(v -> exportPhoto(false));
    mSkipCrop.setOnClickListener(v -> exportPhoto(true));
    mRotate.setOnClickListener(v -> mCropView.rotateImage(90));
    mCancelCrop.setOnClickListener(v -> cancelCrop());
    mCropView.setGuidelines(CropImageView.Guidelines.ON);
    mCropView.setOnSetImageUriCompleteListener((view, uri, error) -> {
      if (isFinishing() || isDestroyed() || mSourceUri == null) return;
      if (error == null && mRestoreEditor) {
        mCropView.setRotatedDegrees(0);
        if (mRestoreCrop != null) mCropView.setCropRect(mRestoreCrop);
        mCropView.setRotatedDegrees(mRestoreRotation);
        mRestoreEditor = false;
        mRestoreCrop = null;
      }
      mImageReady = error == null;
      setCropBusy(false);
      if (error != null) mCropStatus.setText(R.string.photo_load_failed);
    });
    mCropView.setOnCropImageCompleteListener((view, result) -> {
      if (isFinishing() || isDestroyed()) { clearCropOutput(); return; }
      if (!result.isSuccessful()) { cropFailed(); return; }
      final File output = mCropOutput;
      ThreadUtil.onExec(() -> {
        Bitmap bitmap = output == null ? null : BitmapFactory.decodeFile(output.getAbsolutePath());
        ThreadUtil.onMain(() -> {
          if (isFinishing() || isDestroyed()) { clearCropOutput(); return; }
          if (bitmap == null) { cropFailed(); return; }
          mPicPrefs.mBitmap = bitmap;
          clearCameraFile();
          clearCropOutput();
          gotBitmap();
        });
      });
    });
    Intent intent = getIntent();
    PicPrefs prefs = new PicPrefs();
    prefs.updateFromIntent(intent);
    mPicPrefs = prefs;
    if (savedInstanceState != null) {
      String file = savedInstanceState.getString("cameraFile");
      String uri = savedInstanceState.getString("cameraUri");
      mFromCamera = savedInstanceState.getBoolean("fromCamera");
      if (file != null) mPicPrefs.mFile = new File(file);
      if (uri != null) mPicPrefs.mUri = Uri.parse(uri);
      String oldOutput = savedInstanceState.getString("cropOutput");
      if (oldOutput != null) new File(oldOutput).delete();
      String source = savedInstanceState.getString("cropSource");
      if (source != null) {
        mRestoreEditor = savedInstanceState.getBoolean("cropEditorReady");
        mRestoreRotation = savedInstanceState.getInt("cropRotation");
        mRestoreCrop = savedInstanceState.getParcelable("cropBounds");
        showCrop(Uri.parse(source));
      }
    }
  }

  @CallSuper
  @Override
  protected void onActivityResult(int requestCode, int resultCode,
                                  @Nullable Intent data)
  {
    super.onActivityResult(requestCode, resultCode, data);
  }

  @Override
  protected void onSaveInstanceState(Bundle state)
  {
    super.onSaveInstanceState(state);
    if (mCropOutput != null) state.putString("cropOutput", mCropOutput.getAbsolutePath());
    if (mSourceUri != null) {
      state.putString("cropSource", mSourceUri.toString());
      state.putBoolean("cropEditorReady", mImageReady || mRestoreEditor);
      state.putInt("cropRotation", mRestoreEditor ? mRestoreRotation : mCropView.getRotatedDegrees());
      state.putParcelable("cropBounds", mRestoreEditor ? mRestoreCrop : mCropView.getCropRect());
    }
    if (mPicPrefs.mFile != null) state.putString("cameraFile", mPicPrefs.mFile.getAbsolutePath());
    if (mPicPrefs.mUri != null) state.putString("cameraUri", mPicPrefs.mUri.toString());
    state.putBoolean("fromCamera", mFromCamera);
  }

  private boolean isAvatar()
  {
    // Cells use the same fixed square crop as user avatars.
    return "avatar".equals(mPicPrefs.mBaseName) || "cell".equals(mPicPrefs.mBaseName);
  }

  private void showCrop(Uri uri)
  {
    mSourceUri = uri;
    mImageReady = false;
    mSourcePanel.setVisibility(View.GONE);
    mCropPanel.setVisibility(View.VISIBLE);
    mCropView.setFixedAspectRatio(isAvatar());
    if (isAvatar()) mCropView.setAspectRatio(1, 1);
    mCropStatus.setText(R.string.photo_loading);
    setCropBusy(false);
    mCropView.setImageUriAsync(uri);
  }

  private void setCropBusy(boolean busy)
  {
    mExporting = busy;
    mUseCrop.setEnabled(mImageReady && !busy);
    mSkipCrop.setEnabled(mImageReady && !busy);
    mRotate.setEnabled(mImageReady && !busy);
    mCancelCrop.setEnabled(!busy);
    if (busy) mCropStatus.setText(R.string.photo_preparing);
    else if (mImageReady) mCropStatus.setText(isAvatar()
      ? R.string.photo_crop_avatar_hint : R.string.photo_crop_hint);
  }

  private void exportPhoto(boolean skipCrop)
  {
    if (!mImageReady || mExporting) return;
    try {
      if (skipCrop) {
        Rect whole = mCropView.getWholeImageRect();
        // The cropper's rectangle setter uses unrotated source coordinates.
        int rotation = mCropView.getRotatedDegrees();
        mCropView.setRotatedDegrees(0);
        mCropView.setCropRect(PhotoCropBounds.wholeOrCenteredSquare(whole, isAvatar()));
        mCropView.setRotatedDegrees(rotation);
      }
      mCropOutput = File.createTempFile("crop-", ".jpg", getCacheDir());
      setCropBusy(true);
      int edge = isAvatar() ? 512 : 1280;
      mCropView.croppedImageAsync(Bitmap.CompressFormat.JPEG, 85, edge, edge,
        CropImageView.RequestSizeOptions.RESIZE_INSIDE, Uri.fromFile(mCropOutput));
    } catch (Exception error) {
      cropFailed();
    }
  }

  private void cropFailed()
  {
    clearCropOutput();
    setCropBusy(false);
    mCropStatus.setText(R.string.photo_crop_failed);
  }

  private void clearCropOutput()
  {
    if (mCropOutput != null) mCropOutput.delete();
    mCropOutput = null;
  }

  private void cancelCrop()
  {
    if (mExporting) return;
    mSourceUri = null;
    mRestoreEditor = false;
    mRestoreCrop = null;
    mImageReady = false;
    mCropView.clearImage();
    clearCameraFile();
    clearCropOutput();
    mCropPanel.setVisibility(View.GONE);
    mSourcePanel.setVisibility(View.VISIBLE);
    txtComments.setText(R.string.choosing_method);
  }

  @Override
  protected void onDestroy()
  {
    mCropView.setOnSetImageUriCompleteListener(null);
    mCropView.setOnCropImageCompleteListener(null);
    if (isFinishing()) {
      clearCameraFile();
      clearCropOutput();
    }
    super.onDestroy();
  }

  private void launchCamera()
  {
    try {
      txtComments.setText(R.string.taking_new_picture);
      File directory = new File(getCacheDir(), "camera");
      if (!directory.isDirectory() && !directory.mkdirs())
        throw new IllegalStateException("Camera directory unavailable");
      mPicPrefs.mFile = File.createTempFile("capture-", ".jpg", directory);
      mPicPrefs.mUri = FileProvider.getUriForFile(this,
        getPackageName() + ".file.provider", mPicPrefs.mFile);
      mTPLauncher.launch(mPicPrefs.mUri);
    } catch (Exception error) {
      clearCameraFile();
      XLog.e(TAG, "Camera launch failed", error);
      showAlertDialog("Camera", "Could not open the camera. Please try again or pick a picture.");
    }
  }

  private void onButtonClick(View view)
  {
    if (view == btnTakePic) {
      if (ContextCompat.checkSelfPermission(this, Manifest.permission.CAMERA)
          != PackageManager.PERMISSION_GRANTED) {
        mCameraPermission.launch(Manifest.permission.CAMERA);
      } else {
        launchCamera();
      }
    } else if (view == btnPickPic) {
      txtComments.setText(R.string.picking_from_gallery);
      mGCLauncher.launch(mPicPrefs.mMimeType);
    } else {
      showAlertDialog("alert",
        "I don't know what that view you clicked is for.  :(");
    }
  }
}

