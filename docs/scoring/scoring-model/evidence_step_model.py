"""Evidence-step scoring model (draft, 17 Dec 2026). One score per person per intelligence, 0-100.
Every answer or observation is an 'event' that moves the score a share of the way to 100 (for) or 0 (against).
Share = RATE x strength. Gains shrink near the top, falls are larger near the top. Unsure / blank = no change.

Reference maths only. The server implementation lives in src/scoring/ and its unit tests
(src/scoring/*.spec.ts) assert the golden values in docs/scoring/BUILD_SPEC_scoring_roles_access.md 1.9.
"""
RATE, START, CAP, FLOOR, MIN_CLEAR = 0.10, 50.0, 95.0, 5.0, 5
LENS = {1: (100, 1.0), 2: (100, 0.5), 3: None, 4: (0, 0.5), 5: (0, 1.0)}   # answer code -> (target, strength)


def obs_event(score, role_weight):           # observer 0-3; role_weight None = intelligence not asked by the role
    if score == 3: return (100, 1.0)
    if score == 2: return (100, 0.5)
    if score == 1: return None                # a glimpse: recorded, no change
    if score == 0: return (0, 0.5 * role_weight) if role_weight else None


def apply_batch(s, events):
    """events of one sitting/visit, order-free. alpha = 1 - prod(1 - RATE*w); target = weighted mean."""
    ev = [e for e in events if e and e[1] > 0]
    if not ev: return s
    keep = 1.0
    for _, w in ev: keep *= (1 - RATE * w)
    alpha = 1 - keep
    target = sum(t * w for t, w in ev) / sum(w for _, w in ev)
    return min(CAP, max(FLOOR, s + alpha * (target - s)))


def band(s, clear):
    if clear < MIN_CLEAR: return "Under Research"
    return "Green" if s >= 70 else "Yellow" if s >= 50 else "Light Red" if s >= 30 else "Red"
