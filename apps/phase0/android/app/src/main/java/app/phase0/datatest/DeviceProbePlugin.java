package app.phase0.datatest;

import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.net.TrafficStats;
import android.os.BatteryManager;
import android.os.Build;
import android.os.PowerManager;
import android.os.Process;
import android.util.Base64;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.TimeUnit;
import okhttp3.OkHttpClient;
import okhttp3.Request;
import okhttp3.Response;
import okhttp3.WebSocket;
import okhttp3.WebSocketListener;
import okio.ByteString;

/**
 * Phase 0 test helpers: keystore-backed secret storage, this app's data and battery counters,
 * and a native websocket (to compare with the webview's own). Never logs secrets or URLs.
 */
@CapacitorPlugin(name = "DeviceProbe")
public class DeviceProbePlugin extends Plugin {
    private SecretBox secrets;
    private final Map<String, WebSocket> sockets = new ConcurrentHashMap<>();
    private final OkHttpClient http = new OkHttpClient.Builder()
        .followRedirects(true)
        .followSslRedirects(true)
        .pingInterval(20, TimeUnit.SECONDS)
        .readTimeout(0, TimeUnit.MILLISECONDS)
        .build();

    @Override
    public void load() {
        secrets = new SecretBox(getContext());
    }

    @PluginMethod
    public void secretSet(PluginCall call) {
        String name = call.getString("name");
        String value = call.getString("value");
        if (name == null || value == null) {
            call.reject("name and value are required");
            return;
        }
        try {
            secrets.put(name, value);
            call.resolve();
        } catch (Exception e) {
            call.reject("could not store the secret");
        }
    }

    @PluginMethod
    public void secretGet(PluginCall call) {
        String name = call.getString("name");
        JSObject out = new JSObject();
        try {
            out.put("value", name == null ? null : secrets.get(name));
        } catch (Exception e) {
            out.put("value", null);
        }
        call.resolve(out);
    }

    @PluginMethod
    public void secretRemove(PluginCall call) {
        String name = call.getString("name");
        if (name != null) secrets.remove(name);
        call.resolve();
    }

    @PluginMethod
    public void stats(PluginCall call) {
        Context ctx = getContext();
        int uid = Process.myUid();
        Intent battery = ctx.registerReceiver(null, new IntentFilter(Intent.ACTION_BATTERY_CHANGED));
        int level = battery == null ? -1 : battery.getIntExtra(BatteryManager.EXTRA_LEVEL, -1);
        int scale = battery == null ? -1 : battery.getIntExtra(BatteryManager.EXTRA_SCALE, -1);
        int plugged = battery == null ? 0 : battery.getIntExtra(BatteryManager.EXTRA_PLUGGED, 0);
        PowerManager power = (PowerManager) ctx.getSystemService(Context.POWER_SERVICE);
        JSObject out = new JSObject();
        out.put("rxBytes", TrafficStats.getUidRxBytes(uid));
        out.put("txBytes", TrafficStats.getUidTxBytes(uid));
        out.put("batteryPct", level >= 0 && scale > 0 ? (level * 100.0) / scale : -1);
        out.put("charging", plugged != 0);
        out.put("powerSave", power != null && power.isPowerSaveMode());
        out.put("ignoringBatteryOptimizations", power != null && power.isIgnoringBatteryOptimizations(ctx.getPackageName()));
        out.put("sdk", Build.VERSION.SDK_INT);
        out.put("model", Build.MANUFACTURER + " " + Build.MODEL);
        call.resolve(out);
    }

    @PluginMethod
    public void socketOpen(PluginCall call) {
        String id = call.getString("id");
        String url = call.getString("url");
        if (id == null || url == null) {
            call.reject("id and url are required");
            return;
        }
        WebSocket socket = http.newWebSocket(new Request.Builder().url(url).build(), new Listener(id));
        sockets.put(id, socket);
        call.resolve();
    }

    @PluginMethod
    public void socketSend(PluginCall call) {
        WebSocket socket = sockets.get(call.getString("id", ""));
        String data = call.getString("base64");
        if (socket == null || data == null) {
            call.reject("unknown socket");
            return;
        }
        socket.send(ByteString.of(Base64.decode(data, Base64.NO_WRAP)));
        call.resolve();
    }

    @PluginMethod
    public void socketClose(PluginCall call) {
        WebSocket socket = sockets.remove(call.getString("id", ""));
        if (socket != null) socket.close(1000, "closed by app");
        call.resolve();
    }

    private final class Listener extends WebSocketListener {
        private final String id;

        Listener(String id) {
            this.id = id;
        }

        private void emit(String type, String key, String value) {
            JSObject event = new JSObject();
            event.put("id", id);
            event.put("type", type);
            if (key != null) event.put(key, value);
            notifyListeners("socket", event);
        }

        @Override
        public void onOpen(WebSocket socket, Response response) {
            emit("open", null, null);
        }

        @Override
        public void onMessage(WebSocket socket, ByteString bytes) {
            emit("message", "base64", Base64.encodeToString(bytes.toByteArray(), Base64.NO_WRAP));
        }

        @Override
        public void onClosed(WebSocket socket, int code, String reason) {
            sockets.remove(id);
            emit("close", "detail", "closed (code " + code + ")");
        }

        @Override
        public void onFailure(WebSocket socket, Throwable t, Response response) {
            sockets.remove(id);
            String status = response == null ? "no response" : "HTTP " + response.code();
            emit("close", "detail", "connection error (" + status + ")");
        }
    }
}
