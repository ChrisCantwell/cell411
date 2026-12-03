package cell411.model;

import org.junit.Test;
import static org.junit.Assert.*;

public class AlertHeadlineTest {
  @Test public void trimsAndAcceptsBoundary() {
    assertEquals("Road blocked", AlertHeadline.require("  Road blocked  "));
    assertEquals(80, AlertHeadline.require(repeat("a",80)).length());
  }
  @Test public void countsUtf16NotCodePoints() {
    assertEquals(80, AlertHeadline.require(repeat("\ud83d\udea8",40)).length());
    rejects(repeat("\ud83d\udea8",41));
  }
  @Test public void requiresNonblankShortSingleLine() {
    rejects(null); rejects(""); rejects("   "); rejects(repeat("a",81));
    rejects("a\nb"); rejects("a\rb"); rejects("a\tb"); rejects("a\u0000b");
    rejects("a\u0085b"); rejects("a\u2028b"); rejects("a\u2029b");
  }
  private static String repeat(String s,int n) {
    StringBuilder result=new StringBuilder(); for(int i=0;i<n;i++) result.append(s); return result.toString();
  }
  private static void rejects(String s) {
    try { AlertHeadline.require(s); fail("Invalid headline accepted"); }
    catch (IllegalArgumentException expected) { }
  }
}
