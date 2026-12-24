package io.github.anoushahwasif.twopots;

import android.content.Context;
import android.content.Intent;

/** This version doesn't read messages, so there's nothing to ask. */
final class Question {
    private Question() {}

    static Intent toAsk(Context context) {
        return null;
    }
}
