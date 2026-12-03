package cell411.compat;
import static org.junit.Assert.*;
import org.junit.Test;
public class LocalNetworkAccessTest {
  @Test public void privateAndLinkLocalEndpointsNeedConsent() {
    for (String host : new String[]{"10.1.2.3", "192.168.1.10", "172.16.0.1", "172.31.255.254", "100.64.1.2", "169.254.1.2", "server.local", "[fd12::1]", "[fe80::1]"})
      assertTrue(host, LocalNetworkAccess.isPrivateEndpoint("rtmps://" + host + "/live"));
  }
  @Test public void publicLoopbackAndInvalidEndpointsDoNotPrompt() {
    for (String host : new String[]{"app.cell411.org", "8.8.8.8", "172.32.0.1", "100.128.0.1", "127.0.0.1", "localhost", "[::1]", "[2001:4860::8888]", "999.1.2.3"})
      assertFalse(host, LocalNetworkAccess.isPrivateEndpoint("https://" + host + "/parse/"));
    assertFalse(LocalNetworkAccess.isPrivateEndpoint("bad url"));
  }
}
