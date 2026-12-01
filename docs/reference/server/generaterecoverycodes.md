---
title: generateRecoveryCodes
group: server
since: 1.15.0
description: Genera y comprueba códigos de recuperación del segundo factor, de 80 bits y legibles, guardando sólo su SHA-256.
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
---

`generateRecoveryCodes()` crea los códigos que el usuario guarda para entrar si pierde el teléfono: 10 códigos como `7k2m-q9xd-4hpt-z1ca`, en el alfabeto base32 de Crockford (sin `i`, `l`, `o` ni `u`), con 80 bits aleatorios cada uno. Devuelve los códigos, que se muestran una sola vez, y el SHA-256 de cada uno, que es lo que se guarda.

`verifyRecoveryCode(code, digests)` normaliza lo que escribió el usuario (mayúsculas, espacios y guiones; `o` como `0`, `i` y `l` como `1`), lo compara en tiempo constante con todos los resúmenes y devuelve el índice del que coincide, para borrarlo, o `undefined`.

## Uso

<!-- no-check -->

```ts
// server/api/account/totp/confirm.post.ts (fragmento)
import { generateRecoveryCodes } from "@meekojs/meeko/auth";

const { codes, digests } = await generateRecoveryCodes();
await saveRecoveryCodes(userId, digests); // INSERT INTO user_recovery_codes (user_id, digest) …
return { recoveryCodes: [...codes] }; // se muestran una vez
```

## Parámetros

`generateRecoveryCodes(options?)`:

| Opción   | Tipo     | Por defecto | Descripción                                                                          |
| -------- | -------- | ----------- | ------------------------------------------------------------------------------------ |
| `count`  | `number` | `10`        | Cuántos códigos, de 1 a 50.                                                          |
| `groups` | `number` | `4`         | Grupos de 4 caracteres por código, de 3 (60 bits) a 8 (160 bits); 20 bits por grupo. |

`verifyRecoveryCode(code, digests)`: `code` es lo que escribió el usuario (como mucho 64 caracteres); `digests`, los resúmenes guardados de la cuenta, como mucho 100.

## Valor devuelto

| Función                 | Devuelve                                                                                                      |
| ----------------------- | ------------------------------------------------------------------------------------------------------------- |
| `generateRecoveryCodes` | `Promise<{ codes, digests }>`: los códigos en claro y el SHA-256 en base64url de cada uno, en el mismo orden. |
| `verifyRecoveryCode`    | `Promise<number \| undefined>`: el índice en `digests` del código, o `undefined`.                             |

## Ejemplos

### Canjear un código

```ts
import { generateRecoveryCodes, verifyRecoveryCode } from "@meekojs/meeko/auth";

const { codes, digests } = await generateRecoveryCodes();
const index = await verifyRecoveryCode(codes[3]!.toUpperCase().replaceAll("-", " "), digests); // 3
const remaining = digests.filter((_, position) => position !== index);
```

### Borrar el código con una escritura condicional

<!-- no-check -->

```ts
const digests = await listRecoveryCodes(userId); // SELECT digest … ORDER BY digest
const index = await verifyRecoveryCode(body.code, digests);
// DELETE FROM user_recovery_codes WHERE user_id = $1 AND digest = $2: rowCount 1 = este canje gana.
const won = index !== undefined && (await deleteRecoveryCode(userId, digests[index]!));
```

Dos peticiones simultáneas con el mismo código encuentran el mismo índice; sólo la que borra la fila debe dar acceso.

## Errores comunes

### Guardar los códigos en claro

<!-- no-check -->

```ts bad
const { codes } = await generateRecoveryCodes();
await saveRecoveryCodes(userId, codes);
```

No hay error, pero quien lea la tabla entra en cualquier cuenta. Guarde `digests`.

<!-- no-check -->

```ts good
const { codes, digests } = await generateRecoveryCodes();
await saveRecoveryCodes(userId, digests);
```

### Demasiados resúmenes

```ts bad
await verifyRecoveryCode(code, allDigestsOfEveryUser);
```

`RangeError: Recovery code digests must be an array of at most 100 strings`. La lista es la de una cuenta.

<!-- no-check -->

```ts good
await verifyRecoveryCode(code, await listRecoveryCodes(userId));
```

## Notas

- **Por qué SHA-256 y no scrypt.** Una contraseña la elige una persona y un diccionario la encuentra en un SHA-256 filtrado; un código tiene 80 bits aleatorios, y recorrer la mitad de 2^80 resúmenes a 10^10 por segundo llevaría más de un millón de años de GPU. Un resumen lento no añade nada y costaría 128 MiB por código y por intento.
- **Límite de intentos.** Use la misma [`LoginGuard`](/docs/reference/loginguard) del segundo factor que TOTP, para que los intentos de los dos caminos cuenten juntos.
- **Dominio.** El resumen es el de `meeko:recovery-code:v1:` seguido del código normalizado, distinto del SHA-256 del mismo texto en otro sistema.
- **Avisos.** Avise al usuario por correo al usar un código y ofrézcale regenerarlos cuando queden pocos.
