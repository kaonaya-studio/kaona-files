# Vendored libraries

- `nacl-fast.min.js` — TweetNaCl.js 1.0.3 (public domain / Unlicense), copied unmodified from the
  npm package `tweetnacl@1.0.3`.
  SHA-256: `3ec535c004aeeb225785d8e93fb33bf99f52e399bd7dfc01969b5629baea5131`

  Used by the wireless QR bridge: the same file is loaded by the main process and served
  to the phone page, which cannot use WebCrypto (plain HTTP on a LAN address is not a secure
  context).
