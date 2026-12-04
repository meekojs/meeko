// OAuth 2 / OpenID Connect client: Authorization Code with PKCE, discovery, JWKS and ID token
// verification with Web Crypto only, and provider presets. The modules live in `./oauth/`.
export { createOAuthClient } from './oauth/client'
export type { OAuthCallbackResult, OAuthClient, OAuthClientOptions, OAuthLoginOptions, OAuthLogoutOptions, OAuthRefreshOptions, OAuthRequestContext, OAuthRevokeOptions, OAuthUserInfoOptions, OAuthVerifyOptions } from './oauth/client'
export { OAuthError } from './oauth/errors'
export type { IdTokenRejection, OAuthErrorCode } from './oauth/errors'
export type { IdTokenClaims } from './oauth/id-token'
export type { JwsAlgorithm } from './oauth/jose'
export { github, google, microsoftEntraId, oauth2, oidc } from './oauth/providers'
export type { GitHubProviderOptions, GoogleProviderOptions, MicrosoftEntraIdOptions, OAuth2ProviderOptions, OAuthClientAuthentication, OAuthProvider, OAuthProviderOptions, OidcProviderOptions } from './oauth/providers'
export type { OAuthProfile, OAuthProfileContext, OAuthProfileInput, OAuthTokens } from './oauth/types'
