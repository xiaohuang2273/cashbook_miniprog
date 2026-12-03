import main


def test_business_routes_require_valid_owner_token(client, monkeypatch):
    monkeypatch.setattr(main, "AUTH_DISABLED", False)
    assert client.get("/api/bootstrap").status_code == 401
    login = client.post("/api/auth/dev-login", json={"openid": "local-owner"})
    assert login.status_code == 200
    token = login.json()["access_token"]
    assert client.get("/api/bootstrap", headers={"Authorization": f"Bearer {token}"}).status_code == 200
    assert client.get("/api/bootstrap", headers={"Authorization": f"Bearer {token}broken"}).status_code == 401
    assert client.post("/api/auth/dev-login", json={"openid": "someone-else"}).status_code == 403


def test_development_login_is_unavailable_in_production(client, monkeypatch):
    monkeypatch.setattr(main, "APP_ENV", "production")
    monkeypatch.setattr(main, "AUTH_DISABLED", True)
    assert client.post("/api/auth/dev-login", json={"openid": "local-owner"}).status_code == 404
    assert client.get("/api/bootstrap").status_code == 401
