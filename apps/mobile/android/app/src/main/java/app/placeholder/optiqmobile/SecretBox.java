package app.placeholder.optiqmobile;

import android.content.Context;
import android.content.SharedPreferences;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

/**
 * Keeps small secrets encrypted with an AES key that lives in the Android Keystore and never
 * leaves it. Only the ciphertext is written to app-private preferences, and backups are off
 * (allowBackup="false"). Copied from the Phase 0 test app.
 */
final class SecretBox {
    private static final String KEY_ALIAS = "optiq.secret.key";
    private static final String PREFS = "optiq.secrets";
    private static final String TRANSFORM = "AES/GCM/NoPadding";

    private final SharedPreferences prefs;

    SecretBox(Context context) {
        prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    private SecretKey key() throws Exception {
        KeyStore store = KeyStore.getInstance("AndroidKeyStore");
        store.load(null);
        if (store.containsAlias(KEY_ALIAS)) {
            return ((KeyStore.SecretKeyEntry) store.getEntry(KEY_ALIAS, null)).getSecretKey();
        }
        KeyGenerator generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
        generator.init(
            new KeyGenParameterSpec.Builder(KEY_ALIAS, KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setKeySize(256)
                .build()
        );
        return generator.generateKey();
    }

    void put(String name, String value) throws Exception {
        Cipher cipher = Cipher.getInstance(TRANSFORM);
        cipher.init(Cipher.ENCRYPT_MODE, key());
        byte[] sealed = cipher.doFinal(value.getBytes(StandardCharsets.UTF_8));
        prefs
            .edit()
            .putString(name + ".iv", Base64.encodeToString(cipher.getIV(), Base64.NO_WRAP))
            .putString(name + ".data", Base64.encodeToString(sealed, Base64.NO_WRAP))
            .apply();
    }

    String get(String name) throws Exception {
        String iv = prefs.getString(name + ".iv", null);
        String data = prefs.getString(name + ".data", null);
        if (iv == null || data == null) return null;
        Cipher cipher = Cipher.getInstance(TRANSFORM);
        cipher.init(Cipher.DECRYPT_MODE, key(), new GCMParameterSpec(128, Base64.decode(iv, Base64.NO_WRAP)));
        return new String(cipher.doFinal(Base64.decode(data, Base64.NO_WRAP)), StandardCharsets.UTF_8);
    }

    void remove(String name) {
        prefs.edit().remove(name + ".iv").remove(name + ".data").apply();
    }

    /** Signing out or deleting the account wipes every secret this app stored. */
    void clear() {
        prefs.edit().clear().apply();
    }
}
