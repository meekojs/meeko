---
title: verifyTotp
group: server
since: 1.15.0
description: Checks a TOTP code from an authenticator app (RFC 6238) with a drift window, constant-time comparison and replay protection.
symbols:
  - "@meekojs/meeko/auth#verifyTotp"
  - "@meekojs/meeko/auth#generateTotpSecret"
  - "@meekojs/meeko/auth#totpUri"
  - "@meekojs/meeko/auth#generateTotp"
types:
  - "@meekojs/meeko/auth#TotpVerifyOptions"
  - "@meekojs/meeko/auth#TotpMatch"
  - "@meekojs/meeko/auth#TotpUriOptions"
  - "@meekojs/meeko/auth#TotpOptions"
  - "@meekojs/meeko/auth#TotpGenerateOptions"
  - "@meekojs/meeko/auth#TotpAlgorithm"
related:
  - "@meekojs/meeko/auth#generateRecoveryCodes"
  - "@meekojs/meeko/auth#LoginGuard"
  - docs/framework-auth-accounts.md#totp
  - docs/framework-auth-accounts.md#alta-un-secreto-pendiente-confirmado-con-un-primer-código
  - docs/framework-auth-accounts.md#inicio-de-sesión-en-dos-pasos
source-hash: 5d47a48ad55b9817775fcb2a1d72ba299b61daa7fad77efcd9f5e348dca7bb55
---

`verifyTotp(code, secret, options?)` checks the 6-digit code from Google Authenticator, 1Password, Authy or Aegis. It returns `{ step, drift }` if valid, or `undefined`. It computes HOTP (RFC 4226) with Web Crypto's HMAC over the steps within `±window` of the current one and compares them all in constant time.

With `lastUsedStep`, a code from that step or an earlier one is not valid, even if correct: save the returned `step` with a conditional write before granting access and the same code will not work twice. The other functions complete enrollment: `generateTotpSecret()` creates the secret, `totpUri()` the QR code's `otpauth://` URI and `generateTotp()` computes the code for an instant, for tests.

## Usage

<!-- no-check -->

```ts
// server/api/auth/mfa.post.ts (fragmento)
import { verifyTotp } from "@meekojs/meeko/auth";

const totp = await findTotp(userId); // { secret, lastStep }
const match = await verifyTotp(body.code, totp.secret, { lastUsedStep: totp.lastStep ?? undefined });
// UPDATE users SET totp_last_step = $2 WHERE id = $1 AND (totp_last_step IS NULL OR totp_last_step < $2)
const accepted = match !== undefined && (await advanceTotpStep(userId, match.step));
```

## Parameters

`verifyTotp(code, secret, options?)`:

| Parameter              | Type                             | Default      | Description                                                                                                           |
| ---------------------- | -------------------------------- | ------------ | --------------------------------------------------------------------------------------------------------------------- |
| `code`                 | `string`                         | required     | What the user typed; spaces are ignored.                                                                              |
| `secret`               | `string \| Uint8Array`           | required     | The RFC 4648 base32 secret (case-insensitive, with or without spaces, hyphens and `=`) or its bytes; 16 to 128 bytes. |
| `options.window`       | `number`                         | `1`          | Steps accepted before and after the current one, from 0 to 10.                                                        |
| `options.lastUsedStep` | `number`                         | none         | The `step` of the last accepted code; that step and earlier ones are not valid.                                       |
| `options.algorithm`    | `"SHA1" \| "SHA256" \| "SHA512"` | `"SHA1"`     | The HMAC function.                                                                                                    |
| `options.digits`       | `6 \| 7 \| 8`                    | `6`          | Digits of the code.                                                                                                   |
| `options.period`       | `number`                         | `30`         | Seconds of each step, from 15 to 300.                                                                                 |
| `options.now`          | `number`                         | `Date.now()` | Moment of the check, in milliseconds.                                                                                 |

`totpUri({ secret, issuer, account, algorithm?, digits?, period? })`: `issuer` (1 to 100 characters) and `account` (1 to 200) cannot contain `:` or control characters.

## Return value

| Function             | Returns                                                                                                                                                         |
| -------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `verifyTotp`         | `Promise<{ step, drift } \| undefined>`: `step` is the code's step and `drift`, its difference from the current one (`-1`, `0` or `1` with the default window). |
| `generateTotpSecret` | 32 base32 characters: 20 random bytes (160 bits).                                                                                                               |
| `totpUri`            | `otpauth://totp/Issuer:account?secret=…&issuer=Issuer`, with `encodeURIComponent`; `algorithm`, `digits` and `period` only if they are not the defaults.        |
| `generateTotp`       | `Promise<string>`: the code for the instant `now`.                                                                                                              |

## Examples

### Enrollment: the QR code's URI

```ts
import { generateTotpSecret, totpUri } from "@meekojs/meeko/auth";

const secret = generateTotpSecret();
const uri = totpUri({ secret, issuer: "Example", account: "ada@example.com" });
// otpauth://totp/Example:ada%40example.com?secret=…&issuer=Example
```

Save `secret` as pending and activate it when the user confirms a first code with `verifyTotp`; see [Enrollment](../../framework-auth-accounts.md#enrollment-a-pending-secret-confirmed-with-a-first-code).

### Replay of a code

```ts
import { generateTotp, generateTotpSecret, verifyTotp } from "@meekojs/meeko/auth";

const secret = generateTotpSecret();
const code = await generateTotp(secret);
const first = await verifyTotp(code, secret); // { step, drift: 0 }
const again = await verifyTotp(code, secret, { lastUsedStep: first?.step }); // undefined
```

### RFC 6238 vectors

```ts
import { generateTotp } from "@meekojs/meeko/auth";

const seed = new TextEncoder().encode("12345678901234567890");
await generateTotp(seed, { digits: 8, now: 59_000 }); // "94287082"
```

## Common mistakes

### A secret that is not base32

```ts bad
await verifyTotp("123456", "my-secret!");
```

`TypeError: TOTP secret must be RFC 4648 base32 text or a Uint8Array`. A badly stored secret is a configuration failure, not an incorrect code: the route answers `500` instead of `401`.

<!-- no-check -->

```ts good
await verifyTotp("123456", account.totpSecret); // el texto de generateTotpSecret()
```

### A `:` in the issuer

```ts bad
totpUri({ secret, issuer: "Example: Admin", account: "ada@example.com" });
```

`TypeError: TOTP issuer must be 1 to 100 characters without ":" or control characters`. The `:` separates issuer and account in the URI's label.

<!-- no-check -->

```ts good
totpUri({ secret, issuer: "Example Admin", account: "ada@example.com" });
```

### Checking the step and saving it separately

<!-- no-check -->

```ts bad
const match = await verifyTotp(code, totp.secret, { lastUsedStep: totp.lastStep });
if (match) await db.run("UPDATE users SET totp_last_step = ? WHERE id = ?", match.step, userId);
```

There is no error, but two requests with the same code read the same `lastStep` and both pass.

<!-- no-check -->

```ts good
const match = await verifyTotp(code, totp.secret, { lastUsedStep: totp.lastStep });
const won = match && (await db.run("UPDATE users SET totp_last_step = ?2 WHERE id = ?1 AND (totp_last_step IS NULL OR totp_last_step < ?2)", userId, match.step)).changes === 1;
```

## Notes

- **Attempt limit.** A 6-digit code can be guessed: combine `verifyTotp` with the second factor's own [`LoginGuard`](/en/docs/reference/loginguard), with `maxAttempts`.
- **Compatibility.** `SHA256`, `SHA512`, 7 or 8 digits and another `period` exist, but several popular apps ignore them and generate other codes: do not change them without knowing which app your users will use.
- **Secret.** Whoever has it generates valid codes: encrypt it at rest and do not write the secret or the URI to logs.
- **Constant time.** All the steps in the window are computed and compared, whether one matches or not.
- **Portability.** Web Crypto: Node, Bun, Deno, Workers and browsers.
