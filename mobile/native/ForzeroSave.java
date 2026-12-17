package io.forzero.six.dev;

import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import androidx.activity.result.ActivityResult;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.IOException;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.atomic.AtomicReference;

// Never pass the save body to an activity result launcher. Android may try to
// serialize pending calls on suspension, and a save can exceed binder limits.
@CapacitorPlugin(name = "ForzeroSave")
public class ForzeroSave extends Plugin {
    private final AtomicReference<Uri> selected = new AtomicReference<>();

    @PluginMethod
    public void choose(PluginCall call) {
        selected.set(null);
        String filename = call.getString("filename", "");
        if (!filename.matches("forzero-6-save-\\d{4}-\\d{2}-\\d{2}\\.json")) {
            call.reject("存档文件名无效。");
            return;
        }
        Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT)
            .addCategory(Intent.CATEGORY_OPENABLE)
            .setType("application/json")
            .putExtra(Intent.EXTRA_TITLE, filename);
        bridge.executeOnMainThread(() -> {
            try { startActivityForResult(call, intent, "onDestination"); }
            catch (RuntimeException e) { call.reject("无法打开系统文件选择器。"); }
        });
    }

    @ActivityCallback
    private void onDestination(PluginCall call, ActivityResult result) {
        if (call == null) return;
        Uri uri = result.getData() == null ? null : result.getData().getData();
        if (result.getResultCode() != Activity.RESULT_OK || uri == null || !"content".equals(uri.getScheme())) {
            call.reject("已取消存档导出。");
            return;
        }
        selected.set(uri);
        call.resolve();
    }

    @PluginMethod
    public void write(PluginCall call) {
        Uri uri = selected.getAndSet(null);
        if (uri == null) {
            call.reject("请选择存档位置。");
            return;
        }
        byte[] data = call.getString("body", "").getBytes(StandardCharsets.UTF_8);
        if (data.length == 0 || data.length > 10_000_000) {
            call.reject("存档大小无效。");
            return;
        }
        // Plugin methods execute on the Capacitor worker thread.
        try (OutputStream out = getContext().getContentResolver().openOutputStream(uri, "wt")) {
            if (out == null) throw new IOException();
            out.write(data);
        } catch (IOException | RuntimeException e) {
            call.reject("未能写入存档，请检查空间或重新选择文件夹。");
            return;
        }
        call.resolve();
    }
}
