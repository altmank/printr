package tools.printr.app;

import android.os.Bundle;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(PrintrBlePlugin.class); // local plugin: native print-job streaming
        registerPlugin(PrintrUpdatePlugin.class); // local plugin: self-update (download, verify, system installer)
        super.onCreate(savedInstanceState);
    }
}
