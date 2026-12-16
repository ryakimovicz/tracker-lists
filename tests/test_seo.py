def test_seo_meta_unknown_guide_returns_fallback(client):
    res = client.get("/api/v1/seo/meta", params={"kind": "guide", "id": "999999"})
    assert res.status_code == 200
    data = res.json()
    assert data["found"] is False
    assert data["robots"] == "noindex, nofollow"
    assert "Pathd" in data["title"]


def test_seo_meta_unknown_user_returns_fallback(client):
    res = client.get("/api/v1/seo/meta", params={"kind": "user", "id": "nonexistent_user_xyz"})
    assert res.status_code == 200
    data = res.json()
    assert data["found"] is False
    assert data["robots"] == "noindex, nofollow"


def test_seo_meta_unknown_post_returns_fallback(client):
    res = client.get("/api/v1/seo/meta", params={"kind": "post", "id": "999999"})
    assert res.status_code == 200
    data = res.json()
    assert data["found"] is False
    assert data["robots"] == "noindex, nofollow"


def test_seo_meta_invalid_kind_rejected(client):
    res = client.get("/api/v1/seo/meta", params={"kind": "invalid", "id": "1"})
    assert res.status_code == 422
