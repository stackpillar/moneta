package app.moneta.finance;

import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.os.Build;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/* Keeps one quiet notification alive whose number is the unread count.
   Android has no public "set the launcher badge" call: launchers derive the
   badge from the notifications an app has posted. A LOW-importance, silent
   notification is the honest way to make the count appear on the icon without
   putting an icon in the status bar or making a sound. */
@CapacitorPlugin(name = "MonetaBadge")
public class BadgePlugin extends Plugin {

  private static final String CHANNEL_ID = "moneta-badge";
  private static final int NOTIFICATION_ID = 999990;

  private void ensureChannel() {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
    NotificationManager manager = (NotificationManager) getContext().getSystemService(Context.NOTIFICATION_SERVICE);
    if (manager == null || manager.getNotificationChannel(CHANNEL_ID) != null) return;
    NotificationChannel channel = new NotificationChannel(
        CHANNEL_ID, "Moneta", NotificationManager.IMPORTANCE_MIN);
    channel.setSound(null, null);
    channel.enableVibration(false);
    channel.setShowBadge(true);
    manager.createNotificationChannel(channel);
  }

  @PluginMethod
  public void set(PluginCall call) {
    int count = Math.max(0, call.getInt("count", 0));
    NotificationManagerCompat manager = NotificationManagerCompat.from(getContext());
    try {
      if (count <= 0) {
        manager.cancel(NOTIFICATION_ID);
        call.resolve();
        return;
      }
      if (!manager.areNotificationsEnabled()) {
        /* The user has not granted notifications; there is nothing to show. */
        call.resolve();
        return;
      }
      ensureChannel();

      String title = call.getString("title", "Moneta");
      String body = call.getString("body", "");
      NotificationCompat.Builder builder = new NotificationCompat.Builder(getContext(), CHANNEL_ID)
          .setSmallIcon(R.drawable.ic_stat_moneta)
          .setContentTitle(title)
          .setContentText(body)
          .setNumber(count)
          .setBadgeIconType(NotificationCompat.BADGE_ICON_SMALL)
          .setPriority(NotificationCompat.PRIORITY_LOW)
          .setSilent(true)
          .setOnlyAlertOnce(true)
          .setAutoCancel(false)
          .setOngoing(false)
          .setShowWhen(false)
          .setVisibility(NotificationCompat.VISIBILITY_SECRET);

      Intent open = getContext().getPackageManager()
          .getLaunchIntentForPackage(getContext().getPackageName());
      if (open != null) {
        open.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent intent = PendingIntent.getActivity(
            getContext(), NOTIFICATION_ID, open,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        builder.setContentIntent(intent);
      }

      manager.notify(NOTIFICATION_ID, builder.build());
      call.resolve();
    } catch (SecurityException e) {
      call.resolve();
    } catch (Exception e) {
      call.reject(e.getMessage());
    }
  }
}
