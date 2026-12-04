---
title: generateRecoveryCodes
group: server
since: 1.15.0
description: Generates and checks readable 80-bit second-factor recovery codes, storing only their SHA-256.
symbols:
  - "@meekojs/meeko/auth#generateRecoveryCodes"
  - "@meekojs/meeko/auth#verifyRecoveryCode"
types:
  - "@meekojs/meeko/auth#RecoveryCodeOptions"
  - "@meekojs/meeko/auth#RecoveryCodeSet"
related:
  - "@meekojs/meeko/auth#verifyTotp"
  - "@meekojs/meeko/auth#LoginGuard"
  - docs/framework-auth-accounts.md#códigos-de-recuperación
source-hash: 69347274d7aaff50500e48a221644aa16c8c27b788e151e725b211db7414446d
---

`generateRecoveryCodes()` creates the codes the user keeps to get in if they lose their phone: 10 codes like `7k2m-q9xd-4hpt-z1ca`, in the Crockford base32 alphabet (without `i`, `l`, `o` or `u`), with 80 random bits each. It returns the codes, which are shown only once, and the SHA-256 of each one, which is what gets stored.

`verifyRecoveryCode(code, digests)` normalizes what the user typed (uppercase, spaces and hyphens; `o` as `0`, `i` and `l` as `1`), compares it in constant time with all the digests and returns the index of the one that matches, to delete it, or `undefined`.

## Usage

<!-- no-check -->

```ts
// server/api/account/totp/confirm.post.ts (fragmento)
import { generateRecoveryCodes } from "@meekojs/meeko/auth";

const { codes, digests } = await generateRecoveryCodes();
await saveRecoveryCodes(userId, digests); // INSERT INTO user_recovery_codes (user_id, digest) …
return { recoveryCodes: [...codes] }; // se muestran una vez
```

## Parameters

`generateRecoveryCodes(options?)`:

| Option   | Type     | Default | Description                                                                           |
| -------- | -------- | ------- | ------------------------------------------------------------------------------------- |
| `count`  | `number` | `10`    | How many codes, from 1 to 50.                                                         |
| `groups` | `number` | `4`     | Groups of 4 characters per code, from 3 (60 bits) to 8 (160 bits); 20 bits per group. |

`verifyRecoveryCode(code, digests)`: `code` is what the user typed (at most 64 characters); `digests`, the account's stored digests, at most 100.

## Return value

| Function                | Returns                                                                                                         |
| ----------------------- | --------------------------------------------------------------------------------------------------------------- |
| `generateRecoveryCodes` | `Promise<{ codes, digests }>`: the codes in the clear and the base64url SHA-256 of each one, in the same order. |
| `verifyRecoveryCode`    | `Promise<number \| undefined>`: the code's index in `digests`, or `undefined`.                                  |

## Examples

### Redeeming a code

```ts
import { generateRecoveryCodes, verifyRecoveryCode } from "@meekojs/meeko/auth";

const { codes, digests } = await generateRecoveryCodes();
const index = await verifyRecoveryCode(codes[3]!.toUpperCase().replaceAll("-", " "), digests); // 3
const remaining = digests.filter((_, position) => position !== index);
```

### Deleting the code with a conditional write

<!-- no-check -->

```ts
const digests = await listRecoveryCodes(userId); // SELECT digest … ORDER BY digest
const index = await verifyRecoveryCode(body.code, digests);
// DELETE FROM user_recovery_codes WHERE user_id = $1 AND digest = $2: rowCount 1 = este canje gana.
const won = index !== undefined && (await deleteRecoveryCode(userId, digests[index]!));
```

Two simultaneous requests with the same code find the same index; only the one that deletes the row must grant access.

## Common mistakes

### Storing the codes in the clear

<!-- no-check -->

```ts bad
const { codes } = await generateRecoveryCodes();
await saveRecoveryCodes(userId, codes);
```

There is no error, but whoever reads the table gets into any account. Store `digests`.

<!-- no-check -->

```ts good
const { codes, digests } = await generateRecoveryCodes();
await saveRecoveryCodes(userId, digests);
```

### Too many digests

```ts bad
await verifyRecoveryCode(code, allDigestsOfEveryUser);
```

`RangeError: Recovery code digests must be an array of at most 100 strings`. The list is one account's.

<!-- no-check -->

```ts good
await verifyRecoveryCode(code, await listRecoveryCodes(userId));
```

## Notes

- **Why SHA-256 and not scrypt.** A person chooses a password and a dictionary finds it in a leaked SHA-256; a code has 80 random bits, and going through half of 2^80 digests at 10^10 per second would take more than a million GPU-years. A slow digest adds nothing and would cost 128 MiB per code and per attempt.
- **Attempt limit.** Use the same second-factor [`LoginGuard`](/en/docs/reference/loginguard) as TOTP, so that the attempts of both paths count together.
- **Domain.** The digest is that of `meeko:recovery-code:v1:` followed by the normalized code, different from the SHA-256 of the same text in another system.
- **Notices.** Notify the user by email when a code is used and offer to regenerate them when few remain.
