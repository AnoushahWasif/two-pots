package io.github.anoushahwasif.twopots;

import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import org.junit.Test;

public class BankFilterTest {
    @Test
    public void takesTheBanksPaymentMessages() {
        assertTrue(BankFilter.accepts("8810", "your BAHL A/C **0000 has been credited with Rs.67.00 via Fund Transfer", ""));
        assertTrue(BankFilter.accepts("Bank AL Habib", "Card used for PKR 500", ""));
        assertTrue(BankFilter.accepts("BAHL", "PKR 500 debited. Never share your OTP.", ""));
    }

    @Test
    public void takesSendersAddedByHand() {
        assertTrue(BankFilter.accepts("+92 300-0000000", "Card used for PKR 500", "1234, 923000000000"));
        assertFalse(BankFilter.accepts("9230", "Card used for PKR 500", "1234, 923000000000"));
    }

    @Test
    public void leavesEverythingElseAlone() {
        assertFalse(BankFilter.accepts("Ali", "Send me Rs 500", ""));
        assertFalse(BankFilter.accepts("Ali", "Send me Rs 500", " , "));
        assertFalse(BankFilter.accepts("BAHL", "Eid Mubarak", ""));
        assertFalse(BankFilter.accepts("BAHL", "OTP for PKR 500 is 123456", ""));
        assertFalse(BankFilter.accepts("HBL", "PKR 500 debited", ""));
    }
}
