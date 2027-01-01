package app.moneta.finance;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
  @Override
  public void onCreate(Bundle savedInstanceState) {
    /* Registers the installer so the web layer can raise the system update
       screen when a newer APK has been downloaded. */
    registerPlugin(InstallPlugin.class);
    /* Keeps the unread count on the launcher icon. */
    registerPlugin(BadgePlugin.class);
    /* Turns the ledger open by fingerprint into a real, keystore-gated act. */
    registerPlugin(BiometricPlugin.class);
    /* Saves exported files into the device Downloads folder and opens,
       shares and prints them natively — WebView anchor downloads are void. */
    registerPlugin(MonetaFilesPlugin.class);
    /* Exact-alarm permission check/request for scheduled payment alarms. */
    registerPlugin(MonetaAlarmsPlugin.class);
    super.onCreate(savedInstanceState);
  }
}