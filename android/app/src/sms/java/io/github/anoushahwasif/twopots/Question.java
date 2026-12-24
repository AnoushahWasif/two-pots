package io.github.anoushahwasif.twopots;

import android.content.Context;
import android.content.Intent;

/** What to ask before opening the page: whether to read bank messages, once. */
final class Question {
    private Question() {}

    static Intent toAsk(Context context) {
        return new Inbox(context).asked() ? null : new Intent(context, SetupActivity.class);
    }
}
