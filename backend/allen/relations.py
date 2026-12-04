"""
Allen's Interval Algebra relation computation.

The 13 relations are encoded as signed integers:

    0  equal
   +1  precedes        -1  preceded-by
   +2  meets           -2  met-by
   +3  overlaps        -3  overlapped-by
   +4  starts          -4  started-by
   +5  during          -5  contains
   +6  finishes        -6  finished-by

There is deliberately no separate ``equals`` code. Earlier versions exposed
both ``equal: 0`` and ``equals: +7``; that made ``RELATION_NAMES`` lossy and
created two encodings for the same relation. Code 7 is no longer valid.
"""

from __future__ import annotations

import math
from typing import Iterable, Mapping, Sequence

# Tolerance used when comparing timeline floats. Timeline values are stored as
# doubles and are normally rounded to 0.1 by the editor, so a tiny epsilon is
# enough to absorb representation noise without turning distinct values into
# accidental equalities.
TOLERANCE = 1e-6

RELATIONS: dict[str, int] = {
    "equal": 0,
    "precedes": +1,
    "meets": +2,
    "overlaps": +3,
    "starts": +4,
    "during": +5,
    "finishes": +6,
    "preceded-by": -1,
    "met-by": -2,
    "overlapped-by": -3,
    "started-by": -4,
    "contains": -5,
    "finished-by": -6,
}

RELATION_NAMES: dict[int, str] = {code: name for name, code in RELATIONS.items()}

INVERSES: dict[int, int] = {
    0: 0,
    +1: -1, -1: +1,
    +2: -2, -2: +2,
    +3: -3, -3: +3,
    +4: -4, -4: +4,
    +5: -5, -5: +5,
    +6: -6, -6: +6,
}

RELATION_SYMBOLS: dict[int, str] = {
    0: "=",
    +1: "<",
    +2: "m",
    +3: "o",
    +4: "s",
    +5: "d",
    +6: "f",
    -1: ">",
    -2: "mi",
    -3: "oi",
    -4: "si",
    -5: "di",
    -6: "fi",
}

VALID_CODES: frozenset[int] = frozenset(RELATIONS.values())


def _eq(a: float, b: float, tol: float) -> bool:
    return abs(a - b) <= tol


def _validate_interval(start: float, end: float, name: str) -> None:
    if not math.isfinite(start) or not math.isfinite(end):
        raise ValueError(f"{name} must contain finite numbers (got {start!r}, {end!r})")
    if end < start - TOLERANCE:
        raise ValueError(f"{name} end ({end}) must not be before start ({start})")


def compute_relation(
    a_start: float,
    a_end: float,
    b_start: float,
    b_end: float,
    tol: float = TOLERANCE,
) -> int:
    """Return the Allen relation code for interval A relative to interval B.

    Zero-length intervals (``start == end``) are supported and represent point
    events. The branch order matters: equality, meeting, disjointness, then the
    containment families, and finally the two overlap directions.
    """

    _validate_interval(a_start, a_end, "A")
    _validate_interval(b_start, b_end, "B")

    a_is_point = _eq(a_start, a_end, tol)
    b_is_point = _eq(b_start, b_end, tol)

    # Point events need explicit handling. Allen's classical relations assume
    # non-zero intervals, but the annotation methodology distinguishes point
    # events from spans. A point at the start of a span "starts" it; a point at
    # the end "finishes" it; a point inside is "during" it.
    if a_is_point and b_is_point:
        if _eq(a_start, b_start, tol):
            return 0
        return +1 if a_start < b_start else -1

    if a_is_point:
        if _eq(a_start, b_start, tol):
            return +4  # starts
        if _eq(a_start, b_end, tol):
            return +6  # finishes
        if a_start < b_start - tol:
            return +1  # precedes
        if a_start > b_end + tol:
            return -1  # preceded-by
        return +5      # during

    if b_is_point:
        if _eq(b_start, a_start, tol):
            return -4  # started-by
        if _eq(b_start, a_end, tol):
            return -6  # finished-by
        if b_start < a_start - tol:
            return -1  # preceded-by
        if b_start > a_end + tol:
            return +1  # precedes
        return -5      # contains

    # Equality.
    if _eq(a_start, b_start, tol) and _eq(a_end, b_end, tol):
        return 0

    # Meeting: A ends exactly where B begins (and vice versa).
    if _eq(a_end, b_start, tol):
        return +2
    if _eq(b_end, a_start, tol):
        return -2

    # Strictly disjoint.
    if a_end < b_start - tol:
        return +1
    if b_end < a_start - tol:
        return -1

    # Same start, different end.
    if _eq(a_start, b_start, tol):
        return +4 if a_end < b_end - tol else -4

    # Same end, different start.
    if _eq(a_end, b_end, tol):
        return +6 if a_start > b_start + tol else -6

    # Strict containment.
    if a_start > b_start + tol and a_end < b_end - tol:
        return +5
    if a_start < b_start - tol and a_end > b_end + tol:
        return -5

    # Partial overlap.
    if a_start < b_start - tol and a_end > b_start + tol and a_end < b_end - tol:
        return +3
    if b_start < a_start - tol and b_end > a_start + tol and b_end < a_end - tol:
        return -3

    # With the branches above exhausted, the only remaining possibility is a
    # floating-point edge case. Do not silently claim "overlaps".
    raise ValueError(
        "Unable to determine Allen relation for "
        f"A=[{a_start}, {a_end}] B=[{b_start}, {b_end}]"
    )


def build_matrix(spans: Sequence[Mapping[str, float]]) -> list[list[int]]:
    """Build the N x N Allen relation matrix for a sequence of spans.

    Each span must expose ``tl_start`` and ``tl_end``. Diagonal cells are
    ``equal`` (0) and off-diagonal cells use the inverse relation so the matrix
    is symmetric by construction.
    """

    n = len(spans)
    matrix = [[0] * n for _ in range(n)]
    for i in range(n):
        for j in range(i + 1, n):
            code = compute_relation(
                spans[i]["tl_start"], spans[i]["tl_end"],
                spans[j]["tl_start"], spans[j]["tl_end"],
            )
            matrix[i][j] = code
            matrix[j][i] = INVERSES[code]
    return matrix


def relation_name(code: int) -> str:
    """Human-readable name for a relation code (``unknown`` for bad input)."""
    return RELATION_NAMES.get(code, f"unknown({code})")


def is_valid_code(code: int) -> bool:
    return code in VALID_CODES


def validate_matrix(matrix: Iterable[Iterable[int]]) -> None:
    """Raise ``ValueError`` when a matrix contains an unknown relation code."""
    for row in matrix:
        for code in row:
            if code not in VALID_CODES:
                raise ValueError(f"Invalid Allen relation code: {code!r}")
