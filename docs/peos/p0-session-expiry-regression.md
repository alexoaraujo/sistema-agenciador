# P0 session expiry regression
Run 46354090847 at f4bf54d3eea59aa2c6c025e6e594b3c180bdfce5 proved anonymous 401, non-owner 403, owner 200 with integrated schema, both active-session logouts 401, natural expiration from 200 to 401, and temporary Auth0 user deletion. The aggregate failed because the test then required the expired SDK session to complete an additional logout redirect; waitForURL timed out after 45000 ms.

Active owner and non-owner logout checks remain mandatory and unchanged. The independent expiry scenario now checks two consecutive unauthorized application responses after the unmodified session expires, then closes its isolated browser context. This does not claim IdP-wide SSO revocation of an already expired app session. MFA and IdP session lifetime remain separate gates.

Revalidate the complete E2E and cleanup on the exact new SHA. No Auth0 tenant policy change, no Production change.
