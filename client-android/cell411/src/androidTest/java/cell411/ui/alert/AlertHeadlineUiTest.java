package cell411.ui.alert;

import android.content.Context;
import android.view.LayoutInflater;
import android.view.View;
import android.widget.EditText;
import android.widget.TextView;
import androidx.test.core.app.ApplicationProvider;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import cell411.enums.ProblemType;
import cell411.model.XAlert;
import com.safearx.cell411.R;
import org.junit.Test;
import org.junit.runner.RunWith;
import static org.junit.Assert.*;

/** Synthetic model/layout regressions only: never send alerts or chat messages. */
@RunWith(AndroidJUnit4.class)
public class AlertHeadlineUiTest {
  @org.junit.Before public void initializeParse() throws Exception {
    if (!com.parse.Parse.isInitialized()) cell411.ui.base.BaseApp.req().initParse();
  }
  @Test public void headlineIsSeparateFromNoteAndLegacyNeverUsesNoteAsTitle() {
    XAlert alert = new XAlert();
    alert.setProblemType(ProblemType.General);
    alert.put("note", "A long private explanation that must not become the title");
    assertEquals("General alert", alert.getDisplayTitle());
    assertFalse(alert.getEntityName().contains("private explanation"));
    alert.setHeadline("  Road blocked  ");
    assertEquals("Road blocked", alert.getString("headline"));
    assertEquals("Road blocked", alert.getDisplayTitle());
    assertTrue(alert.getEntityName().startsWith("Road blocked · General"));
    try { alert.setHeadline(null); fail("New headline cannot be blank"); }
    catch (IllegalArgumentException expected) { /* Legacy absence is read-only fallback. */ }
  }
  @Test public void detailExposesLabelledChatAndComposerHasSeparateHeadline() {
    Context context = new androidx.appcompat.view.ContextThemeWrapper(ApplicationProvider.getApplicationContext(), R.style.Theme_Cell411);
    View detail = LayoutInflater.from(context).inflate(R.layout.fragment_alert_detail,null,false);
    TextView chat = detail.findViewById(R.id.alert_open_chat);
    assertEquals("Chat",chat.getText().toString());
    assertEquals(View.VISIBLE,chat.getVisibility());
    assertNotNull(detail.findViewById(R.id.alert_detail_headline));
    View composer = LayoutInflater.from(context).inflate(R.layout.fragment_alert_issuing,null,false);
    EditText headline = composer.findViewById(R.id.et_alert_headline);
    assertNotNull(headline);
    assertFalse(headline.isSaveEnabled());
    assertNotNull(composer.findViewById(R.id.et_additional_note));
  }
}
