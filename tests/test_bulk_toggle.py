from types import SimpleNamespace

from app.api.v1.lists import (
    _get_progress_ext_variations,
    _index_user_progs,
    _safe_int,
)


def test_progress_ext_variations_never_mix_comic_and_series_prefixes():
    comic_vars = _get_progress_ext_variations("metron_issue_9102", "comic")
    assert "metron_issue_9102" in comic_vars
    assert "tvm-ep-9102" not in comic_vars

    series_vars = _get_progress_ext_variations("tvm-ep-9102", "series")
    assert "tvm-ep-9102" in series_vars
    assert "metron_issue_9102" not in series_vars
    assert "cv_issue_9102" not in series_vars


def test_index_user_progs_separates_same_numeric_id_across_media_types():
    comic_prog = SimpleNamespace(
        id=1, item_type="comic", external_id="metron_issue_9102", list_item_id=None
    )
    series_prog = SimpleNamespace(
        id=2, item_type="series", external_id="tvm-ep-9102", list_item_id=50
    )

    progs_by_ext, progs_by_item_id = _index_user_progs([comic_prog, series_prog])

    assert progs_by_ext[("comic", "metron_issue_9102")] is comic_prog
    assert progs_by_ext[("series", "tvm-ep-9102")] is series_prog
    assert progs_by_ext[("comic", "9102")] is comic_prog
    assert progs_by_ext[("series", "9102")] is series_prog
    assert progs_by_item_id[50] is series_prog


def test_safe_int_handles_comic_issue_strings():
    assert _safe_int(12) == 12
    assert _safe_int("12") == 12
    assert _safe_int("12.5") == 12
    assert _safe_int("½", None) is None
    assert _safe_int("", 1) == 1
    assert _safe_int(None, 1) == 1
