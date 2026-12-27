package app.moneta.finance;

import android.content.ActivityNotFoundException;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Environment;
import android.print.PrintJob;
import android.print.PrintManager;
import android.util.Base64;
import android.webkit.WebView;
import androidx.core.content.FileProvider;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.FileOutputStream;
import java.io.OutputStream;
import java.util.Locale;

/* Native file saving for exports. A WebView anchor download goes nowhere
   on Android (there is no browser download manager behind it), so reports
   and spreadsheets are written here instead: app-specific external
   Downloads folder (no storage permission needed), confirmed on disk
   before the web layer is told the save succeeded. Open and Share go
   through the app's FileProvider, the same bridge the update installer
   already uses. Print delegates to the WebView's print adapter. */
@CapacitorPlugin(name = "MonetaFiles")
public class MonetaFilesPlugin extends Plugin {

  private File downloadDir() {
    File dir = getContext().getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS);
    if (dir == null) dir = new File(getContext().getFilesDir(), "Download");
    if (!dir.exists()) dir.mkdirs();
    return dir;
  }

  private File resolve(String path) {
    if (path == null || path.isEmpty()) return null;
    File f = new File(path);
    if (f.isAbsolute()) return f;
    return new File(downloadDir(), path);
  }

  private String mimeFor(String name) {
    String n = name.toLowerCase(Locale.US);
    if (n.endsWith(".pdf")) return "application/pdf";
    if (n.endsWith(".xlsx")) return "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
    if (n.endsWith(".xls")) return "application/vnd.ms-excel";
    if (n.endsWith(".csv")) return "text/csv";
    if (n.endsWith(".json")) return "application/json";
    if (n.endsWith(".png")) return "image/png";
    if (n.endsWith(".jpg") || n.endsWith(".jpeg")) return "image/jpeg";
    if (n.endsWith(".txt")) return "text/plain";
    return "application/octet-stream";
  }

  private Uri uriFor(File file) {
    return FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".fileprovider", file);
  }

  @PluginMethod
  public void save(PluginCall call) {
    final String name = call.getString("name");
    final String base64 = call.getString("base64");
    if (name == null || name.isEmpty() || base64 == null) {
      call.reject("A file name and its contents are required");
      return;
    }
    try {
      final String safeName = name.replaceAll("[\\\\/:*?\"<>|]", "_");
      final File file = new File(downloadDir(), safeName);
      final byte[] data = Base64.decode(base64, Base64.DEFAULT);
      final OutputStream out = new FileOutputStream(file);
      try {
        out.write(data);
        out.flush();
      } finally {
        out.close();
      }
      if (!file.exists() || file.length() != data.length) {
        call.reject("The file did not save completely on the device");
        return;
      }
      final JSObject result = new JSObject();
      result.put("path", file.getAbsolutePath());
      result.put("label", "Download/" + safeName);
      result.put("bytes", data.length);
      result.put("mime", mimeFor(safeName));
      call.resolve(result);
    } catch (Exception error) {
      call.reject("Could not save the file: " + messageOf(error));
    }
  }

  @PluginMethod
  public void open(PluginCall call) {
    final File file = resolve(call.getString("path"));
    if (file == null || !file.exists()) {
      call.reject("That file is not on the device");
      return;
    }
    try {
      final Intent intent = new Intent(Intent.ACTION_VIEW);
      intent.setDataAndType(uriFor(file), mimeFor(file.getName()));
      intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
      intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
      getContext().startActivity(intent);
      call.resolve();
    } catch (ActivityNotFoundException e) {
      call.reject("No app on this device can open " + file.getName());
    } catch (Exception error) {
      call.reject("Could not open the file: " + messageOf(error));
    }
  }

  @PluginMethod
  public void share(PluginCall call) {
    final File file = resolve(call.getString("path"));
    if (file == null || !file.exists()) {
      call.reject("That file is not on the device");
      return;
    }
    try {
      final Intent intent = new Intent(Intent.ACTION_SEND);
      intent.setType(mimeFor(file.getName()));
      intent.putExtra(Intent.EXTRA_STREAM, uriFor(file));
      intent.putExtra(Intent.EXTRA_TITLE, file.getName());
      intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
      final Intent chooser = Intent.createChooser(intent, call.getString("title", "Share file"));
      chooser.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
      getContext().startActivity(chooser);
      call.resolve();
    } catch (Exception error) {
      call.reject("Could not share the file: " + messageOf(error));
    }
  }

  /* Print the current page through Android's print framework. */
  @PluginMethod
  public void print(PluginCall call) {
    try {
      final WebView webView = getBridge().getWebView();
      final Context ctx = getContext();
      final PrintManager manager = (PrintManager) ctx.getSystemService(Context.PRINT_SERVICE);
      final String jobName = call.getString("name", "Moneta report");
      final Runnable go = new Runnable() {
        @Override
        public void run() {
          try {
            PrintJob job = manager.print(jobName, webView.createPrintDocumentAdapter(jobName), null);
            if (job == null) {
              call.reject("The print service did not accept the job");
            } else {
              call.resolve();
            }
          } catch (Exception e) {
            call.reject("Printing failed: " + messageOf(e));
          }
        }
      };
      if (ctx instanceof android.app.Activity) {
        ((android.app.Activity) ctx).runOnUiThread(go);
      } else {
        go.run();
      }
    } catch (Exception error) {
      call.reject("Printing is not available: " + messageOf(error));
    }
  }

  private String messageOf(Exception error) {
    final String text = error.getMessage();
    return (text == null || text.isEmpty()) ? error.getClass().getSimpleName() : text;
  }
}
