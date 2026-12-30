package com.sachshaus.beacon;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.Iterator;
import java.util.concurrent.TimeUnit;
import okhttp3.MediaType;
import okhttp3.OkHttpClient;
import okhttp3.Request;
import okhttp3.RequestBody;
import okhttp3.Response;
import okhttp3.ResponseBody;

/**
 * Native HTTPS for calendar providers. OkHttp accepts PROPFIND and REPORT;
 * Android HttpURLConnection, which CapacitorHttp uses, rejects those methods.
 * Redirects are not followed, so Authorization is never replayed onto a
 * Location the allowlist has not accepted.
 */
@CapacitorPlugin(name = "DirectHttp")
public class DirectHttpPlugin extends Plugin {

    private static final MediaType OCTET = MediaType.parse("application/octet-stream");

    private final OkHttpClient client = new OkHttpClient.Builder()
        .followRedirects(false)
        .followSslRedirects(false)
        .connectTimeout(30, TimeUnit.SECONDS)
        .readTimeout(30, TimeUnit.SECONDS)
        .build();

    @PluginMethod
    public void request(PluginCall call) {
        final String url = call.getString("url");
        final String method = DirectHttpMethods.normalize(call.getString("method", "GET"));
        final String body = call.getString("data");
        final JSObject headers = call.getObject("headers", new JSObject());
        if (url == null || url.isEmpty()) {
            call.reject("url_required");
            return;
        }
        if (!url.startsWith("https://")) {
            call.reject("https_required");
            return;
        }
        if (!DirectHttpMethods.isAllowed(method)) {
            call.reject("method_not_allowed");
            return;
        }

        getBridge().execute(() -> {
            try {
                Request.Builder builder = new Request.Builder().url(url);
                Iterator<String> keys = headers.keys();
                while (keys.hasNext()) {
                    String key = keys.next();
                    String value = headers.getString(key);
                    if (value != null) builder.header(key, value);
                }
                RequestBody requestBody = null;
                if (DirectHttpMethods.hasBody(method)) {
                    byte[] bytes = (body == null ? "" : body).getBytes(java.nio.charset.StandardCharsets.UTF_8);
                    requestBody = RequestBody.create(bytes, OCTET);
                }
                builder.method(method, requestBody);
                try (Response response = client.newCall(builder.build()).execute()) {
                    JSObject headerOut = new JSObject();
                    for (String name : response.headers().names()) {
                        headerOut.put(name, response.header(name));
                    }
                    ResponseBody responseBody = response.body();
                    byte[] bytes = responseBody != null ? responseBody.bytes() : new byte[0];
                    String responseType = call.getString("responseType", "text");
                    String data;
                    if ("base64".equals(responseType)) {
                        data = android.util.Base64.encodeToString(bytes, android.util.Base64.NO_WRAP);
                    } else {
                        data = new String(bytes, java.nio.charset.StandardCharsets.UTF_8);
                    }
                    JSObject result = new JSObject();
                    result.put("status", response.code());
                    result.put("headers", headerOut);
                    result.put("data", data);
                    result.put("url", response.request().url().toString());
                    call.resolve(result);
                }
            } catch (Exception error) {
                call.reject("direct_http_failed");
            }
        });
    }
}
