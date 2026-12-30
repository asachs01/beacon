package com.sachshaus.beacon;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.Paths;
import java.util.Arrays;
import java.util.Collections;
import org.junit.Test;

public class MediaPermissionPolicyTest {

    private static final String VIDEO = MediaPermissionPolicy.RESOURCE_VIDEO_CAPTURE;
    private static final String AUDIO = MediaPermissionPolicy.RESOURCE_AUDIO_CAPTURE;
    private static final String PROTECTED = "android.webkit.resource.PROTECTED_MEDIA_ID";

    @Test
    public void matchesTheBundledAppOrigin() {
        assertTrue(MediaPermissionPolicy.isAppOrigin("https://localhost", "https://localhost"));
        assertTrue(MediaPermissionPolicy.isAppOrigin("https://localhost", "https://localhost/"));
        assertTrue(MediaPermissionPolicy.isAppOrigin("https://localhost", "https://localhost:443"));
        assertTrue(MediaPermissionPolicy.isAppOrigin("https://localhost/", "HTTPS://LocalHost"));
    }

    @Test
    public void matchesALiveReloadOriginIncludingPort() {
        assertTrue(
            MediaPermissionPolicy.isAppOrigin("http://192.168.1.20:3000", "http://192.168.1.20:3000")
        );
        assertTrue(
            MediaPermissionPolicy.isAppOrigin("http://[::1]:3000", "http://[::1]:3000/")
        );
    }

    @Test
    public void rejectsOtherOrigins() {
        assertFalse(MediaPermissionPolicy.isAppOrigin("https://localhost", "https://evil.example"));
        assertFalse(MediaPermissionPolicy.isAppOrigin("https://localhost", "https://localhost.evil.com"));
        assertFalse(MediaPermissionPolicy.isAppOrigin("https://localhost", "http://localhost"));
        assertFalse(MediaPermissionPolicy.isAppOrigin("https://localhost", "https://localhost:8443"));
        assertFalse(MediaPermissionPolicy.isAppOrigin("http://192.168.1.20:3000", "http://192.168.1.20"));
        assertFalse(MediaPermissionPolicy.isAppOrigin("https://localhost", null));
        assertFalse(MediaPermissionPolicy.isAppOrigin(null, "https://localhost"));
        assertFalse(MediaPermissionPolicy.isAppOrigin("https://localhost", ""));
        assertFalse(MediaPermissionPolicy.isAppOrigin("https://localhost", "not a uri"));
        assertFalse(MediaPermissionPolicy.isAppOrigin("https://localhost", "javascript:alert(1)"));
    }

    @Test
    public void grantsMediaToTheBundledShellOrThePairedOrigin() {
        assertTrue(MediaPermissionPolicy.isTrustedPageOrigin(
            "https://localhost",
            "http://homeassistant.local:3000",
            "https://localhost"
        ));
        assertTrue(MediaPermissionPolicy.isTrustedPageOrigin(
            "https://localhost",
            "http://homeassistant.local:3000",
            "http://homeassistant.local:3000/"
        ));
        assertFalse(MediaPermissionPolicy.isTrustedPageOrigin(
            "https://localhost",
            "http://homeassistant.local:3000",
            "http://evil.example"
        ));
        assertFalse(MediaPermissionPolicy.isTrustedPageOrigin(
            "https://localhost",
            "http://homeassistant.local:3000",
            "https://homeassistant.local:3000"
        ));
        assertFalse(MediaPermissionPolicy.isTrustedPageOrigin(
            "https://localhost",
            null,
            "http://homeassistant.local:3000"
        ));
    }

    @Test
    public void grantsOnlyCameraAndMicrophoneResources() {
        assertEquals(Collections.singletonList(VIDEO), MediaPermissionPolicy.grantableResources(new String[] { VIDEO }));
        assertEquals(Collections.singletonList(AUDIO), MediaPermissionPolicy.grantableResources(new String[] { AUDIO }));
        assertEquals(
            Arrays.asList(AUDIO, VIDEO),
            MediaPermissionPolicy.grantableResources(new String[] { AUDIO, VIDEO, AUDIO, PROTECTED })
        );
        assertEquals(
            Collections.singletonList(VIDEO),
            MediaPermissionPolicy.grantableResources(new String[] { PROTECTED, VIDEO, "android.webkit.resource.MIDI_SYSEX" })
        );
        assertTrue(MediaPermissionPolicy.grantableResources(new String[] { PROTECTED }).isEmpty());
        assertTrue(MediaPermissionPolicy.grantableResources(new String[] {}).isEmpty());
        assertTrue(MediaPermissionPolicy.grantableResources(null).isEmpty());
        assertTrue(MediaPermissionPolicy.grantableResources(new String[] { null, PROTECTED }).isEmpty());
    }

    @Test
    public void mapsResourcesToAndroidPermissions() {
        assertEquals(
            Collections.singletonList(MediaPermissionPolicy.PERMISSION_CAMERA),
            MediaPermissionPolicy.androidPermissionsFor(Collections.singletonList(VIDEO))
        );
        assertEquals(
            Arrays.asList(
                MediaPermissionPolicy.PERMISSION_RECORD_AUDIO,
                MediaPermissionPolicy.PERMISSION_MODIFY_AUDIO_SETTINGS
            ),
            MediaPermissionPolicy.androidPermissionsFor(Collections.singletonList(AUDIO))
        );
        assertEquals(
            Arrays.asList(
                MediaPermissionPolicy.PERMISSION_CAMERA,
                MediaPermissionPolicy.PERMISSION_RECORD_AUDIO,
                MediaPermissionPolicy.PERMISSION_MODIFY_AUDIO_SETTINGS
            ),
            MediaPermissionPolicy.androidPermissionsFor(Arrays.asList(VIDEO, AUDIO))
        );
        assertTrue(MediaPermissionPolicy.androidPermissionsFor(Collections.<String>emptyList()).isEmpty());
        assertTrue(MediaPermissionPolicy.androidPermissionsFor(null).isEmpty());
        assertTrue(
            MediaPermissionPolicy.androidPermissionsFor(Collections.singletonList(PROTECTED)).isEmpty()
        );
    }

    @Test
    public void manifestDeclaresOptionalCameraAndMicrophone() throws Exception {
        Path manifest = Paths.get("src/main/AndroidManifest.xml");
        assertTrue(
            "AndroidManifest.xml not found from " + Paths.get("").toAbsolutePath(),
            Files.isRegularFile(manifest)
        );
        String xml = new String(Files.readAllBytes(manifest), StandardCharsets.UTF_8);
        assertTrue(xml.contains("<uses-permission android:name=\"android.permission.CAMERA\" />"));
        assertTrue(xml.contains("<uses-permission android:name=\"android.permission.RECORD_AUDIO\" />"));
        assertTrue(xml.contains("<uses-permission android:name=\"android.permission.MODIFY_AUDIO_SETTINGS\" />"));
        assertTrue(xml.contains("<uses-permission android:name=\"android.permission.INTERNET\" />"));
        assertTrue(xml.contains("<uses-permission android:name=\"android.permission.READ_CALENDAR\" />"));
        assertTrue(xml.contains("<uses-permission android:name=\"android.permission.WRITE_CALENDAR\" />"));
        assertFeatureOptional(xml, "android.hardware.camera");
        assertFeatureOptional(xml, "android.hardware.camera.autofocus");
        assertFeatureOptional(xml, "android.hardware.microphone");
        assertTrue(xml.contains("android:usesCleartextTraffic=\"true\""));
    }

    private static void assertFeatureOptional(String xml, String feature) {
        String marker = "android:name=\"" + feature + "\"";
        int name = xml.indexOf(marker);
        assertTrue("missing uses-feature " + feature, name >= 0);
        int tagStart = xml.lastIndexOf("<uses-feature", name);
        int tagEnd = xml.indexOf("/>", name);
        assertTrue(tagStart >= 0 && tagEnd > tagStart);
        String tag = xml.substring(tagStart, tagEnd);
        assertTrue(tag + " must be optional", tag.contains("android:required=\"false\""));
        assertFalse(tag.contains("android:required=\"true\""));
    }
}
