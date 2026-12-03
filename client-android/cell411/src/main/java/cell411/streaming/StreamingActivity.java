package cell411.streaming;

import android.Manifest;
import android.content.pm.PackageManager;
import android.os.Bundle;
import android.os.Environment;
import android.view.ViewGroup;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.TextView;

import androidx.annotation.NonNull;
import androidx.appcompat.app.AppCompatActivity;

import com.pedro.common.ConnectChecker;
import com.pedro.library.base.recording.RecordController;
import com.pedro.library.rtmp.RtmpCamera1;
import com.pedro.library.view.OpenGlView;
import com.safearx.cell411.R;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;

import cell411.streaming.StreamService.BitrateCap;
import cell411.streaming.StreamService.EncoderProfile;

import com.parse.ParseCloud;
import com.parse.model.ParseObject;

import java.util.HashMap;

import cell411.model.XAlert;
import cell411.model.XChatMsg;
import cell411.model.XChatRoom;
import cell411.model.XUser;
import cell411.utils.concurrent.ThreadUtil;

import static com.safearx.cell411.Cell411.TIME_TO_LIVE_FOR_CHAT_ON_ALERTS;

/**
 * Bring-your-own-RTMP live streaming screen: camera + microphone encoded
 * H.264/AAC and pushed to the user's own provider (RTMP or RTMPS) via
 * RootEncoder. The endpoint is composed from the saved
 * {@link StreamDestination} (ingest URL + stream key) and goes only to the
 * user's chosen provider — never to any Cell411 service. Hard rules:
 * the key-bearing endpoint is never logged (library logs disabled below,
 * callbacks receive the endpoint but this class never prints it), and the
 * optional local MP4 copy (the save-to-local setting) lands in app-private
 * external storage.
 */
public class StreamingActivity
  extends AppCompatActivity
  implements ConnectChecker
{
  private static final int REQ_PERMISSIONS = 41;
  private static final String ASSET_NAME = "stream-services.json";

  /** Optional extra: alert context enabling the watch-link share. */
  public static final String EXTRA_ALERT_OBJECT_ID = "cell411AlertId";

  // Sane capture defaults for custom servers (docs/video-streaming.md).
  private static final int DEF_WIDTH = 1280;
  private static final int DEF_HEIGHT = 720;
  private static final int DEF_FPS = 30;
  private static final int DEF_VIDEO_BITRATE = 2_500_000;
  private static final int DEF_AUDIO_BITRATE = 128_000;
  private static final int DEF_KEYINT = 2;
  private static final int AUDIO_SAMPLE_RATE = 44_100;

  private static final class Plan {
    int width = DEF_WIDTH;
    int height = DEF_HEIGHT;
    int fps = DEF_FPS;
    int videoBitrate = DEF_VIDEO_BITRATE;
    int audioBitrate = DEF_AUDIO_BITRATE;
    int keyint = DEF_KEYINT;
  }

  private FrameLayout mPreviewContainer;
  private OpenGlView mPreview;
  private TextView mStatus;
  private Button mBtnStart;
  private Button mBtnSwitch;
  private Button mBtnRecord;

  private RtmpCamera1 mCamera;
  private StreamDestination mDest;
  private Plan mPlan;
  private boolean mReady;
  private boolean mUiResumed;
  private File mRecordFile;
  private String mAlertObjectId;
  private volatile boolean mWatchLinkPosted;

  private final RecordController.Listener mRecordListener =
    new RecordController.Listener() {
      @Override
      public void onStatusChange(RecordController.Status status) {
        setStatus("Local copy: " + String.valueOf(status));
      }

      @Override
      public void onError(Exception e) {
        setStatus(getString(R.string.stream_record_failed));
      }
    };

  @Override
  protected void onCreate(Bundle savedInstanceState)
  {
    super.onCreate(savedInstanceState);
    setContentView(R.layout.activity_streaming);
    cell411.ui.base.SystemInsets.apply(this);
    mPreviewContainer = findViewById(R.id.stream_preview_container);
    mStatus = findViewById(R.id.stream_status);
    mBtnStart = findViewById(R.id.stream_btn_start);
    mBtnSwitch = findViewById(R.id.stream_btn_switch);
    mBtnRecord = findViewById(R.id.stream_btn_record);
    mAlertObjectId = getIntent().getStringExtra(EXTRA_ALERT_OBJECT_ID);

    try {
      StreamDestinationStore store = StreamDestinationStore.open(this);
      mDest = store.load();
    } catch (Exception e) {
      mDest = null;
    }
    if (mDest == null || StreamDestination.validate(
        mDest.providerName, mDest.ingestUrl, mDest.streamKey) != null) {
      setStatus(R.string.stream_no_destination);
      mBtnStart.setEnabled(false);
      mBtnSwitch.setEnabled(false);
      mBtnRecord.setEnabled(false);
      return;
    }
    mPlan = resolvePlan();
    if (!mDest.saveLocalCopy) {
      mBtnRecord.setVisibility(Button.GONE);
    }

    mPreview = new OpenGlView(this);
    mPreviewContainer.addView(mPreview, 0, new FrameLayout.LayoutParams(
        ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
    mCamera = new RtmpCamera1(mPreview, this);
    // The endpoint embeds the stream key: keep library logs off so it never
    // reaches Logcat, and never log it ourselves.
    mCamera.getStreamClient().setLogs(false);
    mPreview.getHolder().addCallback(new android.view.SurfaceHolder.Callback() {
      @Override public void surfaceCreated(android.view.SurfaceHolder holder) { maybeStartPreview(); }
      @Override public void surfaceChanged(android.view.SurfaceHolder holder, int format, int width, int height) {
        maybeStartPreview();
      }
      @Override public void surfaceDestroyed(android.view.SurfaceHolder holder) { stopCapture(); }
    });

    mBtnStart.setOnClickListener(v -> onStartStopClicked());
    mBtnSwitch.setOnClickListener(v -> {
      try {
        mCamera.switchCamera();
      } catch (Exception e) {
        setStatus(R.string.stream_camera_error);
      }
    });
    mBtnRecord.setOnClickListener(v -> onRecordClicked());

    requestPermissions(new String[] {
        Manifest.permission.CAMERA,
        Manifest.permission.RECORD_AUDIO
    }, REQ_PERMISSIONS);
  }

  @Override
  public void onRequestPermissionsResult(int requestCode,
                                         @NonNull String[] permissions,
                                         @NonNull int[] grantResults)
  {
    super.onRequestPermissionsResult(requestCode, permissions, grantResults);
    if (requestCode != REQ_PERMISSIONS) return;
    for (int result : grantResults) {
      if (result != PackageManager.PERMISSION_GRANTED) {
        setStatus(R.string.stream_perm_denied);
        mBtnStart.setEnabled(false);
        mBtnSwitch.setEnabled(false);
        mBtnRecord.setEnabled(false);
        return;
      }
    }
    maybeStartPreview();
  }

  private void maybeStartPreview() {
    if (!mUiResumed || mReady || mCamera == null || mPreview == null
        || !mPreview.getHolder().getSurface().isValid()
        || checkSelfPermission(Manifest.permission.CAMERA) != PackageManager.PERMISSION_GRANTED
        || checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) return;
    prepareAndPreview();
  }

  private void prepareAndPreview() {
    // rotation 90: portrait phone capture; RootEncoder swaps the encode
    // dimensions for 90/270 internally (StreamBase.prepareVideo).
    boolean ok;
    try {
      // Camera1Base 2.7.2 order (verified from bytecode): prepareVideo(
      // width, height, fps, bitrate, iFrameInterval, rotation, profile, level).
      // rotation 90: portrait phone capture.
      ok = mCamera.prepareVideo(mPlan.width, mPlan.height,
          mPlan.fps, mPlan.videoBitrate, mPlan.keyint, 90, -1, -1);
      // prepareAudio(bitrate, sampleRate, isStereo).
      ok = mCamera.prepareAudio(mPlan.audioBitrate, AUDIO_SAMPLE_RATE, true) && ok;
    } catch (Exception e) {
      setStatus(R.string.stream_prepare_failed);
      return;
    }
    if (!ok) {
      setStatus(R.string.stream_prepare_failed);
      return;
    }
    try {
      mCamera.startPreview();
      mReady = true;
      setStatus(R.string.stream_ready);
    } catch (Exception unavailableSurface) {
      mReady = false;
      setStatus(R.string.stream_camera_error);
    }
  }

  private void onStartStopClicked() {
    if (!mReady) return;
    if (mCamera.isStreaming()) {
      stopStreamAndRecord();
      return;
    }
    // rtmp(s)://host/app + "/" + key is the provider convention. The full
    // endpoint contains the key; it must never be logged (see class comment).
    if (!cell411.compat.LocalNetworkAccess.ensure(this, mDest.ingestUrl)) return;
    String base = mDest.ingestUrl.trim();
    while (base.endsWith("/")) base = base.substring(0, base.length() - 1);
    String endpoint = base + "/" + mDest.streamKey.trim();
    if (mDest.username != null && !mDest.username.isEmpty()) {
      mCamera.getStreamClient().setAuthorization(mDest.username,
          mDest.password == null ? "" : mDest.password);
    }
    if (mDest.saveLocalCopy) {
      File dir = new File(getExternalFilesDir(Environment.DIRECTORY_MOVIES), "cell411");
      //noinspection ResultOfMethodCallIgnored
      dir.mkdirs();
      mRecordFile = new File(dir, "stream-" + System.currentTimeMillis() + ".mp4");
      try {
        mCamera.startStreamAndRecord(endpoint,
            mRecordFile.getAbsolutePath(), mRecordListener);
        mBtnRecord.setText(R.string.stream_stop_record);
      } catch (Exception e) {
        setStatus(R.string.stream_record_failed);
        return;
      }
    } else {
      mCamera.startStream(endpoint);
    }
    mBtnStart.setText(R.string.stream_stop);
  }

  private void onRecordClicked() {
    if (!mReady) return;
    try {
      if (mCamera.isRecording()) {
        mCamera.stopRecord();
        mBtnRecord.setText(R.string.stream_start_record);
      } else {
        File dir = new File(getExternalFilesDir(Environment.DIRECTORY_MOVIES), "cell411");
        //noinspection ResultOfMethodCallIgnored
        dir.mkdirs();
        mRecordFile = new File(dir, "stream-" + System.currentTimeMillis() + ".mp4");
        mCamera.startRecord(mRecordFile.getAbsolutePath(), mRecordListener);
        mBtnRecord.setText(R.string.stream_stop_record);
      }
    } catch (Exception e) {
      setStatus(R.string.stream_record_failed);
    }
  }

  private void stopStreamAndRecord() {
    try {
      if (mCamera.isStreaming()) mCamera.stopStream();
      if (mCamera.isRecording()) mCamera.stopRecord();
    } catch (Exception ignored) {
    }
    mBtnStart.setText(R.string.stream_start);
    mBtnRecord.setText(R.string.stream_start_record);
    setStatus(R.string.stream_disconnected);
  }

  /** Resolve encoder settings from the provider's recommended profile. */
  private Plan resolvePlan() {
    Plan plan = new Plan();
    try {
      StreamServices services = StreamServices.parse(readAsset());
      StreamService service = services.find(mDest.providerName);
      EncoderProfile profile = service == null ? null : service.recommended;
      if (profile == null) return plan;
      String res = null;
      Integer matrixBitrate = null;
      if (profile.bitrateMatrix != null && !profile.bitrateMatrix.isEmpty()) {
        BitrateCap pick = null;
        for (BitrateCap cap : profile.bitrateMatrix) {
          if (cap.res != null && "1280x720".equalsIgnoreCase(cap.res.trim())) {
            pick = cap;
            break;
          }
        }
        if (pick == null) pick = profile.bitrateMatrix.get(0);
        res = pick.res;
        if (pick.fps != null && pick.fps > 0) plan.fps = pick.fps;
        if (pick.maxBitrateKbps != null && pick.maxBitrateKbps > 0) {
          matrixBitrate = pick.maxBitrateKbps * 1000;
        }
      } else if (profile.supportedResolutions != null
          && !profile.supportedResolutions.isEmpty()) {
        res = profile.supportedResolutions.get(0);
      }
      if (res != null) {
        String[] parts = res.toLowerCase().split("x");
        if (parts.length == 2) {
          plan.width = Integer.parseInt(parts[0].trim());
          plan.height = Integer.parseInt(parts[1].trim());
        }
      }
      if (profile.maxFps != null && profile.maxFps > 0) {
        plan.fps = Math.min(plan.fps, profile.maxFps);
      }
      if (matrixBitrate != null) plan.videoBitrate = matrixBitrate;
      if (profile.maxVideoBitrateKbps != null && profile.maxVideoBitrateKbps > 0) {
        plan.videoBitrate = Math.min(plan.videoBitrate,
            profile.maxVideoBitrateKbps * 1000);
      }
      if (profile.maxAudioBitrateKbps != null && profile.maxAudioBitrateKbps > 0) {
        plan.audioBitrate = Math.min(plan.audioBitrate,
            profile.maxAudioBitrateKbps * 1000);
      }
      if (profile.keyint != null && profile.keyint > 0) plan.keyint = profile.keyint;
    } catch (Exception ignored) {
      // Custom or unparsable profile: keep the defaults.
    }
    return plan;
  }

  private String readAsset() throws Exception {
    try (InputStream in = getAssets().open(ASSET_NAME)) {
      ByteArrayOutputStream out = new ByteArrayOutputStream();
      byte[] buf = new byte[8192];
      int n;
      while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
      return new String(out.toByteArray(), StandardCharsets.UTF_8);
    }
  }

  /**
   * Optional alert-context share: post the user's public watch link into the
   * alert's chat room once, while the alert chat window is still open. The
   * watch URL is a viewing link the user chose to share; stream keys and
   * provider credentials never leave the device. Best-effort and silent: a
   * failed share must never interrupt streaming.
   */
  private void postWatchLink() {
    if (mWatchLinkPosted || mDest == null) return;
    String watchUrl = mDest.watchUrl == null ? "" : mDest.watchUrl.trim();
    if (watchUrl.isEmpty()) return;
    try {
      XAlert alert = ParseObject.createWithoutData(XAlert.class, mAlertObjectId);
      alert.fetchIfNeeded();
      if (alert.getCreatedAt() == null || System.currentTimeMillis() >=
          alert.getCreatedAt().getTime() + TIME_TO_LIVE_FOR_CHAT_ON_ALERTS) {
        return;
      }
      HashMap<String, Object> params = new HashMap<>();
      params.put("entityClass", alert.getClassName());
      params.put("entityId", alert.getObjectId());
      HashMap<String, Object> result = ParseCloud.run("ensureChatRoom", params);
      Object roomId = result.get("roomId");
      if (!(roomId instanceof String) || ((String) roomId).isEmpty()) return;
      XChatMsg msg = new XChatMsg();
      msg.setOwner(XUser.reqCurrentUser());
      msg.setChatRoom(ParseObject.createWithoutData(XChatRoom.class,
        (String) roomId));
      msg.setText("Live now: " + watchUrl);
      msg.save();
      mWatchLinkPosted = true;
    } catch (Exception e) {
      // Silent by design; never log the URL here.
    }
  }

  /** Strip the key and any endpoint from library-supplied error text. */
  private String redact(String text) {
    if (text == null) return "";
    String out = text;
    if (mDest != null && mDest.streamKey != null && !mDest.streamKey.isEmpty()) {
      out = out.replace(mDest.streamKey, "***");
    }
    return out.replaceAll("(?i)rtmps?://\\S+", "[endpoint]");
  }

  private void setStatus(int resId) {
    runOnUiThread(() -> mStatus.setText(resId));
  }

  private void setStatus(String text) {
    runOnUiThread(() -> mStatus.setText(text));
  }

  // ConnectChecker: called on network threads; never print the endpoint.
  @Override
  public void onConnectionStarted(String endpoint) {
    setStatus(R.string.stream_connecting);
  }

  @Override
  public void onConnectionSuccess() {
    setStatus(R.string.stream_live);
    if (mAlertObjectId != null && !mWatchLinkPosted) {
      ThreadUtil.onExec(this::postWatchLink);
    }
  }

  @Override
  public void onConnectionFailed(String reason) {
    setStatus(getString(R.string.stream_conn_failed) + ": " + redact(reason));
  }

  @Override
  public void onDisconnect() {
    runOnUiThread(() -> {
      mBtnStart.setText(R.string.stream_start);
      mStatus.setText(R.string.stream_disconnected);
    });
  }

  @Override
  public void onAuthError() {
    setStatus(R.string.stream_auth_error);
  }

  @Override
  public void onAuthSuccess() {
    // No-op: onConnectionSuccess reports the live state.
  }

  private void stopCapture() {
    if (mCamera != null && mReady) {
      try {
        stopStreamAndRecord();
        mCamera.stopPreview();
      } finally { mReady = false; }
    }
  }

  @Override
  protected void onStop() {
    // No camera/microphone foreground service: hidden UI must release capture.
    mUiResumed = false;
    stopCapture();
    super.onStop();
  }

  @Override
  protected void onResume() {
    super.onResume();
    mUiResumed = true;
    // Surface creation can follow onResume; its callback retries preview only.
    maybeStartPreview();
  }

  @Override
  protected void onDestroy() {
    super.onDestroy();
    if (mCamera != null) {
      try {
        if (mCamera.isStreaming()) mCamera.stopStream();
        if (mCamera.isRecording()) mCamera.stopRecord();
        mCamera.stopPreview();
      } catch (Exception ignored) {
      }
      mCamera = null;
    }
  }
}
