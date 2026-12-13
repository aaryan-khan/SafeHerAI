from app.category import CATEGORIES, example_count, load_examples, suggest_category


def test_examples_cover_every_category_evenly():
    texts, labels = load_examples()
    assert set(labels) == set(CATEGORIES)
    assert len(texts) == example_count() >= 100
    assert len(set(texts)) == len(texts), "duplicate examples"


def test_no_suggestion_for_very_short_text():
    assert suggest_category("ok") is None
    assert suggest_category("   help    ") is None
    # Short words the model WOULD be confident about are still not enough to suggest anything.
    assert suggest_category("followed") is None
    assert suggest_category("dark lane") is None


def test_suggestions_are_valid_categories_with_a_rounded_confidence():
    s = suggest_category("A man kept following me from the station to my lane")
    assert s is not None
    assert s.category in CATEGORIES
    assert 0.45 <= s.confidence <= 1
    assert round(s.confidence, 2) == s.confidence


def test_suggests_sensible_categories_for_new_sentences():
    # Sentences that are NOT in the examples file. A smoke test, not an accuracy claim.
    assert suggest_category("someone was following me on a scooter").category == "STALKING"
    assert suggest_category("the street light near my lane is broken").category == "POOR_LIGHTING"
    assert suggest_category("boys were passing dirty comments").category == "HARASSMENT"


def test_same_text_gives_same_answer():
    text = "lots of drunk men near the wine shop"
    assert suggest_category(text) == suggest_category(text)
