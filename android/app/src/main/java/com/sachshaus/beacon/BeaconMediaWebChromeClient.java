package com.sachshaus.beacon;

import android.app.Activity;
import android.content.pm.PackageManager;
import android.graphics.Bitmap;
import android.net.Uri;
import android.util.Log;
import android.webkit.PermissionRequest;
import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.contract.ActivityResultContracts;
import androidx.core.content.ContextCompat;
import com.getcapacitor.Bridge;
import com.getcapacitor.BridgeWebChromeClient;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;

/**
 * Grants WebView {@code getUserMedia} only for this app's origin, and only for
 * camera and microphone.
 *
 * <p>Capacitor's {@link BridgeWebChromeClient} grants every requested resource
 * when camera or mic is allowed, and grants non-media resources with no
 * permission check. This subclass replaces that method. Dialogs, file
 * choosing, and geolocation stay on the parent client.
 *
 * <p>Android runtime permission dialogs are raised here, when the page calls
 * {@code getUserMedia}, not when the activity starts.
 */
public class BeaconMediaWebChromeClient extends BridgeWebChromeClient {

    private static final String TAG = "BeaconMedia";

    private final Bridge bridge;
    private final ActivityResultLauncher<String[]> permissionLauncher;
    private PermissionRequest pendingRequest;

    public BeaconMediaWebChromeClient(Bridge bridge) {
        super(bridge);
        this.bridge = bridge;
        this.permissionLauncher = bridge.registerForActivityResult(
            new ActivityResultContracts.RequestMultiplePermissions(),
            this::onRuntimePermissionsResult
        );
    }

    /**
     * Android 9 WebView paints a giant default play-button poster on a
     * {@code <video>} until the first frame. A 1×1 transparent bitmap keeps
     * audio-only and connecting calls from flashing that graphic.
     */
    @Override
    public Bitmap getDefaultVideoPoster() {
        return Bitmap.createBitmap(1, 1, Bitmap.Config.ARGB_8888);
    }

    @Override
    public void onPermissionRequest(PermissionRequest request) {
        if (request == null) {
            return;
        }
        String requestOrigin = originString(request.getOrigin());
        if (!MediaPermissionPolicy.isTrustedPageOrigin(
            bridge.getLocalUrl(),
            RemoteShellState.getPairedOrigin(),
            requestOrigin
        )) {
            Log.i(TAG, "Denied WebView media permission for a non-app origin");
            denyQuietly(request);
            return;
        }

        List<String> grantable = MediaPermissionPolicy.grantableResources(request.getResources());
        if (grantable.isEmpty()) {
            Log.i(TAG, "Denied WebView permission request without camera or microphone");
            denyQuietly(request);
            return;
        }

        if (bridge.getActivity() == null || bridge.getActivity().isFinishing()) {
            denyQuietly(request);
            return;
        }

        List<String> required = MediaPermissionPolicy.androidPermissionsFor(grantable);
        List<String> missing = missingPermissions(required);
        if (missing.isEmpty()) {
            grantQuietly(request, grantable);
            return;
        }

        // One Android dialog at a time. A second getUserMedia while the first
        // dialog is up is denied; the page can retry after the first settles.
        if (pendingRequest != null) {
            denyQuietly(request);
            return;
        }

        pendingRequest = request;
        try {
            permissionLauncher.launch(missing.toArray(new String[0]));
        } catch (RuntimeException ex) {
            pendingRequest = null;
            Log.w(TAG, "Unable to request Android media permissions", ex);
            denyQuietly(request);
        }
    }

    @Override
    public void onPermissionRequestCanceled(PermissionRequest request) {
        if (request != null && request == pendingRequest) {
            pendingRequest = null;
        }
        super.onPermissionRequestCanceled(request);
    }

    private void onRuntimePermissionsResult(Map<String, Boolean> grantResults) {
        PermissionRequest request = pendingRequest;
        pendingRequest = null;
        if (request == null) {
            return;
        }
        Activity activity = bridge.getActivity();
        if (activity == null || activity.isFinishing() || activity.isDestroyed()) {
            denyQuietly(request);
            return;
        }

        List<String> grantable = MediaPermissionPolicy.grantableResources(request.getResources());
        List<String> required = MediaPermissionPolicy.androidPermissionsFor(grantable);
        if (grantable.isEmpty() || !allGranted(required, grantResults)) {
            denyQuietly(request);
            return;
        }
        // Grant only camera and microphone, never the rest of the request.
        grantQuietly(request, grantable);
    }

    private List<String> missingPermissions(List<String> permissions) {
        List<String> missing = new ArrayList<>();
        Activity activity = bridge.getActivity();
        for (String permission : permissions) {
            if (ContextCompat.checkSelfPermission(activity, permission) != PackageManager.PERMISSION_GRANTED) {
                missing.add(permission);
            }
        }
        return missing;
    }

    private boolean allGranted(List<String> permissions, Map<String, Boolean> grantResults) {
        Activity activity = bridge.getActivity();
        for (String permission : permissions) {
            Boolean fromDialog = grantResults == null ? null : grantResults.get(permission);
            if (fromDialog != null && !fromDialog) {
                return false;
            }
            if (ContextCompat.checkSelfPermission(activity, permission) != PackageManager.PERMISSION_GRANTED) {
                return false;
            }
        }
        return true;
    }

    private static String originString(Uri origin) {
        return origin == null ? null : origin.toString();
    }

    private static void grantQuietly(PermissionRequest request, List<String> resources) {
        try {
            request.grant(resources.toArray(new String[0]));
        } catch (RuntimeException ex) {
            Log.w(TAG, "Unable to grant WebView media permission", ex);
            denyQuietly(request);
        }
    }

    private static void denyQuietly(PermissionRequest request) {
        try {
            request.deny();
        } catch (RuntimeException ex) {
            Log.w(TAG, "Unable to deny WebView media permission", ex);
        }
    }
}
