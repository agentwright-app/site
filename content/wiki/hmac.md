---
title: HMAC
slug: hmac
summary: HMAC is a method for computing an authentication code for a message from a secret key and a cryptographic hash function such as SHA-256. Anyone who holds the key can recompute the code and so check that the message came from another holder of the key and was not changed. Webhook signatures are commonly HMACs.
kind: term
ring: 3
category: Security
aliases: [hash-based message authentication code, HMAC-SHA256, HMAC-SHA-256]
related: [webhook-signature-verification, constant-time-comparison, replay-attack, api-keys]
figure: hmac-box.svg
figure_caption: The key is mixed in twice, around an inner and an outer hash.
sources:
  - title: "RFC 2104: HMAC: Keyed-Hashing for Message Authentication"
    url: https://www.rfc-editor.org/rfc/rfc2104
    read: 2026-12-29
  - title: "RFC 4231: Identifiers and Test Vectors for HMAC-SHA-224, HMAC-SHA-256, HMAC-SHA-384, and HMAC-SHA-512"
    url: https://www.rfc-editor.org/rfc/rfc4231
    read: 2026-12-29
  - title: "NIST SP 800-224 (initial public draft): Keyed-Hash Message Authentication Code (HMAC)"
    url: https://csrc.nist.gov/pubs/sp/800/224/ipd
    read: 2026-12-29
  - title: "Bellare, Canetti and Krawczyk: Keying Hash Functions for Message Authentication"
    url: https://cseweb.ucsd.edu/~mihir/papers/kmd5.pdf
    read: 2026-12-29
  - title: Standard Webhooks specification
    url: https://github.com/standard-webhooks/standard-webhooks/blob/main/spec/standard-webhooks.md
    read: 2026-12-29
  - title: Receive Stripe events in your webhook endpoint - Stripe Docs
    url: https://docs.stripe.com/webhooks
    read: 2026-12-29
  - title: Validating webhook deliveries - GitHub Docs
    url: https://docs.github.com/en/webhooks/using-webhooks/validating-webhook-deliveries
    read: 2026-12-29
  - title: Crypto module - Node.js documentation
    url: https://nodejs.org/api/crypto.html
    read: 2026-12-29
  - title: "RFC 6151: Updated Security Considerations for the MD5 Message-Digest and the HMAC-MD5 Algorithms"
    url: https://www.rfc-editor.org/rfc/rfc6151
    read: 2026-12-29
updated: 2027-01-01
publish: 2027-01-01
---

## Overview

A plain hash such as SHA-256 shows whether a message has changed, but anyone can compute it. An attacker who alters the message simply computes a new hash. A message authentication code adds a secret: only someone with the key can produce a valid code, usually called a *tag*. HMAC builds such a code from an existing hash function without modifying it.

It was described by Mihir Bellare, Ran Canetti and Hugo Krawczyk in 1996[^4] and published as RFC 2104 in February 1997.[^1] The name of the hash is usually added, as in HMAC-SHA-256. Its best-known use in web applications is [[webhook-signature-verification|webhook signature verification]], where Stripe, GitHub and the Standard Webhooks scheme all use HMAC with SHA-256.[^5][^6][^7]

Although such tags are called signatures, sender and receiver share the same key. Each could have produced the tag, so an HMAC does not prove to a third party which of the two wrote the message. The Standard Webhooks specification also defines asymmetric signatures, in which the receiver holds only a public key.[^5]

## Construction

For a hash function H with a block size of B bytes, RFC 2104 defines:[^1]

```text
HMAC(K, text) = H( (K0 XOR opad) || H( (K0 XOR ipad) || text ) )
```

`||` means joining bytes. `K0` is the key brought to exactly B bytes: a shorter key is filled up with zero bytes, a longer one is hashed first and then filled up. `ipad` is the byte 0x36 repeated B times, and `opad` is 0x5C repeated B times.[^1] For SHA-256, B is 64 bytes and the result has 32.

![The key block is XORed with ipad and hashed with the message; the result is hashed again with the key block XORed with opad.](figure:hmac-construction.svg "The inner hash covers the message, the outer hash covers the inner result.")

The message is read only once, in the inner hash. The outer hash processes a short, fixed amount of data, so HMAC costs little more than hashing the message.

## Length extension

The obvious shortcut, H(key || message), is unsafe with SHA-256 and other hash functions of the same design. These read their input block by block and carry an internal state from one block to the next. The final hash *is* that state. Whoever knows the hash of a message can load it as the starting state and go on hashing, and so obtains the valid code for the original message with extra data at the end, without knowing the key; only the key's length has to be known or guessed. The authors of HMAC describe this extension attack in their paper.[^4] It is known today as *length extension*.

![Top: with a single hash, the published tag is the internal state, and an attacker continues from it. Bottom: with HMAC, the outer hash hides the inner state.](figure:hmac-length-extension.svg "A single hash can be continued from its result; the outer hash of HMAC prevents this.")

A script written for this entry confirmed the effect: from the SHA-256 of a 16-byte key and the text `plan=free`, it computed a code for the same text followed by padding bytes and `&plan=pro`, which a server checking H(key || message) would accept. The same procedure applied to an HMAC tag failed. In HMAC, the outer hash prevents length extension, because the inner result is never published.[^3]

## Key and tag sizes

- **Key length.** RFC 2104 strongly discourages keys shorter than the hash output, 32 bytes for SHA-256, and says that longer keys do not add significant strength.[^1] NIST SP 800-224, still an initial public draft of June 2024 on 29 December 2026, requires at least 128 bits.[^3] Standard Webhooks asks for 24 to 64 random bytes.[^5]
- **Key quality.** The key should be random. A memorable word can be guessed offline by anyone who has one message and its tag.
- **Truncation.** Tags may be shortened. RFC 2104 recommends keeping at least half of the hash output and no fewer than 80 bits.[^1] The NIST draft sets a minimum of 32 bits and allows fewer than 64 only after a risk analysis.[^3]
- **Hash function.** RFC 6151 says that new protocol designs should not use HMAC with MD5.[^9]

## Use in message verification

**Constant-time comparison.** The receiver computes the tag and compares it with the one received. An ordinary string comparison may stop at the first difference, and the time it takes can reveal how much of a guess was right. GitHub's documentation warns against `==` and names functions such as `crypto.timingSafeEqual`.[^7] That function needs inputs of equal length and throws otherwise.[^8] See [[constant-time-comparison|constant-time comparison]].

**Timestamps.** A tag proves that a message is genuine, not that it is new. A recorded message with its tag remains valid and can be sent again, which is a [[replay-attack|replay attack]]. Many webhook schemes therefore include the time in the authenticated text, and the receiver rejects old messages. Stripe signs the timestamp together with the body, and its libraries allow a difference of five minutes by default.[^6] GitHub's signature covers only the body.[^7] A timestamp that is sent beside the message but not covered by the tag offers no protection, because an attacker can change it.

**Unambiguous input.** When several fields are joined, the boundaries must be clear. Without a separator, `ab` + `c` and `a` + `bc` give the same bytes and hence the same tag. Standard Webhooks joins the id, the timestamp and the body with full stops.[^5]

## Example

The function implements the definition directly and compares the result with three test cases published in RFC 4231[^2] and with the implementation in Node.js. The third case has a key of 131 bytes, longer than a block. It was run with Node.js 22.

```js
import { createHash, createHmac, timingSafeEqual } from "node:crypto";

const sha256 = (...parts) => createHash("sha256").update(Buffer.concat(parts)).digest();

function hmacSha256(key, message) {
  const B = 64;                                    // block size of SHA-256 in bytes
  const k0 = Buffer.alloc(B);                      // zero-padded to B bytes
  (key.length > B ? sha256(key) : key).copy(k0);   // longer keys are hashed first
  const ipad = k0.map((byte) => byte ^ 0x36);
  const opad = k0.map((byte) => byte ^ 0x5c);
  return sha256(opad, sha256(ipad, message));
}

const vectors = [ // RFC 4231, test cases 1, 2 and 6
  [Buffer.alloc(20, 0x0b), "Hi There",
    "b0344c61d8db38535ca8afceaf0bf12b881dc200c9833da726e9376c2e32cff7"],
  [Buffer.from("Jefe"), "what do ya want for nothing?",
    "5bdcc146bf60754e6a042426089575c75a003f089d2739839dec58b964ec3843"],
  [Buffer.alloc(131, 0xaa), "Test Using Larger Than Block-Size Key - Hash Key First",
    "60e431591ee0b67f0d8a26aacbf5b77f8e0bc6213728c5140546040f0ee37f54"],
];
for (const [key, text, published] of vectors) {
  const own = hmacSha256(key, Buffer.from(text));
  const builtIn = createHmac("sha256", key).update(text).digest();
  console.log(own.toString("hex").slice(0, 16), "published:", own.toString("hex") === published,
    "node:crypto:", timingSafeEqual(own, builtIn));
}
```

```text
b0344c61d8db3853 published: true node:crypto: true
5bdcc146bf60754e published: true node:crypto: true
60e431591ee0b67f published: true node:crypto: true
```

The hand-written version is for explanation only. Applications should use the library function `createHmac`.

## Common mistakes

- **Calling a hash with the secret in front an HMAC.** H(key || message) is a different construction and open to length extension.
- **Using the wrong form of the key.** A secret shown in hex or base64 has to be decoded if the scheme says so; otherwise the tags never match.
- **Mixing encodings.** One side sends hex, the other compares base64.
- **Authenticating a re-serialized message.** The tag covers exact bytes, so the raw body has to be used.
- **Keeping one key for several purposes.** A tag made for one use could then be accepted in another.
- **Expecting secrecy.** HMAC does not encrypt. The message remains readable.
