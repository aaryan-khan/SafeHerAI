"""
Finds personal details in report text: phone numbers, emails, Aadhaar- and PAN-like numbers,
vehicle numbers and address details.

These are plain, testable RULES (regular expressions), not a model. They are written for Indian
formats. They help moderators notice text that must not be shown to others. They can miss things
(for example numbers written in words or in Devanagari digits), so a moderator always reads the text.

Only the KIND and POSITION of each finding is returned, never the matched text itself.
"""

from __future__ import annotations

import re
from dataclasses import dataclass

# Two-letter codes used on Indian number plates (states and union territories, old and new).
_STATE_CODES = (
    "AN|AP|AR|AS|BR|CH|CG|DD|DL|DN|GA|GJ|HP|HR|JH|JK|KA|KL|LA|LD|MH|ML|MN|MP|MZ|NL|OD|OR|PB|PY|RJ|SK|"
    "TN|TR|TS|UK|UA|UP|WB"
)

# Each rule: (kind, compiled pattern). Earlier rules win when two findings overlap.
_RULES: list[tuple[str, re.Pattern[str]]] = [
    ("EMAIL", re.compile(r"[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}")),
    # Mobile: optional +91 / 0091 / 91 / 0, then 10 digits starting 6-9, spaces or dashes allowed between digits.
    ("PHONE", re.compile(r"(?<![\d+])(?:(?:\+|00)?91[\s-]?|0)?[6-9](?:[\s-]?\d){9}(?![\s-]?\d)")),
    # Landline with an area code and a separator, e.g. 022-2345 6789 or 080 41234567.
    ("PHONE", re.compile(r"(?<!\d)0[1-9]\d{1,3}[\s-]\d{3,4}[\s-]?\d{3,4}(?![\s-]?\d)")),
    # Aadhaar-like: 12 digits, first digit 2-9, written as 4-4-4 or all together.
    ("AADHAAR", re.compile(r"(?<!\d)[2-9]\d{3}([\s-]?)\d{4}\1\d{4}(?![\s-]?\d)")),
    # PAN-like: 5 letters (4th is the holder type), 4 digits, 1 letter.
    ("PAN", re.compile(r"\b[A-Z]{3}[ABCFGHLJPT][A-Z]\d{4}[A-Z]\b", re.IGNORECASE)),
    # Vehicle numbers: MH 02 AB 1234, mh02ab1234, DL 3C AB 1234, and the BH series (22 BH 1234 AA).
    # The letters in the middle are required, so ordinary text like "up 10 2024" is not flagged...
    (
        "VEHICLE",
        re.compile(
            rf"\b(?:{_STATE_CODES})[\s-]?\d{{1,2}}[\s-]?(?:[A-Z]{{1,3}}[\s-]?){{1,2}}\d{{4}}\b"
            r"|\b\d{2}[\s-]?BH[\s-]?\d{4}[\s-]?[A-Z]{1,2}\b",
            re.IGNORECASE,
        ),
    ),
    # ...except older plates without them (MH 01 1234), which are only matched in CAPITALS.
    ("VEHICLE", re.compile(rf"\b(?:{_STATE_CODES})[\s-]?\d{{1,2}}[\s-]?\d{{4}}\b")),
    # Address details: "flat no 302", "house number 14", "H.No. 5-2-123", "plot 7B", "pin code 400001".
    (
        "ADDRESS",
        re.compile(
            r"\b(?:flat|house|plot|door|room|apartment|apt|bldg|building|h\.?\s?no\.?)"
            r"\s*(?:no\.?|number|num|#)?\s*[:\-]?\s*\d+[A-Z]?(?:[-/]\d+)*\b"
            r"|\bpin\s*(?:code)?\s*[:\-]?\s*[1-9]\d{2}\s?\d{3}\b",
            re.IGNORECASE,
        ),
    ),
]

KINDS = ("PHONE", "EMAIL", "AADHAAR", "PAN", "VEHICLE", "ADDRESS")


@dataclass(frozen=True)
class Finding:
    kind: str
    start: int
    end: int


def find_personal_info(text: str) -> list[Finding]:
    """All findings, in text order. Overlapping findings are reduced to the first rule's."""
    taken: list[Finding] = []
    for kind, pattern in _RULES:
        for match in pattern.finditer(text):
            start, end = match.span()
            if any(start < f.end and f.start < end for f in taken):
                continue
            taken.append(Finding(kind, start, end))
    return sorted(taken, key=lambda f: f.start)


def kinds_found(findings: list[Finding]) -> list[str]:
    """The distinct kinds, in a fixed order, e.g. ["PHONE", "VEHICLE"]."""
    present = {f.kind for f in findings}
    return [k for k in KINDS if k in present]
