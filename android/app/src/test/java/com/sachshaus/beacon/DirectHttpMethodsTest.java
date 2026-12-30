package com.sachshaus.beacon;

import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import org.junit.Test;

public class DirectHttpMethodsTest {
    @Test
    public void allowsCalDavMethodsAndRejectsTrace() {
        assertTrue(DirectHttpMethods.isAllowed("PROPFIND"));
        assertTrue(DirectHttpMethods.isAllowed("report"));
        assertTrue(DirectHttpMethods.isAllowed("PUT"));
        assertFalse(DirectHttpMethods.isAllowed("TRACE"));
        assertFalse(DirectHttpMethods.isAllowed("CONNECT"));
    }

    @Test
    public void sendsABodyForPropfindAndReport() {
        assertTrue(DirectHttpMethods.hasBody("PROPFIND"));
        assertTrue(DirectHttpMethods.hasBody("REPORT"));
        assertFalse(DirectHttpMethods.hasBody("GET"));
        assertFalse(DirectHttpMethods.hasBody("DELETE"));
    }
}
