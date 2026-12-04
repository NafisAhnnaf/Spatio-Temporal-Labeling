"""
Validation for Allen's Interval Algebra matrices.

Two properties are checked:

1. **Inverse consistency** — ``matrix[j][i]`` must be the inverse of
   ``matrix[i][j]``.
2. **Path consistency** — for every triple ``(i, j, k)``, the relation
   ``matrix[i][j]`` must be a possible composition of ``matrix[i][k]`` and
   ``matrix[k][j]``.

The second check is what makes a manual override trustworthy. Earlier versions
only checked inverses, so an override could contradict the rest of the matrix
without being reported.
"""

from __future__ import annotations

from itertools import permutations
from typing import Sequence

from allen.composition import compose
from allen.relations import INVERSES, VALID_CODES, relation_name

MAX_VIOLATIONS = 200


def _label(labels: Sequence[str], index: int) -> str:
    return labels[index] if index < len(labels) else str(index)


def _format_codes(codes) -> str:
    ordered = sorted(codes)
    return ", ".join(f"{code:+d} ({relation_name(code)})" for code in ordered)


def transitivity_check(
    matrix: list[list[int]],
    span_labels: Sequence[str],
    max_violations: int = MAX_VIOLATIONS,
    point_flags: Sequence[bool] | None = None,
) -> list[dict]:
    """Return inverse and path-consistency violations for ``matrix``.

    The returned dictionaries keep the legacy keys used by the frontend
    (``i``, ``j``, ``label_i``, ``label_j``, ``value``, ``message``) and add
    richer information for new clients (``type``, ``k``, ``expected``).

    ``point_flags`` marks spans that represent point events. The classical
    composition table is defined for non-zero intervals, so triples involving a
    point are skipped rather than producing false positives. Inverse checks
    still apply to every pair.
    """

    n = len(matrix)
    violations: list[dict] = []

    if n == 0:
        return violations

    def add(violation: dict) -> bool:
        violations.append(violation)
        return len(violations) < max_violations

    # 1. Inverse consistency. Report each unordered pair once.
    for i in range(n):
        for j in range(i + 1, n):
            forward = matrix[i][j]
            backward = matrix[j][i]
            if forward not in VALID_CODES or backward not in VALID_CODES:
                if not add({
                    "type": "invalid",
                    "i": i,
                    "j": j,
                    "label_i": _label(span_labels, i),
                    "label_j": _label(span_labels, j),
                    "value": forward,
                    "inverse_actual": backward,
                    "inverse_expected": None,
                    "message": (
                        f"matrix[{_label(span_labels, i)}][{_label(span_labels, j)}] "
                        f"contains an invalid relation code ({forward!r} / {backward!r})"
                    ),
                }):
                    return violations
                continue

            expected = INVERSES[forward]
            if backward != expected:
                if not add({
                    "type": "inverse",
                    "i": i,
                    "j": j,
                    "label_i": _label(span_labels, i),
                    "label_j": _label(span_labels, j),
                    "value": forward,
                    "inverse_actual": backward,
                    "inverse_expected": expected,
                    "message": (
                        f"matrix[{_label(span_labels, i)}][{_label(span_labels, j)}]="
                        f"{forward:+d} ({relation_name(forward)}) but "
                        f"matrix[{_label(span_labels, j)}][{_label(span_labels, i)}]="
                        f"{backward:+d} ({relation_name(backward)}); "
                        f"expected {expected:+d} ({relation_name(expected)})"
                    ),
                }):
                    return violations

    # 2. Path consistency. Only distinct triples can add information; with
    # k == i or k == j the identity relation guarantees the composition.
    for i, j, k in permutations(range(n), 3):
        if point_flags is not None and (point_flags[i] or point_flags[j] or point_flags[k]):
            continue

        left = matrix[i][k]
        right = matrix[k][j]
        actual = matrix[i][j]
        if left not in VALID_CODES or right not in VALID_CODES or actual not in VALID_CODES:
            continue

        expected = compose(left, right)
        if actual in expected:
            continue

        if not add({
            "type": "transitivity",
            "i": i,
            "j": j,
            "k": k,
            "label_i": _label(span_labels, i),
            "label_j": _label(span_labels, j),
            "label_k": _label(span_labels, k),
            "value": actual,
            "inverse_actual": matrix[j][i],
            "inverse_expected": INVERSES.get(actual),
            "expected": sorted(expected),
            "message": (
                f"matrix[{_label(span_labels, i)}][{_label(span_labels, j)}]="
                f"{actual:+d} ({relation_name(actual)}) is not possible given "
                f"{_label(span_labels, i)}→{_label(span_labels, k)}="
                f"{left:+d} ({relation_name(left)}) and "
                f"{_label(span_labels, k)}→{_label(span_labels, j)}="
                f"{right:+d} ({relation_name(right)}). "
                f"Possible: {_format_codes(expected)}"
            ),
        }):
            return violations

    return violations
