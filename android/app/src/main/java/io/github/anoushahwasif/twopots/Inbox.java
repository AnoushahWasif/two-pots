package io.github.anoushahwasif.twopots;

import android.content.Context;
import android.content.SharedPreferences;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.util.UUID;

/** Messages waiting to be handed to the web app, and this phone's choices. */
final class Inbox {
    /** The notification that says something is waiting. */
    static final int NOTICE = 1;
    private static final int MOST_AT_ONCE = 20;
    private final SharedPreferences prefs;

    Inbox(Context context) {
        prefs = context.getSharedPreferences("inbox", Context.MODE_PRIVATE);
    }

    boolean asked() {
        return prefs.contains("on");
    }

    boolean isOn() {
        return prefs.getBoolean("on", false);
    }

    String senders() {
        return prefs.getString("senders", "");
    }

    void choose(boolean on, String senders) {
        prefs.edit().putBoolean("on", on).putString("senders", senders).commit();
    }

    synchronized void add(String text, long receivedAt) {
        try {
            JSONObject message = new JSONObject()
                    .put("id", UUID.randomUUID().toString())
                    .put("at", receivedAt)
                    .put("text", text.length() > 1000 ? text.substring(0, 1000) : text);
            prefs.edit().putString("waiting", waiting().put(message).toString()).commit();
        } catch (JSONException error) {
            throw new IllegalStateException(error);
        }
    }

    /** The oldest waiting messages as JSON, or null. They stay here until {@link #remove} is called. */
    String next() {
        JSONArray all = waiting();
        if (all.length() == 0) return null;
        JSONArray some = new JSONArray();
        for (int i = 0; i < Math.min(all.length(), MOST_AT_ONCE); i++) some.put(all.opt(i));
        return some.toString();
    }

    synchronized void remove(String handedOver) {
        try {
            int count = new JSONArray(handedOver).length();
            JSONArray all = waiting();
            JSONArray left = new JSONArray();
            for (int i = count; i < all.length(); i++) left.put(all.opt(i));
            prefs.edit().putString("waiting", left.toString()).commit();
        } catch (JSONException error) {
            throw new IllegalStateException(error);
        }
    }

    private JSONArray waiting() {
        try {
            return new JSONArray(prefs.getString("waiting", "[]"));
        } catch (JSONException error) {
            return new JSONArray();
        }
    }
}
