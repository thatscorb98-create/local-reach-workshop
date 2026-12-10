// A hard stop for the sender. When a message bounces, or the sender refuses a
// recipient, the batch stops at once. The failed send is not counted, and the
// reason goes to the send log.
//
// The check reads the error text of the sender. SMTP and the API senders put
// the reason in the message, so no extra request is needed.

export type StopKind = '' | 'bounce' | 'refusal';

export interface SendStopVerdict {
  stop: boolean;
  kind: StopKind;
  /** True when the address is bad, so the lead is marked bounced. */
  markBounced: boolean;
  note: string;
}

// A bounce: the address does not exist, or the mailbox will not take the mail.
const BOUNCE = [
  /\b55[0-4]\b/,
  /5\.[0-9]\.[0-9]/,
  /user unknown/i,
  /unknown user/i,
  /no such user/i,
  /does not exist/i,
  /recipient address rejected/i,
  /address rejected/i,
  /mailbox (unavailable|full|not found)/i,
  /invalid recipient/i,
  /undeliverable/i,
  /bounce/i,
];

// A refusal: the sender will not hand the message to this address.
const REFUSAL = [
  /recipient refused/i,
  /refused/i,
  /rejected by/i,
  /blocked/i,
  /suppressed/i,
  /blacklist/i,
  /spam/i,
  /not permitted/i,
  /policy/i,
  /complaint/i,
  /invalid email/i,
];

export function sendStop(message: string): SendStopVerdict {
  const text = String(message ?? '');
  if (BOUNCE.some((re) => re.test(text))) {
    return { stop: true, kind: 'bounce', markBounced: true, note: `Bounce: ${text}. The batch stops here, and this send is not counted.` };
  }
  if (REFUSAL.some((re) => re.test(text))) {
    return { stop: true, kind: 'refusal', markBounced: false, note: `Sender refused the recipient: ${text}. The batch stops here, and this send is not counted.` };
  }
  return { stop: false, kind: '', markBounced: false, note: text };
}
