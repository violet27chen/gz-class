package com.guangzhi.schedule;

import android.content.Context;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import java.util.UUID;

import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

final class SecureStore {
    private static final String KEY_ALIAS = "GZScheduleLocalAesKey";
    private static final String ANDROID_KEYSTORE = "AndroidKeyStore";
    private static final byte[] MAGIC = new byte[] { 'G', 'Z', 'E', '1' };
    private final File dir;

    SecureStore(Context ctx) {
        this.dir = new File(ctx.getFilesDir(), "secure_data");
        if (!dir.exists()) dir.mkdirs();
    }

    private SecretKey getOrCreateKey() throws Exception {
        KeyStore ks = KeyStore.getInstance(ANDROID_KEYSTORE);
        ks.load(null);
        if (ks.containsAlias(KEY_ALIAS)) {
            return (SecretKey) ks.getKey(KEY_ALIAS, null);
        }
        KeyGenerator kg = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, ANDROID_KEYSTORE);
        KeyGenParameterSpec spec = new KeyGenParameterSpec.Builder(
                KEY_ALIAS,
                KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setKeySize(256)
                .build();
        kg.init(spec);
        return kg.generateKey();
    }

    void writeString(String name, String text) throws Exception {
        Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(Cipher.ENCRYPT_MODE, getOrCreateKey());
        byte[] iv = cipher.getIV();
        byte[] enc = cipher.doFinal(text.getBytes(StandardCharsets.UTF_8));

        File dest = new File(dir, name);
        File tmp = new File(dir, name + "." + UUID.randomUUID().toString() + ".tmp");
        try (FileOutputStream fos = new FileOutputStream(tmp)) {
            fos.write(MAGIC);
            fos.write(iv.length);
            fos.write(iv);
            fos.write(enc);
            fos.getFD().sync();
        }
        if (dest.exists()) dest.delete();
        if (!tmp.renameTo(dest)) {
            tmp.delete();
            throw new IllegalStateException("Failed to persist encrypted file: " + name);
        }
    }

    String readString(String name) {
        File dest = new File(dir, name);
        if (!dest.exists()) return null;
        try (FileInputStream fis = new FileInputStream(dest)) {
            byte[] all = new byte[(int) dest.length()];
            int read = 0;
            while (read < all.length) {
                int r = fis.read(all, read, all.length - read);
                if (r < 0) break;
                read += r;
            }
            if (read < MAGIC.length + 2) return null;
            for (int i = 0; i < MAGIC.length; i++) {
                if (all[i] != MAGIC[i]) return null;
            }
            int ivLen = all[MAGIC.length] & 0xFF;
            if (read <= MAGIC.length + 1 + ivLen) return null;
            byte[] iv = new byte[ivLen];
            System.arraycopy(all, MAGIC.length + 1, iv, 0, ivLen);
            int encOffset = MAGIC.length + 1 + ivLen;
            int encLen = read - encOffset;

            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.DECRYPT_MODE, getOrCreateKey(), new GCMParameterSpec(128, iv));
            byte[] plain = cipher.doFinal(all, encOffset, encLen);
            return new String(plain, StandardCharsets.UTF_8);
        } catch (Exception e) {
            return null;
        }
    }

    void remove(String name) {
        File dest = new File(dir, name);
        if (dest.exists()) dest.delete();
    }
}
