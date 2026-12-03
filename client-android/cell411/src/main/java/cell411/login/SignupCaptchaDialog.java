package cell411.login;

import android.content.Context;
import android.webkit.JavascriptInterface;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;

import com.safearx.cell411.R;

import javax.annotation.Nonnull;
import javax.annotation.Nullable;

import androidx.appcompat.app.AlertDialog;

import cell411.utils.concurrent.ThreadUtil;

/**
 * Cancellable dialog hosting the sign-up human check (captcha) page.
 * Configures the WebView defensively (JavaScript on, no file/content
 * access, allow-listed URL only), exposes the JavascriptInterface
 * named {@link SignupCaptchaBridge#BRIDGE_NAME}, and reports the result
 * once through {@link Callback}.
 */
public class SignupCaptchaDialog
{
  /** Delivered once, on the main thread. */
  public interface Callback
  {
    /** Valid token received; the sign-up may proceed. */
    void onCaptchaToken(@Nonnull String token);

    /** Expired, rejected payload, or cancelled; sign-up must abort. */
    void onCaptchaAborted();
  }

  @Nonnull
  private final SignupCaptchaBridge mBridge;
  @Nonnull
  private final Callback mCallback;
  @Nonnull
  private final AlertDialog mDialog;
  private WebView mWebView;
  private boolean mFinished;

  private SignupCaptchaDialog(@Nonnull Context context,
                              @Nonnull SignupCaptchaBridge bridge,
                              @Nonnull Callback callback)
  {
    mBridge = bridge;
    mCallback = callback;

    WebView webView = new WebView(context);
    mWebView = webView;
    // Tall enough for Google's image challenge (~580 CSS px) so the grid and
    // its Verify button are fully reachable inside the dialog.
    int challengeHeight = Math.round(600 * context.getResources().getDisplayMetrics().density);
    FrameLayout wrapper = new FrameLayout(context);
    wrapper.addView(webView, new FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, challengeHeight));
    WebSettings settings = webView.getSettings();
    settings.setJavaScriptEnabled(true);
    settings.setAllowFileAccess(false);
    settings.setAllowContentAccess(false);
    webView.setWebViewClient(new WebViewClient()
    {
      @Override
      public boolean shouldOverrideUrlLoading(WebView view, String url)
      {
        // Only the captcha page may load; reject anything else silently.
        return !SignupCaptchaBridge.isAllowedUrl(url);
      }
    });
    webView.addJavascriptInterface(new JsCallbacks(),
      SignupCaptchaBridge.BRIDGE_NAME);
    webView.loadUrl(SignupCaptchaBridge.CAPTCHA_URL);

    AlertDialog.Builder builder = new AlertDialog.Builder(context);
    builder.setTitle("Human check");
    builder.setView(wrapper);
    builder.setCancelable(true);
    builder.setNegativeButton(R.string.cancel,
      (dialog, which) -> dialog.cancel());
    builder.setOnCancelListener(dialog -> onAborted());
    mDialog = builder.create();
    mDialog.setCanceledOnTouchOutside(false);
    mDialog.setOnDismissListener(dialog -> cleanupWebView());
    mDialog.show();
  }

  /**
   * Shows the dialog wired to a fresh PENDING bridge.
   *
   * @return the bridge, so the caller can check the final state and
   *         reset (clearing the token) when the flow ends.
   */
  @Nonnull
  public static SignupCaptchaBridge show(@Nonnull Context context,
                                         @Nonnull Callback callback)
  {
    SignupCaptchaBridge bridge = new SignupCaptchaBridge();
    bridge.markPending();
    new SignupCaptchaDialog(context, bridge, callback);
    return bridge;
  }

  private class JsCallbacks
  {
    @JavascriptInterface
    public void onToken(@Nullable String token)
    {
      ThreadUtil.onMain(() -> {
        mBridge.onToken(token);
        handleState();
      });
    }

    @JavascriptInterface
    public void onExpired()
    {
      ThreadUtil.onMain(() -> {
        mBridge.onExpired();
        handleState();
      });
    }

    @JavascriptInterface
    public void onError()
    {
      ThreadUtil.onMain(() -> {
        mBridge.onError();
        handleState();
      });
    }
  }

  private void handleState()
  {
    if (mFinished) {
      return;
    }
    switch (mBridge.state()) {
      case READY:
        onReady();
        break;
      case EXPIRED:
        onAborted();
        break;
      default:
        break;
    }
  }

  private void onReady()
  {
    mFinished = true;
    String token = mBridge.token();
    mDialog.dismiss();
    if (token != null) {
      mCallback.onCaptchaToken(token);
    } else {
      mBridge.reset();
      mCallback.onCaptchaAborted();
    }
  }

  private void onAborted()
  {
    if (mFinished) {
      return;
    }
    mFinished = true;
    mBridge.reset();
    mDialog.dismiss();
    mCallback.onCaptchaAborted();
  }

  private void cleanupWebView()
  {
    WebView webView = mWebView;
    if (webView != null) {
      mWebView = null;
      webView.stopLoading();
      webView.removeJavascriptInterface(SignupCaptchaBridge.BRIDGE_NAME);
      webView.destroy();
    }
  }
}
