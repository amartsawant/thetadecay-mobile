package app.placeholder.optiqmobile;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Secure storage for the app's secrets: the user's market-data token and the app's own sign-in
 * tokens, encrypted with a key held in the Android Keystore (SecretBox). Never logs a value.
 */
@CapacitorPlugin(name = "SecureStore")
public class SecureStorePlugin extends Plugin {
    private SecretBox box;

    @Override
    public void load() {
        box = new SecretBox(getContext());
    }

    @PluginMethod
    public void set(PluginCall call) {
        String name = call.getString("name");
        String value = call.getString("value");
        if (name == null || value == null) {
            call.reject("name and value are required");
            return;
        }
        try {
            box.put(name, value);
            call.resolve();
        } catch (Exception e) {
            call.reject("could not store the secret");
        }
    }

    @PluginMethod
    public void get(PluginCall call) {
        String name = call.getString("name");
        JSObject out = new JSObject();
        try {
            out.put("value", name == null ? null : box.get(name));
        } catch (Exception e) {
            out.put("value", null);
        }
        call.resolve(out);
    }

    @PluginMethod
    public void remove(PluginCall call) {
        String name = call.getString("name");
        if (name != null) box.remove(name);
        call.resolve();
    }

    @PluginMethod
    public void clear(PluginCall call) {
        box.clear();
        call.resolve();
    }
}
