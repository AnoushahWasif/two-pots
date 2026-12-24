package io.github.anoushahwasif.twopots;

import android.app.Activity;
import android.app.NotificationManager;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Bundle;
import android.widget.Toast;

import androidx.browser.trusted.TrustedWebActivityIntentBuilder;

import com.google.androidbrowserhelper.trusted.TwaLauncher;

/** Opens the web app full screen in Chrome, with any waiting bank messages after the # in the address. */
public class MainActivity extends Activity {
    private static final String APP = "https://anoushahwasif.github.io/two-pots/";
    private static final String CHROME = "com.android.chrome";
    private TwaLauncher launcher;
    private boolean leaving;

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        Inbox inbox = new Inbox(this);
        if (BuildConfig.READS_SMS && !inbox.asked()) {
            // Not the root means the question is already on screen underneath.
            if (isTaskRoot()) startActivity(new Intent(this, SetupActivity.class));
            finish();
            return;
        }
        if (!hasChrome()) {
            Toast.makeText(this, R.string.no_browser, Toast.LENGTH_LONG).show();
            finish();
            return;
        }
        String messages = inbox.next();
        if (!isTaskRoot()) {
            // The page is already open underneath. Go back to it as it was, or start it again if there's something to hand over.
            if (messages != null) startActivity(fresh(this));
            finish();
            return;
        }
        getSystemService(NotificationManager.class).cancel(SmsReceiver.NOTICE);

        Uri address = Uri.parse(messages == null ? APP : APP + "#sms=" + Uri.encode(messages));
        launcher = new TwaLauncher(this, CHROME);
        launcher.launch(new TrustedWebActivityIntentBuilder(address), null, null, () -> {
            if (messages != null) inbox.remove(messages);
            leaving = true;
        });
    }

    static Intent fresh(Context context) {
        return new Intent(context, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TASK);
    }

    @Override
    protected void onStop() {
        super.onStop();
        // Chrome is on top now. Staying would leave an empty screen behind the back button.
        if (leaving) finish();
    }

    @Override
    protected void onDestroy() {
        if (launcher != null) launcher.destroy();
        super.onDestroy();
    }

    // Always Chrome, so the app shares the connection already set up there.
    private boolean hasChrome() {
        try {
            return getPackageManager().getApplicationInfo(CHROME, 0).enabled;
        } catch (PackageManager.NameNotFoundException missing) {
            return false;
        }
    }
}
