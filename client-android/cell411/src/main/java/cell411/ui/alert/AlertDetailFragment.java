package cell411.ui.alert;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.util.Base64;
import android.net.Uri;
import android.os.Bundle;
import android.text.style.ClickableSpan;
import android.text.style.URLSpan;
import android.view.MenuItem;
import android.view.View;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.RelativeLayout;
import android.widget.TextView;
import cell411.config.ConfigDepot;
import cell411.enums.ProblemType;
import cell411.imgstore.ImageStore;
import cell411.model.XAlert;
import cell411.model.XUser;
import cell411.ui.Cell411GuiUtils;
import cell411.ui.base.BaseApp;
import cell411.ui.base.FragmentFactory;
import cell411.ui.base.ModelBaseFragment;
import cell411.ui.friend.AddFriendModules;
import cell411.ui.profile.UserFragment;
import cell411.ui.widget.CircularImageView;
import cell411.streaming.StreamingActivity;
import cell411.ui.widget.ProblemTypeInfo;
import cell411.utils.Util;
import cell411.utils.concurrent.ThreadUtil;
import cell411.utils.io.XLog;
import cell411.utils.reflect.XTAG;
import com.google.android.material.floatingactionbutton.FloatingActionButton;
import com.parse.ParseQuery;
import com.parse.model.ParseGeoPoint;
import com.safearx.cell411.Cell411;
import com.safearx.cell411.R;

import javax.annotation.Nonnull;
import javax.annotation.Nullable;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.net.URL;


public class AlertDetailFragment
  extends ModelBaseFragment
  implements View.OnClickListener
{

  private static final XTAG TAG = new XTAG();
  private XAlert mAlert;
  private LinearLayout llBtnFlag;
  private FloatingActionButton fabSaveOrDownloadOrDownloaded;
  private FloatingActionButton fabNavigate;
  private TextView mAddress;
  private TextView txtLblDownloadProgress;
  /**
   * Callback for when picture is taken
   */
  //  @SuppressWarnings("deprecation")
  //  private final Camera.PictureCallback mPicture = (data, camera) ->
  //  {
  //    XLog.i("Camera", "onPictureTaken() invoked..");
  //    Bitmap photo = BitmapFactory.decodeByteArray(data, 0, data.length);
  //    Matrix matrix2 = new Matrix();
  //    Camera.CameraInfo info = new Camera.CameraInfo();
  //    Camera.getCameraInfo(0, info);
  //    // Perform matrix rotations/mirrors depending on camera that took the
  //    photo
  //    float[] mirrorY = { -1, 0, 0, 0, 1, 0, 0, 0, 1 };
  //    Matrix matrixMirrorY = new Matrix();
  //    matrixMirrorY.setValues(mirrorY);
  //    matrix2.postConcat(matrixMirrorY);
  //    photo = Bitmap.createBitmap(photo, 0, 0, photo.getWidth(), photo
  //    .getHeight(), matrix2, true);
  //    Matrix matrix = new Matrix();
  //    matrix.preRotate(90, (float) photo.getWidth() / 2, (float) photo
  //    .getHeight() / 2);
  //    photo = Bitmap.createBitmap(photo, 0, 0, photo.getWidth(), photo
  //    .getHeight(), matrix, true);
  //    // save captured image
  //    saveImage(UrlUtils.toURL("/photo.bmp"), photo);
  //  };
  private TextView txtUserName;
  private TextView txtAlertTime;
  private RelativeLayout rlAdditionalNote;
  private TextView txtAdditionalNote;
  private TextView txtMedical;
  private ImageView mImgAlertType;
  private RelativeLayout rlLive;
  private View mViewAlertConnector;
  private ImageView mImgAlertHead;
  private FloatingActionButton fabViewOrPlay;
  private FloatingActionButton fabChat;
  private FloatingActionButton fabGoLive;
  private CircularImageView imgUser;
  private TextView mDirectionsLabel;
  private String mLoadError;

  AlertDetailFragment()
  {
    super(R.layout.fragment_alert_detail);
  }

  @Override
  public void onViewCreated(@Nonnull View view,
                            @Nullable Bundle savedInstanceState)
  {
    mAlert = null;
    imgUser = findViewById(R.id.avatar);
    txtUserName = findViewById(R.id.name);
    txtAlertTime = findViewById(R.id.txt_alert_time);
    rlAdditionalNote = findViewById(R.id.rl_additional_note);
    txtAdditionalNote = findViewById(R.id.txt_additional_note);
    txtMedical = findViewById(R.id.txt_medical);
    llBtnFlag = findViewById(R.id.rl_btn_flag);
    mImgAlertType = findViewById(R.id.img_alert_type);
    mAddress = findViewById(R.id.txt_city);
    txtLblDownloadProgress = findViewById(R.id.txt_lbl_download_progress);
    rlLive = findViewById(R.id.rl_live);
    mViewAlertConnector = findViewById(R.id.view_alert_connector);
    mImgAlertHead = findViewById(R.id.img_alert_head);
    ImageView imgClose = findViewById(R.id.img_close);
    imgClose.setOnClickListener(v -> finish());
    fabSaveOrDownloadOrDownloaded =
      findViewById(R.id.fab_save_or_download_or_downloaded);
    fabViewOrPlay = findViewById(R.id.fab_view_or_play);
    fabChat = findViewById(R.id.fab_chat);
    fabNavigate = findViewById(R.id.fab_navigate);
    fabGoLive = findViewById(R.id.fab_go_live);
    fabSaveOrDownloadOrDownloaded.setOnClickListener(this);
    fabViewOrPlay.setOnClickListener(this);
    fabChat.setOnClickListener(this);
    fabNavigate.setOnClickListener(this);
    fabGoLive.setOnClickListener(this);
    llBtnFlag.setOnClickListener(this);
    mDirectionsLabel = findViewById(R.id.lbl_directions);
    hideUnavailableActions();
    findViewById(R.id.alert_open_chat).setOnClickListener(v -> openChat());
    findViewById(R.id.alert_open_chat).setEnabled(false);
    txtUserName.setText("Loading alert\u2026");
    ThreadUtil.onExec(this::loadData2);
  }

  private void hideUnavailableActions()
  {
    fabSaveOrDownloadOrDownloaded.hide();
    fabViewOrPlay.hide();
    fabChat.hide();
    fabGoLive.hide();
  }

  public void loadData2()
  {
    mLoadError = null;
    try {
      Bundle arguments = getArguments();
      if (arguments == null) {
        mAlert = null;
        mLoadError = "This alert could not be opened.";
      } else {
        String objectId = arguments.getString("objectId");
        mAlert = (XAlert) BaseApp.getDataServer().getObject(objectId);
        if (mAlert == null) {
          ParseQuery<XAlert> query = ParseQuery.getQuery(XAlert.class);
          mAlert = query.get(objectId);
        }
        mAlert.fetchIfNeeded();
        XUser owner = mAlert.getOwner();
        if (owner != null) {
          owner.fetchIfNeeded();
        }
      }
    } catch (Exception e) {
      mAlert = null;
      mLoadError = e.getMessage();
    }
    ThreadUtil.onMain(() -> {
      if (isAdded() && getView() != null) {
        loadData3();
      }
    });
  }

  private void renderAttachment() {
    final View root = getView();
    if (root == null || mAlert == null) return;
    final View panel = root.findViewById(R.id.alert_attachment);
    final ImageView image = root.findViewById(R.id.alert_attachment_image);
    final TextView status = root.findViewById(R.id.alert_attachment_status);
    image.setImageDrawable(null); image.setVisibility(View.GONE);
    String data = mAlert.getString("imageData");
    java.util.Date expiration = mAlert.getDate("imageExpiresAt");
    boolean expired = mAlert.getBoolean("imageExpired") || (expiration != null && expiration.getTime() <= System.currentTimeMillis());
    panel.setVisibility(expired || data != null ? View.VISIBLE : View.GONE);
    if (expired) { status.setText("Image expired"); return; }
    if (data == null) return;
    status.setText("Loading photo…");
    ThreadUtil.onExec(() -> {
      Bitmap bitmap = null;
      try {
        if (data.length() > 700000) throw new IllegalStateException();
        byte[] bytes = Base64.decode(data, Base64.DEFAULT);
        bitmap = BitmapFactory.decodeByteArray(bytes, 0, bytes.length);
      } catch (Exception ignored) { }
      final Bitmap decoded = bitmap;
      ThreadUtil.onMain(() -> {
        if (getView() != root || !isAdded()) return;
        if (expiration != null && expiration.getTime() <= System.currentTimeMillis()) { status.setText("Image expired"); return; }
        status.setText(decoded == null ? "Photo unavailable" : "");
        image.setImageBitmap(decoded); image.setVisibility(decoded == null ? View.GONE : View.VISIBLE);
      });
    });
  }

  public void loadData3()
  {
    if (mAlert == null) {
      findViewById(R.id.alert_attachment).setVisibility(View.GONE);
      txtUserName.setText(mLoadError == null ? "This alert could not be opened." : mLoadError);
      txtAlertTime.setText("");
      rlAdditionalNote.setVisibility(View.GONE);
      llBtnFlag.setVisibility(View.GONE);
      fabNavigate.hide();
      mDirectionsLabel.setVisibility(View.GONE);
      mAddress.setText("Location unavailable");
      return;
    }
    XUser owner = mAlert.getOwner();
    findViewById(R.id.alert_open_chat).setEnabled(true);
    ((TextView) findViewById(R.id.alert_detail_headline)).setText(mAlert.getDisplayTitle());
    llBtnFlag.setVisibility(View.VISIBLE);
    llBtnFlag.setBackgroundResource(R.drawable.bg_user_flag);

    if (owner != null) {
      ImageStore.req().setupImage(owner, imgUser);
    }
    String issuerEntity;
    if (owner == null) {
      issuerEntity = "Someone";
    } else if (mAlert.isSelfAlert()) {
      issuerEntity = getString(R.string.i);
    } else {
      issuerEntity = "<a href='profile'>" + owner.getName() + "</a>";
    }
    String resString =
      ProblemTypeInfo.valueOf(mAlert.getProblemType().ordinal()).resString();
    XUser forwardedBy = mAlert.getForwardedBy();
    if (forwardedBy != null) {
      String description =
        getString(R.string.alert_message_forwarded, issuerEntity, resString,
          forwardedBy);
      Cell411GuiUtils.setTextViewHTML(txtUserName, description,
        this::getClickable);
    } else {
      String description;
      if (mAlert.isSelfAlert()) {
        description = getString(R.string.alert_message_self, resString);
      } else {
        description =
          getString(R.string.alert_message, issuerEntity, resString);
      }
      Cell411GuiUtils.setTextViewHTML(txtUserName, description,
        this::getClickable);
    }
    String when = Util.formatDateTime(mAlert.getCreatedAt());
    String status = mAlert.getStatus();
    txtAlertTime.setText(Util.isNoE(status) ? when : when + " \u00b7 " + status);
    ProblemType problemType = mAlert.getProblemType();
    ProblemTypeInfo problemTypeInfo =
      ProblemTypeInfo.valueOf(problemType.ordinal());
    mImgAlertType.setImageResource(problemTypeInfo.getImageRes());
    mImgAlertType.setBackgroundColor(problemTypeInfo.getBackgroundColor());
    mViewAlertConnector.setBackgroundColor(
      problemTypeInfo.getBackgroundColor());
    mImgAlertHead.setImageResource(problemTypeInfo.getImageRes());
    renderAttachment();
    String note = mAlert.getNote();
    if (Util.isNoE(note)) {
      rlAdditionalNote.setVisibility(View.GONE);
    } else {
      rlAdditionalNote.setVisibility(View.VISIBLE);
      txtAdditionalNote.setText(note);
    }
    if (mAlert.isSelfAlert()) {
      llBtnFlag.setVisibility(View.GONE);
    }
    hideUnavailableActions();
    if (mAlert.getProblemType() == ProblemType.Video ||
      mAlert.getProblemType() == ProblemType.Photo)
    {
      txtLblDownloadProgress.setVisibility(View.VISIBLE);
      txtLblDownloadProgress.setText("Photo and video actions are not available.");
    }
    if (mAlert.getProblemType() != ProblemType.Medical) {
      txtMedical.setVisibility(View.GONE);
    } else if (owner == null) {
      txtMedical.setVisibility(View.GONE);
    } else {
      String medical = "";
      String bloodType = owner.getBloodType();
      String allergies = owner.getAllergies();
      String otherMedicalConditions = owner.getOtherMedicalConditions();
      if (!Util.isNoE(bloodType)) {
        medical += "\n" + getString(R.string.blood_type) + ": " + bloodType;
      }
      if (!Util.isNoE(allergies)) {
        medical += "\n" + getString(R.string.allergies) + ": " + allergies;
      }
      if (!Util.isNoE(otherMedicalConditions)) {
        medical += "\n" + getString(R.string.other_medical_conditions) + ": " +
          otherMedicalConditions;
      }
      if (Util.isNoE(medical)) {
        txtMedical.setVisibility(View.GONE);
      } else {
        txtMedical.setText(medical);
      }
    }
    // Obtain the SupportMapFragment and get notified when the map is ready
    // to be used.
    String text = "Waiting for city";
    mAddress.setText(text);
    if (mAlert.getLocation() != null) {
      BaseApp.getDataServer().requestCity(mAlert.getLocation(), address -> {
        if (!isAdded()) {
          return;
        }
        mAddress.setText(address == null || Util.isNoE(address.mAddress)
          ? "Location unavailable" : address.mAddress);
      });
    } else {
      mAddress.setText("Location unavailable");
    }

  }

  ClickableSpan getClickable(URLSpan ignored)
  {
    return new ClickableSpan()
    {
      public void onClick(View view)
      {
        FragmentFactory userFragmentFactory =
          FragmentFactory.fromClass(UserFragment.class);
        userFragmentFactory.setObjectId(mAlert.getOwner().getObjectId());
        push(userFragmentFactory);
      }
    };
  }

  @Override
  public boolean onOptionsItemSelected(MenuItem item)
  {
    if (item.getItemId() == android.R.id.home) {
      finish();
      return true;
    }
    return super.onOptionsItemSelected(item);
  }

  public void saveImage(URL url, Bitmap photo)
  {
    ByteArrayOutputStream baos = new ByteArrayOutputStream();
    assert photo != null;
    photo.compress(Bitmap.CompressFormat.JPEG, 100, baos);
    byte[] b = baos.toByteArray();
    File pictureDir = getPictureDir();
    File pictureFile = new File(pictureDir, Util.getBaseName(url));
    FileOutputStream fos;
    try {
      fos = new FileOutputStream(pictureFile);
      fos.write(b);
      fos.close();
    } catch (IOException e) {
      Util.printStackTrace(e);
    }
    galleryAddPic(pictureFile);
    XLog.i(TAG, "Image Saved");
    ThreadUtil.onMain(() -> {
      if (isAdded() && mAlert.getProblemType() == ProblemType.Photo) {
        txtLblDownloadProgress.setText(R.string.saved);
      }
    });
  }

  public File getPictureDir()
  {
    return ConfigDepot.getPictureDir();
  }

  // add picture to the gallery
  private void galleryAddPic(File f2)
  {
    Intent mediaScanIntent =
      new Intent("android.intent.action.MEDIA_SCANNER_SCAN_FILE");
    Uri contentUri = Uri.fromFile(f2);
    mediaScanIntent.setData(contentUri);
    sendBroadcast(mediaScanIntent);
  }

  private void sendBroadcast(Intent mediaScanIntent)
  {
    Activity activity = getActivity();
    if (activity != null) {
      activity.sendBroadcast(mediaScanIntent);
    }
  }

  @Override
  public void onClick(View v)
  {
    if (mAlert == null) {
      Cell411.req().showToast("This alert is not ready");
      return;
    }
    int id = v.getId();
    if (id == R.id.fab_view_or_play) {
      if (mAlert.getProblemType() == ProblemType.Video) {
        openVideo();
      } else {
        openPhoto();
      }
    } else if (id == R.id.fab_chat) {
      openChat();
    } else if (id == R.id.fab_navigate) {
      openMapForNavigation();
    } else if (id == R.id.rl_btn_flag) {
      XUser owner = mAlert.getOwner();
      if (owner == null) {
        showAlertDialog("alert", "Alert has unknown owner");
        return;
      }
      AddFriendModules.showFlagAlertDialog(BaseApp.req().getCurrentActivity(), mAlert.getOwner());
    } else if (id == R.id.fab_save_or_download_or_downloaded) {
      checkPermissionAndDownload();
    } else if (id == R.id.fab_go_live) {
      goLive();
    }
  }

  private void openVideo()
  {
    URL videoLink = mAlert.getVideoStreamLink();
    try {
      Intent myIntent =
        new Intent(Intent.ACTION_VIEW, Uri.parse(videoLink.toString()));
      startActivity(myIntent);
    } catch (Exception e) {
      Cell411.req().showToast(getString(R.string.video_app_not_found));
      Util.printStackTrace(e);
    }
  }

  private void openPhoto()
  {
    //       Intent myIntent = new Intent(this, ImageScreenActivity.class);
    //       myIntent.putExtra("cell411AlertId", mAlert.getObjectId());
    //       startActivity(myIntent);
  }

  private void openChat()
  {
    if (mAlert == null || mAlert.getObjectId() == null) return;
    FragmentFactory factory = FragmentFactory.fromClass(cell411.ui.chat.ChatFragment.class);
    factory.setObjectId(mAlert.getObjectId());
    push(factory);
  }

  private void openMapForNavigation()
  {
    ParseGeoPoint location = mAlert.getLocation();
    if (location == null) {
      Cell411.req().showToast("This alert has no location");
      return;
    }
    String query = location.getLatitude() + "," + location.getLongitude();
    Uri uri = Uri.parse("geo:" + query + "?q=" + Uri.encode(query));
    try {
      startActivity(new Intent(Intent.ACTION_VIEW, uri));
    } catch (ActivityNotFoundException e) {
      Cell411.req().showToast("No maps app is installed");
    }
  }

  private void checkPermissionAndDownload()
  {
    if (mAlert.getProblemType() == ProblemType.Video) {
      downloadVideo();
    } else {
      downloadAndSaveImage();
    }
  }

  /**
   * Alert-context go-live: stream to the user's own provider while responding
   * to this alert. The optional watch link is shared into the alert chat by
   * {@link StreamingActivity} on connect. There is no delete-video feature:
   * Cell411 hosts no video, so retention disputes belong to the user's chosen
   * provider.
   */
  private void goLive()
  {
    Intent intent = new Intent(getContext(), StreamingActivity.class);
    intent.putExtra(StreamingActivity.EXTRA_ALERT_OBJECT_ID,
      mAlert.getObjectId());
    startActivity(intent);
  }

  private void downloadVideo()
  {
    //    if (Looper.getMainLooper().isCurrentThread()) {
    //      if (mProgress != null) {
    //        Cell411.get().showAlertDialog("Video Download In Progress");
    //        return;
    //      }
    //      mProgress = 0;
    //      txtLblDownloadProgress.setVisibility(View.VISIBLE);
    //      publishProgress();
    //      new Thread(this::downloadVideo).start();
    //      return;
    //    }
    //    try {
    //      URL u = mAlert.getVideoLink();
    //      XLog.i("Video Download status", "URL: " + u);
    //      URLConnection conn = u.openConnection();
    //      int contentLength = conn.getContentLength();
    //      XLog.i("Video Download status", "Content Length: " + contentLength);
    //      DataInputStream stream = new DataInputStream(u.openStream());
    //      File videoFile = getMediaOutputDir(Environment.DIRECTORY_MOVIES);
    //      DataOutputStream fos = new DataOutputStream(new FileOutputStream
    //      (videoFile));
    //      byte[] data = new byte[1024 * 16];
    //      int count;
    //      int total = 0;
    //      while ((count = stream.read(data, 0, data.length)) != -1) {
    //        fos.write(data, 0, count);
    //        total += count;
    //        mProgress = total * 100 / contentLength;
    //      }
    //      stream.close();
    //      fos.flush();
    //      fos.close();
    //      XLog.i("Video Download status", "Video Saved");
    //      galleryAddVideo(videoFile);
    //      mHandler.post(this::downloadVideoComplete);
    //      mProgress = null;
    //    } catch (IOException e) {
    //      e.printStackTrace();
    //      Cell411.get().showAlertDialog("Failed to download video: " + e);
    //      mProgress = null;
    //    }
  }

  private void downloadAndSaveImage()
  {
    //    if (Looper.getMainLooper().isCurrentThread()) {
    //      if (mDownloading) {
    //        return;
    //      }
    //      mDownloading = true;
    //
    //      ds().later(this::downloadAndSaveImage);
    //      return;
    //    } else if (DataService.isCurrentThread()) {
    //      try {
    //        txtLblDownloadProgress.setVisibility(View.VISIBLE);
    //        txtLblDownloadProgress.setText(R.string.downloading);
    //        //        ParseFile parseFile = mAlert.getPhoto();
    //        //        if (parseFile == null) {
    //        //          Cell411.i()
    //        //                 .showAlertDialog("No photo attached to alert
    //        of type " + mAlert
    //        //                 .getProblemType());
    //        //          return;
    //        //        }
    //        //        byte[] data = parseFile.getData();
    //        //        BitmapFactory.Options options = new BitmapFactory
    //        .Options();
    //        //        Bitmap bmp = BitmapFactory.decodeByteArray(data, 0,
    //        data.length, options);
    //        //        txtLblDownloadProgress.setText(R.string.saving);
    //        //        saveImage(NetUtils.toURL(parseFile.getName()), bmp);
    //      } catch (ParseException pe) {
    //        txtLblDownloadProgress.setText(R.string.unable_to_save);
    //        handleException("downloading image for alert", pe, null);
    //        return;
    //      } finally {
    //        mDownloading = false;
    //      }
    //    } else {
    //      throw new RuntimeException("What are we doing on this thread?");
    //    }
  }

  public void downloadVideoComplete()
  {
    fabSaveOrDownloadOrDownloaded.setImageResource(
      R.drawable.fab_download_disabled);
    showAlertDialog("alert",
      "Download Complete.  Seek your video in the Gallery");
  }

  private void galleryAddVideo(File f2)
  {
    Intent mediaScanIntent =
      new Intent("android.intent.action.MEDIA_SCANNER_SCAN_FILE");
    Uri contentUri = Uri.fromFile(f2);
    mediaScanIntent.setData(contentUri);
    sendBroadcast(mediaScanIntent);
  }

}

