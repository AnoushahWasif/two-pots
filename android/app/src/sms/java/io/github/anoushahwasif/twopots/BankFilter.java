package io.github.anoushahwasif.twopots;

import java.util.Locale;
import java.util.regex.Pattern;

/** Decides which messages are about a payment at the bank. Everything else is dropped without being kept. */
final class BankFilter {
    private static final Pattern BANK = Pattern.compile("\\bBAHL\\b|\\bAL[ -]?HABIB\\b", Pattern.CASE_INSENSITIVE);
    private static final Pattern AMOUNT = Pattern.compile("\\b(PKR|Rs|USD)\\b\\.?\\s*:?\\s*\\d", Pattern.CASE_INSENSITIVE);
    private static final Pattern CODE = Pattern.compile("\\b(OTP|one[- ]time|verification code)\\b", Pattern.CASE_INSENSITIVE);
    private static final Pattern MOVED = Pattern.compile("\\b(debited|credited|withdrawn|received|deposited)\\b", Pattern.CASE_INSENSITIVE);

    private BankFilter() {}

    static boolean accepts(String sender, String text, String otherSenders) {
        if (!AMOUNT.matcher(text).find()) return false;
        if (CODE.matcher(text).find() && !MOVED.matcher(text).find()) return false;
        return BANK.matcher(sender).find() || BANK.matcher(text).find() || listed(sender, otherSenders);
    }

    private static boolean listed(String sender, String otherSenders) {
        String wanted = plain(sender);
        for (String other : otherSenders.split(",")) {
            if (!plain(other).isEmpty() && plain(other).equals(wanted)) return true;
        }
        return false;
    }

    private static String plain(String sender) {
        return sender.replaceAll("[\\s+-]", "").toLowerCase(Locale.ROOT);
    }
}
