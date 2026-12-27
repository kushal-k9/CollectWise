from tests.helpers import PASSWORD, add_user, register


async def test_register_creates_organization_and_admin(client):
    org = await register(client, "Lakeside Clinic")
    me = await client.get("/auth/me", headers=org["headers"])
    assert me.status_code == 200
    assert me.json()["user"]["role"] == "admin"
    assert me.json()["organization"]["name"] == "Lakeside Clinic"


async def test_duplicate_email_is_rejected(client):
    org = await register(client)
    again = await client.post(
        "/auth/register",
        json={
            "organization_name": "Other",
            "full_name": "Someone",
            "email": org["email"],
            "password": PASSWORD,
        },
    )
    assert again.status_code == 409
    assert again.json()["error"]["code"] == "email_taken"


async def test_login_rejects_wrong_password(client):
    org = await register(client)
    bad = await client.post("/auth/login", json={"email": org["email"], "password": "not-the-password"})
    assert bad.status_code == 401
    good = await client.post("/auth/login", json={"email": org["email"], "password": PASSWORD})
    assert good.status_code == 200
    assert "cw_refresh" in good.cookies


async def test_requests_without_a_token_are_refused(client):
    assert (await client.get("/customers")).status_code == 401
    assert (await client.get("/customers", headers={"Authorization": "Bearer nonsense"})).status_code == 401


async def test_refresh_rotates_and_old_token_cannot_be_reused(client):
    org = await register(client)
    login = await client.post("/auth/login", json={"email": org["email"], "password": PASSWORD})
    old_cookie = login.cookies["cw_refresh"]

    refreshed = await client.post("/auth/refresh", cookies={"cw_refresh": old_cookie})
    assert refreshed.status_code == 200
    new_cookie = refreshed.cookies["cw_refresh"]
    assert new_cookie != old_cookie

    client.cookies.clear()
    replay = await client.post("/auth/refresh", cookies={"cw_refresh": old_cookie})
    assert replay.status_code == 401
    # Reuse of a revoked token ends every session for that user, including the newest.
    client.cookies.clear()
    assert (await client.post("/auth/refresh", cookies={"cw_refresh": new_cookie})).status_code == 401


async def test_logout_revokes_the_refresh_token(client):
    org = await register(client)
    login = await client.post("/auth/login", json={"email": org["email"], "password": PASSWORD})
    cookie = login.cookies["cw_refresh"]
    assert (await client.post("/auth/logout", cookies={"cw_refresh": cookie})).status_code == 204
    client.cookies.clear()
    assert (await client.post("/auth/refresh", cookies={"cw_refresh": cookie})).status_code == 401


async def test_only_admins_manage_users_and_settings(client):
    admin = await register(client)
    agent = await add_user(client, admin, "finance_agent")
    new_user = {
        "email": "x@example.com",
        "full_name": "New Person",
        "password": PASSWORD,
        "role": "finance_agent",
    }
    assert (await client.post("/users", headers=agent["headers"], json=new_user)).status_code == 403
    assert (
        await client.patch("/organization", headers=agent["headers"], json={"name": "Renamed"})
    ).status_code == 403
    assert (await client.get("/audit-logs", headers=agent["headers"])).status_code == 403
    assert (
        await client.patch("/organization", headers=admin["headers"], json={"name": "Renamed"})
    ).status_code == 200


async def test_last_admin_cannot_be_demoted(client):
    admin = await register(client)
    response = await client.patch(
        f"/users/{admin['user_id']}", headers=admin["headers"], json={"role": "finance_agent"}
    )
    assert response.status_code == 409


async def test_deactivated_user_loses_access(client):
    admin = await register(client)
    agent = await add_user(client, admin, "finance_agent")
    await client.patch(f"/users/{agent['user_id']}", headers=admin["headers"], json={"is_active": False})
    assert (await client.get("/customers", headers=agent["headers"])).status_code == 401
