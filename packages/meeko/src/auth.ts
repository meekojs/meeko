// `@meekojs/meeko/auth`: portable authentication building blocks (Web APIs and Web Crypto only, like
// `./server`): the account store, the accounts service and its mails, one-time tokens, TOTP and
// recovery codes, login throttling, OAuth 2 / OpenID Connect and WebAuthn (passkeys). Each module lives in `src/auth/`.
export type { AccountLinkMailData, AccountLinkPaths, AccountMailContent, AccountMailData, AccountMailKind, AccountMailMessage, AccountMailTemplates } from './auth/account-mail'
export * from './auth/account-store'
export * from './auth/accounts'
export * from './auth/login-guard'
export * from './auth/oauth'
export * from './auth/one-time-tokens'
export * from './auth/recovery-codes'
export * from './auth/totp'
export * from './auth/webauthn'
