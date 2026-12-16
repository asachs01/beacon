package com.sachshaus.beacon;

import org.junit.Test;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;

/**
 * A 1.67 install can still be showing the paired page, with the remote-UI
 * preference stuck on. Startup and resume use {@link RemoteShellPolicy#shouldReturnToBundled}
 * and do not wait for JavaScript on that page.
 */
public class RemoteShellRecoveryTest {

    private static final String PAIRED = "https://homeassistant.local:3443";
    private static final String HTTP_PAIRED = "http://homeassistant.local:3000";
    private static final String BUNDLED = "https://localhost";

    @Test
    public void coldStartAndResumeLeaveTheBundledPageAlone() {
        assertFalse(RemoteShellPolicy.REMOTE_UI_ENABLED);
        assertFalse(RemoteShellPolicy.shouldReturnToBundled(
            "https://localhost/index.html",
            PAIRED,
            BUNDLED,
            false
        ));
        assertFalse(RemoteShellPolicy.shouldReturnToBundled(
            "https://localhost/",
            PAIRED,
            "https://localhost/index.html",
            false
        ));
        assertFalse(RemoteShellPolicy.shouldReturnToBundled(null, PAIRED, BUNDLED, false));
        assertFalse(RemoteShellPolicy.shouldReturnToBundled("about:blank", PAIRED, BUNDLED, false));
    }

    @Test
    public void pairedPageReturnsToTheBundledUiWithoutTheBridge() {
        assertTrue(RemoteShellPolicy.shouldReturnToBundled(
            "https://homeassistant.local:3443/?display=ada",
            PAIRED,
            BUNDLED,
            false
        ));
        assertTrue(RemoteShellPolicy.shouldReturnToBundled(
            "http://homeassistant.local:3000/index.html",
            HTTP_PAIRED,
            BUNDLED,
            false
        ));
        assertFalse(RemoteShellPolicy.shouldReturnToBundled(
            "https://github.com/asachs01/beacon",
            PAIRED,
            BUNDLED,
            false
        ));
        assertFalse(RemoteShellPolicy.shouldReturnToBundled(
            "https://homeassistant.local:3443/",
            null,
            BUNDLED,
            false
        ));
    }

    @Test
    public void enabledRemoteUiStaysOnThePairedPage() {
        assertFalse(RemoteShellPolicy.shouldReturnToBundled(
            "https://homeassistant.local:3443/?display=ada",
            PAIRED,
            BUNDLED,
            true
        ));
    }

    @Test
    public void stuckPreferenceIsStoredOffUntilRemoteUiIsEnabled() {
        assertEquals("off", RemoteShellPolicy.storedRemoteUiPreference(false));
        assertEquals("off", RemoteShellPolicy.storedRemoteUiPreference(RemoteShellPolicy.REMOTE_UI_ENABLED));
        assertNull(RemoteShellPolicy.storedRemoteUiPreference(true));
    }
}
