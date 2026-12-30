package com.sachshaus.beacon;

import java.util.Arrays;
import java.util.HashSet;
import java.util.Locale;
import java.util.Set;

/**
 * Methods the native calendar HTTP plugin will send. CalDAV needs PROPFIND
 * and REPORT, which Android HttpURLConnection rejects.
 */
final class DirectHttpMethods {
    private static final Set<String> ALLOWED = new HashSet<>(Arrays.asList(
        "GET", "POST", "PUT", "DELETE", "HEAD", "PATCH", "PROPFIND", "REPORT"
    ));

    private DirectHttpMethods() {}

    static String normalize(String method) {
        if (method == null) return "GET";
        return method.trim().toUpperCase(Locale.US);
    }

    static boolean isAllowed(String method) {
        return ALLOWED.contains(normalize(method));
    }

    static boolean hasBody(String method) {
        String normalized = normalize(method);
        return normalized.equals("POST")
            || normalized.equals("PUT")
            || normalized.equals("PATCH")
            || normalized.equals("PROPFIND")
            || normalized.equals("REPORT");
    }
}
