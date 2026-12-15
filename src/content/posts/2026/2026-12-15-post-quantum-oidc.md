---
title: "Authentication Tokens in a Post-Quantum World"
date: 2026-12-15
categories:
  - Security
tags:
  - oauth
  - oidc
  - post-quantum-cryptography
---

By now, you've probably heard [why we need post-quantum cryptography (PQC) for TLS](https://blog.cloudflare.com/project-quantum-leap/). If someone records your encrypted traffic today, a sufficiently capable quantum computer could let them read it years from now. That's why there's a push to deploy hybrid key exchange that pairs [ML-KEM](https://csrc.nist.gov/pubs/fips/203/final) with a classical algorithm. But what about the tokens *inside* those connections? If you use OpenID Connect (OIDC) to sign users in or OAuth to authorize API calls, do you need to change those too?

![Authentication Tokens in a Post-Quantum World](/assets/images/2026/Dec15-banner.jpg)


If you're using signed or encrypted JWTs, it depends on how they're signed or encrypted.  Before I change anything on my identity provider, I need to know which keys I'm using and what they're protecting.

## What are you using today?

An [OpenID Connect ID token] is a JSON Web Token (JWT) that tells your application about the user who signed in.  The OAuth access token is the one you send to the API.  It might also be a JWT, but OAuth doesn't require that.  It can just be a string that the API takes back to the authorization server to find out what it means.

I've [covered signing in with Keycloak](/posts/2024/2024-09-26-aspire-keycloak-part1.html) before.  If you're using [Keycloak] or [Auth0], there's a good chance the signing algorithm you're familiar with is `RS256`.  The identity provider signs the token with its RSA private key and publishes the public key in a JSON Web Key Set (JWKS).  Your application or API uses that public key to check the signature.

So, how do you know which algorithm you're using?  You can use your JWT library to decode the header locally or try a sample token on [jwt.io](https://jwt.io/).  I'd keep production tokens and anything containing personal information off third-party sites.  You'll get something like this:

```json
{
  "alg": "RS256",
  "typ": "JWT",
  "kid": "example-key"
}
```

The bit I'm interested in here is `alg`.  In this case, I'm using `RS256`.  You might see `ES256` (ECDSA using the P-256 curve) or `Ed25519` (EdDSA using the Edwards25519 curve) instead.  If your API accepts JWTs, check the access token as well as the ID token.  They don't have to use the same signing algorithm.

> If P-256 sounds familiar, it's the same curve Google mentioned in its [recent Chrome announcement](https://blog.google/security/keeping-https-connections-safe-in-chrome/).  That doesn't mean my `ES256` tokens will stop working on March 15, 2027. Chrome's planned change applies to certificate authority keys in publicly trusted TLS certificate chains.  Your application still decides which token signatures it accepts.

The important thing here is that signing a token doesn't make it private.  You can read the claims in a signed JWT (a JWS) without the signing key.  If you want to hide the claims, you need to encrypt the token (a JWE).  You can also put a signed JWT inside an encrypted one, in which case you have both a signature and encryption to deal with.

This is where the TLS comparison gets a bit confusing.  ML-KEM is for establishing a shared secret, not signing things.  It can help protect the key that encrypts your claims, and the IETF is [working on how to use it with JWE][JOSE KEM].  If what you want is a post-quantum *signature*, look at ML-DSA.  There's already a standard for using it with JWTs - [RFC 9964].

<figure class="center-image">
  <img src="/assets/images/2026/Dec15-oidc.svg" style="max-width: min(50%, 600px);" alt="The identity provider signs a JWT access token and the API verifies it. Both move from RS256 to ML-DSA. The two TLS connections to the client can switch to hybrid ML-KEM independently.">
</figure>

Let's say I upgrade both TLS connections in the diagram.  What does the `alg` field in my access token say now?  `RS256`.  I haven't changed anything about how the token is signed.

## Do I need to change this now?

Let's say someone gets a copy of an access token that's good for five minutes.  If it's signed but not encrypted, they can already read the claims, and the token won't start working again when they get a quantum computer.  So where's the problem?  If they can work out the private signing key from the public one, they can sign a *new* token.  Your API will accept it if it still trusts that key and the token passes its other checks.  A short expiry helps with a stolen token, but it doesn't help if someone can sign their own.

Note that they didn't actually need a copy of my token to do this.  My identity provider publishes the public key for anyone to download!

This is one reason to rotate your signing keys regularly.  Once the last token you issued with the old key has expired, make sure your APIs stop trusting that key.  If someone figures out my old private key five years from now, what good does it do them?  The problem comes when they can figure out the private key I'm *still using*.  At that point, rotating from one RSA key to another won't help.

Now take that same five-minute token and encrypt it using a key protected by RSA or classical elliptic-curve key agreement.  If someone keeps a copy and eventually works out the encryption key, they can read the claims even though the token expired years ago.  That's the same "harvest now, decrypt later" problem we worry about with TLS.  If you're using a strong symmetric key directly, you don't have that same public-key problem.

With encryption, I have to worry about someone recording my traffic *today*.  That includes signed tokens if the only thing keeping the claims private is a TLS connection that can be decrypted later.  With signatures, I have to worry about which signing algorithms my application will still accept when someone has a sufficiently powerful quantum computer.

I'd start with any data that needs to stay private for years.  As for signatures, [NIST's transition plan][NIST IR 8547] calls for phasing quantum-vulnerable algorithms out of its standards by 2035, with high-risk systems moving sooner.  That's a planning date, not a prediction of when someone will break RSA or a deadline that applies to every application.

## Will the token still fit?

Before you change the signing algorithm, take a look at how much space the signature takes up:

| Signing algorithm  | Raw signature | Base64url signature in a JWT |
| ------------------ | ------------: | ---------------------------: |
| `ES256`            |      64 bytes |                     86 bytes |
| `RS256` (RSA-2048) |     256 bytes |                    342 bytes |
| `RS256` (RSA-4096) |     512 bytes |                    683 bytes |
| `ML-DSA-44`        |   2,420 bytes |                  3,227 bytes |
| `ML-DSA-65`        |   3,309 bytes |                  4,412 bytes |
| `ML-DSA-87`        |   4,627 bytes |                  6,170 bytes |

Why not just use `ML-DSA-44`?  The three versions of ML-DSA provide increasing levels of security.  If your security requirements call for `ML-DSA-65`, you can't just pick the smaller one to make the token fit.

That's just the signature.  Add 650 bytes for the encoded header and claims, plus the two dots that separate the parts of the JWT, and the `RS256` token with a 2,048-bit key comes to 994 bytes.  With `ML-DSA-65`, it's 5,064 bytes.  You expose yourself to a bunch of potential problems:

* If you send it in an `Authorization` header, your API might be fine with it but the gateway in front of it might not.  Check the limit for a single header and the limit for the whole set of headers.  Test with the other headers your client normally sends.
* If you put the whole token in a cookie, the `ML-DSA-65` signature alone is bigger than the roughly 4 KiB (4,096 bytes) browsers allow per cookie.  The browser can ignore the cookie, which makes for a confusing login problem.  You sign in successfully and the application sends you right back to the sign-in page.  Consider keeping the token on the server and putting a short session ID in the cookie instead.
* If you pass an `id_token_hint` in the URL for an OIDC [logout request], the extra bytes can get you a `414 URI Too Long` from a proxy.  See if your provider supports sending the logout request as a POST instead.

## What should you do now?

Start with the tokens you already have.  Write down what issues each one, what verifies it, how long it lasts, and where it goes.  That includes logs and traces.  If you need to find out how big your tokens get in practice, log the size, not the token.  This is also a good time to take out any claims that your application doesn't use.

If you're using ASP.NET Core for your API, you probably called `.AddJwtBearer()` at some point, configured the authority and audience, and haven't given a second thought to how the signature gets verified.  That's a good thing!  It also means that the first place I'd look is at the version of the authentication library I'm using.  If your API gateway checks the signature as well, you'll need to check what it supports independently of your application.

Let's say you add an ML-DSA key to the JWKS in a test environment but leave the issuer signing with `RS256`.  The new public key has `"kty": "AKP"`.  If your library tries to load every key and errors out on a type it doesn't know, you've broken sign-in without changing the token at all.  What you want is for the library to skip the new key and carry on checking the RSA signature.  That's different from accepting a token signed with an algorithm it doesn't understand.  It should still reject that token.

If you're using Node.js and want to try ML-DSA, upgrade to [Node.js 24.7.0] or later and [`jose` 6.1.0] or later.  You need both: `jose` knows how to handle the token, but it relies on Node.js to check the signature.  I'd use the latest patches rather than pinning to those releases.

Of course, updating my Node.js application doesn't change how [Auth0] signs my tokens.  If you use a managed identity service, you can update your dependencies and try the mixed key set in a local test now.  To try the whole thing with your provider, you'll need them to support ML-DSA for the type of token you're using.

Once they do, enable it for one test client or API.  Go through sign-in, make an API call, and sign out.  It's easy to miss a cookie or a proxy limit if the only thing you've tested is the library's signature check.  Once you've moved a client or API over and the old tokens have expired, configure it to stop accepting the old signing algorithm.

What about using a bigger RSA key in the meantime?  If your security policy calls for RSA-3072 or RSA-4096 rather than RSA-2048, go ahead and do the rotation.  It's useful practice, but don't count it as your post-quantum upgrade.  You're still using RSA.

## Final thoughts

If you control the authorization server and the API, ask whether your access token needs to be a JWT at all.  With an opaque token and [token introspection], the API takes the token back to the authorization server to see if it's still active.  That avoids sending a large signature with every API call, but now you have another network call to protect with TLS and client authentication.  If you cache the result, think about how long your API might keep accepting a revoked token.  And note that this only changes the access token.  Your application still has an OpenID Connect ID token to validate.

Encryption and security can be scary stuff, but that doesn't mean it has to be hard.  I certainly don't intend to write my own implementation of ML-DSA (and neither should you).  That's what the folks who write the cryptography libraries are for.

So, what do I have to do as an application developer?  For most of my applications, I'll need to update the runtime and authentication libraries, check that they work with my identity provider and test the application with the larger tokens.  These are all things I should be doing as part of the normal development process anyhow.

[OpenID Connect ID token]: https://openid.net/specs/openid-connect-core-1_0.html#IDToken
[Keycloak]: https://www.keycloak.org/docs/latest/server_admin/index.html#_keys
[Auth0]: https://auth0.com/docs/get-started/tenant-settings/signing-keys
[RFC 9964]: https://www.rfc-editor.org/rfc/rfc9964.html
[JOSE KEM]: https://datatracker.ietf.org/doc/draft-ietf-jose-hpke-pq-pqt/
[NIST IR 8547]: https://csrc.nist.gov/pubs/ir/8547/final
[logout request]: https://openid.net/specs/openid-connect-rpinitiated-1_0.html#RPLogout
[Node.js 24.7.0]: https://nodejs.org/en/blog/release/v24.7.0
[`jose` 6.1.0]: https://github.com/panva/jose/releases/tag/v6.1.0
[token introspection]: https://www.rfc-editor.org/rfc/rfc7662.html
