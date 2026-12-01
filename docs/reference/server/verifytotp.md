---
title: verifyTotp
group: server
since: 1.15.0
description: Comprueba un código TOTP de una aplicación de autenticación (RFC 6238) con ventana de deriva, comparación en tiempo constante y protección contra la repetición.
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
---

`verifyTotp(code, secret, options?)` comprueba el código de 6 dígitos de Google Authenticator, 1Password, Authy o Aegis. Devuelve `{ step, drift }` si vale, o `undefined`. Calcula HOTP (RFC 4226) con el HMAC de Web Crypto sobre los pasos de `±window` alrededor del actual y los compara todos en tiempo constante.

Con `lastUsedStep`, un código de ese paso o de uno anterior no vale, aunque sea correcto: guarde el `step` devuelto con una escritura condicional antes de dar acceso y el mismo código no servirá dos veces. Las demás funciones completan el alta: `generateTotpSecret()` crea el secreto, `totpUri()` el URI `otpauth://` del código QR y `generateTotp()` calcula el código de un instante, para pruebas.

## Uso

<!-- no-check -->

```ts
// server/api/auth/mfa.post.ts (fragmento)
import { verifyTotp } from "@meekojs/meeko/auth";

const totp = await findTotp(userId); // { secret, lastStep }
const match = await verifyTotp(body.code, totp.secret, { lastUsedStep: totp.lastStep ?? undefined });
// UPDATE users SET totp_last_step = $2 WHERE id = $1 AND (totp_last_step IS NULL OR totp_last_step < $2)
const accepted = match !== undefined && (await advanceTotpStep(userId, match.step));
```

## Parámetros

`verifyTotp(code, secret, options?)`:

| Parámetro              | Tipo                             | Por defecto  | Descripción                                                                                                                     |
| ---------------------- | -------------------------------- | ------------ | ------------------------------------------------------------------------------------------------------------------------------- |
| `code`                 | `string`                         | obligatorio  | Lo que escribió el usuario; se ignoran los espacios.                                                                            |
| `secret`               | `string \| Uint8Array`           | obligatorio  | El secreto en base32 de RFC 4648 (sin distinguir mayúsculas, con o sin espacios, guiones y `=`) o sus bytes; de 16 a 128 bytes. |
| `options.window`       | `number`                         | `1`          | Pasos aceptados antes y después del actual, de 0 a 10.                                                                          |
| `options.lastUsedStep` | `number`                         | ninguno      | El `step` del último código aceptado; ese paso y los anteriores no valen.                                                       |
| `options.algorithm`    | `"SHA1" \| "SHA256" \| "SHA512"` | `"SHA1"`     | La función HMAC.                                                                                                                |
| `options.digits`       | `6 \| 7 \| 8`                    | `6`          | Dígitos del código.                                                                                                             |
| `options.period`       | `number`                         | `30`         | Segundos de cada paso, de 15 a 300.                                                                                             |
| `options.now`          | `number`                         | `Date.now()` | Instante de la comprobación, en milisegundos.                                                                                   |

`totpUri({ secret, issuer, account, algorithm?, digits?, period? })`: `issuer` (de 1 a 100 caracteres) y `account` (de 1 a 200) no pueden contener `:` ni caracteres de control.

## Valor devuelto

| Función              | Devuelve                                                                                                                                                   |
| -------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `verifyTotp`         | `Promise<{ step, drift } \| undefined>`: `step` es el paso del código y `drift`, su diferencia con el actual (`-1`, `0` o `1` con la ventana por defecto). |
| `generateTotpSecret` | 32 caracteres base32: 20 bytes aleatorios (160 bits).                                                                                                      |
| `totpUri`            | `otpauth://totp/Emisor:cuenta?secret=…&issuer=Emisor`, con `encodeURIComponent`; `algorithm`, `digits` y `period` sólo si no son los de por defecto.       |
| `generateTotp`       | `Promise<string>`: el código del instante `now`.                                                                                                           |

## Ejemplos

### Alta: el URI del código QR

```ts
import { generateTotpSecret, totpUri } from "@meekojs/meeko/auth";

const secret = generateTotpSecret();
const uri = totpUri({ secret, issuer: "Example", account: "ada@example.com" });
// otpauth://totp/Example:ada%40example.com?secret=…&issuer=Example
```

Guarde `secret` como pendiente y actívelo cuando el usuario confirme un primer código con `verifyTotp`; véase [Alta](../../framework-auth-accounts.md#alta-un-secreto-pendiente-confirmado-con-un-primer-código).

### La repetición de un código

```ts
import { generateTotp, generateTotpSecret, verifyTotp } from "@meekojs/meeko/auth";

const secret = generateTotpSecret();
const code = await generateTotp(secret);
const first = await verifyTotp(code, secret); // { step, drift: 0 }
const again = await verifyTotp(code, secret, { lastUsedStep: first?.step }); // undefined
```

### Vectores de RFC 6238

```ts
import { generateTotp } from "@meekojs/meeko/auth";

const seed = new TextEncoder().encode("12345678901234567890");
await generateTotp(seed, { digits: 8, now: 59_000 }); // "94287082"
```

## Errores comunes

### Un secreto que no es base32

```ts bad
await verifyTotp("123456", "my-secret!");
```

`TypeError: TOTP secret must be RFC 4648 base32 text or a Uint8Array`. Un secreto mal guardado es un fallo de configuración, no un código incorrecto: la ruta responde `500` en lugar de `401`.

<!-- no-check -->

```ts good
await verifyTotp("123456", account.totpSecret); // el texto de generateTotpSecret()
```

### Un `:` en el emisor

```ts bad
totpUri({ secret, issuer: "Example: Admin", account: "ada@example.com" });
```

`TypeError: TOTP issuer must be 1 to 100 characters without ":" or control characters`. El `:` separa emisor y cuenta en la etiqueta del URI.

<!-- no-check -->

```ts good
totpUri({ secret, issuer: "Example Admin", account: "ada@example.com" });
```

### Comprobar el paso y guardarlo por separado

<!-- no-check -->

```ts bad
const match = await verifyTotp(code, totp.secret, { lastUsedStep: totp.lastStep });
if (match) await db.run("UPDATE users SET totp_last_step = ? WHERE id = ?", match.step, userId);
```

No hay error, pero dos peticiones con el mismo código leen el mismo `lastStep` y las dos pasan.

<!-- no-check -->

```ts good
const match = await verifyTotp(code, totp.secret, { lastUsedStep: totp.lastStep });
const won = match && (await db.run("UPDATE users SET totp_last_step = ?2 WHERE id = ?1 AND (totp_last_step IS NULL OR totp_last_step < ?2)", userId, match.step)).changes === 1;
```

## Notas

- **Límite de intentos.** Un código de 6 dígitos se adivina: combine `verifyTotp` con un [`LoginGuard`](/docs/reference/loginguard) propio del segundo factor, con `maxAttempts`.
- **Compatibilidad.** `SHA256`, `SHA512`, 7 u 8 dígitos y otro `period` existen, pero varias aplicaciones populares los ignoran y generan otros códigos: no los cambie sin saber qué aplicación usarán sus usuarios.
- **Secreto.** Quien lo tiene genera códigos válidos: cífrelo en reposo y no escriba el secreto ni el URI en registros.
- **Tiempo constante.** Se calculan y comparan todos los pasos de la ventana, coincida uno o no.
- **Portabilidad.** Web Crypto: Node, Bun, Deno, Workers y navegadores.
