package com.sachshaus.beacon;

import org.junit.Test;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;

public class RemoteShellPolicyTest {

    private static final String HTTP_PAIRED = "http://homeassistant.local:3000";
    private static final String PAIRED = "https://homeassistant.local:3443";

    @Test
    public void allowsTheShellAndThePairedOriginOnly() {
        assertEquals(
            RemoteShellPolicy.Navigation.ALLOW,
            RemoteShellPolicy.navigationDecision("https://localhost/index.html", PAIRED, "https://localhost")
        );
        assertEquals(
            RemoteShellPolicy.Navigation.ALLOW,
            RemoteShellPolicy.navigationDecision("https://homeassistant.local:3443/?display=ada", PAIRED, "https://localhost")
        );
        assertEquals(
            RemoteShellPolicy.Navigation.BLOCK,
            RemoteShellPolicy.navigationDecision("http://homeassistant.local:3000/?display=ada", HTTP_PAIRED, "https://localhost")
        );
        assertEquals(
            RemoteShellPolicy.Navigation.BLOCK,
            RemoteShellPolicy.navigationDecision("http://192.168.1.20:3000/", "http://192.168.1.20:3000", "https://localhost")
        );
        assertEquals(
            RemoteShellPolicy.Navigation.ALLOW,
            RemoteShellPolicy.navigationDecision("capacitor://localhost/", null, "capacitor://localhost")
        );
        assertEquals(
            RemoteShellPolicy.Navigation.BLOCK,
            RemoteShellPolicy.navigationDecision("http://evil.example/", PAIRED, "https://localhost")
        );
        assertEquals(
            RemoteShellPolicy.Navigation.BLOCK,
            RemoteShellPolicy.navigationDecision("http://homeassistant.local:3001/", PAIRED, "https://localhost")
        );
        assertEquals(
            RemoteShellPolicy.Navigation.BLOCK,
            RemoteShellPolicy.navigationDecision("http://user@homeassistant.local:3000/", PAIRED, "https://localhost")
        );
        assertEquals(
            RemoteShellPolicy.Navigation.DEFER,
            RemoteShellPolicy.navigationDecision("https://github.com/asachs01/beacon", PAIRED, "https://localhost")
        );
        assertEquals(
            RemoteShellPolicy.Navigation.BLOCK,
            RemoteShellPolicy.navigationDecision("javascript:alert(1)", PAIRED, "https://localhost")
        );
    }

    @Test
    public void pairedOriginDropsPathQueryAndUserinfo() {
        assertEquals("https://homeassistant.local:3443", RemoteShellPolicy.pairedHttpOrigin(PAIRED + "/ingress?x=1"));
        assertEquals(HTTP_PAIRED, RemoteShellPolicy.pairedHttpOrigin(HTTP_PAIRED + "/"));
        assertEquals("http://192.168.1.20:3000", RemoteShellPolicy.pairedHttpOrigin("http://192.168.1.20:3000"));
        assertNull(RemoteShellPolicy.pairedHttpOrigin("http://user:pw@homeassistant.local:3000"));
        assertNull(RemoteShellPolicy.pairedHttpOrigin("capacitor://localhost"));
        assertNull(RemoteShellPolicy.pairedHttpOrigin("javascript:alert(1)"));
        assertTrue(RemoteShellPolicy.isShellOrigin("beacon://localhost"));
        assertFalse(RemoteShellPolicy.isShellOrigin("beacon://evil.example"));
    }

    @Test
    public void injectsTheBridgeOnceAfterHead() {
        String html = "<html><head><title>Beacon</title></head><body></body></html>";
        String once = RemoteShellPolicy.injectBridgeScript(html, "window.Capacitor={};");
        assertTrue(once.contains("<head><script"));
        assertTrue(once.contains("__beaconBridgeInjected"));
        assertTrue(once.contains("window.Capacitor={}"));
        String escaped = RemoteShellPolicy.injectBridgeScript(html, "var s='</script>';");
        assertFalse(escaped.contains("'</script>'"));
        assertTrue(escaped.contains("<\\/script>"));
    }

    @Test
    public void setsTheShellFlagBeforeTheDeferredAppModule() {
        String html = "<html><head><meta charset=\"utf-8\"></head><body>"
            + "<script type=\"module\" src=\"/assets/index.js\"></script></body></html>";
        String injected = RemoteShellPolicy.injectBridgeScript(html, "window.Capacitor={};");
        int flag = injected.indexOf("window.__beaconAndroidShell=1");
        int bridge = injected.indexOf("window.Capacitor={}");
        int module = injected.toLowerCase().indexOf("type=\"module\"");
        assertTrue(flag >= 0);
        assertTrue(bridge > flag);
        assertTrue(module > flag);
        assertEquals(injected.toLowerCase().indexOf("<head>"), injected.indexOf("<head><script"));
    }
}
