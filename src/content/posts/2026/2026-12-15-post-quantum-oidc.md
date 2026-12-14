---
title: "Authentication Tokens in a Post-Quantum World?"
date: 2026-12-15
categories:
  - Security
tags:
  - oauth
  - oidc
  - post-quantum-cryptography
---

By now, you've probably heard [why we need post-quantum cryptography (PQC) for TLS](https://blog.cloudflare.com/project-quantum-leap/). If someone records your encrypted traffic today, a sufficiently capable quantum computer could let them read it years from now. That's why there's a push to deploy hybrid key exchange that pairs [ML-KEM](https://csrc.nist.gov/pubs/fips/203/final) with a classical algorithm. But what about the tokens *inside* those connections? If you use OpenID Connect (OIDC) to sign users in or OAuth to authorize API calls, do you need to change those too?

<!-- Insert diagram here -->

Yes, but I wouldn't start by changing the signing algorithm on my identity provider.  First, let's look at what the tokens are actually doing.

## What are you using today?

An [OpenID Connect ID token] is a JSON Web Token (JWT) that tells your application about the user who signed in.  The OAuth access token is the one you send to the API.  It might also be a JWT, but OAuth doesn't require that.  It can just be a string that the API takes back to the authorization server to find out what it means.

I've [covered signing in with Keycloak](/posts/2024/2024-09-26-aspire-keycloak-part1.html) before.  If you're using [Keycloak] or [Auth0], there's a good chance the signing algorithm you're familiar with is `RS256`.  The identity provider signs the token with its RSA private key and publishes the public key in a JSON Web Key Set (JWKS).  Your application or API uses that public key to check the signature.  You might be using `ES256` (ECDSA with P-256) or Ed25519 instead.  Check both tokens if you're not sure.  The ID token and access token don't have to use the same algorithm.

The important thing here is that signing a token doesn't make it private.  You can read the claims in a signed JWT (a JWS) without the signing key.  If you want to hide the claims, you need to encrypt the token (a JWE).  You can also put a signed JWT inside an encrypted one, in which case you have both a signature and encryption to deal with.

This is where the TLS comparison gets a bit confusing.  ML-KEM is for establishing a shared secret, not signing things.  It can help protect the key that encrypts your claims, and the IETF is [working on how to use it with JWE][JOSE KEM].  If what you want is a post-quantum *signature*, look at ML-DSA.  [RFC 9964] specifies how to use it with JWTs.

## Do I need to change this now?

Let's say someone gets a copy of an access token that's good for five minutes.  If it's signed but not encrypted, they can already read the claims, and the token won't start working again when they get a quantum computer.  So where's the problem?  If they can work out the private signing key from the public one, they can sign a *new* token.  Your API will accept it if it still trusts that key and the token passes its other checks.  A short expiry helps with a stolen token, but it doesn't help if someone can sign their own.

Now take that same five-minute token and encrypt it using a key protected by RSA or classical elliptic-curve key agreement.  If someone keeps a copy and eventually works out the encryption key, they can read the claims even though the token expired years ago.  That's the same "harvest now, decrypt later" problem we worry about with TLS.  If you're using JWE, check `alg` (how the key is managed) as well as `enc` (how the claims are encrypted).  If you're using a strong symmetric key directly, you don't have that same public-key problem.

I'd start with any encrypted claims that have to stay private for years.  For signed tokens, I'd use the time to find out what has to change on the application side.  [NIST's transition plan][NIST IR 8547] lays out how it intends to move its standards away from quantum-vulnerable algorithms.  In practice, you'll need time to update every application that verifies those tokens, not just the one service that signs them.

## Will the token still fit?

Before you change the signing algorithm, take a look at how much space the signature takes up:

| Signing algorithm | Raw signature | Base64url signature in a JWT |
| ----------------- | ------------: | ---------------------------: |
| `ES256`           |      64 bytes |                     86 bytes |
| `ML-DSA-44`       |   2,420 bytes |                  3,227 bytes |
| `ML-DSA-65`       |   3,309 bytes |                  4,412 bytes |

That's just the signature.  Add 650 bytes for the encoded header and claims, plus the two dots that separate the parts of the JWT, and you get 5,064 bytes with `ML-DSA-65` versus 738 bytes with `ES256`.  You expose yourself to a bunch of potential problems:

* If you send it in an `Authorization` header, your API might be fine with it but the gateway in front of it might not.  Check the limit for a single header and the limit for the whole set of headers.  Test with the other headers your client normally sends.
* If you put the whole token in a cookie, the `ML-DSA-65` signature alone is bigger than the roughly 4 KiB browsers allow per cookie.  The browser can ignore the cookie, which makes for a confusing login problem.  You sign in successfully and the application sends you right back to the sign-in page.  Consider keeping the token on the server and put a short session ID in the cookie instead.
* If you pass an `id_token_hint` in the URL for an OIDC [logout request], the extra bytes can get you a `414 URI Too Long` from a proxy.  See if your provider supports sending the logout request as a POST instead.

## What should you do now?

Start with the tokens you already have.  Write down what issues each one, what verifies it, how long it lasts, and where it goes.  That includes logs and traces.  If you need to find out how big your tokens get in practice, log the size, not the token.  This is also a good time to take out any claims that your application doesn't use.

The first change I'd make is to the code that checks the signature, not the code that signs the token.  Your verifying library needs to support skipping over the keys it can't verify.  It doesn't have to support ML-DSA today, as long as it doesn't break as soon as it sees one.

Let's say you add an ML-DSA key to the JWKS in a test environment but leave the issuer signing with `RS256`.  The new public key has `"kty": "AKP"`.  If your library tries to load every key and errors out on a type it doesn't know, you've broken sign-in without changing the token at all.  What you want is for the library to skip the new key and carry on checking the RSA signature.  That's different from accepting a token signed with an algorithm it doesn't understand.  It should still reject that token.

If you're using Node.js and want to try ML-DSA, upgrade to [Node.js 24.7.0] or later and [`jose` 6.1.0] or later.  You need both: `jose` knows how to handle the token, but it relies on Node.js to check the signature.  I'd use the latest patches rather than pinning to those releases.

Once an existing token still works with both types of key in the JWKS, try signing tokens with ML-DSA for one test client or API.  Go through sign-in, make an API call, and sign out.  It's easy to miss a cookie or a proxy limit if the only thing you've tested is the library's signature check.  Once you've moved a client or API over and the old tokens have expired, take the old algorithm off its list.

What about using a bigger RSA key in the meantime?  If your security policy calls for RSA-3072 or RSA-4096 rather than RSA-2048, go ahead and do the rotation.  It's useful practice, but don't count it as your post-quantum upgrade.  You're still using RSA.

## Final thoughts

The post-quantum move for tokens is mostly a verification problem.  Signing with ML-DSA is the easy part once the software that checks the tokens can handle it.  Before you change anything in production, check that your verifiers survive a mixed JWKS, check that your tokens still fit through every proxy and browser on the path, and then try one client end to end.  None of that needs to wait for your identity provider to ship ML-DSA signing.

If you control the authorization server and the API, ask whether your access token needs to be a JWT at all.  With an opaque token and [token introspection], the API takes the token back to the authorization server to see if it's still active.  That avoids sending a large signature with every API call, but now you have another network call to protect with TLS and client authentication.  If you cache the result, think about how long your API might keep accepting a revoked token.  And note that this only changes the access token.  Your application still has an OpenID Connect ID token to validate.

Encryption and security can be scary stuff, but that doesn't mean it has to be hard.  Yes, you have things to do as a developer.  But they're known things, and for most of us they amount to adopting newer library versions, checking that your verifiers survive a mixed JWKS, checking that your tokens still fit through every proxy and browser on the path, and then trying one client end to end.  None of that needs to wait for your identity provider to ship ML-DSA signing.

[OpenID Connect ID token]: https://openid.net/specs/openid-connect-core-1_0.html#IDToken
[Keycloak]: https://www.keycloak.org/docs/latest/server_admin/index.html#_keys
[Auth0]: https://auth0.com/docs/get-started/tenant-settings/signing-keys
[RFC 9964]: https://www.rfc-editor.org/rfc/rfc9964.html
[JOSE KEM]: https://datatracker.ietf.org/doc/draft-ietf-jose-pqc-kem/
[NIST IR 8547]: https://csrc.nist.gov/pubs/ir/8547/final
[logout request]: https://openid.net/specs/openid-connect-rpinitiated-1_0.html#RPLogout
[Node.js 24.7.0]: https://nodejs.org/en/blog/release/v24.7.0
[`jose` 6.1.0]: https://github.com/panva/jose/releases/tag/v6.1.0
[token introspection]: https://www.rfc-editor.org/rfc/rfc7662.html
