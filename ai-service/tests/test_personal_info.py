import pytest

from app.personal_info import find_personal_info, kinds_found


def found(text: str) -> list[tuple[str, str]]:
    return [(f.kind, text[f.start : f.end]) for f in find_personal_info(text)]


@pytest.mark.parametrize(
    "text, expected",
    [
        ("call 9876543210", "9876543210"),
        ("call 98765 43210", "98765 43210"),
        ("call 98765-43210", "98765-43210"),
        ("call 987 654 3210", "987 654 3210"),
        ("call +91 98765 43210", "+91 98765 43210"),
        ("call +91-9876543210", "+91-9876543210"),
        ("call 09876543210", "09876543210"),
        ("call 919876543210", "919876543210"),
        ("office 022-2345 6789", "022-2345 6789"),
        ("office 080 41234567", "080 41234567"),
    ],
)
def test_finds_indian_phone_numbers(text, expected):
    assert found(text) == [("PHONE", expected)]


@pytest.mark.parametrize(
    "text",
    [
        "Happened at 10 pm near 2 shops, around 1500 people",
        "bus 340 at 7:45",
        "Year 2026, 12 people",
        "It took 45 minutes",
        "12345",  # too short to be a phone number
        "98765",
        "5876543210",  # Indian mobiles start with 6-9
        "98765432101234",  # longer digit runs are not a phone number
    ],
)
def test_ordinary_numbers_are_not_flagged(text):
    assert found(text) == []


def test_finds_aadhaar_like_numbers_and_not_mixed_grouping():
    assert found("aadhaar 2345 6789 0123") == [("AADHAAR", "2345 6789 0123")]
    assert found("id 234567890123") == [("AADHAAR", "234567890123")]
    assert found("id 2345 67890123") == []  # inconsistent grouping


def test_finds_email_and_pan():
    assert found("mail priya.k@example.in now") == [("EMAIL", "priya.k@example.in")]
    assert found("PAN ABCPK1234D") == [("PAN", "ABCPK1234D")]
    assert found("pan abcpk1234d") == [("PAN", "abcpk1234d")]
    assert found("code ABCXK1234D") == []  # 4th letter is not a PAN holder type


@pytest.mark.parametrize(
    "text, expected",
    [
        ("white car MH 02 AB 1234 followed", "MH 02 AB 1234"),
        ("plate mh02ab1234", "mh02ab1234"),
        ("bike KA-05-MN-6789", "KA-05-MN-6789"),
        ("car DL 3C AB 1234", "DL 3C AB 1234"),
        ("car 22 BH 1234 AA", "22 BH 1234 AA"),
        ("old plate MH 01 1234", "MH 01 1234"),
    ],
)
def test_finds_vehicle_numbers(text, expected):
    assert found(text) == [("VEHICLE", expected)]


def test_vehicle_rule_ignores_ordinary_words():
    assert found("it was up 10 2024") == []
    assert found("mh 01 1234") == []  # lowercase without letters in the middle is too ambiguous


def test_finds_address_details():
    assert found("flat no 302, pin code 400001") == [("ADDRESS", "flat no 302"), ("ADDRESS", "pin code 400001")]
    assert found("H.No. 5-2-123 near temple") == [("ADDRESS", "H.No. 5-2-123")]
    assert found("house number 14B") == [("ADDRESS", "house number 14B")]


def test_mixed_text_returns_each_finding_in_order_and_distinct_kinds():
    text = "Man in MH 02 AB 1234 followed me, his number 98765 43210, another 9123456780"
    assert found(text) == [("VEHICLE", "MH 02 AB 1234"), ("PHONE", "98765 43210"), ("PHONE", "9123456780")]
    assert kinds_found(find_personal_info(text)) == ["PHONE", "VEHICLE"]


def test_overlapping_matches_are_reported_once():
    assert len(find_personal_info("919876543210")) == 1
