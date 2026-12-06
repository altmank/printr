package tools.printr.app;

import android.bluetooth.BluetoothGattCharacteristic;
import android.os.SystemClock;

import com.capacitorjs.community.plugins.bluetoothle.CallbackResponse;
import com.capacitorjs.community.plugins.bluetoothle.Device;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginHandle;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.lang.reflect.Field;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;

import kotlin.Unit;

/**
 * Streams a whole print job natively: write-without-response chunks (each awaited, like Python's bleak) with a fixed
 * gap, on a dedicated thread. JS timers stall when the screen dims or the app goes to the background; this loop
 * doesn't. It reuses the GATT link of @capacitor-community/bluetooth-le (connect, MTU and notifications stay there),
 * found through that plugin's device map.
 * JS side: app/web/src/platform/printr-ble-native.ts, CapacitorBleTransport.writeJob.
 */
@CapacitorPlugin(name = "PrintrBle")
public class PrintrBlePlugin extends Plugin {
    private static final long WRITE_TIMEOUT_MS = 5000;
    private final ExecutorService worker = Executors.newSingleThreadExecutor();

    @PluginMethod
    public void writeJob(PluginCall call) {
        String deviceId = call.getString("deviceId");
        String service = call.getString("service");
        String characteristic = call.getString("characteristic");
        JSArray packets = call.getArray("packets");
        int maxChunk = call.getInt("maxChunk", 20);
        int gapMs = call.getInt("gapMs", 12);
        // Optional schedule (see JobPacing in app/web/src/platform/types.ts): chunk i starts at
        // max(t0 + at[i], end of chunk i-1), gapMs ignored. Without it: gapMs after each accepted write.
        JSArray atArr = call.getArray("at");
        if (deviceId == null || service == null || characteristic == null || packets == null || maxChunk < 1) {
            call.reject("deviceId, service, characteristic, packets and maxChunk are required", "invalid");
            return;
        }
        Device device;
        try {
            device = findDevice(deviceId);
        } catch (Exception e) {
            call.reject("BLE plugin internals not reachable: " + e, "internal");
            return;
        }
        if (device == null || !device.isConnected()) {
            call.reject("not connected: " + deviceId, "disconnected");
            return;
        }
        long[] at = null;
        if (atArr != null) {
            int chunks = 0;
            try {
                for (int p = 0; p < packets.length(); p++) chunks += (packets.getString(p).length() / 2 + maxChunk - 1) / maxChunk;
                if (atArr.length() != chunks) {
                    call.reject("at has " + atArr.length() + " entries for " + chunks + " chunks", "bad-schedule");
                    return;
                }
                at = new long[chunks];
                for (int i = 0; i < chunks; i++) {
                    double ms = atArr.getDouble(i);
                    if (!(ms >= 0) || Double.isInfinite(ms)) throw new IllegalArgumentException("at entry " + ms);
                    at[i] = (long) (ms * 1e6);
                }
            } catch (Exception e) {
                call.reject("bad schedule: " + e.getMessage(), "bad-schedule");
                return;
            }
        }
        final long[] schedule = at;
        UUID serviceUuid = UUID.fromString(service);
        UUID charUuid = UUID.fromString(characteristic);
        worker.execute(() -> {
            long t0 = SystemClock.elapsedRealtimeNanos();
            JSArray trace = new JSArray();
            int writes = 0;
            long prevEnd = -1;
            try {
                for (int p = 0; p < packets.length(); p++) {
                    String hex = packets.getString(p);
                    for (int off = 0; off < hex.length(); off += maxChunk * 2) {
                        String chunk = hex.substring(off, Math.min(hex.length(), off + maxChunk * 2));
                        if (prevEnd >= 0) {
                            sleepUntil(schedule != null ? Math.max(prevEnd, t0 + schedule[writes]) : prevEnd + gapMs * 1_000_000L);
                        }
                        long start = SystemClock.elapsedRealtimeNanos();
                        String err = writeOne(device, serviceUuid, charUuid, chunk);
                        long end = SystemClock.elapsedRealtimeNanos();
                        JSObject ev = new JSObject();
                        ev.put("start", (start - t0) / 1e6);
                        ev.put("end", (end - t0) / 1e6);
                        ev.put("len", chunk.length() / 2);
                        trace.put(ev);
                        if (err != null) {
                            call.reject("write " + writes + " failed: " + err, device.isConnected() ? "write-failed" : "disconnected");
                            return;
                        }
                        writes++;
                        prevEnd = end;
                    }
                }
                JSObject ret = new JSObject();
                ret.put("writes", writes);
                ret.put("sendMs", (SystemClock.elapsedRealtimeNanos() - t0) / 1e6);
                ret.put("trace", trace);
                call.resolve(ret);
            } catch (Exception e) {
                call.reject("writeJob failed: " + e, "write-failed");
            }
        });
    }

    private static void sleepUntil(long deadlineNanos) throws InterruptedException {
        long ns = deadlineNanos - SystemClock.elapsedRealtimeNanos();
        if (ns > 0) Thread.sleep(ns / 1_000_000L, (int) (ns % 1_000_000L));
    }

    /** One awaited write-without-response (Android reports completion when the controller took the packet). */
    private static String writeOne(Device device, UUID service, UUID characteristic, String hex) throws InterruptedException {
        CountDownLatch done = new CountDownLatch(1);
        String[] error = { null };
        device.write(service, characteristic, hex, BluetoothGattCharacteristic.WRITE_TYPE_NO_RESPONSE, WRITE_TIMEOUT_MS,
            (CallbackResponse r) -> {
                if (!r.getSuccess()) error[0] = r.getValue();
                done.countDown();
                return Unit.INSTANCE;
            });
        if (!done.await(WRITE_TIMEOUT_MS + 1000, TimeUnit.MILLISECONDS)) return "timeout";
        return error[0];
    }

    @SuppressWarnings("unchecked")
    private Device findDevice(String deviceId) throws ReflectiveOperationException {
        PluginHandle handle = getBridge().getPlugin("BluetoothLe");
        if (handle == null) throw new IllegalStateException("BluetoothLe plugin not registered");
        Object ble = handle.getInstance();
        Field f = ble.getClass().getDeclaredField("deviceMap");
        f.setAccessible(true);
        Map<String, Device> map = (Map<String, Device>) f.get(ble);
        return map == null ? null : map.get(deviceId);
    }
}
