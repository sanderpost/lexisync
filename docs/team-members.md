# Team members and invitations (P2-01)

An organization has members with a role: owner, admin, manager, developer, translator, reviewer or viewer (what each may do: [roles-and-permissions.md](roles-and-permissions.md)). Translators and reviewers also get a list of languages. The older role `member` counts as manager.

| Who | May |
| --- | --- |
| owner | invite, change roles and remove anyone, including other owners |
| admin | invite, change roles and remove admins and members; never touches owners |
| other roles | see the member list |

The last owner of an organization cannot be removed or demoted (`409 last_owner`).

## Screens

Settings > Members (owners and admins): the member list, an invite form (email + role), the link to copy after sending, pending invitations with Revoke, and per-member role change and Remove. The invitee opens /invite?token=...: with no account they create one (name and password, the email is fixed); with an account they sign in (the login page returns to the invitation) and accept.

## Invitations

- An invitation is for one email address and one role. The link (`/invite?token=…`) is valid for
  7 days and can be used once. Only the SHA-256 of the token is stored.
- With `SMTP_URL` and `SMTP_FROM` set, the link is mailed (in the invitee's language when known).
  Without SMTP the link is shown so it can be copied. The link is returned either way.
- Inviting an address again replaces the open invitation. Addresses that already belong to a member
  are refused (`409 already_member`).
- The invitation is accepted by signing in with the invited address, or by creating a new local
  account from the link (needs local sign-in to be enabled). An account that signs in with an
  external provider must use the same email address.
- `LIMIT_MAX_MEMBERS` caps members plus pending invitations per organization (default: unlimited).

## Removing a member

Removing a member deletes the membership, revokes the API credentials that member created in that
organization (credentials created before P2-01 have no recorded creator and stay), and ends their
sessions for that organization: the next request moves the session to another organization of the
user, or signs them out when there is none.

## API

Dashboard (session cookie, owners and admins): `GET /api/org/members`,
`POST /api/org/members/invitations`, `DELETE /api/org/members/invitations/{id}`,
`PATCH|DELETE /api/org/members/{userId}`.

Public API, with the organization secret key (`sk_`, the full-access key) only; public keys and
scoped credentials get `403`:

```
GET    /api/v1/members                  members + pending invitations
POST   /api/v1/members                  { "email": "a@b.nl", "role": "member" } -> { invitation, url, emailed }
PATCH  /api/v1/members/{userId}         { "role": "admin" }
DELETE /api/v1/members/{userId}
DELETE /api/v1/invitations/{id}
```

Every change writes an audit log line: `org.member.invite`, `org.member.invite_revoke`,
`org.member.invite_accept`, `org.member.role_change`, `org.member.remove`.
