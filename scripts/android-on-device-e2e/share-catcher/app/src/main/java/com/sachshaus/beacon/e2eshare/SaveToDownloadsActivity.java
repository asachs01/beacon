package com.sachshaus.beacon.e2eshare;

import android.app.Activity;
import android.content.ContentValues;
import android.content.Intent;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.provider.MediaStore;
import android.util.Log;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;

/**
 * Real ACTION_SEND share target used by the on-device E2E job.
 * It is not a stub of Capacitor Share — the production app still opens the
 * system share sheet; this target only receives the shared backup the way a
 * Files / Downloads app would.
 */
public class SaveToDownloadsActivity extends Activity {
  private static final String TAG = "BeaconE2EShare";
  public static final String OUTPUT_NAME = "beacon-e2e-backup.json";

  @Override
  protected void onCreate(Bundle savedInstanceState) {
    super.onCreate(savedInstanceState);
    boolean ok = false;
    try {
      Intent intent = getIntent();
      Uri uri = null;
      if (intent != null) {
        if (Build.VERSION.SDK_INT >= 33) {
          uri = intent.getParcelableExtra(Intent.EXTRA_STREAM, Uri.class);
        } else {
          uri = intent.getParcelableExtra(Intent.EXTRA_STREAM);
        }
      }
      if (uri == null) {
        Log.e(TAG, "No EXTRA_STREAM on share intent");
      } else {
        ok = writeToDownloads(uri);
      }
    } catch (Exception e) {
      Log.e(TAG, "Failed to save shared backup", e);
      ok = false;
    }
    setResult(ok ? RESULT_OK : RESULT_CANCELED);
    finish();
  }

  private boolean writeToDownloads(Uri uri) throws Exception {
    try (InputStream in = getContentResolver().openInputStream(uri)) {
      if (in == null) {
        Log.e(TAG, "Could not open shared URI: " + uri);
        return false;
      }
      if (Build.VERSION.SDK_INT >= 29) {
        ContentValues values = new ContentValues();
        values.put(MediaStore.Downloads.DISPLAY_NAME, OUTPUT_NAME);
        values.put(MediaStore.Downloads.MIME_TYPE, "application/json");
        values.put(MediaStore.Downloads.IS_PENDING, 1);
        Uri collection = MediaStore.Downloads.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY);
        // Replace a previous E2E backup so the file picker always sees one file.
        try (Cursor existing = getContentResolver().query(
            collection,
            new String[]{MediaStore.Downloads._ID},
            MediaStore.Downloads.DISPLAY_NAME + "=?",
            new String[]{OUTPUT_NAME},
            null)) {
          if (existing != null) {
            while (existing.moveToNext()) {
              long id = existing.getLong(0);
              getContentResolver().delete(Uri.withAppendedPath(collection, Long.toString(id)), null, null);
            }
          }
        }
        Uri outUri = getContentResolver().insert(collection, values);
        if (outUri == null) {
          Log.e(TAG, "MediaStore insert failed");
          return false;
        }
        try (OutputStream out = getContentResolver().openOutputStream(outUri)) {
          if (out == null) return false;
          copy(in, out);
        }
        values.clear();
        values.put(MediaStore.Downloads.IS_PENDING, 0);
        getContentResolver().update(outUri, values, null, null);
        Log.i(TAG, "Saved backup to MediaStore Downloads: " + outUri);
        return true;
      }

      File downloads = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS);
      if (!downloads.exists() && !downloads.mkdirs()) {
        Log.e(TAG, "Downloads dir missing");
        return false;
      }
      File outFile = new File(downloads, OUTPUT_NAME);
      try (OutputStream out = new FileOutputStream(outFile)) {
        copy(in, out);
      }
      Log.i(TAG, "Saved backup to " + outFile.getAbsolutePath());
      return true;
    }
  }

  private static void copy(InputStream in, OutputStream out) throws Exception {
    byte[] buffer = new byte[8192];
    int n;
    while ((n = in.read(buffer)) >= 0) {
      out.write(buffer, 0, n);
    }
    out.flush();
  }
}
