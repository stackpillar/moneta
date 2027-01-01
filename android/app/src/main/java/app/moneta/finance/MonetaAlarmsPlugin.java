package app.moneta.finance;

import android.app.AlarmManager;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/* Exact-alarm permission for scheduled payment reminders.
   LocalNotifications schedules with allowWhileIdle, but Android 12+
   silently downgrades those to inexact windows unless the user has
   granted SCHEDULE_EXACT_ALARM — reminders still arrive, just late.
   This lets the web layer check, and send the person to the system
   screen (only ever from an explicit button tap, never automatically). */
@CapacitorPlugin(name = "MonetaAlarms")
public class MonetaAlarmsPlugin extends Plugin {

  private boolean canExact() {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) return true;
    AlarmManager alarms = (AlarmManager) getContext().getSystemService(Context.ALARM_SERVICE);
    return alarms != null && alarms.canScheduleExactAlarms();
  }

  @PluginMethod
  public void canScheduleExact(PluginCall call) {
    JSObject out = new JSObject();
    out.put("allowed", canExact());
    call.resolve(out);
  }

  @PluginMethod
  public void requestExact(PluginCall call) {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
      try {
        Intent intent = new Intent(Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM);
        intent.setData(Uri.parse("package:" + getContext().getPackageName()));
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        getContext().startActivity(intent);
      } catch (Exception ignored) { }
    }
    JSObject out = new JSObject();
    out.put("allowed", canExact());
    call.resolve(out);
  }
}
