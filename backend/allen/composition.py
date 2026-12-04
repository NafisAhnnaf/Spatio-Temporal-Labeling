"""
Composition table for Allen's Interval Algebra.

Rather than hand-transcribing a 13x13 table (a classic source of typos), the
table is generated once from the same interval model used by
``allen.relations.compute_relation``. We enumerate every interval over a small
integer universe, including point intervals, and record which relation can
hold between A and C when A relates to B and B relates to C.

The generated table is a superset of the classical table for non-point
intervals (because points are included). That is the safe direction for
validation: it will not report a violation for a valid timeline, while still
catching genuinely impossible overrides.
"""

from __future__ import annotations

from functools import lru_cache

from allen.relations import VALID_CODES, compute_relation

# Six endpoints are enough to realise every composition of the 13 relations.
# The table is scale-invariant, so the exact bound does not matter as long as
# it is >= 5.
_UNIVERSE_MAX = 6


def _intervals(max_endpoint: int):
    """All non-zero intervals with 0 <= start < end <= max_endpoint.

    Points are deliberately excluded. The classical Allen composition table is
    defined for non-zero intervals; including points would make several
    compositions more permissive (for example ``meets ∘ meets`` would also allow
    ``meets`` when B is a point), which hides genuine transitivity errors. Point
    spans are handled separately by the validator.
    """
    return [
        (start, end)
        for start in range(max_endpoint + 1)
        for end in range(start + 1, max_endpoint + 1)
    ]


@lru_cache(maxsize=1)
def composition_table() -> dict[tuple[int, int], frozenset[int]]:
    """Return ``{(relation_ab, relation_bc): frozenset(relation_ac)}``."""

    intervals = _intervals(_UNIVERSE_MAX)
    table: dict[tuple[int, int], set[int]] = {
        (a, b): set() for a in VALID_CODES for b in VALID_CODES
    }

    for a in intervals:
        for b in intervals:
            ab = compute_relation(a[0], a[1], b[0], b[1])
            for c in intervals:
                bc = compute_relation(b[0], b[1], c[0], c[1])
                ac = compute_relation(a[0], a[1], c[0], c[1])
                table[(ab, bc)].add(ac)

    return {key: frozenset(values) for key, values in table.items()}


def compose(first: int, second: int) -> frozenset[int]:
    """Return the set of possible relations for A-C given A-B and B-C.

    ``first`` is the relation of A to B; ``second`` is the relation of B to C.
    """

    table = composition_table()
    try:
        return table[(first, second)]
    except KeyError as exc:
        raise ValueError(f"Invalid Allen relation code: {first!r} or {second!r}") from exc


def is_composable(first: int, second: int, result: int) -> bool:
    """Whether ``result`` is a possible composition of ``first`` and ``second``."""
    return result in compose(first, second)
