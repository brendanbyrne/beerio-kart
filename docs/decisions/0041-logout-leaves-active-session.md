---
status: accepted
date: 2026-12-21
deciders: [Brendan]
source: ad-hoc
---

# 0041 — Logout leaves your active session; involuntary sign-out preserves it

## Context and problem statement

Before #209, the frontend `logout` cleared tokens but never left the session, so
a departing user's `session_participants` row kept `left_at = NULL`. Two
consequences (issue [#209](https://github.com/brendanbyrne/beerio-kart/issues/209)):

- A **sole** participant who logged out left the session `active` until the
  hourly race-derived sweeper (ADR [0035](0035-race-anchored-session-lifetime.md))
  closed it — a session lingering with nobody in it.
- A **multi-participant** logout left the user listed as present and, because
  `GET /sessions/mine` keys off `left_at IS NULL`, **auto-rejoined** them on the
  next login with no explicit Join action.

#209 makes `logout` call `leaveSession` first. That fixes the sole-participant
case unambiguously. But it forces a genuine decision for the **multi-participant**
case — *should a deliberate logout eject you from a session others are still
playing?* — and raises a second question the implementation answers implicitly:
*what about sign-outs the user didn't choose* (token/refresh expiry, the
reuse-detection security sign-out of ADR [0040](0040-refresh-token-reuse-detection.md))?

## Decision drivers

- **Close the lingering sole-participant session** — the original #209 bug.
- **Avoid ghost participants.** A user listed as present but gone is eligible to
  be handed the host role on transfer (`transfer_host_or_close` picks the
  earliest-joined row with `left_at IS NULL`), and would distort the participant
  set that **Shell**'s Default / Round-robin rulesets will key off.
- **"Never a burden to use"** (design principle). A *transient* absence — closing
  the app, a dropped connection, an expired session — should not cost the user
  their place in an in-progress game.
- **Distinguish intent.** "Log Out" is a deliberate signal; an involuntary
  sign-out is not. The two should not behave identically.
- **Predictability.** A deliberate action should have a simple, unsurprising result.

## Considered options

- **Option A (chosen) — deliberate logout always leaves; involuntary sign-out
  preserves.** Tapping Log Out leaves whatever session you're in (closing it if
  you were the last, transferring host otherwise). A sign-out the user didn't
  choose does not leave.
- **Option B — only-when-sole.** Logout leaves only when you're the last
  participant (closing the lingering session); in a multi-person session your
  membership is preserved and you auto-resume on re-login. Rejected: it
  reintroduces ghost participants in exactly the multi-person case — including
  making a logged-out user host-transfer-eligible — and pushes that cleanup onto
  the sweeper. It also conflates "I closed the app" with "I chose to log out."
- **Option C — logout never leaves; rely on the sweeper.** Rejected: this is the
  pre-#209 behavior; it leaves the sole-participant session lingering until the
  sweeper, which is the bug #209 exists to fix.

## Decision outcome

Chosen: **Option A.** A deliberate logout means "I'm done playing," so it leaves
the game; an involuntary sign-out does not.

### Deliberate logout leaves (always, any participant count)

`useAuth.logout` fetches `getMySession()` and, if a session id comes back, calls
`leaveSession(id)` before the `/auth/logout` POST and the local token clear. The
backend's `leave_session` → `transfer_host_or_close` then does the rest:

- **Sole / last participant** → the session closes at once (`close_session`:
  unresolved pending races dropped per ADR
  [0037](0037-pending-races-dropped-on-session-close.md), status flipped), instead
  of lingering until the sweeper.
- **Others remain** → the session stays live for them; if the leaver was the host,
  the role transfers to the earliest-joined remaining participant (ADR
  [0014](0014-session-host-transfer.md)).

### Involuntary sign-out preserves membership

An involuntary sign-out — a failed silent refresh, or the reuse-detection sign-out
of ADR [0040](0040-refresh-token-reuse-detection.md) — runs through
`handleAuthFailure → clearAuth`, which clears local auth **without** calling
`leaveSession`. The user's `left_at` stays `NULL`, so `GET /sessions/mine` still
returns the session and they resume where they left off on the next login. This is
the intended asymmetry: a session expiry or a security sign-out is not an intent to
quit the game, and forcing a re-join there would be the burden the design principle
warns against.

### Re-joining after a deliberate logout is cheap

While the session is still alive (someone else is keeping it open), a user who left
by logging out can re-join in one tap. `join_session`'s rejoin branch clears
`left_at` and leaves `joined_at` untouched (monotonic, ADR
[0035](0035-race-anchored-session-lifetime.md)), and pending races remain
submittable (ADR [0037](0037-pending-races-dropped-on-session-close.md)).

### Leave is best-effort

Not being in a session, a network error, or a rejected leave must not block the
sign-out — the failure is swallowed and sign-out proceeds. The race-derived sweeper
(ADR [0035](0035-race-anchored-session-lifetime.md)) remains the server-side
backstop, so a missed leave self-heals.

### Positive consequences

- The sole-participant lingering session is gone — closes on logout, not an hour
  later.
- No ghost participants from a deliberate logout, so no logged-out user is
  host-transfer-eligible and the participant set stays honest for Shell's rulesets.
- Transient absences don't cost a user their place — the involuntary path holds the
  session, and simply closing the app (no logout) already preserved it.
- Predictable: Log Out means out; anything you didn't choose holds your spot.

### Negative consequences / trade-offs

- A user who *deliberately* logs out of a group game and returns must re-join
  (one tap); their place isn't held across a chosen logout. Judged acceptable —
  the "I'll be back" case is served by not logging out, or by the involuntary path.
- The deliberate-vs-involuntary split is a real behavioral asymmetry a future
  reader must hold in mind; it is intentional and is documented here and in
  `user-workflows.md` § 1.5 rather than left implicit in the client code.
- A reuse-detection (possible-theft) sign-out leaves the user *in* the session.
  Low stakes — session membership carries no secrets, and the compromised refresh
  family is already revoked (ADR [0040](0040-refresh-token-reuse-detection.md)).

## Links

- Source: `ad-hoc` (issue [#209](https://github.com/brendanbyrne/beerio-kart/issues/209); always-leave-vs-only-when-sole confirmed, and the involuntary-path asymmetry surfaced, during PR [#240](https://github.com/brendanbyrne/beerio-kart/pull/240) review).
- Related ADRs: [0014](0014-session-host-transfer.md) (host transfer on leave),
  [0035](0035-race-anchored-session-lifetime.md) (race-anchored lifetime + sweeper backstop, monotonic `joined_at`),
  [0037](0037-pending-races-dropped-on-session-close.md) (pending races dropped on close),
  [0040](0040-refresh-token-reuse-detection.md) (the involuntary reuse-detection sign-out path).
- Implementing PR: [#240](https://github.com/brendanbyrne/beerio-kart/pull/240) (`useAuth.logout` leaves first; purely frontend — the backend `leave_session`/`transfer_host_or_close` were already in place).
