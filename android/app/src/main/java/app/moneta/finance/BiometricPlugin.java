package app.moneta.finance;

import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;

import androidx.annotation.NonNull;
import androidx.biometric.BiometricManager;
import androidx.biometric.BiometricPrompt;
import androidx.core.content.ContextCompat;
import androidx.fragment.app.FragmentActivity;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.security.KeyStore;
import java.security.SecureRandom;
import java.nio.charset.StandardCharsets;
import org.json.JSONObject;

import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

/* Unlocking the ledger with a fingerprint.

   The web layer keeps only two things: an encrypted secret and a hash of it.
   The secret itself is generated here, encrypted with an AES key that Android's
   Keystore will only release after a successful biometric prompt, and handed
   back once — so an unlocked phone alone is not enough, and a fingerprint is.
   The key is invalidated by a new enrolment, so adding someone else's
   fingerprint to the phone locks Moneta again rather than quietly allowing it.

   Nothing here touches the ledger or the network: it exists to answer one
   question, "is this really the person holding the phone?". */
@CapacitorPlugin(name = "MonetaBiometric")
public class BiometricPlugin extends Plugin {

  private static final String KEY_ALIAS = "moneta.biometric.v1";
  private static final String KEYSTORE = "AndroidKeyStore";
  private static final int GCM_TAG_BITS = 128;

  @PluginMethod
  public void availability(PluginCall call) {
    String state;
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) {
      state = "unsupported";
    } else {
      int code = BiometricManager.from(getContext())
          .canAuthenticate(BiometricManager.Authenticators.BIOMETRIC_STRONG);
      if (code == BiometricManager.BIOMETRIC_SUCCESS) state = "available";
      else if (code == BiometricManager.BIOMETRIC_ERROR_NONE_ENROLLED) state = "not-enrolled";
      else if (code == BiometricManager.BIOMETRIC_ERROR_HW_UNAVAILABLE) state = "unavailable";
      else state = "none";
    }
    JSObject out = new JSObject();
    out.put("state", state);
    call.resolve(out);
  }

  /* Makes a brand-new secret and returns it encrypted. The caller stores the
     hash; only the ciphertext is ever written to the web layer. */
  /* Seals one JSON blob: a fresh random secret plus whatever the caller asks to
     have kept behind the fingerprint — today, the vault password, so that a
     fingerprint unlock can also reach the cloud. doFinal(plaintext), not
     doFinal(): with no argument this encrypts an empty input and returns only
     the authentication tag, so nothing would be stored at all. */
  @PluginMethod
  public void enroll(PluginCall call) {
    try {
      SecretKey key = orCreateKey();
      byte[] secret = new byte[32];
      new SecureRandom().nextBytes(secret);
      String payload = call.getString("payload", "");
      JSONObject merged = new JSONObject(payload == null || payload.isEmpty() ? "{}" : payload);
      merged.put("secret", b64(secret));
      byte[] plaintext = merged.toString().getBytes(StandardCharsets.UTF_8);
      Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
      cipher.init(Cipher.ENCRYPT_MODE, key);
      prompt(call, cipher, "Confirm it is you to turn on fingerprint unlock", () -> {
        byte[] sealed = cipher.doFinal(plaintext);
        JSObject out = new JSObject();
        out.put("iv", b64(cipher.getIV()));
        out.put("cipher", b64(sealed));
        /* The secret is handed back once, at setup, so the web layer can keep
           only its hash; it is never written to the device in the clear. */
        out.put("secret", b64(secret));
        resolve(call, out);
      });
    } catch (Exception error) {
      reject(call, error);
    }
  }

  /* Prompts, decrypts, and returns the whole sealed blob — the secret and
     anything setup chose to keep behind the fingerprint. */
  @PluginMethod
  public void verify(PluginCall call) {
    try {
      byte[] iv = fromB64(call.getString("iv", ""));
      byte[] sealed = fromB64(call.getString("cipher", ""));
      if (iv.length == 0 || sealed.length == 0) throw new IllegalArgumentException("no secret on this device");
      SecretKey key = loadKey();
      if (key == null) throw new IllegalStateException("no key on this device");
      Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
      cipher.init(Cipher.DECRYPT_MODE, key, new GCMParameterSpec(GCM_TAG_BITS, iv));
      String title = call.getString("title", "Unlock Moneta");
      prompt(call, cipher, title, () -> {
        String json = new String(cipher.doFinal(sealed), StandardCharsets.UTF_8);
        /* JSObject parses the JSON itself: it takes the string, not a parsed
           object. The whole sealed blob comes back — the secret, plus whatever
           setup chose to keep behind the fingerprint. */
        resolve(call, new JSObject(json));
      });
    } catch (Exception error) {
      reject(call, error);
    }
  }

  /* ---------------------------------------------------------------- helpers */

  private SecretKey orCreateKey() throws Exception {
    SecretKey existing = loadKey();
    if (existing != null) return existing;
    KeyGenerator generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, KEYSTORE);
    KeyGenParameterSpec.Builder builder = new KeyGenParameterSpec.Builder(
        KEY_ALIAS,
        KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
        .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
        .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
        /* A fingerprint every time, with no grace period: the point is that
           this specific gesture opened the ledger just now. */
        .setUserAuthenticationRequired(true)
      .setRandomizedEncryptionRequired(true);
    /* API 24 first: a new fingerprint or face invalidates the key, so a person
       added to the phone later cannot unlock what they were not given. */
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
      builder.setKeySize(256);
    }
    builder.setInvalidatedByBiometricEnrollment(true);
    generator.init(builder.build());
    return generator.generateKey();
  }

  private SecretKey loadKey() throws Exception {
    KeyStore store = KeyStore.getInstance(KEYSTORE);
    store.load(null);
    return (SecretKey) store.getKey(KEY_ALIAS, null);
  }

  /* One prompt at a time, and only once the activity is actually resumed.
     The arrival prompt fires from a web timer a few hundred milliseconds
     after launch, when Android dismisses a prompt shown before the activity
     is in front (and the first, ignored prompt was exactly that). Queueing
     until resume makes the first ask the real one. The single pending slot
     also means a second ask rejects straight away instead of overwriting the
     first call and orphaning it forever. */
  private boolean resumed;
  private Runnable queuedShow;
  private PluginCall queuedCall;
  private final Handler mainHandler = new Handler(Looper.getMainLooper());

  @Override
  protected void handleOnResume() {
    resumed = true;
    Runnable show = queuedShow;
    queuedShow = null;
    queuedCall = null;
    if (show != null) show.run();
  }

  @Override
  protected void handleOnPause() {
    resumed = false;
  }

  /* Shows the system prompt and runs `done` only on a real success. The call is
     held open until then, so the web layer awaits one answer. */
  private void prompt(PluginCall call, Cipher cipher, String title, Doing done) {
    if (pending != null || queuedShow != null) {
      call.reject("A fingerprint prompt is already showing.");
      return;
    }
    pending = new Pending(call, done);
    Runnable show = () -> showPrompt(call, cipher, title);
    if (!resumed) {
      queuedShow = show;
      queuedCall = call;
      mainHandler.postDelayed(() -> {
        if (queuedShow == show) {
          queuedShow = null;
          queuedCall = null;
          if (pending != null && pending.call == call) pending = null;
          call.reject("retryable:The fingerprint prompt timed out before the app came to the front.");
        }
      }, 30000);
      return;
    }
    show.run();
  }

  private void showPrompt(PluginCall call, Cipher cipher, String title) {
    FragmentActivity activity = getActivity();
    if (activity == null) {
      if (pending != null && pending.call == call) pending = null;
      call.reject("retryable:no activity to prompt on");
      return;
    }
    /* BiometricPrompt must be created and shown on the main thread. Capacitor
       normally calls plugin methods there, but the arrival prompt is asked for
       from web timers, so it is posted explicitly rather than assumed. */
    activity.runOnUiThread(() -> {
    BiometricPrompt.PromptInfo info = new BiometricPrompt.PromptInfo.Builder()
        .setTitle(title)
        .setSubtitle("Moneta never sends your fingerprint anywhere — it stays on this device.")
        .setNegativeButtonText("Use password")
        .setAllowedAuthenticators(BiometricManager.Authenticators.BIOMETRIC_STRONG)
        .setConfirmationRequired(false)
        .build();
    BiometricPrompt prompt = new BiometricPrompt(activity,
        ContextCompat.getMainExecutor(activity), new BiometricPrompt.AuthenticationCallback() {
          @Override
          public void onAuthenticationSucceeded(@NonNull BiometricPrompt.AuthenticationResult result) {
            Pending p = pending;
            pending = null;
            if (p != null) p.finish();
          }

          @Override
          public void onAuthenticationError(int code, @NonNull CharSequence message) {
            Pending p = pending;
            pending = null;
            /* A cancelled prompt is a decision, not a fault, but either way the
               answer to the web layer is "not unlocked". */
            if (p != null) p.call.reject(String.valueOf(message));
          }
        });
    prompt.authenticate(info, new BiometricPrompt.CryptoObject(cipher));
    });
  }

  private Pending pending;

  /* A callback that may fail with a checked exception, which the ones built on
     javax.crypto happily do. A plain Runnable cannot carry that, so this is
     what the plugin passes around instead — the failure is reported to the
     web layer as a refusal, never as a crash. */
  private interface Doing {
    void run() throws Exception;
  }

  private static final class Pending {
    final PluginCall call;
    final Doing done;

    Pending(PluginCall call, Doing done) {
      this.call = call;
      this.done = done;
    }

    void finish() {
      try {
        done.run();
      } catch (Exception error) {
        reject(call, error);
      }
    }
  }

  private static void resolve(PluginCall call, JSObject value) {
    if (call != null) call.resolve(value);
  }

  /* Every failure has a different cause and a different cure, so each one is
     named rather than flattened into "unlock failed". The web layer shows these
     to the reader, because "the fingerprint did not match" is useless when the
     real answer is "a fingerprint was added to this phone after setup". */
  private static void reject(PluginCall call, Exception error) {
    if (call == null) return;
    String kind = error == null || error.getClass() == null
        ? "" : error.getClass().getName();
    String message;
    if (kind.indexOf("UserNotAuthenticatedException") >= 0) {
      message = "The fingerprint was not confirmed in time. Try again.";
    } else if (kind.indexOf("KeyPermanentlyInvalidatedException") >= 0) {
      /* The enrolled set changed, so Android retired this key on purpose. The
         secret is unreachable by design, and setup must be redone. */
      message = "A fingerprint was added or removed on this device, so this unlock has to be set up again.";
    } else if (kind.indexOf("AEADBadTagException") >= 0) {
      message = "The sealed secret on this device did not open — it may have been set up before an update.";
    } else if (error == null || error.getMessage() == null || error.getMessage().isEmpty()) {
      message = "Fingerprint unlock failed on this device.";
    } else {
      message = error.getMessage();
    }
    call.reject(message);
  }

  private static String b64(byte[] bytes) {
    return Base64.encodeToString(bytes, Base64.NO_WRAP);
  }

  private static byte[] fromB64(String text) {
    if (text == null || text.isEmpty()) return new byte[0];
    return Base64.decode(text, Base64.NO_WRAP);
  }
}