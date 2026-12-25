package app.moneta.finance;

import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.util.Base64;
import androidx.core.content.FileProvider;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.BufferedInputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;

/* Fires the system "install this APK" screen, and fetches the APK itself.

   The download has to happen here rather than in the WebView: GitHub Release
   files are served without an Access-Control-Allow-Origin header, so a
   cross-origin fetch from the app's https://localhost origin is refused by the
   WebView before a single byte arrives. A native HTTP request has no such
   restriction. Doing it here also avoids pushing a 5 MB file through the JS
   bridge as base64. */
@CapacitorPlugin(name = "Installer")
public class InstallPlugin extends Plugin {

  private static final int CONNECT_TIMEOUT = 30000;
  private static final int READ_TIMEOUT = 60000;
  private static final String USER_AGENT = "Moneta-Updater/1";

  /* Downloads an APK to the app's own cache and returns the exact path, so the
     installer is never guessing where a browser put a file. The directory
     matches the file_paths.xml entry, so the FileProvider can serve it straight
     back. */
  @PluginMethod
  public void downloadApk(final PluginCall call) {
    final String link = call.getString("url");
    if (link == null || link.isEmpty()) {
      call.reject("No update URL was given");
      return;
    }

    /* Network work must not block the bridge's thread. */
    new Thread(new Runnable() {
      @Override
      public void run() {
        HttpURLConnection connection = null;
        try {
          final File dir = new File(getContext().getCacheDir(), "moneta-update");
          if (!dir.exists() && !dir.mkdirs()) {
            call.reject("Could not create the update folder");
            return;
          }
          final File file = new File(dir, "moneta-update.apk");

          connection = open(link);
          final int status = connection.getResponseCode();
          if (status != HttpURLConnection.HTTP_OK) {
            call.reject("The update server answered " + status);
            return;
          }

          final long total = connection.getContentLengthLong();
          final InputStream in = new BufferedInputStream(connection.getInputStream());
          final OutputStream out = new FileOutputStream(file);
          final byte[] buffer = new byte[64 * 1024];
          long received = 0;
          long lastReport = 0;
          try {
            int read;
            while ((read = in.read(buffer)) != -1) {
              out.write(buffer, 0, read);
              received += read;
              /* A few updates a second is plenty for a progress bar. */
              if (total > 0 && received - lastReport > (total / 50)) {
                lastReport = received;
                final JSObject tick = new JSObject();
                tick.put("received", received);
                tick.put("total", total);
                notifyListeners("downloadProgress", tick);
              }
            }
            out.flush();
          } finally {
            try { out.close(); } catch (Exception ignored) { }
            try { in.close(); } catch (Exception ignored) { }
          }

          if (received <= 0) {
            call.reject("The update file came back empty");
            return;
          }

          final JSObject result = new JSObject();
          result.put("path", file.getAbsolutePath());
          result.put("bytes", received);
          call.resolve(result);
        } catch (Exception error) {
          call.reject("Download failed: " + messageOf(error));
        } finally {
          if (connection != null) connection.disconnect();
        }
      }
    }).start();
  }

  /* Opens a URL, following GitHub's redirect to its asset host by hand: some
     Java runtimes refuse to follow https -> https redirects automatically. */
  private HttpURLConnection open(String link) throws Exception {
    URL url = new URL(link);
    for (int hop = 0; hop < 10; hop++) {
      final HttpURLConnection connection = (HttpURLConnection) url.openConnection();
      connection.setInstanceFollowRedirects(false);
      connection.setConnectTimeout(CONNECT_TIMEOUT);
      connection.setReadTimeout(READ_TIMEOUT);
      connection.setRequestProperty("User-Agent", USER_AGENT);
      connection.setRequestProperty("Accept", "application/octet-stream");

      final int status = connection.getResponseCode();
      if (status == HttpURLConnection.HTTP_MOVED_PERM
        || status == HttpURLConnection.HTTP_MOVED_TEMP
        || status == HttpURLConnection.HTTP_SEE_OTHER
        || status == 307 || status == 308) {
        final String where = connection.getHeaderField("Location");
        connection.disconnect();
        if (where == null) throw new java.io.IOException("Redirect without a destination");
        url = new URL(url, where);
        continue;
      }
      return connection;
    }
    throw new java.io.IOException("Too many redirects");
  }

  private String messageOf(Exception error) {
    final String text = error.getMessage();
    return (text == null || text.isEmpty()) ? error.getClass().getSimpleName() : text;
  }

  /* Kept for the browser/desktop path, which has no native downloader. */
  @PluginMethod
  public void writeApk(PluginCall call) {
    final String base64 = call.getString("base64");
    final String name = call.getString("name", "moneta-update.apk");
    if (base64 == null || base64.isEmpty()) {
      call.reject("No APK data was given");
      return;
    }
    try {
      final File dir = new File(getContext().getCacheDir(), "moneta-update");
      if (!dir.exists() && !dir.mkdirs()) {
        call.reject("Could not create the update folder");
        return;
      }
      final File file = new File(dir, name);
      final byte[] bytes = Base64.decode(base64, Base64.DEFAULT);
      final OutputStream out = new FileOutputStream(file);
      try {
        out.write(bytes);
        out.flush();
      } finally {
        out.close();
      }
      final JSObject result = new JSObject();
      result.put("path", file.getAbsolutePath());
      result.put("bytes", bytes.length);
      call.resolve(result);
    } catch (Exception error) {
      call.reject("Could not save the update: " + error.getMessage());
    }
  }

  @PluginMethod
  public void install(PluginCall call) {
    final String path = call.getString("path");
    if (path == null || path.isEmpty()) {
      call.reject("A file path is required");
      return;
    }
    final File file = new File(path);
    if (!file.exists()) {
      call.reject("That file is not on the device");
      return;
    }
    try {
      /* Android 8+ refuses the install screen silently for this package unless
         the person has granted it. Say so instead of opening nothing. */
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
        && !getContext().getPackageManager().canRequestPackageInstalls()) {
        final JSObject blocked = new JSObject();
        blocked.put("needsPermission", true);
        call.resolve(blocked);
        openInstallSettings();
        return;
      }

      final Uri uri = FileProvider.getUriForFile(
        getContext(),
        getContext().getPackageName() + ".fileprovider",
        file);
      final Intent intent = new Intent(Intent.ACTION_VIEW);
      intent.setDataAndType(uri, "application/vnd.android.package-archive");
      intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
      intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
      getContext().startActivity(intent);

      final JSObject result = new JSObject();
      result.put("needsPermission", false);
      result.put("started", true);
      call.resolve(result);
    } catch (Exception error) {
      call.reject("Could not start the installer: " + messageOf(error));
    }
  }

  @PluginMethod
  public void canInstall(PluginCall call) {
    final JSObject result = new JSObject();
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      result.put("allowed", getContext().getPackageManager().canRequestPackageInstalls());
    } else {
      result.put("allowed", true);
    }
    call.resolve(result);
  }

  @PluginMethod
  public void requestPermission(PluginCall call) {
    openInstallSettings();
    call.resolve();
  }

  private void openInstallSettings() {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
    try {
      final Intent intent = new Intent(android.provider.Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
        Uri.parse("package:" + getContext().getPackageName()));
      intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
      getContext().startActivity(intent);
    } catch (Exception ignored) { }
  }
}
