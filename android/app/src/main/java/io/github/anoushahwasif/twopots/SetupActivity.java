package io.github.anoushahwasif.twopots;

import android.Manifest;
import android.app.Activity;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.Settings;
import android.view.View;
import android.view.WindowInsets;
import android.widget.Button;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;

/** Asks whether this phone should read the bank's messages. Reached later by long-pressing the app's icon. */
public class SetupActivity extends Activity {
    private EditText senders;
    private TextView blocked;
    private Button appInfo;

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        int gap = Math.round(24 * getResources().getDisplayMetrics().density);
        LinearLayout page = new LinearLayout(this);
        page.setOrientation(LinearLayout.VERTICAL);
        page.setPadding(gap, gap * 2, gap, gap);

        page.addView(text(R.string.setup_title, 26));
        page.addView(text(R.string.setup_text, 17));
        senders = new EditText(this);
        senders.setId(View.generateViewId());
        senders.setText(new Inbox(this).senders());
        TextView label = text(R.string.setup_senders, 15);
        label.setLabelFor(senders.getId());
        page.addView(label);
        page.addView(senders);
        blocked = text(R.string.setup_blocked, 16);
        blocked.setVisibility(View.GONE);
        page.addView(blocked);
        appInfo = button(R.string.setup_app_info, view -> startActivity(
                new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.fromParts("package", getPackageName(), null))));
        appInfo.setVisibility(View.GONE);
        page.addView(appInfo);
        page.addView(button(R.string.setup_yes, view -> turnOn()));
        page.addView(button(R.string.setup_no, view -> done(false)));

        ScrollView scroll = new ScrollView(this);
        scroll.addView(page);
        // Newer Android draws apps under the status and navigation bars.
        scroll.setOnApplyWindowInsetsListener((view, insets) -> {
            if (Build.VERSION.SDK_INT >= 30) {
                android.graphics.Insets bars = insets.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.ime());
                view.setPadding(bars.left, bars.top, bars.right, bars.bottom);
            }
            return insets;
        });
        setContentView(scroll);
    }

    private TextView text(int words, int size) {
        TextView view = new TextView(this);
        view.setText(words);
        view.setTextSize(size);
        view.setPadding(0, 0, 0, Math.round(16 * getResources().getDisplayMetrics().density));
        return view;
    }

    private Button button(int words, View.OnClickListener action) {
        Button view = new Button(this);
        view.setText(words);
        view.setAllCaps(false);
        view.setTextSize(17);
        view.setOnClickListener(action);
        return view;
    }

    private void turnOn() {
        if (allowed()) {
            done(true);
            return;
        }
        requestPermissions(Build.VERSION.SDK_INT >= 33
                ? new String[] {Manifest.permission.RECEIVE_SMS, Manifest.permission.POST_NOTIFICATIONS}
                : new String[] {Manifest.permission.RECEIVE_SMS}, 1);
    }

    private boolean allowed() {
        return checkSelfPermission(Manifest.permission.RECEIVE_SMS) == PackageManager.PERMISSION_GRANTED;
    }

    @Override
    public void onRequestPermissionsResult(int request, String[] permissions, int[] results) {
        if (allowed()) {
            done(true);
        } else {
            blocked.setVisibility(View.VISIBLE);
            appInfo.setVisibility(View.VISIBLE);
        }
    }

    private void done(boolean on) {
        new Inbox(this).choose(on, senders.getText().toString().trim());
        startActivity(new Intent(this, MainActivity.class));
        finish();
    }
}
